import EventEmitter from 'events';
import { AgentPersona, AgentAction } from '../agents/base-agent.js';
import { Solution, ArenaRound, ArenaResult } from './speed-arena.js';
import { parseAgentResponse, applyAction } from '../agents/agent-actions.js';
import { agentMemory } from '../agents/agent-memory.js';
import { llmClient } from '../llm/llm-client.js';
import { PROMPTS } from '../llm/prompt-templates.js';
import { SubTask } from '../core/task-graph.js';
import { logger } from '../utils/logger.js';
import { metrics } from '../utils/metrics.js';

/**
 * Depth Arena: thorough analysis, longer responses, production-readiness voting.
 * Agents here write detailed critiques and architectural reviews.
 */
export class DepthArena extends EventEmitter {
  private solutions: Map<string, Solution>;
  private rounds: ArenaRound[] = [];
  private allActions: AgentAction[] = [];
  private subtask: SubTask;
  private agents: AgentPersona[];
  private maxRounds: number;
  private taskId: string;
  private productionApprovals: Map<string, string[]> = new Map();

  constructor(
    subtask: SubTask,
    agents: AgentPersona[],
    maxRounds: number,
    taskId: string,
    initialSolutions?: Map<string, Solution>
  ) {
    super();
    this.subtask = subtask;
    this.agents = agents;
    this.maxRounds = Math.min(maxRounds, 20);
    this.taskId = taskId;
    this.solutions = initialSolutions ? new Map(initialSolutions) : new Map();
  }

