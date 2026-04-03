import { llmClient, ModelTier, LLMCallOptions } from './llm-client.js';
import { logger } from '../utils/logger.js';

interface BatchItem<T = unknown> {
  id: string;
  systemPrompt: string;
  userPrompt: string;
  tier: ModelTier;
  options: LLMCallOptions;
  parseResponse?: (raw: string) => T;
}

interface BatchResult<T = unknown> {
  id: string;
  success: boolean;
  result?: T;
  error?: string;
  raw?: string;
}

/**
 * Run many LLM calls concurrently with a concurrency limit.
 * This is the core of swarm parallelism — all agents fire at once.
 */
export async function batchInfer<T = string>(
  items: BatchItem<T>[],
  concurrencyLimit: number = 20
): Promise<BatchResult<T>[]> {
  const results: BatchResult<T>[] = [];
  const queue = [...items];
  const inFlight: Promise<void>[] = [];

  logger.info(`Starting batch inference`, {
    total: items.length,
    concurrency: concurrencyLimit,
  });

  const processItem = async (item: BatchItem<T>): Promise<void> => {
    try {
      const raw = await llmClient.completeSimple(
        item.systemPrompt,
        item.userPrompt,
        item.tier,
        item.options
      );

      const result = item.parseResponse ? item.parseResponse(raw) : (raw as unknown as T);

      results.push({ id: item.id, success: true, result, raw });
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      logger.warn(`Batch item failed`, { id: item.id, error });
      results.push({ id: item.id, success: false, error, raw: undefined });
    }
  };

  // Sliding window concurrency
  let index = 0;
  while (index < queue.length || inFlight.length > 0) {
    while (inFlight.length < concurrencyLimit && index < queue.length) {
      const item = queue[index++];
      const promise = processItem(item).then(() => {
        const idx = inFlight.indexOf(promise);
        if (idx !== -1) inFlight.splice(idx, 1);
      });
      inFlight.push(promise);
    }

    if (inFlight.length > 0) {
      await Promise.race(inFlight);
    }
  }

  const succeeded = results.filter(r => r.success).length;
  logger.info(`Batch inference complete`, {
    total: items.length,
    succeeded,
    failed: items.length - succeeded,
  });

  return results;
}

/**
 * Run all LLM calls in parallel with no concurrency limit.
 * Use for small batches (< 20 items).
 */
export async function parallelInfer<T = string>(
  items: BatchItem<T>[]
): Promise<BatchResult<T>[]> {
  const promises = items.map(async (item): Promise<BatchResult<T>> => {
    try {
      const raw = await llmClient.completeSimple(
        item.systemPrompt,
        item.userPrompt,
        item.tier,
        item.options
      );
      const result = item.parseResponse ? item.parseResponse(raw) : (raw as unknown as T);
      return { id: item.id, success: true, result, raw };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      return { id: item.id, success: false, error };
    }
  });

  const settled = await Promise.allSettled(promises);
  return settled.map(s => (s.status === 'fulfilled' ? s.value : { id: '', success: false, error: 'Promise rejected' }));
}

export type { BatchItem, BatchResult };
