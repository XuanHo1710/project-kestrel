import { ArrowDown, ArrowUp } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useChat } from '../hooks/useChat';
import { useChatScroll } from '../hooks/useChatScroll';
import { errorText, useI18n } from '../i18n';
import { answerText } from '../lib/answer';
import type { Message, Status } from '../types';
import { Composer } from './Composer';
import { Avatar, MessageItem, OutboxItem } from './MessageItem';
import { SearchBox } from './SearchBox';

interface Props {
  conversationId: string;
  isNew: boolean;
  /** false while the widget is closed. Replies go on being written behind it. */
  visible: boolean;
  status: Status | null;
  searching: boolean;
  onSearchClose: () => void;
  onSent: (text: string) => void;
  onMissing: () => void;
  onHiddenReply: () => void;
}

export function ChatPane({ conversationId, isNew, visible, status, searching, onSearchClose, onSent, onMissing, onHiddenReply }: Props) {
  const { t } = useI18n();
  const scroll = useChatScroll();
  const chat = useChat({ conversationId, isNew, commit: scroll.commit, onSent, onMissing });
  const { position } = scroll;
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const isOnline = useOnline();

  // Read by scroll handlers, which run outside React.
  scroll.endLoaded.current = !chat.hasNewer;
  const { loadOlder, loadNewer } = chat;
  useEffect(() => {
    scroll.onEdge.current = (edge) => {
      if (edge === 'older') void loadOlder();
      else if (!scroll.endLoaded.current) void loadNewer();
    };
  }, [scroll.onEdge, scroll.endLoaded, loadOlder, loadNewer]);

  useEffect(() => {
    if (!highlighted) return;
    const timer = setTimeout(() => setHighlighted(null), 2500);
    return () => clearTimeout(timer);
  }, [highlighted]);

  // A reply that ended while the reader was elsewhere in the conversation.
  const last = chat.hasNewer ? undefined : chat.items.at(-1);
  const [unseen, setUnseen] = useState(false);
  const wasBusy = useRef(false);
  const [announce, setAnnounce] = useState(false);
  useEffect(() => {
    if (position.atEnd) setUnseen(false);
    else if (wasBusy.current && !chat.busy) setUnseen(true);
    if (!visible && wasBusy.current && !chat.busy) onHiddenReply();
    if (chat.busy) setAnnounce(true);
    wasBusy.current = chat.busy;
  }, [position.atEnd, chat.busy, visible, onHiddenReply]);

  // Opening the widget always lands on the last message, wherever it was left.
  const wasVisible = useRef(visible);
  const { hasNewer, openLatest } = chat;
  const { jumpToEnd } = scroll;
  useEffect(() => {
    if (visible && !wasVisible.current) {
      if (hasNewer) void openLatest();
      else jumpToEnd();
    }
    wasVisible.current = visible;
  }, [visible, hasNewer, openLatest, jumpToEnd]);

  const jumpTo = useCallback(
    async (messageId: string) => {
      onSearchClose();
      if (await chat.open({ around: messageId }, { message: messageId })) setHighlighted(messageId);
    },
    [chat.open, onSearchClose],
  );
  const toStart = () => (chat.hasOlder ? void chat.open({ from: 'start' }, 'start') : scroll.glide('start'));
  const toEnd = () => (chat.hasNewer ? void chat.openLatest() : scroll.glide('end'));

  const ready = chat.status === 'ready';
  const empty = ready && chat.items.length === 0 && chat.outbox.length === 0;
  const showToStart = ready && !empty && (position.farFromStart || chat.hasOlder);
  const showToEnd = ready && !empty && (position.farFromEnd || chat.hasNewer);
  const banner = !isOnline ? t.offline : status?.documents === 0 ? t.noDocs : status && !status.model ? t.demo : null;

  return (
    <div className="chat">
      {searching && <SearchBox conversationId={conversationId} onPick={jumpTo} onClose={onSearchClose} />}
      {banner && (
        <p className="banner" role="status">
          {banner}
        </p>
      )}

      <div className="stage">
        <div className="viewport" ref={scroll.viewport} tabIndex={0} aria-label={t.messages} aria-busy={chat.jumping}>
          <div className={chat.jumping ? 'thread jumping' : 'thread'} ref={scroll.content}>
            {chat.status === 'loading' && <Skeleton />}
            {chat.status === 'error' && (
              <div className="load-error">
                <p>{t.loadFailed}</p>
                <button onClick={() => void chat.openLatest()}>{t.retry}</button>
              </div>
            )}
            {ready && !empty && (
              <PageEdge
                state={chat.older}
                more={chat.hasOlder}
                endText={t.start}
                retryText={t.retry}
                errorText={t.loadFailed}
                onRetry={() => void loadOlder(true)}
              />
            )}
            {ready && !chat.hasOlder && (
              <div className="message assistant">
                <Avatar />
                <div className="bubble">
                  <p>{t.greeting}</p>
                  <p>{t.greetingMore}</p>
                </div>
              </div>
            )}
            {empty && (
              <div className="message assistant">
                <Avatar />
                <div className="bubble common">
                  <p>{t.common}</p>
                  <ul>
                    {t.suggestions.map((text) => (
                      <li key={text}>
                        <button onClick={() => void chat.send(text)}>{text}</button>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
            {byDay(chat.items).map(({ day, messages }) => (
              <section key={day}>
                <DayMark date={messages[0].createdAt} />
                {messages.map((message) => (
                  <MessageItem
                    key={message.id}
                    message={message}
                    live={chat.live?.id === message.id ? chat.live : null}
                    highlighted={highlighted === message.id}
                    isLast={message.id === last?.id}
                    busy={chat.busy}
                    onRetry={chat.retry}
                  />
                ))}
              </section>
            ))}
            {ready && chat.hasNewer && (
              <PageEdge
                state={chat.newer}
                more
                retryText={t.retry}
                errorText={t.loadFailed}
                onRetry={() => void loadNewer(true)}
              />
            )}
            {!chat.hasNewer &&
              ready &&
              chat.outbox.map((m) => (
                <OutboxItem
                  key={m.clientMessageId}
                  message={m}
                  busy={chat.busy}
                  onResend={(content, id) => void chat.send(content, id)}
                  onDiscard={chat.discard}
                />
              ))}
          </div>
          {/* Inside the viewport, so that the wheel still scrolls while the pointer is on an arrow. */}
          <div className="signs">
            {showToStart && (
              <button className="sign" onClick={toStart} aria-label={t.toStart} title={t.toStart}>
                <ArrowUp size={18} strokeWidth={2.5} />
              </button>
            )}
            {showToEnd && (
              <button className={unseen ? 'sign unseen' : 'sign'} onClick={toEnd} aria-label={unseen ? t.toEndNew : t.toEnd} title={unseen ? t.toEndNew : t.toEnd}>
                <ArrowDown size={18} strokeWidth={2.5} />
              </button>
            )}
          </div>
        </div>
      </div>

      {chat.notice && (
        <p className="notice" role="alert">
          {errorText(t, chat.notice)}
        </p>
      )}
      <Composer
        conversationId={conversationId}
        visible={visible}
        busy={chat.busy}
        disabled={!ready || chat.jumping}
        onSend={chat.send}
        onStop={chat.stop}
      />
      {/* Screen readers get the finished reply once, not every word of the stream. */}
      <div className="visually-hidden" aria-live="polite">
        {announce && last?.role === 'assistant' && last.status === 'done' && answerText(last.content, false)}
      </div>
    </div>
  );
}

/** The strip above the first and below the last loaded message. Its height never changes. */
function PageEdge(props: {
  state: 'idle' | 'loading' | 'error';
  more: boolean;
  endText?: string;
  retryText: string;
  errorText: string;
  onRetry: () => void;
}) {
  return (
    <div className="page-edge">
      {props.state === 'error' ? (
        <>
          {props.errorText}{' '}
          <button className="text-button" onClick={props.onRetry}>
            {props.retryText}
          </button>
        </>
      ) : props.more ? (
        <div className="spinner" />
      ) : (
        props.endText
      )}
    </div>
  );
}

const dayOf = (iso: string) => new Date(iso).toDateString();

function byDay(items: Message[]) {
  const days: { day: string; messages: Message[] }[] = [];
  for (const message of items) {
    const day = dayOf(message.createdAt);
    if (days.at(-1)?.day === day) days.at(-1)!.messages.push(message);
    else days.push({ day, messages: [message] });
  }
  return days;
}

function DayMark({ date }: { date: string }) {
  const { t, lang } = useI18n();
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const day = dayOf(date);
  const text =
    day === new Date().toDateString()
      ? t.today
      : day === yesterday.toDateString()
        ? t.yesterday
        : new Date(date).toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric' });
  return (
    <div className="day">
      <span>{text}</span>
    </div>
  );
}

function Skeleton() {
  return (
    <div className="skeleton" aria-hidden="true">
      <i /> <i /> <i /> <i />
    </div>
  );
}

function useOnline() {
  return useSyncExternalStore(
    (notify) => {
      window.addEventListener('online', notify);
      window.addEventListener('offline', notify);
      return () => {
        window.removeEventListener('online', notify);
        window.removeEventListener('offline', notify);
      };
    },
    () => navigator.onLine,
  );
}
