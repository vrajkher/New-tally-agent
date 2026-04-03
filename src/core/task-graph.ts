import { nanoid } from 'nanoid';
import { decomposeAndStore } from '../graph/task-decomposer.js';
import { logger } from '../utils/logger.js';

export interface SubTask {
  id: string;
  name: string;
  description: string;
  expertise_required: string[];
  estimated_complexity: number;
  dependencies: string[];
  can_parallelize: boolean;
  status: 'pending' | 'in_debate' | 'resolved' | 'executing' | 'done';
}

export interface TaskGraph {
  taskId: string;
  originalTask: string;
  nodes: SubTask[];
  edges: { from: string; to: string }[];
  execution_order: string[][];
  critical_path: string[];
  created_at: Date;
}

export interface Dependency {
  from: string;
  to: string;
  type: 'hard' | 'soft';
}

export async function decomposeTask(taskDescription: string): Promise<TaskGraph> {
  const taskId = `task-${nanoid(10)}`;

  logger.info('Starting task decomposition', { taskId });

  const graph = await decomposeAndStore(taskDescription, taskId);

  logger.info('Task decomposition complete', {
    taskId,
    subtasks: graph.nodes.length,
    criticalPath: graph.critical_path.length,
    parallelGroups: graph.execution_order.length,
  });

  return graph;
}
