export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export type LlmErrorCode =
  | 'llm_auth'
  | 'llm_quota'
  | 'llm_rate_limited'
  | 'llm_unavailable'
  | 'llm_timeout'
  | 'llm_filtered'
  | 'llm_empty';

export class LlmError extends Error {
  constructor(
    readonly code: LlmErrorCode,
    message: string,
    /** Whether asking again, or asking another model, can help. */
    readonly retryable = false,
  ) {
    super(message);
  }
}
