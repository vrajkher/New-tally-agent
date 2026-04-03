import { nanoid } from 'nanoid';
import { AgentAction, AgentPersona, ActionType } from './base-agent.js';
import { Solution, Challenge } from '../arenas/speed-arena.js';
import { logger } from '../utils/logger.js';

interface ParsedAgentResponse {
  action: ActionType;
  target_solution_id?: string;
  target_solution_id_2?: string;
  content: string;
  reasoning: string;
  severity?: 'minor' | 'major' | 'blocking';
}

export function parseAgentResponse(raw: string): ParsedAgentResponse {
  // Strip markdown fences
  const cleaned = raw
    .replace(/^```(?:json)?\n?/m, '')
    .replace(/\n?```$/m, '')
    .trim();

  try {
    const parsed = JSON.parse(cleaned);
    return {
      action: (parsed.action as ActionType) || 'abstain',
      target_solution_id: parsed.target_solution_id || undefined,
      target_solution_id_2: parsed.target_solution_id_2 || undefined,
      content: String(parsed.content || ''),
      reasoning: String(parsed.reasoning || ''),
      severity: parsed.severity as 'minor' | 'major' | 'blocking' | undefined,
    };
  } catch {
    // If JSON parse fails, extract action heuristically
    const actionMatch = raw.match(/"action"\s*:\s*"(\w+)"/);
    const action = (actionMatch?.[1] as ActionType) || 'abstain';
    return {
      action,
      content: raw.slice(0, 500),
      reasoning: 'Auto-extracted from malformed response',
    };
  }
}

export function applyAction(
  parsed: ParsedAgentResponse,
  agent: AgentPersona,
  solutions: Map<string, Solution>,
  round: number
): AgentAction {
  const action: AgentAction = {
    agentId: agent.id,
    action: parsed.action,
    targetSolutionId: parsed.target_solution_id,
    targetSolutionId2: parsed.target_solution_id_2,
    content: parsed.content,
    reasoning: parsed.reasoning,
    severity: parsed.severity,
    round,
    timestamp: new Date(),
    success: false,
  };

  try {
    switch (parsed.action) {
      case 'propose_solution': {
        const solution: Solution = {
          id: `sol-${nanoid(8)}`,
          author_agent_id: agent.id,
          author_role: agent.role,
          content: parsed.content,
          round_created: round,
          endorsements: [],
          challenges: [],
          score: 0,
          status: 'active',
        };
        solutions.set(solution.id, solution);
        action.targetSolutionId = solution.id;
        action.success = true;
        logger.debug(`Agent ${agent.name} proposed solution ${solution.id}`);
        break;
      }

      case 'fork_solution': {
        const parent = solutions.get(parsed.target_solution_id ?? '');
        if (parent && parent.status === 'active') {
          const forked: Solution = {
            id: `sol-${nanoid(8)}`,
            author_agent_id: agent.id,
            author_role: agent.role,
            content: parsed.content,
            round_created: round,
            forked_from: parent.id,
            endorsements: [],
            challenges: [],
            score: 1, // small bonus for fork
            status: 'active',
          };
          solutions.set(forked.id, forked);
          parent.score += 2; // forked = someone liked it enough to improve
          action.targetSolutionId = forked.id;
          action.success = true;
        }
        break;
      }

      case 'endorse': {
        const target = solutions.get(parsed.target_solution_id ?? '');
        if (target && target.status === 'active' && !target.endorsements.includes(agent.id)) {
          target.endorsements.push(agent.id);
          target.score += agent.role === 'contrarian' ? 5 : 1;
          action.success = true;
        }
        break;
      }

      case 'challenge': {
        const target = solutions.get(parsed.target_solution_id ?? '');
        if (target && target.status === 'active') {
          const challenge: Challenge = {
            challenger_id: agent.id,
            critique: parsed.content,
            severity: parsed.severity || 'minor',
            addressed: false,
          };
          target.challenges.push(challenge);

          const penalty = challenge.severity === 'blocking' ? 5 : challenge.severity === 'major' ? 3 : 1;
          target.score -= penalty;
          action.success = true;
        }
        break;
      }

      case 'defend': {
        const target = solutions.get(parsed.target_solution_id ?? '');
        if (target) {
          // Mark most recent unaddressed challenge as addressed
          const unaddressed = target.challenges.filter(c => !c.addressed);
          if (unaddressed.length > 0) {
            unaddressed[unaddressed.length - 1].addressed = true;
            target.score += 1;
          }
          action.success = true;
        }
        break;
      }

      case 'merge_solutions': {
        const a = solutions.get(parsed.target_solution_id ?? '');
        const b = solutions.get(parsed.target_solution_id_2 ?? '');
        if (a && b && a.status === 'active' && b.status === 'active') {
          const merged: Solution = {
            id: `sol-${nanoid(8)}`,
            author_agent_id: agent.id,
            author_role: agent.role,
            content: parsed.content,
            round_created: round,
            forked_from: `${a.id}+${b.id}`,
            endorsements: [],
            challenges: [],
            score: 3, // merge bonus
            status: 'active',
          };
          solutions.set(merged.id, merged);
          action.targetSolutionId = merged.id;
          action.success = true;
        }
        break;
      }

      case 'approve_production': {
        const target = solutions.get(parsed.target_solution_id ?? '');
        if (target && agent.role === 'security_auditor') {
          target.score += 10;
          action.success = true;
        } else if (target) {
          target.score += 3;
          action.success = true;
        }
        break;
      }

      case 'abstain':
        action.success = true;
        break;

      default:
        action.success = true;
    }
  } catch (err) {
    action.error = err instanceof Error ? err.message : String(err);
    logger.warn(`Failed to apply action ${parsed.action}`, { agentId: agent.id, error: action.error });
  }

  return action;
}
