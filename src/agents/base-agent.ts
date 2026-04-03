import { ModelTier } from '../llm/llm-client.js';

export type AgentRole =
  | 'architect'
  | 'speedcoder'
  | 'security_auditor'
  | 'critic'
  | 'pragmatist'
  | 'specialist'
  | 'optimizer'
  | 'user_advocate'
  | 'contrarian';

export interface AgentPersonality {
  approach: 'conservative' | 'aggressive' | 'balanced';
  speed_vs_quality: number;   // 0 = pure quality, 1 = pure speed
  risk_tolerance: number;     // 0 = safe, 1 = experimental
  collaboration: number;      // 0 = solo, 1 = team-player
}

export interface AgentPersona {
  id: string;
  name: string;
  role: AgentRole;
  personality: AgentPersonality;
  expertise: string[];
  bias: string;
  system_prompt: string;
  model_tier: ModelTier;
  assigned_subtasks: string[];
}

export interface AgentAction {
  agentId: string;
  action: ActionType;
  targetSolutionId?: string;
  targetSolutionId2?: string;
  content: string;
  reasoning: string;
  severity?: 'minor' | 'major' | 'blocking';
  round: number;
  timestamp: Date;
  success: boolean;
  error?: string;
}

export type ActionType =
  | 'propose_solution'
  | 'fork_solution'
  | 'endorse'
  | 'challenge'
  | 'defend'
  | 'merge_solutions'
  | 'request_review'
  | 'approve_production'
  | 'reject_with_reason'
  | 'delegate_subtask'
  | 'report_progress'
  | 'abstain';

// Role distribution weights (sum = 100)
export const ROLE_WEIGHTS: Record<AgentRole, number> = {
  architect: 5,
  speedcoder: 15,
  security_auditor: 10,
  critic: 10,
  pragmatist: 20,
  specialist: 20,
  optimizer: 10,
  user_advocate: 5,
  contrarian: 5,
};

// Role → model tier mapping
export const ROLE_TIER: Record<AgentRole, ModelTier> = {
  architect: 2,
  speedcoder: 3,
  security_auditor: 2,
  critic: 2,
  pragmatist: 3,
  specialist: 3,
  optimizer: 3,
  user_advocate: 3,
  contrarian: 2,
};

// Role → bias description
export const ROLE_BIAS: Record<AgentRole, string> = {
  architect: 'Clean architecture over quick hacks. Long-term maintainability above all.',
  speedcoder: 'Working code over perfect code. Ship fast, iterate faster.',
  security_auditor: 'Assume everything is hackable. Security is non-negotiable.',
  critic: 'Find flaws others miss. Challenge every assumption ruthlessly.',
  pragmatist: 'Good enough shipped beats perfect never. Balance all tradeoffs.',
  specialist: 'Deep domain expertise. The right tool for the right job.',
  optimizer: 'Can this be 10x faster or cheaper? Efficiency is everything.',
  user_advocate: 'Will a non-technical person understand this? UX trumps cleverness.',
  contrarian: 'If everyone agrees, something is wrong. Propose the opposite.',
};
