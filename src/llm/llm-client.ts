import OpenAI from 'openai';
import { config } from '../config.js';
import { costTracker } from '../utils/cost-tracker.js';
import { logger } from '../utils/logger.js';

export type ModelTier = 1 | 2 | 3;

interface LLMMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface LLMResponse {
  content: string;
  promptTokens: number;
  completionTokens: number;
  model: string;
  tier: ModelTier;
  cost: number;
}

interface LLMCallOptions {
  maxTokens?: number;
  temperature?: number;
  taskId: string;
  agentId?: string;
  purpose: string;
}

class LLMClient {
  private clients: Record<ModelTier, OpenAI>;
  private models: Record<ModelTier, string>;

  constructor() {
    this.clients = {
      1: new OpenAI({
        apiKey: config.llm.tier1.apiKey,
        baseURL: config.llm.tier1.baseUrl,
      }),
      2: new OpenAI({
        apiKey: config.llm.tier2.apiKey,
        baseURL: config.llm.tier2.baseUrl,
      }),
      3: new OpenAI({
        apiKey: config.llm.tier3.apiKey,
        baseURL: config.llm.tier3.baseUrl,
      }),
    };

    this.models = {
      1: config.llm.tier1.model,
      2: config.llm.tier2.model,
      3: config.llm.tier3.model,
    };
  }

  async complete(
    messages: LLMMessage[],
    tier: ModelTier,
    options: LLMCallOptions
  ): Promise<LLMResponse> {
    const client = this.clients[tier];
    const model = this.models[tier];

    const maxRetries = 3;
    let lastError: Error | undefined;

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        const response = await client.chat.completions.create({
          model,
          messages,
          max_tokens: options.maxTokens ?? 2048,
          temperature: options.temperature ?? 0.7,
        });

        const content = response.choices[0]?.message?.content ?? '';
        const promptTokens = response.usage?.prompt_tokens ?? 0;
        const completionTokens = response.usage?.completion_tokens ?? 0;
        const cost = costTracker.calculateCost(tier, promptTokens, completionTokens);

        costTracker.record({
          taskId: options.taskId,
          agentId: options.agentId,
          tier,
          model,
          promptTokens,
          completionTokens,
          purpose: options.purpose,
        });

        return { content, promptTokens, completionTokens, model, tier, cost };
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        logger.warn(`LLM call failed (attempt ${attempt + 1}/${maxRetries})`, {
          tier,
          model,
          error: lastError.message,
        });

        if (attempt < maxRetries - 1) {
          await new Promise(r => setTimeout(r, 1000 * Math.pow(2, attempt)));
        }
      }
    }

    throw lastError ?? new Error('LLM call failed after retries');
  }

  async completeSimple(
    systemPrompt: string,
    userPrompt: string,
    tier: ModelTier,
    options: LLMCallOptions
  ): Promise<string> {
    const messages: LLMMessage[] = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ];
    const response = await this.complete(messages, tier, options);
    return response.content;
  }

  async completeJSON<T = unknown>(
    systemPrompt: string,
    userPrompt: string,
    tier: ModelTier,
    options: LLMCallOptions
  ): Promise<T> {
    const fullSystem = `${systemPrompt}\n\nIMPORTANT: Respond with ONLY valid JSON. No explanations, no markdown, no code blocks.`;
    const content = await this.completeSimple(fullSystem, userPrompt, tier, options);

    // Strip any markdown code fences if model adds them anyway
    const cleaned = content
      .replace(/^```(?:json)?\n?/m, '')
      .replace(/\n?```$/m, '')
      .trim();

    try {
      return JSON.parse(cleaned) as T;
    } catch {
      logger.error('Failed to parse JSON from LLM response', { content: cleaned.slice(0, 500) });
      throw new Error(`LLM returned invalid JSON: ${cleaned.slice(0, 200)}`);
    }
  }

  getModel(tier: ModelTier): string {
    return this.models[tier];
  }
}

export const llmClient = new LLMClient();
export type { LLMMessage, LLMResponse, LLMCallOptions };
