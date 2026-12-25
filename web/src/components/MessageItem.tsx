import { Check, Copy, RotateCcw } from 'lucide-react';
import { memo, useEffect, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { errorText, useI18n } from '../i18n';
import { answerText } from '../lib/answer';
import type { LiveReply, Message, OutboxMessage } from '../types';
import { BotMark } from './BotMark';

const plugins = [remarkGfm];

/** Memoised: while one reply streams, the others do not render again. */
const Answer = memo(function Answer({ text }: { text: string }) {
  return (
    <div className="answer">
      <Markdown
        remarkPlugins={plugins}
        disallowedElements={['img']}
        components={{
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noreferrer">
              {children}
            </a>
          ),
          // Wide tables scroll by themselves instead of widening the page.
          table: ({ children }) => (
            <div className="table-scroll">
              <table>{children}</table>
            </div>
          ),
        }}
      >
        {text}
      </Markdown>
    </div>
  );
});

interface Props {
  message: Message;
  live: LiveReply | null;
  highlighted: boolean;
  isLast: boolean;
  busy: boolean;
  onRetry: (id: string) => void;
}

export const MessageItem = memo(function MessageItem({ message, live, highlighted, isLast, busy, onRetry }: Props) {
  const { t, lang } = useI18n();
  const time = new Date(message.createdAt).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });
  const className = `message ${message.role}${highlighted ? ' highlighted' : ''}`;

  if (message.role === 'user') {
    return (
      <article className={className} data-message={message.id} aria-label={t.you}>
        <div className="bubble">{message.content}</div>
        <div className="meta">
          <time dateTime={message.createdAt}>{time}</time>
          <CopyButton text={message.content} />
        </div>
      </article>
    );
  }

  const streaming = message.status === 'streaming';
  const text = answerText(message.content, streaming);
  return (
    <article className={className} data-message={message.id} aria-label={t.bot} aria-busy={streaming}>
      <Avatar />
      <div className="column">
        <div className="bubble">
          {text && <Answer text={text} />}
          {streaming && (
            <p className="progress">
              <span className="dots" aria-hidden="true">
                <i /> <i /> <i />
              </span>
              {live?.reconnecting ? t.reconnecting : live?.phase === 'searching' ? t.searching : t.writing}
            </p>
          )}
          {message.citations.length > 0 && (
            <ul className="citations">
              {message.citations.map((c) => (
                <li key={c.url}>
                  <strong>{c.title}</strong>
                  <span>
                    Article URL:{' '}
                    <a href={c.url} target="_blank" rel="noreferrer">
                      {c.url}
                    </a>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {message.status === 'stopped' && <p className="ended">{t.stopped}</p>}
          {message.status === 'error' && (
            <p className="ended error" role="alert">
              {errorText(t, message.errorCode)}
            </p>
          )}
        </div>
        {!streaming && (
          <div className="meta">
            <time dateTime={message.createdAt}>{time}</time>
            {message.content && <CopyButton text={message.content} />}
            {isLast && !busy && (
              <button className="small-button" onClick={() => onRetry(message.id)}>
                <RotateCcw size={13} /> {message.status === 'error' ? t.retry : t.rewrite}
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
});

export const Avatar = () => (
  <span className="avatar">
    <BotMark />
  </span>
);

interface OutboxProps {
  message: OutboxMessage;
  busy: boolean;
  onResend: (content: string, clientMessageId: string) => void;
  onDiscard: (clientMessageId: string) => void;
}

export function OutboxItem({ message, busy, onResend, onDiscard }: OutboxProps) {
  const { t } = useI18n();
  return (
    <article className="message user unsent" aria-label={t.you}>
      <div className="bubble">{message.content}</div>
      {message.errorCode ? (
        <div className="meta">
          <span className="error" role="alert">
            {errorText(t, message.errorCode)}
          </span>
          <button className="small-button" disabled={busy} onClick={() => onResend(message.content, message.clientMessageId)}>
            <RotateCcw size={14} /> {t.resend}
          </button>
          <button className="small-button" onClick={() => onDiscard(message.clientMessageId)}>
            {t.discard}
          </button>
        </div>
      ) : (
        <div className="meta">{t.sending}</div>
      )}
    </article>
  );
}

function CopyButton({ text }: { text: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  // The clipboard only exists on https and localhost.
  if (!navigator.clipboard) return null;
  const label = copied ? t.copied : t.copy;
  return (
    <button
      className="small-button"
      aria-label={label}
      title={label}
      onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true), () => {})}
    >
      {copied ? <Check size={15} /> : <Copy size={15} />}
    </button>
  );
}
