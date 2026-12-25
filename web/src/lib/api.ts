import type { Conversation, Message, MessagePage, Status } from '../types';
import { storage, uuid } from './storage';

const clientId = storage.get('client') ?? uuid();
storage.set('client', clientId);

export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...init,
      headers: {
        'X-Client-Id': clientId,
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
    });
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new ApiFailure(0, 'offline');
  }
  if (response.ok) return response;
  const body = await response.json().catch(() => null);
  throw new ApiFailure(response.status, body?.code ?? (response.status === 429 ? 'too_many' : 'server'));
}

const json = async <T>(path: string, init?: RequestInit): Promise<T> => (await call(path, init)).json();
const post = (body?: object): RequestInit => ({ method: 'POST', body: body && JSON.stringify(body) });

export type PageAt = { before: string } | { after: string } | { around: string } | { from: 'start' } | null;

export const api = {
  status: () => json<Status>('/status'),

  conversations: (cursor: string | null) =>
    json<{ items: Conversation[]; nextCursor: string | null }>(
      `/conversations?${new URLSearchParams({ limit: '30', ...(cursor && { cursor }) })}`,
    ),
  rename: (id: string, title: string) =>
    json<Conversation>(`/conversations/${id}`, { method: 'PATCH', body: JSON.stringify({ title }) }),
  remove: (id: string) => call(`/conversations/${id}`, { method: 'DELETE' }),

  /** null opens the latest page. */
  page: (id: string, at: PageAt, signal?: AbortSignal) =>
    json<MessagePage>(`/conversations/${id}/messages?${new URLSearchParams({ limit: '20', ...at })}`, { signal }),
  search: (id: string, q: string, signal?: AbortSignal) =>
    json<{ items: Message[] }>(`/conversations/${id}/messages/search?${new URLSearchParams({ q })}`, { signal }),

  // The three below answer with an event stream.
  send: (id: string, clientMessageId: string, content: string, signal: AbortSignal) =>
    call(`/conversations/${id}/messages`, { ...post({ clientMessageId, content }), signal }),
  retry: (messageId: string, signal: AbortSignal) => call(`/messages/${messageId}/retry`, { ...post(), signal }),
  resume: (messageId: string, signal: AbortSignal) => call(`/messages/${messageId}/stream`, { signal }),

  stop: (messageId: string) => call(`/messages/${messageId}/stop`, post()),
};
