import { AgentAction } from './base-agent.js';

interface MemoryEntry {
  round: number;
  action: string;
  content: string;
  targetSolutionId?: string;
  timestamp: Date;
}

/**
 * In-memory agent memory store.
 * Stores recent actions and observations per agent.
 * In production this would use ChromaDB / Zep for vector search.
 */
class AgentMemoryStore {
  private memories: Map<string, MemoryEntry[]> = new Map();
  private readonly MAX_ENTRIES_PER_AGENT = 20;

  record(agentId: string, action: AgentAction): void {
    const entries = this.memories.get(agentId) ?? [];
    entries.push({
      round: action.round,
      action: action.action,
      content: action.content.slice(0, 300),
      targetSolutionId: action.targetSolutionId,
      timestamp: action.timestamp,
    });

    // Keep only recent history
    if (entries.length > this.MAX_ENTRIES_PER_AGENT) {
      entries.splice(0, entries.length - this.MAX_ENTRIES_PER_AGENT);
    }

    this.memories.set(agentId, entries);
  }

  getRecent(agentId: string, limit: number = 5): MemoryEntry[] {
    const entries = this.memories.get(agentId) ?? [];
    return entries.slice(-limit);
  }

  getRecentSummary(agentId: string): string {
    const entries = this.getRecent(agentId);
    if (entries.length === 0) return 'No previous actions.';
    return entries
      .map(e => `Round ${e.round}: ${e.action} — ${e.content.slice(0, 80)}...`)
      .join('\n');
  }

  clear(agentId?: string): void {
    if (agentId) {
      this.memories.delete(agentId);
    } else {
      this.memories.clear();
    }
  }
}

export const agentMemory = new AgentMemoryStore();
export type { MemoryEntry };
