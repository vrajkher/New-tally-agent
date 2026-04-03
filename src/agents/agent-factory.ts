import { nanoid } from 'nanoid';
import {
  AgentPersona,
  AgentRole,
  AgentPersonality,
  ROLE_WEIGHTS,
  ROLE_TIER,
  ROLE_BIAS,
} from './base-agent.js';
import { TaskGraph, SubTask } from '../core/task-graph.js';
import { llmClient } from '../llm/llm-client.js';
import { PROMPTS } from '../llm/prompt-templates.js';
import { batchInfer } from '../llm/batch-inference.js';
import { logger } from '../utils/logger.js';

export interface SwarmConfig {
  total_agents: number;
  diversity_factor: number;    // 0-1
  contrarian_ratio: number;    // 0.1-0.3
  tier1_model: string;
  tier2_model: string;
  tier3_model: string;
}

const ROLE_NAMES: Record<AgentRole, string[]> = {
  architect: ['Aria', 'Ivan', 'Sasha', 'Morgan'],
  speedcoder: ['Flash', 'Bolt', 'Dash', 'Rip', 'Zip', 'Blitz'],
  security_auditor: ['Cipher', 'Shield', 'Hawk', 'Sentinel', 'Guard'],
  critic: ['Edge', 'Vera', 'Sharp', 'Keen'],
  pragmatist: ['Robin', 'Dale', 'Sam', 'Jo', 'Alex', 'Riley', 'Casey'],
  specialist: ['Prof', 'Doc', 'Sage', 'Guru', 'Maven'],
  optimizer: ['Turbo', 'Nano', 'Lean', 'Swift'],
  user_advocate: ['Ux', 'Maya', 'Hugo'],
  contrarian: ['Rex', 'Void', 'Anti'],
};

function pickName(role: AgentRole, index: number): string {
  const names = ROLE_NAMES[role];
  const base = names[index % names.length];
  const suffix = Math.floor(index / names.length) > 0 ? `-${Math.floor(index / names.length)}` : '';
  return `${base}${suffix}`;
}

function generatePersonality(role: AgentRole, diversityFactor: number): AgentPersonality {
  const noise = () => (Math.random() - 0.5) * diversityFactor * 0.4;

  const basePersonalities: Record<AgentRole, AgentPersonality> = {
    architect: { approach: 'conservative', speed_vs_quality: 0.1, risk_tolerance: 0.2, collaboration: 0.8 },
    speedcoder: { approach: 'aggressive', speed_vs_quality: 0.9, risk_tolerance: 0.7, collaboration: 0.5 },
    security_auditor: { approach: 'conservative', speed_vs_quality: 0.2, risk_tolerance: 0.1, collaboration: 0.6 },
    critic: { approach: 'aggressive', speed_vs_quality: 0.5, risk_tolerance: 0.4, collaboration: 0.3 },
    pragmatist: { approach: 'balanced', speed_vs_quality: 0.5, risk_tolerance: 0.5, collaboration: 0.7 },
    specialist: { approach: 'balanced', speed_vs_quality: 0.4, risk_tolerance: 0.4, collaboration: 0.6 },
    optimizer: { approach: 'aggressive', speed_vs_quality: 0.6, risk_tolerance: 0.6, collaboration: 0.5 },
    user_advocate: { approach: 'conservative', speed_vs_quality: 0.3, risk_tolerance: 0.3, collaboration: 0.9 },
    contrarian: { approach: 'aggressive', speed_vs_quality: 0.6, risk_tolerance: 0.8, collaboration: 0.2 },
  };

  const base = basePersonalities[role];
  return {
    approach: base.approach,
    speed_vs_quality: Math.max(0, Math.min(1, base.speed_vs_quality + noise())),
    risk_tolerance: Math.max(0, Math.min(1, base.risk_tolerance + noise())),
    collaboration: Math.max(0, Math.min(1, base.collaboration + noise())),
  };
}

function getExpertiseForRole(role: AgentRole, subtasks: SubTask[]): string[] {
  if (role === 'specialist') {
    // Pick random expertise from subtask requirements
    const allExpertise = subtasks.flatMap(s => s.expertise_required);
    const unique = [...new Set(allExpertise)];
    return unique.length > 0
      ? unique.sort(() => 0.5 - Math.random()).slice(0, 3)
      : ['general software development'];
  }

  const roleExpertise: Record<AgentRole, string[]> = {
    architect: ['system design', 'software architecture', 'design patterns'],
    speedcoder: ['rapid prototyping', 'agile development', 'mvp'],
    security_auditor: ['security', 'penetration testing', 'OWASP', 'cryptography'],
    critic: ['code review', 'risk analysis', 'quality assurance'],
    pragmatist: ['project management', 'trade-off analysis', 'delivery'],
    specialist: ['general software development'],
    optimizer: ['performance optimization', 'profiling', 'algorithms', 'caching'],
    user_advocate: ['UX', 'user research', 'accessibility', 'documentation'],
    contrarian: ['adversarial thinking', 'edge cases', 'failure modes'],
  };

  return roleExpertise[role];
}

