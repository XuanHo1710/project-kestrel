import type { Message } from '../types';

export type StreamEvent =
  | { event: 'ack'; data: { user: Message; reply: Message } }
  | { event: 'snapshot'; data: { text: string; phase: 'searching' | 'writing' } }
  | { event: 'phase'; data: { phase: 'searching' | 'writing' } }
  | { event: 'delta'; data: { text: string } }
  | { event: 'end'; data: { message: Message } };

/** Reads our server's event stream. Every event is one "event:" line and one "data:" line. */
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<StreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      buffer += decoder.decode(value, { stream: true });
      let end: number;
      while ((end = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const event = block.match(/^event: (.*)$/m)?.[1];
        const data = block.match(/^data: (.*)$/m)?.[1];
        if (event && data) yield { event, data: JSON.parse(data) } as StreamEvent;
      }
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}
