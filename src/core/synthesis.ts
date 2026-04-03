import { DualArenaResult } from './arena-engine.js';
import { Solution } from '../arenas/speed-arena.js';
import { llmClient } from '../llm/llm-client.js';
import { PROMPTS } from '../llm/prompt-templates.js';
import { TaskGraph, SubTask } from './task-graph.js';
import { logger } from '../utils/logger.js';
import { metrics } from '../utils/metrics.js';

export interface SubtaskSolution {
  subtask_id: string;
  subtask_name: string;
  solution: string;
  source_solutions: string[];
  challenges_addressed: string[];
  confidence: number;
  remaining_risks: string[];
}

export interface Decision {
  description: string;
  chosen_approach: string;
  rejected_approach: string;
  reasoning: string;
}

export interface FinalSolution {
  taskId: string;
  subtask_solutions: SubtaskSolution[];
  assembly_order: string[];
  total_confidence: number;
  total_cost: number;
  total_agents_involved: number;
  total_rounds_debated: number;
  key_decisions: Decision[];
  remaining_risks: string[];
  ready_for_execution: boolean;
}

interface SynthesisRaw {
  final_solution: string;
  elements_from_a: string[];
  elements_from_b: string[];
  challenges_addressed: string[];
  confidence_score: number;
  remaining_risks: string[];
}

export async function synthesize(
  taskGraph: TaskGraph,
  arenaResults: DualArenaResult[]
): Promise<FinalSolution> {
  logger.info('Starting solution synthesis', {
    taskId: taskGraph.taskId,
    subtasks: arenaResults.length,
  });

  const subtaskSolutions: SubtaskSolution[] = [];
  const keyDecisions: Decision[] = [];
  const allRisks: string[] = [];
  let totalRounds = 0;
  let totalAgents = 0;

  // Synthesize each subtask in dependency order
  for (const subtaskId of taskGraph.execution_order.flat()) {
    const arenaResult = arenaResults.find(r => r.subtaskId === subtaskId);
    const subtask = taskGraph.nodes.find(n => n.id === subtaskId);

    if (!arenaResult || !subtask) continue;

    totalRounds += arenaResult.speedResult.rounds.length + arenaResult.depthResult.rounds.length;

    const subtaskSolution = await synthesizeSubtask(
      subtask,
      arenaResult,
      taskGraph.taskId
    );

    subtaskSolutions.push(subtaskSolution);
    allRisks.push(...subtaskSolution.remaining_risks);

    // Record key decisions from the debate
    if (arenaResult.speedResult.winner && arenaResult.depthResult.winner) {
      const speedWinner = arenaResult.speedResult.winner;
      const depthWinner = arenaResult.depthResult.winner;

      if (speedWinner.id !== depthWinner.id) {
        keyDecisions.push({
          description: `Solution selection for: ${subtask.name}`,
          chosen_approach: subtaskSolution.solution.slice(0, 200),
          rejected_approach: `Alternative (score ${Math.min(speedWinner.score, depthWinner.score)}) was not chosen`,
          reasoning: `Synthesized from best elements of ${arenaResult.speedResult.total_actions} speed + ${arenaResult.depthResult.total_actions} depth actions`,
        });
      }
    }
  }

  // Calculate aggregate metrics
  const totalConfidence =
    subtaskSolutions.length > 0
      ? subtaskSolutions.reduce((s, sol) => s + sol.confidence, 0) / subtaskSolutions.length
      : 0;

  const ready = totalConfidence >= 0.6 && !allRisks.some(r => r.toLowerCase().includes('blocking'));

  const finalSolution: FinalSolution = {
    taskId: taskGraph.taskId,
    subtask_solutions: subtaskSolutions,
    assembly_order: taskGraph.execution_order.flat(),
    total_confidence: totalConfidence,
    total_cost: 0, // populated by costTracker externally
    total_agents_involved: totalAgents,
    total_rounds_debated: totalRounds,
    key_decisions: keyDecisions,
    remaining_risks: [...new Set(allRisks)],
    ready_for_execution: ready,
  };

  metrics.update(taskGraph.taskId, { finalConfidence: totalConfidence });

  logger.info('Synthesis complete', {
    taskId: taskGraph.taskId,
    confidence: totalConfidence.toFixed(2),
    subtasks: subtaskSolutions.length,
    ready,
  });

  return finalSolution;
}

