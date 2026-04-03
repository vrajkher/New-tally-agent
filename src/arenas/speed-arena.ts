import EventEmitter from 'events';
import { AgentPersona, AgentAction } from '../agents/base-agent.js';
import { parseAgentResponse, applyAction } from '../agents/agent-actions.js';
import { agentMemory } from '../agents/agent-memory.js';
import { llmClient } from '../llm/llm-client.js';
import { PROMPTS } from '../llm/prompt-templates.js';
import { SubTask } from '../core/task-graph.js';
import { logger } from '../utils/logger.js';
import { metrics } from '../utils/metrics.js';

export interface Challenge {
  challenger_id: string;
  critique: string;
  severity: 'minor' | 'major' | 'blocking';
  addressed: boolean;
}

export interface Solution {
  id: string;
  author_agent_id: string;
  author_role: string;
  content: string;
  round_created: number;
  forked_from?: string;
  endorsements: string[];
  challenges: Challenge[];
  score: number;
  status: 'active' | 'eliminated' | 'winner';
}

export interface ArenaRound {
  round_number: number;
  arena_type: 'speed' | 'depth';
  actions: AgentAction[];
  solutions_created: number;
  solutions_eliminated: number;
  top_solution_score: number;
  duration_ms: number;
}

export interface ArenaResult {
  subtaskId: string;
  arena_type: 'speed' | 'depth';
  rounds: ArenaRound[];
  winner?: Solution;
  runner_up?: Solution;
  all_solutions: Solution[];
  total_actions: number;
  taskId: string;
}

export class SpeedArena extends EventEmitter {
  private solutions: Map<string, Solution> = new Map();
  private rounds: ArenaRound[] = [];
  private allActions: AgentAction[] = [];
  private subtask: SubTask;
  private agents: AgentPersona[];
  private maxRounds: number;
  private taskId: string;

  constructor(subtask: SubTask, agents: AgentPersona[], maxRounds: number, taskId: string) {
    super();
    this.subtask = subtask;
    this.agents = agents;
    this.maxRounds = Math.min(maxRounds, 10);
    this.taskId = taskId;
  }

  async run(): Promise<ArenaResult> {
    logger.info(`SpeedArena starting for subtask: ${this.subtask.name}`, {
      agents: this.agents.length,
      maxRounds: this.maxRounds,
      taskId: this.taskId,
    });

    this.emit('arena:start', { subtaskId: this.subtask.id, type: 'speed' });

    for (let round = 1; round <= this.maxRounds; round++) {
      const roundResult = await this.runRound(round);
      this.rounds.push(roundResult);

      this.emit('round:end', { subtaskId: this.subtask.id, round: roundResult, type: 'speed' });

      metrics.increment(this.taskId, 'arenaRoundsCompleted');

      // Early termination: if we have a dominant winner
      if (this.checkEarlyTermination(round)) {
        logger.info(`SpeedArena early termination at round ${round}`, {
          subtaskId: this.subtask.id,
        });
        break;
      }

      this.eliminateWeakSolutions(round);
    }

    const sorted = this.getSortedSolutions();
    const winner = sorted[0];
    const runner_up = sorted[1];

    if (winner) winner.status = 'winner';

    this.emit('arena:complete', { subtaskId: this.subtask.id, winner, type: 'speed' });

    return {
      subtaskId: this.subtask.id,
      arena_type: 'speed',
      rounds: this.rounds,
      winner,
      runner_up,
      all_solutions: [...this.solutions.values()],
      total_actions: this.allActions.length,
      taskId: this.taskId,
    };
  }