function describePersonality(p: AgentPersonality): string {
  const speed = p.speed_vs_quality > 0.7 ? 'speed-focused' : p.speed_vs_quality < 0.3 ? 'quality-focused' : 'balanced';
  const risk = p.risk_tolerance > 0.7 ? 'risk-tolerant' : p.risk_tolerance < 0.3 ? 'risk-averse' : 'measured';
  const collab = p.collaboration > 0.7 ? 'highly collaborative' : p.collaboration < 0.3 ? 'independent' : 'moderately collaborative';
  return `${p.approach} approach, ${speed}, ${risk}, ${collab}`;
}

export async function generateSwarm(
  taskGraph: TaskGraph,
  swarmConfig: SwarmConfig,
  taskId: string
): Promise<AgentPersona[]> {
  logger.info('Generating agent swarm', { size: swarmConfig.total_agents, taskId });

  // Calculate how many of each role to create
  const roleCounts = calculateRoleCounts(swarmConfig.total_agents, swarmConfig.contrarian_ratio);

  // Build persona specs (no LLM calls yet)
  const personaSpecs: Array<{
    id: string;
    name: string;
    role: AgentRole;
    personality: AgentPersonality;
    expertise: string[];
    bias: string;
    taskContext: string;
  }> = [];

  let globalIndex = 0;
  for (const [role, count] of Object.entries(roleCounts) as [AgentRole, number][]) {
    for (let i = 0; i < count; i++) {
      const personality = generatePersonality(role, swarmConfig.diversity_factor);
      const expertise = getExpertiseForRole(role, taskGraph.nodes);
      personaSpecs.push({
        id: `agent-${nanoid(8)}`,
        name: `${pickName(role, i)}-${globalIndex}`,
        role,
        personality,
        expertise,
        bias: ROLE_BIAS[role],
        taskContext: taskGraph.originalTask.slice(0, 200),
      });
      globalIndex++;
    }
  }

  // Generate system prompts in batch (tier 2 for important roles, tier 3 for basic)
  const batchItems = personaSpecs.map(spec => ({
    id: spec.id,
    systemPrompt: PROMPTS.PERSONA_GENERATION_SYSTEM,
    userPrompt: PROMPTS.PERSONA_GENERATION_USER({
      role: spec.role,
      expertise: spec.expertise,
      personality: describePersonality(spec.personality),
      bias: spec.bias,
      taskContext: spec.taskContext,
    }),
    tier: ROLE_TIER[spec.role],
    options: { taskId, purpose: `persona-generation-${spec.role}` },
  }));

  const results = await batchInfer(batchItems, 15);

  // Assemble final personas
  const agents: AgentPersona[] = personaSpecs.map((spec, idx) => {
    const result = results.find(r => r.id === spec.id);
    const systemPrompt = result?.success && result.raw
      ? result.raw
      : `You are ${spec.name}, a ${spec.role} with expertise in ${spec.expertise.join(', ')}. ${spec.bias}`;

    // Assign subtasks based on expertise match
    const assignedSubtasks = taskGraph.nodes
      .filter(node =>
        node.expertise_required.some(req =>
          spec.expertise.some(e => e.toLowerCase().includes(req.toLowerCase()) || req.toLowerCase().includes(e.toLowerCase()))
        )
      )
      .map(n => n.id)
      .slice(0, 3);

    return {
      id: spec.id,
      name: spec.name,
      role: spec.role,
      personality: spec.personality,
      expertise: spec.expertise,
      bias: spec.bias,
      system_prompt: systemPrompt,
      model_tier: ROLE_TIER[spec.role],
      assigned_subtasks: assignedSubtasks.length > 0 ? assignedSubtasks : [taskGraph.nodes[idx % taskGraph.nodes.length]?.id ?? ''],
    };
  });

  logger.info(`Swarm generated: ${agents.length} agents`, {
    taskId,
    roles: Object.fromEntries(
      (Object.keys(roleCounts) as AgentRole[]).map(r => [r, roleCounts[r]])
    ),
  });

  return agents;
}

function calculateRoleCounts(total: number, contrarianRatio: number): Record<AgentRole, number> {
  const contrarians = Math.max(1, Math.round(total * contrarianRatio));
  const remaining = total - contrarians;

  const weights = { ...ROLE_WEIGHTS };
  delete (weights as Record<string, number>).contrarian;

  const weightTotal = Object.values(weights).reduce((a, b) => a + b, 0);
  const counts: Record<string, number> = { contrarian: contrarians };

  let assigned = contrarians;
  const roles = Object.keys(weights) as AgentRole[];

  for (let i = 0; i < roles.length; i++) {
    const role = roles[i];
    const isLast = i === roles.length - 1;
    const count = isLast
      ? total - assigned
      : Math.max(1, Math.round((weights[role] / weightTotal) * remaining));
    counts[role] = count;
    assigned += count;
  }

  return counts as Record<AgentRole, number>;
}
