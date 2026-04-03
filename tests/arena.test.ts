import { describe, it, expect, vi, beforeEach } from 'vitest';
import { parseAgentResponse, applyAction } from '../src/agents/agent-actions.js';
import type { Solution } from '../src/arenas/speed-arena.js';
import type { AgentPersona } from '../src/agents/base-agent.js';

// Mock dependencies
vi.mock('../src/utils/logger.js', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../src/agents/agent-memory.js', () => ({
  agentMemory: { record: vi.fn(), getRecent: vi.fn().mockReturnValue([]) },
}));
vi.mock('../src/utils/metrics.js', () => ({
  metrics: { increment: vi.fn(), update: vi.fn() },
}));

function makeSolution(id: string, score = 0): Solution {
  return {
    id,
    author_agent_id: 'author-1',
    author_role: 'speedcoder',
    content: `Solution content for ${id}`,
    round_created: 1,
    endorsements: [],
    challenges: [],
    score,
    status: 'active',
  };
}

function makeAgent(role = 'pragmatist', id = 'agent-1'): AgentPersona {
  return {
    id,
    name: `Agent-${id}`,
    role: role as AgentPersona['role'],
    personality: { approach: 'balanced', speed_vs_quality: 0.5, risk_tolerance: 0.5, collaboration: 0.5 },
    expertise: ['backend'],
    bias: 'balanced',
    system_prompt: 'You are a test agent.',
    model_tier: 3,
    assigned_subtasks: ['st-001'],
  };
}

describe('parseAgentResponse', () => {
  it('parses valid JSON response', () => {
    const raw = JSON.stringify({
      action: 'propose_solution',
      content: 'Use a microservices architecture',
      reasoning: 'Better scalability',
    });
    const result = parseAgentResponse(raw);
    expect(result.action).toBe('propose_solution');
    expect(result.content).toBe('Use a microservices architecture');
    expect(result.reasoning).toBe('Better scalability');
  });

  it('handles JSON wrapped in markdown code fences', () => {
    const raw = '```json\n{"action":"endorse","target_solution_id":"sol-123","content":"Great solution","reasoning":"I agree"}\n```';
    const result = parseAgentResponse(raw);
    expect(result.action).toBe('endorse');
    expect(result.target_solution_id).toBe('sol-123');
  });

  it('falls back to abstain on invalid JSON', () => {
    const result = parseAgentResponse('This is not JSON at all, just plain text');
    expect(result.action).toBe('abstain');
  });

  it('extracts action via regex fallback', () => {
    const raw = 'I think we should "action": "challenge" this solution because...';
    const result = parseAgentResponse(raw);
    expect(result.action).toBe('challenge');
  });

  it('parses challenge with severity', () => {
    const raw = JSON.stringify({
      action: 'challenge',
      target_solution_id: 'sol-abc',
      content: 'This has a SQL injection vulnerability',
      reasoning: 'No input sanitization',
      severity: 'blocking',
    });
    const result = parseAgentResponse(raw);
    expect(result.action).toBe('challenge');
    expect(result.severity).toBe('blocking');
  });
});

