import { TaskGraph } from './task-graph.js';
import { AgentPersona } from '../agents/base-agent.js';
import { generateSwarm, SwarmConfig } from '../agents/agent-factory.js';
import { config } from '../config.js';
import { logger } from '../utils/logger.js';
import { metrics } from '../utils/metrics.js';

export type { SwarmConfig };

export async function buildPersonaSwarm(
  taskGraph: TaskGraph,
  swarmConfig?: Partial<SwarmConfig>
): Promise<AgentPersona[]> {
  const finalConfig: SwarmConfig = {
    total_agents: swarmConfig?.total_agents ?? config.swarm.defaultSize,
    diversity_factor: swarmConfig?.diversity_factor ?? 0.7,
    contrarian_ratio: swarmConfig?.contrarian_ratio ?? 0.1,
    tier1_model: config.llm.tier1.model,
    tier2_model: config.llm.tier2.model,
    tier3_model: config.llm.tier3.model,
  };

  logger.info('Building persona swarm', {
    taskId: taskGraph.taskId,
    size: finalConfig.total_agents,
    subtasks: taskGraph.nodes.length,
  });

  const agents = await generateSwarm(taskGraph, finalConfig, taskGraph.taskId);

  metrics.update(taskGraph.taskId, { agentsSpawned: agents.length });

  logger.info('Persona swarm ready', {
    taskId: taskGraph.taskId,
    agents: agents.length,
    roles: [...new Set(agents.map(a => a.role))].join(', '),
  });

  return agents;
}
