export interface Citation {
  title: string;
  url: string;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  status: 'streaming' | 'done' | 'stopped' | 'error';
  errorCode: string | null;
  citations: Citation[];
  clientMessageId: string | null;
  createdAt: string;
  cursor: string;
}

export interface MessagePage {
  items: Message[];
  hasOlder: boolean;
  hasNewer: boolean;
}

export interface Conversation {
  id: string;
  title: string;
  updatedAt: string;
}

export interface Status {
  model: string | null;
  documents: number;
  chunks: number;
  updatedAt: string | null;
}

/** A question the server has not confirmed yet. */
export interface OutboxMessage {
  clientMessageId: string;
  content: string;
  createdAt: string;
  /** null while it is being sent, otherwise why it failed. */
  errorCode: string | null;
}

/** The reply being written right now. */
export interface LiveReply {
  id: string;
  text: string;
  phase: 'searching' | 'writing';
  reconnecting: boolean;
}
