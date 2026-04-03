import { Router, Request, Response, NextFunction } from 'express';
import { decomposeTask } from '../core/task-graph.js';
import { buildPersonaSwarm } from '../core/persona-engine.js';
import { ArenaEngine } from '../core/arena-engine.js';
import { synthesize } from '../core/synthesis.js';
import { Executor } from '../core/executor.js';
import { GodsEye } from '../core/gods-eye.js';
import { registerGodsEye, broadcast } from './websocket.js';
import { costTracker } from '../utils/cost-tracker.js';
import { metrics } from '../utils/metrics.js';
import { logger } from '../utils/logger.js';
import { config } from '../config.js';

export const router = Router();

// Active runs in memory (production: use Redis)
const activeRuns = new Map<string, GodsEye>();

// ── POST /api/task  — start a new swarm execution ────────────
router.post('/task', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { task, swarm_size, dry_run } = req.body as {
      task: string;
      swarm_size?: number;
      dry_run?: boolean;
    };

    if (!task || typeof task !== 'string') {
      res.status(400).json({ error: 'task is required' });
      return;
    }

    // Stage 1: Decompose
    const taskGraph = await decomposeTask(task);
    const { taskId } = taskGraph;

    // Initialize tracking
    metrics.initTask(taskId);
    const godsEye = new GodsEye(taskId);
    activeRuns.set(taskId, godsEye);
    registerGodsEye(taskId, godsEye);

    res.status(202).json({
      taskId,
      status: 'started',
      subtasks: taskGraph.nodes.length,
      execution_groups: taskGraph.execution_order.length,
      critical_path_length: taskGraph.critical_path.length,
      ws_url: `ws://localhost:${config.server.wsPort}?taskId=${taskId}`,
    });

    // Run pipeline asynchronously
    runPipeline(taskGraph, godsEye, {
      swarm_size: swarm_size ?? config.swarm.defaultSize,
      dry_run: dry_run ?? true,
    }).catch(err => {
      logger.error('Pipeline error', { taskId, error: err.message });
      broadcast(taskId, 'error:occurred', taskId, { message: err.message });
    });
  } catch (err) {
    next(err);
  }
});

// ── GET /api/task/:id  — task status ─────────────────────────
router.get('/task/:id', (req: Request, res: Response) => {
  const godsEye = activeRuns.get(req.params.id);
  if (!godsEye) {
    res.status(404).json({ error: 'Task not found' });
    return;
  }

  const state = godsEye.getState();
  res.json({
    taskId: req.params.id,
    ...state,
    cost_breakdown: costTracker.getBreakdown(req.params.id),
    metrics: metrics.getSummary(req.params.id),
  });
});

// ── GET /api/task/:id/graph  — task dependency graph ─────────
router.get('/task/:id/graph', (req: Request, res: Response) => {
  const godsEye = activeRuns.get(req.params.id);
  const state = godsEye?.getRunState();

  if (!state?.taskGraph) {
    res.status(404).json({ error: 'Task graph not available yet' });
    return;
  }

  const { taskGraph } = state;
  res.json({
    taskId: req.params.id,
    nodes: taskGraph.nodes,
    edges: taskGraph.edges,
    execution_order: taskGraph.execution_order,
    critical_path: taskGraph.critical_path,
  });
});