describe('applyAction', () => {
  let solutions: Map<string, Solution>;

  beforeEach(() => {
    solutions = new Map([
      ['sol-1', makeSolution('sol-1', 5)],
      ['sol-2', makeSolution('sol-2', 3)],
    ]);
  });

  it('propose_solution creates a new solution', () => {
    const agent = makeAgent();
    const parsed = { action: 'propose_solution' as const, content: 'My new solution', reasoning: 'best approach' };
    const action = applyAction(parsed, agent, solutions, 1);

    expect(action.success).toBe(true);
    expect(solutions.size).toBe(3);
    // New solution was added
    const newSolutions = [...solutions.values()].filter(s => s.content === 'My new solution');
    expect(newSolutions).toHaveLength(1);
  });

  it('endorse increases score by 1', () => {
    const agent = makeAgent();
    const parsed = {
      action: 'endorse' as const,
      target_solution_id: 'sol-1',
      content: 'Great solution!',
      reasoning: 'I agree',
    };
    const before = solutions.get('sol-1')!.score;
    applyAction(parsed, agent, solutions, 1);
    expect(solutions.get('sol-1')!.score).toBe(before + 1);
    expect(solutions.get('sol-1')!.endorsements).toContain('agent-1');
  });

  it('contrarian endorse increases score by 5', () => {
    const contrarian = makeAgent('contrarian', 'c-1');
    const parsed = {
      action: 'endorse' as const,
      target_solution_id: 'sol-1',
      content: 'Even I like this',
      reasoning: 'rare approval',
    };
    const before = solutions.get('sol-1')!.score;
    applyAction(parsed, contrarian, solutions, 1);
    expect(solutions.get('sol-1')!.score).toBe(before + 5);
  });

  it('challenge adds challenge and reduces score', () => {
    const agent = makeAgent('security_auditor');
    const parsed = {
      action: 'challenge' as const,
      target_solution_id: 'sol-1',
      content: 'SQL injection risk',
      reasoning: 'no sanitization',
      severity: 'blocking' as const,
    };
    const before = solutions.get('sol-1')!.score;
    applyAction(parsed, agent, solutions, 1);
    const sol = solutions.get('sol-1')!;
    expect(sol.challenges).toHaveLength(1);
    expect(sol.challenges[0].severity).toBe('blocking');
    expect(sol.score).toBe(before - 5); // blocking = -5 penalty
  });

  it('fork creates a new solution with forked_from set', () => {
    const agent = makeAgent();
    const parsed = {
      action: 'fork_solution' as const,
      target_solution_id: 'sol-1',
      content: 'Improved version with better error handling',
      reasoning: 'sol-1 was close but needs improvement',
    };
    applyAction(parsed, agent, solutions, 2);
    const forked = [...solutions.values()].find(s => s.forked_from === 'sol-1');
    expect(forked).toBeDefined();
    expect(forked!.author_agent_id).toBe('agent-1');
    // Original gets +2 for being forked
    expect(solutions.get('sol-1')!.score).toBeGreaterThan(5);
  });

  it('abstain always succeeds', () => {
    const agent = makeAgent();
    const parsed = { action: 'abstain' as const, content: '', reasoning: 'nothing to add' };
    const action = applyAction(parsed, agent, solutions, 1);
    expect(action.success).toBe(true);
    // No solutions changed
    expect(solutions.get('sol-1')!.score).toBe(5);
  });

  it('does not double-endorse same solution', () => {
    const agent = makeAgent('pragmatist', 'agent-1');
    solutions.get('sol-1')!.endorsements.push('agent-1');
    const parsed = {
      action: 'endorse' as const,
      target_solution_id: 'sol-1',
      content: 'still like it',
      reasoning: 'same opinion',
    };
    const before = solutions.get('sol-1')!.score;
    applyAction(parsed, agent, solutions, 1);
    // Should not add score again
    expect(solutions.get('sol-1')!.score).toBe(before);
  });

  it('merge_solutions creates combined solution', () => {
    const agent = makeAgent();
    const parsed = {
      action: 'merge_solutions' as const,
      target_solution_id: 'sol-1',
      target_solution_id_2: 'sol-2',
      content: 'Best of both worlds',
      reasoning: 'merged approach',
    };
    applyAction(parsed, agent, solutions, 3);
    expect(solutions.size).toBe(3);
    const merged = [...solutions.values()].find(s => s.content === 'Best of both worlds');
    expect(merged).toBeDefined();
    expect(merged!.score).toBe(3); // merge bonus
    expect(merged!.forked_from).toContain('sol-1');
    expect(merged!.forked_from).toContain('sol-2');
  });
});

describe('score system integration', () => {
  it('survival of the fittest: most endorsed wins', () => {
    const solutions: Map<string, Solution> = new Map();
    const winner = makeSolution('winner', 0);
    const loser = makeSolution('loser', 0);
    solutions.set('winner', winner);
    solutions.set('loser', loser);

    // 5 agents endorse winner, 1 endorses loser
    for (let i = 0; i < 5; i++) {
      const agent = makeAgent('pragmatist', `agent-${i}`);
      applyAction(
        { action: 'endorse', target_solution_id: 'winner', content: 'good', reasoning: 'good' },
        agent, solutions, 1
      );
    }
    applyAction(
      { action: 'endorse', target_solution_id: 'loser', content: 'ok', reasoning: 'ok' },
      makeAgent('pragmatist', 'agent-x'), solutions, 1
    );

    const sorted = [...solutions.values()].sort((a, b) => b.score - a.score);
    expect(sorted[0].id).toBe('winner');
    expect(sorted[0].score).toBeGreaterThan(sorted[1].score);
  });
});
