import EventEmitter from 'events';
import { TaskGraph, SubTask } from './task-graph.js';
import { AgentPersona } from '../agents/base-agent.js';
import { SpeedArena, ArenaResult } from '../arenas/speed-arena.js';
import { DepthArena } from '../arenas/depth-arena.js';
import { CrossPollinator } from '../arenas/cross-pollinator.js';
import { config } from '../config.js';
import { logger } from '../utils/logger.js';
import { metrics } from '../utils/metrics.js';

export interface DualArenaResult {
  subtaskId: string;
  speedResult: ArenaResult;
  depthResult: ArenaResult;
  combinedWinner: import('../arenas/speed-arena.js').Solution | undefined;
  pollinationCount: number;
}

export class ArenaEngine extends EventEmitter {
  private taskGraph: TaskGraph;
  private agents: AgentPersona[];
  private maxRounds: number;

  constructor(taskGraph: TaskGraph, agents: AgentPersona[]) {
    super();
    this.taskGraph = taskGraph;
    this.agents = agents;
    this.maxRounds = config.swarm.maxArenaRounds;
  }

  async runAll(): Promise<DualArenaResult[]> {
    logger.info('Arena engine starting', {
      taskId: this.taskGraph.taskId,
      subtasks: this.taskGraph.nodes.length,
      executionGroups: this.taskGraph.execution_order.length,
    });

    const results: DualArenaResult[] = [];

    // Process subtasks in dependency order (parallel within each group)
    for (const group of this.taskGraph.execution_order) {
      const groupResults = await Promise.all(
        group.map(subtaskId => {
          const subtask = this.taskGraph.nodes.find(n => n.id === subtaskId);
          if (!subtask) {
            logger.warn(`Subtask ${subtaskId} not found in graph`);
            return null;
          }
          return this.runDualArena(subtask);
        })
      );

      results.push(...groupResults.filter((r): r is DualArenaResult => r !== null));
    }

    logger.info('Arena engine complete', {
      taskId: this.taskGraph.taskId,
      subtasksProcessed: results.length,
    });

    return results;
  }

  private async runDualArena(subtask: SubTask): Promise<DualArenaResult> {
    logger.info(`Running dual arena for subtask: ${subtask.name}`, {
      subtaskId: subtask.id,
      taskId: this.taskGraph.taskId,
    });

    // Update subtask status
    subtask.status = 'in_debate';
    this.emit('subtask:started', { subtaskId: subtask.id, name: subtask.name });

    // Select agents relevant to this subtask
    const subtaskAgents = this.selectAgentsForSubtask(subtask);
    const speedAgents = subtaskAgents.slice(0, Math.ceil(subtaskAgents.length * 0.7));
    const depthAgents = subtaskAgents.filter(a =>
      ['architect', 'security_auditor', 'critic', 'specialist', 'optimizer', 'contrarian'].includes(a.role)
    );

    // Create arenas
    const speedArena = new SpeedArena(subtask, speedAgents, this.maxRounds, this.taskGraph.taskId);
    const depthArena = new DepthArena(subtask, depthAgents, Math.ceil(this.maxRounds * 1.5), this.taskGraph.taskId);
    const crossPollinator = new CrossPollinator(speedArena, depthArena, this.taskGraph.taskId);

    // Forward events to our emitter
    this.forwardEvents(speedArena, 'speed');
    this.forwardEvents(depthArena, 'depth');
    crossPollinator.on('cross:pollinate', (data) => this.emit('cross:pollinate', data));

    // Run both arenas in parallel
    const [speedResult, depthResult] = await Promise.all([
      speedArena.run(),
      depthArena.run(),
    ]);

    // Determine combined winner (weighted voting)
    const combinedWinner = this.electWinner(speedResult, depthResult);
    const pollinationCount = crossPollinator.getPollinationCount();

    subtask.status = 'resolved';
    this.emit('subtask:resolved', { subtaskId: subtask.id, winner: combinedWinner?.id });

    metrics.increment(this.taskGraph.taskId, 'debatesCompleted');

    return {
      subtaskId: subtask.id,
      speedResult,
      depthResult,
      combinedWinner,
      pollinationCount,
    };
  }

  private selectAgentsForSubtask(subtask: SubTask): AgentPersona[] {
    // Agents assigned to this subtask first
    const assigned = this.agents.filter(a => a.assigned_subtasks.includes(subtask.id));

    // Always include all architects, security auditors, contrarians
    const always = this.agents.filter(a =>
      ['architect', 'security_auditor', 'contrarian'].includes(a.role)
    );

    // Fill up with random agents if needed (min 10, max 50 per subtask)
    const combined = [...new Set([...assigned, ...always])];
    const needed = Math.max(10, Math.min(50, Math.floor(this.agents.length / this.taskGraph.nodes.length)));

    if (combined.length >= needed) return combined.slice(0, needed);

    const remaining = this.agents
      .filter(a => !combined.includes(a))
      .sort(() => 0.5 - Math.random())
      .slice(0, needed - combined.length);

    return [...combined, ...remaining];
  }

  private electWinner(
    speedResult: ArenaResult,
    depthResult: ArenaResult
  ): import('../arenas/speed-arena.js').Solution | undefined {
    const candidates = [
      speedResult.winner,
      speedResult.runner_up,
      depthResult.winner,
      depthResult.runner_up,
    ].filter((s): s is NonNullable<typeof s> => s !== undefined);

    if (candidates.length === 0) return undefined;

    // Weighted scoring: depth arena solutions get 1.5x weight
    const scored = candidates.map(s => ({
      solution: s,
      weighted_score: depthResult.all_solutions.find(ds => ds.id === s.id)
        ? s.score * 1.5
        : s.score,
    }));

    scored.sort((a, b) => b.weighted_score - a.weighted_score);
    return scored[0]?.solution;
  }

  private forwardEvents(arena: EventEmitter, type: string): void {
    const events = ['round:start', 'round:end', 'solution:created', 'solution:eliminated', 'arena:start', 'arena:complete'];
    for (const event of events) {
      arena.on(event, (data) => this.emit(event, { ...data, arena_type: type }));
    }
  }
}