// ── GET /api/task/:id/swarm  — agent swarm info ──────────────
router.get('/task/:id/swarm', (req: Request, res: Response) => {
  const godsEye = activeRuns.get(req.params.id);
  const state = godsEye?.getRunState();

  if (!state) {
    res.status(404).json({ error: 'Task not found' });
    return;
  }

  const roleBreakdown = state.agents.reduce((acc, a) => {
    acc[a.role] = (acc[a.role] ?? 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  res.json({
    taskId: req.params.id,
    total: state.agents.length,
    role_breakdown: roleBreakdown,
    agents: state.agents.map(a => ({
      id: a.id,
      name: a.name,
      role: a.role,
      model_tier: a.model_tier,
      expertise: a.expertise,
      assigned_subtasks: a.assigned_subtasks,
    })),
  });
});

// ── GET /api/task/:id/arena  — arena debate state ────────────
router.get('/task/:id/arena', (req: Request, res: Response) => {
  const godsEye = activeRuns.get(req.params.id);
  const state = godsEye?.getRunState();

  if (!state) {
    res.status(404).json({ error: 'Task not found' });
    return;
  }

  res.json({
    taskId: req.params.id,
    arena_results: state.arenaResults.map(r => ({
      subtask_id: r.subtaskId,
      speed_rounds: r.speedResult.rounds.length,
      depth_rounds: r.depthResult.rounds.length,
      solutions_proposed: r.speedResult.all_solutions.length + r.depthResult.all_solutions.length,
      combined_winner: r.combinedWinner
        ? {
            id: r.combinedWinner.id,
            score: r.combinedWinner.score,
            content_preview: r.combinedWinner.content.slice(0, 200),
            endorsements: r.combinedWinner.endorsements.length,
            challenges: r.combinedWinner.challenges.length,
          }
        : null,
      pollination_count: r.pollinationCount,
    })),
  });
});

// ── GET /api/task/:id/cost  — cost breakdown ─────────────────
router.get('/task/:id/cost', (req: Request, res: Response) => {
  const breakdown = costTracker.getBreakdown(req.params.id);
  res.json(breakdown);
});

// ── GET /api/task/:id/result  — final result ─────────────────
router.get('/task/:id/result', (req: Request, res: Response) => {
  const godsEye = activeRuns.get(req.params.id);
  const state = godsEye?.getRunState();

  if (!state?.finalSolution) {
    res.status(404).json({ error: 'Result not available yet' });
    return;
  }

  res.json({
    taskId: req.params.id,
    final_solution: state.finalSolution,
    execution_result: state.executionResult,
    cost: costTracker.getBreakdown(req.params.id),
    metrics: metrics.getSummary(req.params.id),
  });
});

// ── POST /api/task/:id/gods-eye/query  — query an agent ──────
router.post('/task/:id/gods-eye/query', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { agent_id, question } = req.body as { agent_id: string; question: string };
    const godsEye = activeRuns.get(req.params.id);

    if (!godsEye) { res.status(404).json({ error: 'Task not found' }); return; }
    if (!agent_id || !question) { res.status(400).json({ error: 'agent_id and question required' }); return; }

    const response = await godsEye.queryAgent(agent_id, question);
    res.json({ agent_id, question, response });
  } catch (err) { next(err); }
});

// ── POST /api/task/:id/gods-eye/inject  — inject requirement ─
router.post('/task/:id/gods-eye/inject', (req: Request, res: Response) => {
  const { requirement } = req.body as { requirement: string };
  const godsEye = activeRuns.get(req.params.id);

  if (!godsEye) { res.status(404).json({ error: 'Task not found' }); return; }
  if (!requirement) { res.status(400).json({ error: 'requirement is required' }); return; }

  godsEye.injectRequirement(requirement);
  res.json({ status: 'injected', requirement });
});

// ── POST /api/task/:id/gods-eye/pause  ───────────────────────
router.post('/task/:id/gods-eye/pause', (req: Request, res: Response) => {
  const godsEye = activeRuns.get(req.params.id);
  if (!godsEye) { res.status(404).json({ error: 'Task not found' }); return; }
  godsEye.pause();
  res.json({ status: 'paused' });
});

// ── POST /api/task/:id/gods-eye/resume  ──────────────────────
router.post('/task/:id/gods-eye/resume', (req: Request, res: Response) => {
  const godsEye = activeRuns.get(req.params.id);
  if (!godsEye) { res.status(404).json({ error: 'Task not found' }); return; }
  godsEye.resume();
  res.json({ status: 'resumed' });
});

// ── POST /api/task/:id/gods-eye/fork  — fork from a round ────
router.post('/task/:id/gods-eye/fork', (req: Request, res: Response) => {
  // Fork creates a new GodsEye state from the current one
  const godsEye = activeRuns.get(req.params.id);
  if (!godsEye) { res.status(404).json({ error: 'Task not found' }); return; }

  const state = godsEye.getRunState();
  const newTaskId = `fork-${Date.now()}`;
  const forkedGodsEye = new GodsEye(newTaskId);
  activeRuns.set(newTaskId, forkedGodsEye);
  registerGodsEye(newTaskId, forkedGodsEye);

  res.json({ status: 'forked', original_task_id: req.params.id, new_task_id: newTaskId });
});

// ── Async pipeline runner ─────────────────────────────────────
async function runPipeline(
  taskGraph: ReturnType<typeof decomposeTask> extends Promise<infer T> ? T : never,
  godsEye: GodsEye,
  opts: { swarm_size: number; dry_run: boolean }
): Promise<void> {
  const { taskId } = taskGraph;

  try {
    godsEye.setTaskGraph(taskGraph);
    godsEye.setPhase('swarming');

    // Stage 2: Generate swarm
    const agents = await buildPersonaSwarm(taskGraph, { total_agents: opts.swarm_size });
    godsEye.setAgents(agents);
    if (godsEye.isAborted()) return;
    await godsEye.waitIfPaused();

    godsEye.setPhase('arena');

    // Stage 3: Run dual-arena debates
    const arenaEngine = new ArenaEngine(taskGraph, agents);

    // Forward arena events to WebSocket
    arenaEngine.on('round:end', (d) => broadcast(taskId, 'round:end', taskId, d));
    arenaEngine.on('solution:eliminated', (d) => broadcast(taskId, 'solution:eliminated', taskId, d));
    arenaEngine.on('cross:pollinate', (d) => broadcast(taskId, 'cross:pollinate', taskId, d));

    const arenaResults = await arenaEngine.runAll();
    for (const result of arenaResults) {
      godsEye.addArenaResult(result);
    }

    if (godsEye.isAborted()) return;
    await godsEye.waitIfPaused();
    godsEye.setPhase('synthesizing');

    broadcast(taskId, 'synthesis:start', taskId, { subtasks: arenaResults.length });

    // Stage 4: Synthesize
    const finalSolution = await synthesize(taskGraph, arenaResults);
    godsEye.setFinalSolution(finalSolution);

    if (godsEye.isAborted()) return;
    await godsEye.waitIfPaused();
    godsEye.setPhase('executing');

    // Stage 5: Execute
    const executor = new Executor(taskId, opts.dry_run);
    executor.on('execution:step', (d) => broadcast(taskId, 'execution:step', taskId, d));
    executor.on('error:occurred', (d) => broadcast(taskId, 'error:occurred', taskId, d));

    const executionResult = await executor.execute(finalSolution);
    godsEye.setExecutionResult(executionResult);

    godsEye.setPhase('complete');
    metrics.complete(taskId);

    logger.info('Pipeline complete', {
      taskId,
      success: executionResult.success,
      cost: costTracker.getTaskTotal(taskId).toFixed(4),
    });
  } catch (err) {
    logger.error('Pipeline failed', {
      taskId,
      error: err instanceof Error ? err.message : String(err),
    });
    broadcast(taskId, 'error:occurred', taskId, {
      message: err instanceof Error ? err.message : String(err),
      phase: godsEye.getState().current_phase,
    });
    throw err;
  }
}
