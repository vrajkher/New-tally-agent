import EventEmitter from 'events';
import { TaskGraph } from './task-graph.js';
import { AgentPersona } from '../agents/base-agent.js';
import { DualArenaResult } from './arena-engine.js';
import { FinalSolution } from './synthesis.js';
import { ExecutionResult } from './executor.js';
import { Solution } from '../arenas/speed-arena.js';
import { llmClient } from '../llm/llm-client.js';
import { costTracker } from '../utils/cost-tracker.js';
import { metrics } from '../utils/metrics.js';
import { logger } from '../utils/logger.js';

export type RunPhase =
  | 'idle'
  | 'decomposing'
  | 'swarming'
  | 'arena'
  | 'synthesizing'
  | 'executing'
  | 'complete'
  | 'paused'
  | 'aborted';

export interface RunState {
  taskId: string;
  phase: RunPhase;
  taskGraph?: TaskGraph;
  agents: AgentPersona[];
  arenaResults: DualArenaResult[];
  finalSolution?: FinalSolution;
  executionResult?: ExecutionResult;
  injectedRequirements: string[];
  paused: boolean;
  forkedFrom?: { taskId: string; round: number };
  startTime: Date;
  endTime?: Date;
}

export interface GodsEyeState {
  current_phase: RunPhase;
  agents_active: number;
  arena_results_count: number;
  top_solution?: Solution;
  cost_so_far: number;
  estimated_remaining_cost: number;
  time_elapsed_ms: number;
  injected_requirements: string[];
  paused: boolean;
}

export class GodsEye extends EventEmitter {
  private state: RunState;
  private pauseResolvers: Array<() => void> = [];

  constructor(taskId: string) {
    super();
    this.state = {
      taskId,
      phase: 'idle',
      agents: [],
      arenaResults: [],
      injectedRequirements: [],
      paused: false,
      startTime: new Date(),
    };
  }

  // ── Phase transitions ────────────────────────────────────────

  setPhase(phase: RunPhase): void {
    const prev = this.state.phase;
    this.state.phase = phase;
    logger.info('Phase transition', { taskId: this.state.taskId, from: prev, to: phase });
    this.emit('phase:changed', { from: prev, to: phase, taskId: this.state.taskId });
  }

  setTaskGraph(graph: TaskGraph): void {
    this.state.taskGraph = graph;
    this.emit('task:decomposed', { taskId: this.state.taskId, graph });
  }

  setAgents(agents: AgentPersona[]): void {
    this.state.agents = agents;
    this.emit('swarm:ready', { count: agents.length, taskId: this.state.taskId });
  }

  addArenaResult(result: DualArenaResult): void {
    this.state.arenaResults.push(result);
    this.emit('arena:result', { subtaskId: result.subtaskId, winner: result.combinedWinner?.id });
  }

  setFinalSolution(solution: FinalSolution): void {
    this.state.finalSolution = solution;
    this.emit('synthesis:complete', { confidence: solution.total_confidence });
  }

  setExecutionResult(result: ExecutionResult): void {
    this.state.executionResult = result;
    this.state.endTime = new Date();
    this.emit('execution:complete', { success: result.success });
  }

  // ── God's-Eye Control API ────────────────────────────────────

  /**
   * Query any agent by ID, asking it a custom question in-character.
   */
  async queryAgent(agentId: string, question: string): Promise<string> {
    const agent = this.state.agents.find(a => a.id === agentId);
    if (!agent) throw new Error(`Agent ${agentId} not found`);

    logger.info('God\'s Eye: querying agent', { agentId, question: question.slice(0, 100) });

    const response = await llmClient.completeSimple(
      agent.system_prompt,
      `The human overseer is asking you directly: "${question}"\n\nRespond in character with your full expertise and biases. Be honest about your concerns and opinions.`,
      agent.model_tier,
      { taskId: this.state.taskId, agentId, purpose: 'gods-eye-query' }
    );

    this.emit('agent:queried', { agentId, question, response: response.slice(0, 200) });
    return response;
  }

  /**
   * Inject a new requirement into the ongoing debate.
   * This will be visible to all agents in subsequent rounds.
   */
  injectRequirement(requirement: string): void {
    this.state.injectedRequirements.push(requirement);
    logger.info('God\'s Eye: requirement injected', {
      taskId: this.state.taskId,
      requirement: requirement.slice(0, 100),
    });
    this.emit('requirement:injected', { requirement, taskId: this.state.taskId });
  }

