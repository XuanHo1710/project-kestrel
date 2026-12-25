import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import type { Conversation } from '../types';

export function useConversations() {
  const [items, setItems] = useState<Conversation[]>([]);
  const [status, setStatus] = useState<'loading' | 'idle' | 'error'>('loading');
  const cursor = useRef<string | null>(null);
  const loading = useRef(false);
  const [hasMore, setHasMore] = useState(false);

  const load = useCallback(async (first: boolean) => {
    if (loading.current) return;
    loading.current = true;
    setStatus('loading');
    try {
      const page = await api.conversations(first ? null : cursor.current);
      cursor.current = page.nextCursor;
      setHasMore(!!page.nextCursor);
      setItems((old) => {
        const known = new Set(old.map((c) => c.id));
        return first ? page.items : [...old, ...page.items.filter((c) => !known.has(c.id))];
      });
      setStatus('idle');
    } catch {
      setStatus('error');
    } finally {
      loading.current = false;
    }
  }, []);

  useEffect(() => {
    void load(true);
  }, [load]);

  /** Moves a conversation to the top, adding it if this was its first message. */
  const touch = useCallback((id: string, title: string) => {
    setItems((old) => {
      const found = old.find((c) => c.id === id);
      const updated = { id, title: found?.title ?? title.slice(0, 60), updatedAt: new Date().toISOString() };
      return [updated, ...old.filter((c) => c.id !== id)];
    });
  }, []);

  const rename = useCallback(async (id: string, title: string) => {
    const saved = await api.rename(id, title);
    setItems((old) => old.map((c) => (c.id === id ? { ...c, title: saved.title } : c)));
  }, []);

  const remove = useCallback(async (id: string) => {
    await api.remove(id);
    setItems((old) => old.filter((c) => c.id !== id));
  }, []);

  return { items, status, hasMore, load, touch, rename, remove };
}
