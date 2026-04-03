import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const configSchema = z.object({
  // LLM Tiers
  llm: z.object({
    tier1: z.object({
      model: z.string().default('claude-sonnet-4-20250514'),
      baseUrl: z.string().default('https://api.anthropic.com/v1'),
      apiKey: z.string().min(1, 'LLM_TIER1_API_KEY is required'),
    }),
    tier2: z.object({
      model: z.string().default('qwen2.5:32b'),
      baseUrl: z.string().default('http://localhost:11434/v1'),
      apiKey: z.string().default('ollama'),
    }),
    tier3: z.object({
      model: z.string().default('qwen2.5:7b'),
      baseUrl: z.string().default('http://localhost:11434/v1'),
      apiKey: z.string().default('ollama'),
    }),
  }),

  // Neo4j
  neo4j: z.object({
    uri: z.string().default('bolt://localhost:7687'),
    user: z.string().default('neo4j'),
    password: z.string().default('swarmexecutor'),
  }),

  // Redis
  redis: z.object({
    url: z.string().default('redis://localhost:6379'),
  }),

  // Swarm
  swarm: z.object({
    defaultSize: z.coerce.number().int().min(10).max(1000).default(100),
    maxArenaRounds: z.coerce.number().int().min(3).max(50).default(10),
    costLimitPerTask: z.coerce.number().positive().default(10.0),
  }),

  // API Server
  server: z.object({
    port: z.coerce.number().int().default(3001),
    wsPort: z.coerce.number().int().default(3002),
  }),

  // Execution
  execution: z.object({
    workspace: z.string().default('/tmp/swarm-executor-workspace'),
    maxSelfHealingAttempts: z.coerce.number().int().default(3),
  }),

  // Logging
  logging: z.object({
    level: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
    format: z.enum(['json', 'pretty']).default('json'),
  }),
});

type Config = z.infer<typeof configSchema>;

function loadConfig(): Config {
  const raw = {
    llm: {
      tier1: {
        model: process.env.LLM_TIER1_MODEL,
        baseUrl: process.env.LLM_TIER1_BASE_URL,
        apiKey: process.env.LLM_TIER1_API_KEY || 'placeholder',
      },
      tier2: {
        model: process.env.LLM_TIER2_MODEL,
        baseUrl: process.env.LLM_TIER2_BASE_URL,
        apiKey: process.env.LLM_TIER2_API_KEY,
      },
      tier3: {
        model: process.env.LLM_TIER3_MODEL,
        baseUrl: process.env.LLM_TIER3_BASE_URL,
        apiKey: process.env.LLM_TIER3_API_KEY,
      },
    },
    neo4j: {
      uri: process.env.NEO4J_URI,
      user: process.env.NEO4J_USER,
      password: process.env.NEO4J_PASSWORD,
    },
    redis: {
      url: process.env.REDIS_URL,
    },
    swarm: {
      defaultSize: process.env.DEFAULT_SWARM_SIZE,
      maxArenaRounds: process.env.MAX_ARENA_ROUNDS,
      costLimitPerTask: process.env.COST_LIMIT_PER_TASK,
    },
    server: {
      port: process.env.PORT,
      wsPort: process.env.WS_PORT,
    },
    execution: {
      workspace: process.env.EXECUTION_WORKSPACE,
      maxSelfHealingAttempts: process.env.MAX_SELF_HEALING_ATTEMPTS,
    },
    logging: {
      level: process.env.LOG_LEVEL,
      format: process.env.LOG_FORMAT,
    },
  };

  const result = configSchema.safeParse(raw);
  if (!result.success) {
    console.error('Configuration validation failed:', result.error.format());
    process.exit(1);
  }

  return result.data;
}

export const config = loadConfig();
export type { Config };