  /**
   * Get all injected requirements as a formatted context string for agents.
   */
  getInjectedContext(): string {
    if (this.state.injectedRequirements.length === 0) return '';
    return `\n\nADDED REQUIREMENTS FROM OVERSEER:\n${this.state.injectedRequirements.map((r, i) => `${i + 1}. ${r}`).join('\n')}\n`;
  }

  /**
   * Pause all arena activity. Arena workers check this flag between rounds.
   */
  pause(): void {
    this.state.paused = true;
    logger.info('God\'s Eye: run paused', { taskId: this.state.taskId });
    this.emit('run:paused', { taskId: this.state.taskId });
  }

  /**
   * Resume paused execution.
   */
  resume(): void {
    this.state.paused = false;
    for (const resolve of this.pauseResolvers) resolve();
    this.pauseResolvers = [];
    logger.info('God\'s Eye: run resumed', { taskId: this.state.taskId });
    this.emit('run:resumed', { taskId: this.state.taskId });
  }

  /**
   * Wait if paused. Call this between arena rounds.
   */
  async waitIfPaused(): Promise<void> {
    if (!this.state.paused) return;
    await new Promise<void>(resolve => this.pauseResolvers.push(resolve));
  }

  /**
   * Abort the entire run.
   */
  abort(): void {
    this.state.phase = 'aborted';
    this.state.paused = false;
    for (const resolve of this.pauseResolvers) resolve();
    this.pauseResolvers = [];
    logger.info('God\'s Eye: run aborted', { taskId: this.state.taskId });
    this.emit('run:aborted', { taskId: this.state.taskId });
  }

  /**
   * Skip remaining arena rounds and jump to synthesis with current best.
   */
  skipToFinal(): void {
    this.state.paused = false;
    logger.info('God\'s Eye: skipping to final synthesis', { taskId: this.state.taskId });
    this.emit('run:skip_to_final', { taskId: this.state.taskId });
  }

  /**
   * Eliminate a specific agent from further participation.
   */
  eliminateAgent(agentId: string): void {
    const idx = this.state.agents.findIndex(a => a.id === agentId);
    if (idx !== -1) {
      this.state.agents.splice(idx, 1);
      logger.info('God\'s Eye: agent eliminated', { agentId, taskId: this.state.taskId });
      this.emit('agent:eliminated', { agentId });
    }
  }

  /**
   * Override the solution for a specific subtask with a human-provided solution.
   */
  overrideSolution(subtaskId: string, customSolution: string): void {
    logger.info('God\'s Eye: solution override', { subtaskId, taskId: this.state.taskId });
    this.emit('solution:override', { subtaskId, solution: customSolution, taskId: this.state.taskId });
  }

  /**
   * Get the full real-time state snapshot for the dashboard.
   */
  getState(): GodsEyeState {
    const topSolution = this.state.arenaResults
      .flatMap(r => [r.combinedWinner])
      .filter((s): s is Solution => s !== undefined)
      .sort((a, b) => b.score - a.score)[0];

    const elapsed = Date.now() - this.state.startTime.getTime();
    const cost = costTracker.getTaskTotal(this.state.taskId);

    return {
      current_phase: this.state.phase,
      agents_active: this.state.agents.length,
      arena_results_count: this.state.arenaResults.length,
      top_solution: topSolution,
      cost_so_far: cost,
      estimated_remaining_cost: this.estimateRemainingCost(),
      time_elapsed_ms: elapsed,
      injected_requirements: [...this.state.injectedRequirements],
      paused: this.state.paused,
    };
  }

  getRunState(): RunState {
    return this.state;
  }

  isAborted(): boolean {
    return this.state.phase === 'aborted';
  }

  private estimateRemainingCost(): number {
    const cost = costTracker.getTaskTotal(this.state.taskId);
    const elapsed = Date.now() - this.state.startTime.getTime();

    const phaseWeights: Record<RunPhase, number> = {
      idle: 1.0,
      decomposing: 0.95,
      swarming: 0.85,
      arena: 0.5,
      synthesizing: 0.1,
      executing: 0.05,
      complete: 0,
      paused: 0.5,
      aborted: 0,
    };

    const remaining = phaseWeights[this.state.phase] ?? 0.5;
    if (elapsed < 1000 || cost < 0.001) return cost * 3;
    const totalEstimate = cost / (1 - remaining + 0.01);
    return Math.max(0, totalEstimate - cost);
  }
}
