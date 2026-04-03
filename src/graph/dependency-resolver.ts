import { SubTask } from '../core/task-graph.js';

interface DependencyGraph {
  executionOrder: string[][];  // groups of subtask IDs that can run in parallel
  criticalPath: string[];      // longest dependency chain
}

/**
 * Kahn's algorithm for topological sort.
 * Returns groups of nodes that can execute in parallel.
 */
export function resolveDependencies(subtasks: SubTask[]): DependencyGraph {
  const nodeMap = new Map<string, SubTask>(subtasks.map(s => [s.id, s]));

  // Build in-degree map and adjacency list
  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>(); // id -> list of IDs that depend on it

  for (const task of subtasks) {
    if (!inDegree.has(task.id)) inDegree.set(task.id, 0);
    if (!dependents.has(task.id)) dependents.set(task.id, []);
  }

  for (const task of subtasks) {
    for (const depId of task.dependencies) {
      inDegree.set(task.id, (inDegree.get(task.id) ?? 0) + 1);
      const list = dependents.get(depId) ?? [];
      list.push(task.id);
      dependents.set(depId, list);
    }
  }

  // Kahn's BFS
  const executionOrder: string[][] = [];
  let queue = subtasks.filter(t => (inDegree.get(t.id) ?? 0) === 0).map(t => t.id);

  while (queue.length > 0) {
    executionOrder.push([...queue]);

    const nextQueue: string[] = [];
    for (const id of queue) {
      for (const dependentId of (dependents.get(id) ?? [])) {
        const newDegree = (inDegree.get(dependentId) ?? 0) - 1;
        inDegree.set(dependentId, newDegree);
        if (newDegree === 0) {
          nextQueue.push(dependentId);
        }
      }
    }
    queue = nextQueue;
  }

  // Check for cycles
  const resolved = executionOrder.flat();
  if (resolved.length !== subtasks.length) {
    const unresolved = subtasks.filter(t => !resolved.includes(t.id)).map(t => t.id);
    throw new Error(`Circular dependencies detected in subtasks: ${unresolved.join(', ')}`);
  }

  const criticalPath = findCriticalPath(subtasks, nodeMap, dependents);

  return { executionOrder, criticalPath };
}

function findCriticalPath(
  subtasks: SubTask[],
  nodeMap: Map<string, SubTask>,
  dependents: Map<string, string[]>
): string[] {
  // Dynamic programming: longest path by complexity weight
  const dist = new Map<string, number>();
  const prev = new Map<string, string | null>();

  for (const task of subtasks) {
    dist.set(task.id, task.estimated_complexity);
    prev.set(task.id, null);
  }

  // Process in topological order
  const visited = new Set<string>();
  const stack: string[] = [];

  const dfs = (id: string) => {
    visited.add(id);
    const task = nodeMap.get(id);
    if (!task) return;
    for (const depId of (dependents.get(id) ?? [])) {
      if (!visited.has(depId)) dfs(depId);
    }
    stack.push(id);
  };

  for (const task of subtasks) {
    if (!visited.has(task.id)) dfs(task.id);
  }

  // Relax edges
  while (stack.length > 0) {
    const id = stack.pop()!;
    const currentDist = dist.get(id) ?? 0;
    for (const neighborId of (dependents.get(id) ?? [])) {
      const neighbor = nodeMap.get(neighborId);
      if (!neighbor) continue;
      const newDist = currentDist + neighbor.estimated_complexity;
      if (newDist > (dist.get(neighborId) ?? 0)) {
        dist.set(neighborId, newDist);
        prev.set(neighborId, id);
      }
    }
  }

  // Find endpoint of critical path (max dist)
  let maxId = subtasks[0]?.id ?? '';
  let maxDist = 0;
  for (const [id, d] of dist) {
    if (d > maxDist) {
      maxDist = d;
      maxId = id;
    }
  }

  // Trace back
  const path: string[] = [];
  let current: string | null | undefined = maxId;
  while (current) {
    path.unshift(current);
    current = prev.get(current);
  }

  return path;
}

export type { DependencyGraph };