  async run(): Promise<ArenaResult> {
    logger.info(`DepthArena starting for subtask: ${this.subtask.name}`, {
      agents: this.agents.length,
      maxRounds: this.maxRounds,
      seedSolutions: this.solutions.size,
      taskId: this.taskId,
    });

    this.emit('arena:start', { subtaskId: this.subtask.id, type: 'depth' });

    for (let round = 1; round <= this.maxRounds; round++) {
      const roundResult = await this.runRound(round);
      this.rounds.push(roundResult);

      this.emit('round:end', { subtaskId: this.subtask.id, round: roundResult, type: 'depth' });
      metrics.increment(this.taskId, 'arenaRoundsCompleted');

      this.eliminateWeakSolutions(round);

      // After half the rounds, check if we have a production-approved winner
      if (round > this.maxRounds / 2 && this.hasProductionWinner()) {
        logger.info(`DepthArena found production-approved winner at round ${round}`);
        break;
      }
    }

    const sorted = this.getSortedSolutions();
    const winner = sorted[0];
    const runner_up = sorted[1];

    if (winner) winner.status = 'winner';

    this.emit('arena:complete', { subtaskId: this.subtask.id, winner, type: 'depth' });

    return {
      subtaskId: this.subtask.id,
      arena_type: 'depth',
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
    this.emit('round:start', { round, type: 'depth', subtaskId: this.subtask.id });

    // Depth arena: all specialized agents participate each round
    const activeAgents = this.selectSpecializedAgents();

    const agentPromises = activeAgents.map(async (agent) => {
      const context = this.buildDetailedContext(agent);

      try {
        const raw = await llmClient.completeSimple(
          PROMPTS.ARENA_AGENT_ACTION_SYSTEM(agent.system_prompt),
          PROMPTS.ARENA_AGENT_ACTION_USER({
            round,
            maxRounds: this.maxRounds,
            subtaskDescription: this.subtask.description,
            activeSolutions: context.solutionsSummary,
            recentActions: context.recentActions,
            arenaType: 'depth',
          }),
          agent.model_tier,
          {
            taskId: this.taskId,
            agentId: agent.id,
            purpose: `depth-arena-round-${round}`,
            maxTokens: 2000,
            temperature: 0.6,
          }
        );

        const parsed = parseAgentResponse(raw);

        // Track production approvals
        if (parsed.action === 'approve_production' && parsed.target_solution_id) {
          const approvals = this.productionApprovals.get(parsed.target_solution_id) ?? [];
          approvals.push(agent.id);
          this.productionApprovals.set(parsed.target_solution_id, approvals);
        }

        const action = applyAction(parsed, agent, this.solutions, round);
        agentMemory.record(agent.id, action);
        return action;
      } catch (err) {
        const errorAction: AgentAction = {
          agentId: agent.id,
          action: 'abstain',
          content: '',
          reasoning: 'Error',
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

    return {
      round_number: round,
      arena_type: 'depth',
      actions,
      solutions_created: actions.filter(a => a.action === 'propose_solution').length,
      solutions_eliminated: 0,
      top_solution_score: topScore,
      duration_ms: Date.now() - start,
    };
  }

  private selectSpecializedAgents(): AgentPersona[] {
    // Depth arena: prioritize architects, security auditors, critics, and specialists
    const priority = ['architect', 'security_auditor', 'critic', 'specialist', 'optimizer'];
    const prioritized = this.agents.filter(a => priority.includes(a.role));
    const others = this.agents.filter(a => !priority.includes(a.role));

    // Take all prioritized + up to 30% of others
    const otherCount = Math.floor(others.length * 0.3);
    return [
      ...prioritized,
      ...others.sort(() => 0.5 - Math.random()).slice(0, otherCount),
    ];
  }

  private buildDetailedContext(agent: AgentPersona): { solutionsSummary: string; recentActions: string } {
    const active = [...this.solutions.values()]
      .filter(s => s.status === 'active')
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);

    const solutionsSummary = active.length > 0
      ? active.map(s => {
          const unresolvedChallenges = s.challenges.filter(c => !c.addressed);
          const productionApprovals = this.productionApprovals.get(s.id)?.length ?? 0;
          return [
            `[${s.id}] Score:${s.score} | By:${s.author_role} | Round:${s.round_created}`,
            `Production approvals: ${productionApprovals}`,
            `SOLUTION:\n${s.content.slice(0, 800)}`,
            unresolvedChallenges.length > 0
              ? `OPEN ISSUES:\n${unresolvedChallenges.map(c => `  - [${c.severity}] ${c.critique.slice(0, 150)}`).join('\n')}`
              : 'No open issues.',
          ].join('\n');
        }).join('\n════════════════\n')
      : 'No solutions yet — propose one!';

    const recent = this.allActions.slice(-6).map(a =>
      `${a.agentId} [${a.action}]${a.targetSolutionId ? ` → ${a.targetSolutionId}` : ''}: ${a.content.slice(0, 100)}`
    ).join('\n');

    return { solutionsSummary, recentActions: recent || 'None' };
  }

  private eliminateWeakSolutions(round: number): void {
    const active = [...this.solutions.values()].filter(s => s.status === 'active');
    if (active.length <= 2) return;

    let eliminateRatio = 0;
    if (round === 5) eliminateRatio = 0.25;
    else if (round === 10) eliminateRatio = 0.3;
    else if (round === 15) eliminateRatio = 0.4;

    if (eliminateRatio === 0) return;

    const sorted = active.sort((a, b) => a.score - b.score);
    const toEliminate = Math.max(0, Math.floor(sorted.length * eliminateRatio));

    for (let i = 0; i < toEliminate; i++) {
      const hasBlockingIssue = sorted[i].challenges.some(
        c => c.severity === 'blocking' && !c.addressed
      );
      // Only eliminate if no blocking issues pending (those need to stay for resolution)
      if (!hasBlockingIssue) {
        sorted[i].status = 'eliminated';
        this.emit('solution:eliminated', { solutionId: sorted[i].id, round });
      }
    }
  }

  private hasProductionWinner(): boolean {
    for (const [solutionId, approvals] of this.productionApprovals) {
      const solution = this.solutions.get(solutionId);
      if (!solution || solution.status !== 'active') continue;

      // Need security auditor approval + at least 2 other approvals
      const securityApproval = this.agents
        .filter(a => a.role === 'security_auditor')
        .some(a => approvals.includes(a.id));

      if (securityApproval && approvals.length >= 3) return true;
    }
    return false;
  }

  injectSolutions(solutions: Solution[]): void {
    for (const sol of solutions) {
      if (!this.solutions.has(sol.id)) {
        const injected: Solution = { ...sol, score: sol.score + 2 }; // cross-pollination bonus
        this.solutions.set(sol.id, injected);
        this.emit('cross:pollinate', { solutionId: sol.id, from: 'speed', to: 'depth' });
      }
    }
  }

  getSortedSolutions(): Solution[] {
    return [...this.solutions.values()]
      .filter(s => s.status !== 'eliminated')
      .sort((a, b) => b.score - a.score);
  }
}
