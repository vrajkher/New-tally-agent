import { describe, it, expect, vi, beforeEach } from 'vitest';
import { resolveDependencies } from '../src/graph/dependency-resolver.js';
import type { SubTask } from '../src/core/task-graph.js';

// Helper to build a SubTask
function st(id: string, deps: string[] = [], complexity = 3): SubTask {
  return {
    id,
    name: `Task ${id}`,
    description: `Description for ${id}`,
    expertise_required: ['backend'],
    estimated_complexity: complexity,
    dependencies: deps,
    can_parallelize: deps.length === 0,
    status: 'pending',
  };
}

describe('dependency-resolver', () => {
  it('resolves a linear chain', () => {
    const tasks = [st('a'), st('b', ['a']), st('c', ['b'])];
    const { executionOrder, criticalPath } = resolveDependencies(tasks);

    expect(executionOrder).toHaveLength(3);
    expect(executionOrder[0]).toEqual(['a']);
    expect(executionOrder[1]).toEqual(['b']);
    expect(executionOrder[2]).toEqual(['c']);
    expect(criticalPath).toContain('a');
    expect(criticalPath).toContain('c');
  });

  it('parallelizes independent tasks', () => {
    const tasks = [st('a'), st('b'), st('c'), st('d', ['a', 'b', 'c'])];
    const { executionOrder } = resolveDependencies(tasks);

    // First group should have a, b, c (independent)
    expect(executionOrder[0]).toHaveLength(3);
    expect(executionOrder[0]).toContain('a');
    expect(executionOrder[0]).toContain('b');
    expect(executionOrder[0]).toContain('c');
    // Second group has the dependent task
    expect(executionOrder[1]).toEqual(['d']);
  });

  it('handles single task with no dependencies', () => {
    const tasks = [st('only')];
    const { executionOrder, criticalPath } = resolveDependencies(tasks);
    expect(executionOrder).toEqual([['only']]);
    expect(criticalPath).toContain('only');
  });

  it('handles diamond dependency pattern', () => {
    // a → b → d
    // a → c → d
    const tasks = [st('a'), st('b', ['a']), st('c', ['a']), st('d', ['b', 'c'])];
    const { executionOrder } = resolveDependencies(tasks);

    expect(executionOrder[0]).toEqual(['a']);
    // b and c in parallel
    expect(executionOrder[1]).toHaveLength(2);
    expect(executionOrder[1]).toContain('b');
    expect(executionOrder[1]).toContain('c');
    expect(executionOrder[2]).toEqual(['d']);
  });

  it('detects circular dependencies', () => {
    const tasks = [st('a', ['b']), st('b', ['a'])];
    expect(() => resolveDependencies(tasks)).toThrow(/circular/i);
  });

  it('critical path follows highest complexity', () => {
    // Simple chain: a(1) → b(10) → c(1)
    const tasks = [st('a', [], 1), st('b', ['a'], 10), st('c', ['b'], 1)];
    const { criticalPath } = resolveDependencies(tasks);
    // b is the heaviest node, should be on critical path
    expect(criticalPath).toContain('b');
  });

  it('resolves a realistic blog app decomposition', () => {
    const tasks = [
      st('db-schema', [], 4),
      st('auth', ['db-schema'], 6),
      st('post-api', ['auth'], 5),
      st('comment-api', ['auth'], 4),
      st('frontend', ['post-api', 'comment-api'], 7),
      st('deployment', ['frontend'], 3),
    ];

    const { executionOrder, criticalPath } = resolveDependencies(tasks);

    expect(executionOrder[0]).toEqual(['db-schema']);
    expect(executionOrder[1]).toEqual(['auth']);
    // post-api and comment-api are parallel
    expect(executionOrder[2]).toHaveLength(2);
    expect(executionOrder[3]).toEqual(['frontend']);
    expect(executionOrder[4]).toEqual(['deployment']);

    // Critical path includes the chain with highest cumulative complexity
    expect(criticalPath.length).toBeGreaterThan(0);
  });
});
