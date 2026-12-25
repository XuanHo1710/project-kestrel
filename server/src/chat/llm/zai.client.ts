import { Injectable, Logger } from '@nestjs/common';
import { setTimeout as sleep } from 'node:timers/promises';
import { config } from '../../config';
import { ChatMessage, LlmError } from './llm';
import { readSseData } from './sse-parser';

const RETRY_ROUNDS = 2;

/** Streams chat completions from z.ai. */
@Injectable()
export class ZaiClient {
  private readonly log = new Logger(ZaiClient.name);

  /**
   * Free models are often rate limited, so a failure before the first word moves on to the next
   * model, then waits and goes round once more. After the first word there is no retry: the
   * reader would see the answer start over.
   */
  async *stream(messages: ChatMessage[], signal: AbortSignal): AsyncGenerator<string> {
    let lastError: unknown;
    for (let round = 0; round < RETRY_ROUNDS; round++) {
      if (round > 0) await sleep(config.llm.retryDelayMs, undefined, { signal });
      for (const model of config.llm.models) {
        let started = false;
        try {
          for await (const text of this.request(model, messages, signal)) {
            started = true;
            yield text;
          }
          if (!started) throw new LlmError('llm_empty', `${model} returned no text`, true);
          return;
        } catch (error) {
          signal.throwIfAborted();
          lastError = error;
          this.log.warn(`${model}: ${(error as Error).message}`);
          if (started || !(error instanceof LlmError) || !error.retryable) throw error;
        }
      }
    }
    throw lastError;
  }

  private async *request(model: string, messages: ChatMessage[], signal: AbortSignal) {
    const timeout = new AbortController();
    let timer = setTimeout(() => timeout.abort(), config.llm.firstTokenTimeoutMs);
    try {
      const response = await fetch(`${config.llm.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.llm.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages,
          stream: true,
          temperature: 0.2,
          max_tokens: config.llm.maxTokens,
          // Answers come from the supplied passages, so skip the slow reasoning phase.
          thinking: { type: 'disabled' },
        }),
        signal: AbortSignal.any([signal, timeout.signal]),
      });
      if (!response.ok || !response.body) throw await toError(response);

      for await (const data of readSseData(response.body)) {
        clearTimeout(timer);
        timer = setTimeout(() => timeout.abort(), config.llm.idleTimeoutMs);
        if (data === '[DONE]') return;
        const event = JSON.parse(data);
        if (event.error) throw fromCode(0, event.error.code, event.error.message);
        const choice = event.choices?.[0];
        if (choice?.delta?.content) yield choice.delta.content as string;
        if (choice?.finish_reason === 'sensitive') {
          throw new LlmError('llm_filtered', 'Blocked by the provider content filter');
        }
        if (choice?.finish_reason === 'network_error') {
          throw new LlmError('llm_unavailable', 'Provider reported a network error', true);
        }
      }
    } catch (error) {
      if (error instanceof LlmError || signal.aborted) throw error;
      if (timeout.signal.aborted) throw new LlmError('llm_timeout', 'No data from the provider', true);
      throw new LlmError('llm_unavailable', String((error as Error).cause ?? error), true);
    } finally {
      clearTimeout(timer);
    }
  }
}

async function toError(response: Response): Promise<LlmError> {
  const body = await response.text();
  try {
    const { error } = JSON.parse(body);
    return fromCode(response.status, error?.code, error?.message ?? body);
  } catch {
    return fromCode(response.status, undefined, body.slice(0, 200));
  }
}

function fromCode(status: number, code: unknown, message = ''): LlmError {
  const text = `HTTP ${status} code ${code ?? '-'}: ${message}`;
  // 1113 is z.ai's "insufficient balance": the chosen model is not free. It also arrives as a 429.
  if (String(code) === '1113') return new LlmError('llm_quota', text);
  if (status === 401 || status === 403) return new LlmError('llm_auth', text);
  if (status === 429) return new LlmError('llm_rate_limited', text, true);
  return new LlmError('llm_unavailable', text, status === 0 || status >= 500);
}