async function synthesizeSubtask(
  subtask: SubTask,
  arenaResult: DualArenaResult,
  taskId: string
): Promise<SubtaskSolution> {
  const speedWinner = arenaResult.speedResult.winner;
  const depthWinner = arenaResult.depthResult.winner;
  const combined = arenaResult.combinedWinner;

  // If only one winner, use it directly
  if (!speedWinner && !depthWinner) {
    return {
      subtask_id: subtask.id,
      subtask_name: subtask.name,
      solution: 'No solution emerged from the arena debate.',
      source_solutions: [],
      challenges_addressed: [],
      confidence: 0.1,
      remaining_risks: ['No viable solution was found in the debate'],
    };
  }

  if (!speedWinner || !depthWinner || speedWinner.id === depthWinner.id) {
    const winner = combined ?? speedWinner ?? depthWinner!;
    return buildSimpleSolution(subtask, winner);
  }

  // Two different winners — synthesize via LLM
  try {
    const solutionA = speedWinner;
    const solutionB = depthWinner;

    const endorsementsA = solutionA.endorsements.length > 0
      ? `${solutionA.endorsements.length} endorsements`
      : 'No endorsements';
    const endorsementsB = solutionB.endorsements.length > 0
      ? `${solutionB.endorsements.length} endorsements`
      : 'No endorsements';

    const unresolvedA = solutionA.challenges
      .filter(c => !c.addressed)
      .map(c => `[${c.severity}] ${c.critique.slice(0, 100)}`)
      .join('\n') || 'None';

    const unresolvedB = solutionB.challenges
      .filter(c => !c.addressed)
      .map(c => `[${c.severity}] ${c.critique.slice(0, 100)}`)
      .join('\n') || 'None';

    const allActions = [...arenaResult.speedResult.rounds, ...arenaResult.depthResult.rounds]
      .flatMap(r => r.actions)
      .filter(a => a.action === 'challenge' || a.action === 'defend')
      .slice(0, 5)
      .map(a => `${a.action}: ${a.content.slice(0, 100)}`)
      .join('\n');

    const securityConcerns = [...arenaResult.speedResult.rounds, ...arenaResult.depthResult.rounds]
      .flatMap(r => r.actions)
      .filter(a => a.action === 'challenge' && a.severity === 'blocking')
      .map(a => a.content.slice(0, 150))
      .join('\n') || 'None';

    const result = await llmClient.completeJSON<SynthesisRaw>(
      PROMPTS.SYNTHESIS_SYSTEM,
      PROMPTS.SYNTHESIS_USER({
        subtaskDescription: subtask.description,
        solutionA: {
          content: solutionA.content,
          score: solutionA.score,
          endorsements: endorsementsA,
          unresolvedChallenges: unresolvedA,
        },
        solutionB: {
          content: solutionB.content,
          score: solutionB.score,
          endorsements: endorsementsB,
          unresolvedChallenges: unresolvedB,
        },
        keyDebates: allActions,
        securityConcerns,
        agentCount: arenaResult.speedResult.total_actions + arenaResult.depthResult.total_actions,
        roundCount: arenaResult.speedResult.rounds.length + arenaResult.depthResult.rounds.length,
      }),
      1,
      { taskId, purpose: `synthesis-${subtask.id}` }
    );

    return {
      subtask_id: subtask.id,
      subtask_name: subtask.name,
      solution: result.final_solution ?? '',
      source_solutions: [solutionA.id, solutionB.id],
      challenges_addressed: result.challenges_addressed ?? [],
      confidence: Math.min(100, Math.max(0, result.confidence_score ?? 50)) / 100,
      remaining_risks: result.remaining_risks ?? [],
    };
  } catch (err) {
    logger.warn('LLM synthesis failed, using combined winner', {
      subtaskId: subtask.id,
      error: err instanceof Error ? err.message : String(err),
    });
    const fallback = combined ?? speedWinner;
    return buildSimpleSolution(subtask, fallback!);
  }
}

function buildSimpleSolution(subtask: SubTask, winner: Solution): SubtaskSolution {
  const addressed = winner.challenges
    .filter(c => c.addressed)
    .map(c => c.critique.slice(0, 80));

  const remaining = winner.challenges
    .filter(c => !c.addressed)
    .map(c => `${c.severity}: ${c.critique.slice(0, 80)}`);

  const confidence = Math.min(1, 0.3 + winner.score * 0.05 + (winner.endorsements.length * 0.03));

  return {
    subtask_id: subtask.id,
    subtask_name: subtask.name,
    solution: winner.content,
    source_solutions: [winner.id],
    challenges_addressed: addressed,
    confidence,
    remaining_risks: remaining,
  };
}