  private async runRound(round: number): Promise<ArenaRound> {
    const start = Date.now();
    this.emit('round:start', { round, type: 'speed', subtaskId: this.subtask.id });

    // Select a subset of agents for this round (not all agents every round)
    const activeAgents = this.selectActiveAgents(round);

    const agentPromises = activeAgents.map(async (agent) => {
      const context = this.buildContext(agent);

      try {
        const raw = await llmClient.completeSimple(
          PROMPTS.ARENA_AGENT_ACTION_SYSTEM(agent.system_prompt),
          PROMPTS.ARENA_AGENT_ACTION_USER({
            round,
            maxRounds: this.maxRounds,
            subtaskDescription: this.subtask.description,
            activeSolutions: context.solutionsSummary,
            recentActions: context.recentActions,
            arenaType: 'speed',
          }),
          agent.model_tier,
          {
            taskId: this.taskId,
            agentId: agent.id,
            purpose: `speed-arena-round-${round}`,
            maxTokens: 600,
            temperature: 0.8,
          }
        );

        const parsed = parseAgentResponse(raw);
        const action = applyAction(parsed, agent, this.solutions, round);
        agentMemory.record(agent.id, action);
        return action;
      } catch (err) {
        const errorAction: AgentAction = {
          agentId: agent.id,
          action: 'abstain',
          content: '',
          reasoning: 'Error occurred',
          round,
          timestamp: new Date(),
          success: false,
          error: err instanceof Error ? err.message : String(err),
        };
        return errorAction;
      }
    });

    const actions = await Promise.all(agentPromises);
    this.allActions.push(...actions);

    const activeSolutions = [...this.solutions.values()].filter(s => s.status === 'active');
    const topScore = activeSolutions.length > 0 ? Math.max(...activeSolutions.map(s => s.score)) : 0;

    metrics.increment(this.taskId, 'solutionsProposed', actions.filter(a => a.action === 'propose_solution').length);
    metrics.increment(this.taskId, 'debatesCompleted', actions.filter(a => a.action === 'challenge' || a.action === 'defend').length);

    return {
      round_number: round,
      arena_type: 'speed',
      actions,
      solutions_created: actions.filter(a => a.action === 'propose_solution' || a.action === 'fork_solution').length,
      solutions_eliminated: 0,
      top_solution_score: topScore,
      duration_ms: Date.now() - start,
    };
  }

  private selectActiveAgents(round: number): AgentPersona[] {
    // Round 1: everyone proposes; later rounds: subset acts
    if (round === 1) return this.agents;

    // 60% of agents participate each round
    const count = Math.max(3, Math.floor(this.agents.length * 0.6));
    return this.agents.sort(() => 0.5 - Math.random()).slice(0, count);
  }

  private buildContext(agent: AgentPersona): { solutionsSummary: string; recentActions: string } {
    const active = [...this.solutions.values()]
      .filter(s => s.status === 'active')
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);

    const solutionsSummary = active.length > 0
      ? active.map(s =>
          `[${s.id}] Score:${s.score} By:${s.author_role}\n${s.content.slice(0, 200)}...\nEndorsements:${s.endorsements.length} Challenges:${s.challenges.length}`
        ).join('\n---\n')
      : 'No solutions yet — be the first to propose one!';

    const recent = this.allActions.slice(-10).map(a =>
      `${a.agentId}: ${a.action} ${a.targetSolutionId ? `on ${a.targetSolutionId}` : ''}`
    ).join('\n');

    return { solutionsSummary, recentActions: recent || 'None yet' };
  }

  private eliminateWeakSolutions(round: number): void {
    const active = [...this.solutions.values()].filter(s => s.status === 'active');
    if (active.length <= 2) return;

    let eliminateRatio = 0;
    if (round === 3) eliminateRatio = 0.3;
    else if (round === 5) eliminateRatio = 0.3;
    else if (round === 7) eliminateRatio = 0.5;
    else if (round >= 9) eliminateRatio = 0.6;

    if (eliminateRatio === 0) return;

    const sorted = active.sort((a, b) => a.score - b.score);
    const toEliminate = Math.floor(sorted.length * eliminateRatio);

    for (let i = 0; i < toEliminate && sorted.length - toEliminate > 0; i++) {
      sorted[i].status = 'eliminated';
      metrics.increment(this.taskId, 'solutionsEliminated');
      this.emit('solution:eliminated', { solutionId: sorted[i].id, round });
    }
  }

  private checkEarlyTermination(round: number): boolean {
    if (round < 3) return false;
    const active = [...this.solutions.values()].filter(s => s.status === 'active');
    if (active.length < 2) return false;

    const sorted = active.sort((a, b) => b.score - a.score);
    // If top solution has 2x the score of second, terminate early
    return sorted[0].score > 0 && sorted[0].score >= sorted[1].score * 2;
  }

  getSortedSolutions(): Solution[] {
    return [...this.solutions.values()]
      .filter(s => s.status !== 'eliminated')
      .sort((a, b) => b.score - a.score);
  }

  getSolutions(): Map<string, Solution> {
    return this.solutions;
  }
}
