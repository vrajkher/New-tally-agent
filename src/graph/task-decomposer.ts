import { nanoid } from 'nanoid';
import { llmClient } from '../llm/llm-client.js';
import { PROMPTS } from '../llm/prompt-templates.js';
import { neo4jClient } from './neo4j-client.js';
import { SubTask, TaskGraph } from '../core/task-graph.js';
import { resolveDependencies } from './dependency-resolver.js';
import { logger } from '../utils/logger.js';

export async function decomposeAndStore(
  task: string,
  taskId: string
): Promise<TaskGraph> {
  logger.info('Decomposing task via LLM', { taskId, task: task.slice(0, 100) });

  // Call LLM to decompose
  const subtasksRaw = await llmClient.completeJSON<SubTask[]>(
    PROMPTS.TASK_DECOMPOSITION_SYSTEM,
    PROMPTS.TASK_DECOMPOSITION_USER(task),
    1,
    { taskId, purpose: 'task-decomposition' }
  );

  // Normalize and validate
  const subtasks: SubTask[] = subtasksRaw.map((s, idx) => ({
    id: s.id || `st-${String(idx + 1).padStart(3, '0')}`,
    name: s.name || `Subtask ${idx + 1}`,
    description: s.description || '',
    expertise_required: Array.isArray(s.expertise_required) ? s.expertise_required : [],
    estimated_complexity: Math.min(10, Math.max(1, s.estimated_complexity || 5)),
    dependencies: Array.isArray(s.dependencies) ? s.dependencies : [],
    can_parallelize: Boolean(s.can_parallelize),
    status: 'pending' as const,
  }));

  logger.info(`Task decomposed into ${subtasks.length} subtasks`, { taskId });

  // Resolve dependencies
  const { executionOrder, criticalPath } = resolveDependencies(subtasks);

  const edges = subtasks.flatMap(s =>
    s.dependencies.map(dep => ({ from: dep, to: s.id }))
  );

  // Store in Neo4j
  await storeTaskGraph(taskId, task, subtasks, edges);

  const graph: TaskGraph = {
    taskId,
    originalTask: task,
    nodes: subtasks,
    edges,
    execution_order: executionOrder,
    critical_path: criticalPath,
    created_at: new Date(),
  };

  return graph;
}

async function storeTaskGraph(
  taskId: string,
  task: string,
  subtasks: SubTask[],
  edges: { from: string; to: string }[]
): Promise<void> {
  try {
    // Create Task node
    await neo4jClient.run(
      `MERGE (t:Task {id: $id}) SET t.description = $description, t.created_at = datetime()`,
      { id: taskId, description: task }
    );

    // Create SubTask nodes
    for (const st of subtasks) {
      await neo4jClient.run(
        `MERGE (s:SubTask {id: $id})
         SET s.name = $name,
             s.description = $description,
             s.expertise_required = $expertise,
             s.estimated_complexity = $complexity,
             s.can_parallelize = $parallelizable,
             s.status = $status,
             s.task_id = $taskId`,
        {
          id: `${taskId}:${st.id}`,
          name: st.name,
          description: st.description,
          expertise: st.expertise_required,
          complexity: st.estimated_complexity,
          parallelizable: st.can_parallelize,
          status: st.status,
          taskId,
        }
      );

      // Link to parent task
      await neo4jClient.run(
        `MATCH (t:Task {id: $taskId}), (s:SubTask {id: $subtaskId})
         MERGE (t)-[:HAS_SUBTASK]->(s)`,
        { taskId, subtaskId: `${taskId}:${st.id}` }
      );
    }

    // Create dependency edges
    for (const edge of edges) {
      await neo4jClient.run(
        `MATCH (a:SubTask {id: $from}), (b:SubTask {id: $to})
         MERGE (a)-[:DEPENDS_ON]->(b)`,
        { from: `${taskId}:${edge.from}`, to: `${taskId}:${edge.to}` }
      );
    }

    logger.debug('Task graph stored in Neo4j', { taskId, subtasks: subtasks.length });
  } catch (err) {
    logger.warn('Failed to store task graph in Neo4j (continuing without persistence)', {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
