import { logger } from './logger.js';

interface LLMCallRecord {
  id: string;
  taskId: string;
  agentId?: string;
  tier: 1 | 2 | 3;
  model: string;
  promptTokens: number;
  completionTokens: number;
  cost: number;
  timestamp: Date;
  purpose: string;
}

// Approximate cost per 1M tokens (input/output) in USD
const TIER_COSTS: Record<number, { input: number; output: number }> = {
  1: { input: 3.0, output: 15.0 },    // Claude Sonnet ~$3/$15 per 1M
  2: { input: 0.4, output: 0.8 },     // Qwen 32B local (power cost estimate)
  3: { input: 0.1, output: 0.2 },     // Qwen 7B local (power cost estimate)
};

class CostTracker {
  private records: LLMCallRecord[] = [];
  private taskTotals: Map<string, number> = new Map();
  private globalLimit: number = 10.0;

  setGlobalLimit(limit: number): void {
    this.globalLimit = limit;
  }

  calculateCost(tier: 1 | 2 | 3, promptTokens: number, completionTokens: number): number {
    const rates = TIER_COSTS[tier];
    return (promptTokens / 1_000_000) * rates.input + (completionTokens / 1_000_000) * rates.output;
  }

  record(params: Omit<LLMCallRecord, 'id' | 'timestamp' | 'cost'> & { cost?: number }): LLMCallRecord {
    const cost = params.cost ?? this.calculateCost(params.tier, params.promptTokens, params.completionTokens);

    const record: LLMCallRecord = {
      id: `call-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
      timestamp: new Date(),
      cost,
      ...params,
    };

    this.records.push(record);

    const current = this.taskTotals.get(params.taskId) ?? 0;
    this.taskTotals.set(params.taskId, current + cost);

    logger.debug('LLM call recorded', {
      tier: record.tier,
      model: record.model,
      tokens: record.promptTokens + record.completionTokens,
      cost: `$${cost.toFixed(6)}`,
      purpose: record.purpose,
    });

    return record;
  }

  getTaskTotal(taskId: string): number {
    return this.taskTotals.get(taskId) ?? 0;
  }

  getGlobalTotal(): number {
    return this.records.reduce((sum, r) => sum + r.cost, 0);
  }

  isOverLimit(taskId: string, limit?: number): boolean {
    const threshold = limit ?? this.globalLimit;
    return this.getTaskTotal(taskId) > threshold;
  }

  getBreakdown(taskId: string): Record<string, unknown> {
    const taskRecords = this.records.filter(r => r.taskId === taskId);

    const byTier = taskRecords.reduce((acc, r) => {
      const key = `tier${r.tier}`;
      if (!acc[key]) acc[key] = { calls: 0, tokens: 0, cost: 0 };
      acc[key].calls++;
      acc[key].tokens += r.promptTokens + r.completionTokens;
      acc[key].cost += r.cost;
      return acc;
    }, {} as Record<string, { calls: number; tokens: number; cost: number }>);

    return {
      taskId,
      totalCost: this.getTaskTotal(taskId),
      totalCalls: taskRecords.length,
      totalTokens: taskRecords.reduce((s, r) => s + r.promptTokens + r.completionTokens, 0),
      byTier,
    };
  }

  getAllRecords(taskId?: string): LLMCallRecord[] {
    if (taskId) return this.records.filter(r => r.taskId === taskId);
    return [...this.records];
  }
}

export const costTracker = new CostTracker();
export type { LLMCallRecord };
