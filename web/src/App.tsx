import { MessageCircle, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChatPane } from './components/ChatPane';
import { HostPage } from './components/HostPage';
import { Sidebar } from './components/Sidebar';
import { WidgetHeader } from './components/WidgetHeader';
import { useConversations } from './hooks/useConversations';
import { useI18n } from './i18n';
import { api } from './lib/api';
import { storage, uuid } from './lib/storage';
import type { Status } from './types';

const fromHash = () => location.hash.match(/^#\/c\/([0-9a-f-]{36})$/)?.[1];

/** The address names the conversation, so reload, back and bookmarks work. */
function useCurrentConversation() {
  const [current, setCurrent] = useState(() => {
    const id = fromHash() ?? storage.get('last');
    return id ? { id, isNew: false } : { id: uuid(), isNew: true };
  });
  useEffect(() => {
    if (current.isNew) {
      if (location.hash) history.pushState(null, '', location.pathname);
    } else {
      storage.set('last', current.id);
      if (fromHash() !== current.id) history.pushState(null, '', `#/c/${current.id}`);
    }
  }, [current]);
  useEffect(() => {
    const onHash = () => {
      const id = fromHash();
      setCurrent((old) => (id ? (id === old.id ? old : { id, isNew: false }) : { id: uuid(), isNew: true }));
    };
    window.addEventListener('popstate', onHash);
    return () => window.removeEventListener('popstate', onHash);
  }, []);
  return [current, setCurrent] as const;
}

export function App() {
  const [current, setCurrent] = useCurrentConversation();
  const conversations = useConversations();
  const { touch } = conversations;
  const { t } = useI18n();
  const [open, setOpen] = useState(() => storage.get('closed') !== '1');
  const [expanded, setExpanded] = useState(() => storage.get('expanded') === '1');
  const [menuOpen, setMenuOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  /** A reply ended while the widget was closed. */
  const [hasNews, setHasNews] = useState(false);
  const launcher = useRef<HTMLButtonElement>(null);
  const [status, setStatus] = useState<Status | null>(null);

  useEffect(() => {
    api.status().then(setStatus, () => {});
  }, []);

  useEffect(() => {
    storage.set('closed', open ? null : '1');
    if (open) setHasNews(false);
  }, [open]);
  useEffect(() => storage.set('expanded', expanded ? '1' : null), [expanded]);

  const close = () => {
    setOpen(false);
    launcher.current?.focus();
  };
  const closeSearch = useCallback(() => setSearching(false), []);
  const markNews = useCallback(() => setHasNews(true), []);

  const startNew = useCallback(() => {
    storage.set('last', null);
    setSearching(false);
    setCurrent({ id: uuid(), isNew: true });
    setMenuOpen(false);
  }, [setCurrent]);

  const { id } = current;
  const onSent = useCallback(
    (text: string) => {
      touch(id, text);
      // Same id, so the pane stays mounted and the reply keeps streaming.
      setCurrent((c) => (c.id === id && c.isNew ? { id, isNew: false } : c));
    },
    [id, setCurrent, touch],
  );

  const launcherLabel = open ? t.closeChat : hasNews ? t.openChatNew : t.openChat;
  return (
    <>
      <HostPage status={status} />
      {/* Closed means hidden, not removed: a reply in progress goes on. */}
      <section className={`widget${open ? ' open' : ''}${expanded ? ' expanded' : ''}`} aria-label="OptiBot" inert={!open}>
        <WidgetHeader
          expanded={expanded}
          onHistory={() => setMenuOpen((o) => !o)}
          onSearch={() => setSearching((s) => !s)}
          onExpand={() => setExpanded((e) => !e)}
          onNew={startNew}
          onClose={close}
        />
        <div className="body">
          <Sidebar
            conversations={conversations}
            currentId={id}
            open={menuOpen}
            onClose={() => setMenuOpen(false)}
            onSelect={(next) => {
              if (next !== id) setCurrent({ id: next, isNew: false });
              setMenuOpen(false);
              setSearching(false);
            }}
            onNew={startNew}
            onDeleted={(deleted) => deleted === id && startNew()}
          />
          <ChatPane
            key={id}
            conversationId={id}
            isNew={current.isNew}
            visible={open}
            status={status}
            searching={searching}
            onSearchClose={closeSearch}
            onSent={onSent}
            onMissing={startNew}
            onHiddenReply={markNews}
          />
        </div>
      </section>
      <button
        ref={launcher}
        className={`launcher${open ? ' open' : ''}${hasNews ? ' news' : ''}`}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={launcherLabel}
        title={launcherLabel}
      >
        {open ? <X size={28} /> : <MessageCircle size={27} />}
      </button>
    </>
  );
}
