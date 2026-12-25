import { describe, expect, it } from 'vitest';
import type { Message } from '../types';
import { answerText } from './answer';
import { readEvents } from './sse';
import { append, prepend, upsert } from './window';

const msgs = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ id: String(from + i) }) as Message);
const ids = (items: Message[]) => items.map((m) => Number(m.id));

describe('message window', () => {
  it('adds a page above and lets go of the far end when it grows too long', () => {
    const win = { items: msgs(11, 20), hasOlder: true, hasNewer: false };
    const next = prepend(win, { items: msgs(6, 11), hasOlder: true, hasNewer: true }, 12);
    expect(ids(next.items)).toEqual(ids(msgs(6, 17)));
    expect(next).toMatchObject({ hasOlder: true, hasNewer: true });
  });

  it('adds a page below and lets go of the start', () => {
    const win = { items: msgs(1, 10), hasOlder: false, hasNewer: true };
    const next = append(win, { items: msgs(10, 15), hasOlder: true, hasNewer: false }, 12);
    expect(ids(next.items)).toEqual(ids(msgs(4, 15)));
    expect(next).toMatchObject({ hasOlder: true, hasNewer: false });
  });

  it('never adds a new message to a window that does not reach the end', () => {
    const [message] = msgs(99, 99);
    expect(ids(upsert({ items: msgs(1, 2), hasOlder: false, hasNewer: true }, message).items)).toEqual([1, 2]);
    expect(ids(upsert({ items: msgs(1, 2), hasOlder: false, hasNewer: false }, message).items)).toEqual([1, 2, 99]);
  });
});

describe('answerText', () => {
  it('takes the citation lines out', () => {
    expect(answerText('Do this.\n\n- **Article URL:** https://a\nArticle URL: https://b', false)).toBe('Do this.');
  });
  it('hides a citation line that is still being written, and only that', () => {
    expect(answerText('Do this.\nArticle U', true)).toBe('Do this.');
    expect(answerText('Do this.\nArt', true)).toBe('Do this.');
    expect(answerText('Do this.\nArtists', true)).toBe('Do this.\nArtists');
    expect(answerText('Do this.\nArticle U', false)).toBe('Do this.\nArticle U');
  });
});

it('reads events split at any byte', async () => {
  const text = 'event: snapshot\ndata: {"text":"","phase":"searching"}\n\n: ping\n\nevent: delta\ndata: {"text":"Màn\\n\\nhình"}\n\n';
  const bytes = new TextEncoder().encode(text);
  for (const size of [1, 5, 500]) {
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < bytes.length; i += size) c.enqueue(bytes.slice(i, i + size));
        c.close();
      },
    });
    const got = [];
    for await (const e of readEvents(body)) got.push(e);
    expect(got.map((e) => e.event)).toEqual(['snapshot', 'delta']);
    expect(got[1].data).toEqual({ text: 'Màn\n\nhình' });
  }
});
