import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ROLE_WEIGHTS, ROLE_BIAS, AgentRole } from '../src/agents/base-agent.js';

// Mock the LLM client before importing agent-factory
vi.mock('../src/llm/llm-client.js', () => ({
  llmClient: {
    completeSimple: vi.fn().mockResolvedValue('You are a test agent with specific expertise.'),
    completeJSON: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock('../src/llm/batch-inference.js', () => ({
  batchInfer: vi.fn().mockImplementation(async (items: Array<{ id: string }>) =>
    items.map(item => ({
      id: item.id,
      success: true,
      raw: `You are a specialized agent persona with unique expertise.`,
      result: `You are a specialized agent persona with unique expertise.`,
    }))
  ),
}));

vi.mock('../src/config.js', () => ({
  config: {
    llm: {
      tier1: { model: 'test-tier1', baseUrl: 'http://localhost', apiKey: 'test' },
      tier2: { model: 'test-tier2', baseUrl: 'http://localhost', apiKey: 'test' },
      tier3: { model: 'test-tier3', baseUrl: 'http://localhost', apiKey: 'test' },
    },
    swarm: { defaultSize: 50, maxArenaRounds: 5, costLimitPerTask: 10 },
    neo4j: { uri: 'bolt://localhost', user: 'neo4j', password: 'test' },
    redis: { url: 'redis://localhost' },
    server: { port: 3001, wsPort: 3002 },
    execution: { workspace: '/tmp', maxSelfHealingAttempts: 3 },
    logging: { level: 'error', format: 'json' },
  },
}));

describe('ROLE_WEIGHTS', () => {
  it('sums to 100', () => {
    const total = Object.values(ROLE_WEIGHTS).reduce((a, b) => a + b, 0);
    expect(total).toBe(100);
  });

  it('includes all required roles', () => {
    const required: AgentRole[] = [
      'architect', 'speedcoder', 'security_auditor', 'critic',
      'pragmatist', 'specialist', 'optimizer', 'user_advocate', 'contrarian',
    ];
    for (const role of required) {
      expect(ROLE_WEIGHTS).toHaveProperty(role);
      expect(ROLE_WEIGHTS[role]).toBeGreaterThan(0);
    }
  });

  it('contrarians are a minority', () => {
    expect(ROLE_WEIGHTS.contrarian).toBeLessThanOrEqual(10);
  });

  it('pragmatists are the largest group', () => {
    const max = Math.max(...Object.values(ROLE_WEIGHTS));
    expect(ROLE_WEIGHTS.pragmatist).toBe(max);
  });
});

describe('ROLE_BIAS', () => {
  it('every role has a bias description', () => {
    for (const role of Object.keys(ROLE_WEIGHTS) as AgentRole[]) {
      expect(ROLE_BIAS).toHaveProperty(role);
      expect(ROLE_BIAS[role].length).toBeGreaterThan(10);
    }
  });

  it('contrarian bias emphasizes opposition', () => {
    expect(ROLE_BIAS.contrarian.toLowerCase()).toMatch(/opposite|disagree|everyone agrees/i);
  });

  it('security auditor bias emphasizes security', () => {
    expect(ROLE_BIAS.security_auditor.toLowerCase()).toMatch(/hack|security|vulnerab/i);
  });
});

describe('agent-factory calculateRoleCounts', () => {
  it('generates correct number of agents for swarm size 50', async () => {
    const { generateSwarm } = await import('../src/agents/agent-factory.js');

    const mockTaskGraph = {
      taskId: 'test-task',
      originalTask: 'Build a test app',
      nodes: [
        {
          id: 'st-001',
          name: 'Setup',
          description: 'Setup the project',
          expertise_required: ['backend'],
          estimated_complexity: 3,
          dependencies: [],
          can_parallelize: true,
          status: 'pending' as const,
        },
      ],
      edges: [],
      execution_order: [['st-001']],
      critical_path: ['st-001'],
      created_at: new Date(),
    };

    const swarmConfig = {
      total_agents: 50,
      diversity_factor: 0.7,
      contrarian_ratio: 0.1,
      tier1_model: 'test',
      tier2_model: 'test',
      tier3_model: 'test',
    };

    const agents = await generateSwarm(mockTaskGraph, swarmConfig, 'test-task');

    expect(agents).toHaveLength(50);

    // Check diversity: multiple roles represented
    const roles = new Set(agents.map(a => a.role));
    expect(roles.size).toBeGreaterThan(3);

    // Contrarian ratio respected
    const contrarians = agents.filter(a => a.role === 'contrarian');
    expect(contrarians.length).toBeGreaterThanOrEqual(1);
    expect(contrarians.length).toBeLessThanOrEqual(Math.ceil(50 * 0.15)); // some tolerance

    // All agents have required fields
    for (const agent of agents) {
      expect(agent.id).toBeTruthy();
      expect(agent.name).toBeTruthy();
      expect(agent.system_prompt).toBeTruthy();
      expect([1, 2, 3]).toContain(agent.model_tier);
      expect(agent.expertise.length).toBeGreaterThan(0);
    }
  });
});
