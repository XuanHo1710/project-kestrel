import { Injectable } from '@nestjs/common';
import { MessageView } from '../messages/message.dto';

export type StreamEvent =
  | { event: 'phase'; data: { phase: 'searching' | 'writing' } }
  | { event: 'delta'; data: { text: string } }
  | { event: 'end'; data: { message: MessageView } };

type Listener = (event: StreamEvent) => void;

/** One reply being written. It outlives the request that started it. */
export class Generation {
  content = '';
  phase: 'searching' | 'writing' = 'searching';
  readonly abort = new AbortController();
  private readonly listeners = new Set<Listener>();

  constructor(
    readonly messageId: string,
    readonly conversationId: string,
  ) {}

  subscribe(listener: Listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(event: StreamEvent) {
    if (event.event === 'phase') this.phase = event.data.phase;
    if (event.event === 'delta') this.content += event.data.text;
    for (const listener of [...this.listeners]) listener(event);
  }
}

/**
 * Replies in progress, kept in memory so that a reader who reloads or loses the network can
 * attach again. This assumes one server instance; several would need Redis pub/sub here.
 */
@Injectable()
export class GenerationRegistry {
  private readonly active = new Map<string, Generation>();

  get(messageId: string) {
    return this.active.get(messageId);
  }

  add(generation: Generation) {
    this.active.set(generation.messageId, generation);
  }

  delete(messageId: string) {
    this.active.delete(messageId);
  }

  abortConversation(conversationId: string) {
    for (const g of this.active.values()) if (g.conversationId === conversationId) g.abort.abort();
  }
}
