import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiFailure, type PageAt } from '../lib/api';
import { readEvents } from '../lib/sse';
import { storage, uuid } from '../lib/storage';
import { append, MAX_ITEMS, type MessageWindow, prepend, upsert } from '../lib/window';
import type { LiveReply, Message, OutboxMessage } from '../types';
import type { Commit, Place } from './useChatScroll';

type Edge = 'idle' | 'loading' | 'error';

interface ChatState extends MessageWindow {
  status: 'loading' | 'ready' | 'error';
  older: Edge;
  newer: Edge;
  /** Replacing the whole window after a jump. */
  jumping: boolean;
  outbox: OutboxMessage[];
  live: LiveReply | null;
  /** From pressing send until the reply ends. */
  busy: boolean;
  notice: string | null;
}

const MAX_RECONNECTS = 6;

interface Options {
  conversationId: string;
  /** Created in this tab and never sent to the server: nothing to load. */
  isNew: boolean;
  commit: Commit;
  onSent: (firstMessage: string) => void;
  onMissing: () => void;
}

export function useChat({ conversationId, isNew, commit, onSent, onMissing }: Options) {
  const outboxKey = `outbox.${conversationId}`;
  const [state, setState] = useState<ChatState>(() => ({
    items: [],
    hasOlder: false,
    hasNewer: false,
    status: isNew ? 'ready' : 'loading',
    older: 'idle',
    newer: 'idle',
    jumping: false,
    outbox: readOutbox(outboxKey),
    live: null,
    busy: false,
    notice: null,
  }));

  // Async code must read the state as it is now, not as it was when the code started.
  const now = useRef(state);
  const patch = useCallback((change: Partial<ChatState> | ((s: ChatState) => Partial<ChatState>)) => {
    now.current = { ...now.current, ...(typeof change === 'function' ? change(now.current) : change) };
    setState(now.current);
  }, []);
  const setOutbox = useCallback(
    (change: (outbox: OutboxMessage[]) => OutboxMessage[]) => {
      const outbox = change(now.current.outbox);
      storage.set(outboxKey, outbox.length ? JSON.stringify(outbox) : null);
      patch({ outbox });
    },
    [outboxKey, patch],
  );

  const callbacks = useRef({ onSent, onMissing });
  callbacks.current = { onSent, onMissing };
  const lifetime = useRef(new AbortController());
  /** Grows each time the window is replaced, so pages asked for by the old one are ignored. */
  const generation = useRef(0);
  const stopRequested = useRef(false);

  // ---------------------------------------------------------------- streaming

  /**
   * Runs one reply from request to end. Once the server has acknowledged it, a lost connection
   * is not a failure: the server keeps writing, and we attach again and carry on.
   */
  const follow = useCallback(
    async (request: (signal: AbortSignal) => Promise<Response>, options: { replyId?: string; clientMessageId?: string }) => {
      const { signal } = lifetime.current;
      let { replyId } = options;
      let attempts = 0;
      let pending = '';
      let frame = 0;
      const setLive = (change: Partial<LiveReply>) =>
        patch((s) => ({ live: s.live && { ...s.live, ...change } }));
      const flush = () => {
        frame = 0;
        const text = pending;
        pending = '';
        if (text) patch((s) => ({ live: s.live && { ...s.live, text: s.live.text + text } }));
      };

      patch({ busy: true, notice: null });
      for (;;) {
        try {
          const response = await request(signal);
          for await (const { event, data } of readEvents(response.body!)) {
            if (signal.aborted) return;
            attempts = 0;
            if (event === 'ack') {
              replyId = data.reply.id;
              setOutbox((o) => o.filter((m) => m.clientMessageId !== options.clientMessageId));
              patch((s) => ({
                ...upsert(upsert(s, data.user), data.reply),
                live: { id: data.reply.id, text: '', phase: 'searching', reconnecting: false },
              }));
              callbacks.current.onSent(data.user.content);
              if (stopRequested.current) void api.stop(replyId).catch(() => {});
            } else if (event === 'snapshot') {
              pending = '';
              patch({ live: { id: replyId!, ...data, reconnecting: false } });
            } else if (event === 'phase') {
              setLive({ phase: data.phase });
            } else if (event === 'delta') {
              pending += data.text;
              frame ||= requestAnimationFrame(flush); // At most one render per frame.
            } else if (event === 'end') {
              cancelAnimationFrame(frame);
              patch((s) => ({ ...replace(s, data.message), live: null, busy: false }));
              return;
            }
          }
          throw new ApiFailure(0, 'offline'); // The stream was cut before its end.
        } catch (error) {
          if (signal.aborted) return;
          cancelAnimationFrame(frame);
          flush();
          const failure = error instanceof ApiFailure ? error : new ApiFailure(0, 'offline');
          const canReconnect = failure.status === 0 || failure.status >= 500;
          if (replyId && canReconnect && attempts < MAX_RECONNECTS) {
            setLive({ reconnecting: true });
            await online(Math.min(500 * 2 ** attempts++, 8000), signal);
            if (signal.aborted) return;
            const id = replyId;
            request = (s) => api.resume(id, s);
            continue;
          }
          if (replyId) {
            // Local only: the next load shows what the server really has.
            patch((s) => {
              const reply = s.items.find((m) => m.id === replyId);
              const lost = reply && { ...reply, content: s.live?.text ?? '', status: 'error' as const, errorCode: 'offline' };
              return { ...(lost && replace(s, lost)), live: null, busy: false };
            });
          } else {
            if (options.clientMessageId) {
              setOutbox((o) =>
                o.map((m) => (m.clientMessageId === options.clientMessageId ? { ...m, errorCode: failure.code } : m)),
              );
            } else patch({ notice: failure.code });
            patch({ live: null, busy: false });
          }
          return;
        }
      }
    },
    [patch, setOutbox],
  );

  /** After a reload or a switch of conversation, pick up a reply that is still being written. */
  const resumeStreaming = useCallback(() => {
    const { items, busy } = now.current;
    const reply = items.find((m) => m.status === 'streaming');
    if (!reply || busy) return;
    stopRequested.current = false;
    patch({ live: { id: reply.id, text: reply.content, phase: 'writing', reconnecting: false } });
    void follow((signal) => api.resume(reply.id, signal), { replyId: reply.id });
  }, [follow, patch]);

  // ---------------------------------------------------------------- pages

  /** Replaces the window: opening, and jumping to the start, the end or a message. */
  const open = useCallback(
    async (at: PageAt, place: Place): Promise<boolean> => {
      const mine = ++generation.current;
      patch((s) => (s.status === 'ready' ? { jumping: true, notice: null } : { status: 'loading' }));
      try {
        const page = await api.page(conversationId, at, lifetime.current.signal);
        if (mine !== generation.current) return false;
        // A question that did arrive although its acknowledgement was lost.
        const arrived = new Set(page.items.map((m) => m.clientMessageId));
        setOutbox((o) => o.filter((m) => !arrived.has(m.clientMessageId)));
        commit(place, () => patch({ ...page, status: 'ready', older: 'idle', newer: 'idle', jumping: false }));
        resumeStreaming();
        return true;
      } catch (error) {
        if (lifetime.current.signal.aborted || mine !== generation.current) return false;
        if (error instanceof ApiFailure && error.status === 404) callbacks.current.onMissing();
        else patch((s) => (s.status === 'ready' ? { jumping: false, notice: 'load' } : { status: 'error' }));
        return false;
      }
    },
    [commit, conversationId, patch, resumeStreaming, setOutbox],
  );

  const loadOlder = useCallback(
    async (force = false) => {
      const s = now.current;
      if (s.status !== 'ready' || !s.hasOlder || s.jumping || !(s.older === 'idle' || (force && s.older === 'error'))) return;
      const mine = generation.current;
      const first = s.items[0];
      patch({ older: 'loading' });
      try {
        const page = await api.page(conversationId, { before: first.cursor }, lifetime.current.signal);
        if (mine !== generation.current) return;
        // The far end may have moved meanwhile: a page that no longer connects would leave a gap.
        const fits = now.current.items[0]?.id === first.id;
        const max = now.current.busy ? Infinity : MAX_ITEMS;
        commit('keep', () => patch((c) => ({ ...(fits && prepend(c, page, max)), older: 'idle' })));
      } catch {
        if (mine === generation.current) patch({ older: 'error' });
      }
    },
    [commit, conversationId, patch],
  );

  const loadNewer = useCallback(
    async (force = false) => {
      const s = now.current;
      if (s.status !== 'ready' || s.jumping || !(s.newer === 'idle' || (force && s.newer === 'error'))) return;
      const last = s.items.at(-1);
      if (!last || !(s.hasNewer || force)) return;
      const mine = generation.current;
      if (s.hasNewer) patch({ newer: 'loading' });
      try {
        const page = await api.page(conversationId, { after: last.cursor }, lifetime.current.signal);
        if (mine !== generation.current) return;
        const fits = now.current.items.at(-1)?.id === last.id;
        commit('keep', () => patch((c) => ({ ...(fits && append(c, page)), newer: 'idle' })));
        resumeStreaming();
      } catch {
        if (mine === generation.current && now.current.hasNewer) patch({ newer: 'error' });
      }
    },
    [commit, conversationId, patch, resumeStreaming],
  );

  const openLatest = useCallback(() => open(null, 'end'), [open]);

  useEffect(() => {
    lifetime.current = new AbortController();
    if (!isNew) void openLatest();
    return () => lifetime.current.abort();
    // The pane is remounted for each conversation, so this runs once.
  }, []);

  // Coming back to the tab, or back online: fetch what was written elsewhere meanwhile.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== 'visible' || now.current.busy) return;
      if (now.current.status === 'error') void openLatest();
      else if (!now.current.hasNewer) void loadNewer(true);
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [loadNewer, openLatest]);

  // ---------------------------------------------------------------- actions

  /** false means nothing was sent and the text should stay in the box. */
  const send = useCallback(
    async (content: string, clientMessageId: string = uuid()): Promise<boolean> => {
      if (now.current.busy) return false;
      // Asked from the middle of the history: the question belongs at the end, so go there first.
      if (now.current.hasNewer && !(await openLatest())) return false;
      const message = { clientMessageId, content, createdAt: new Date().toISOString(), errorCode: null };
      stopRequested.current = false;
      commit('end', () => setOutbox((o) => [...o.filter((m) => m.clientMessageId !== clientMessageId), message]));
      void follow((signal) => api.send(conversationId, clientMessageId, content, signal), { clientMessageId });
      return true;
    },
    [commit, conversationId, follow, openLatest, setOutbox],
  );

  const discard = useCallback(
    (clientMessageId: string) => setOutbox((o) => o.filter((m) => m.clientMessageId !== clientMessageId)),
    [setOutbox],
  );

  const retry = useCallback(
    (replyId: string) => {
      if (now.current.busy) return;
      stopRequested.current = false;
      void follow((signal) => api.retry(replyId, signal), {});
    },
    [follow],
  );

  const stop = useCallback(() => {
    stopRequested.current = true; // Pressed before the server answered: sent after the ack.
    const id = now.current.live?.id;
    if (id) void api.stop(id).catch(() => patch({ notice: 'offline' }));
  }, [patch]);

  const { live, items } = state;
  const shown = useMemo<Message[]>(
    () =>
      live ? items.map((m) => (m.id === live.id ? { ...m, status: 'streaming', content: live.text } : m)) : items,
    [items, live],
  );

  return { ...state, items: shown, open, openLatest, loadOlder, loadNewer, send, discard, retry, stop };
}

const replace = (s: MessageWindow, message: Message) => ({
  items: s.items.map((m) => (m.id === message.id ? message : m)),
});

/** Messages found here at start-up were never confirmed: offer to send them again. */
function readOutbox(key: string): OutboxMessage[] {
  try {
    const saved: OutboxMessage[] = JSON.parse(storage.get(key) ?? '[]');
    return saved.map((m) => ({ ...m, errorCode: m.errorCode ?? 'offline' }));
  } catch {
    return [];
  }
}

/** Waits `ms`, and as long as the device is offline. */
function online(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener('online', done);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(() => navigator.onLine && done(), ms);
    window.addEventListener('online', done);
    signal.addEventListener('abort', done);
  });
}
