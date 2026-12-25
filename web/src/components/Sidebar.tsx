import { Pencil, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { useConversations } from '../hooks/useConversations';
import { useI18n } from '../i18n';
import type { Conversation } from '../types';

interface Props {
  conversations: ReturnType<typeof useConversations>;
  currentId: string;
  open: boolean;
  onClose: () => void;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDeleted: (id: string) => void;
}

export function Sidebar({ conversations, currentId, open, onClose, onSelect, onNew, onDeleted }: Props) {
  const { t } = useI18n();
  const { items, status, hasMore, load, rename, remove } = conversations;
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Conversation | null>(null);
  const list = useRef<HTMLDivElement>(null);

  // Next page when the end comes near, including when the first page does not fill the list.
  const maybeLoad = () => {
    const el = list.current;
    if (el && hasMore && status === 'idle' && el.scrollHeight - el.scrollTop - el.clientHeight < 200) void load(false);
  };
  useEffect(maybeLoad);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <>
      {open && <div className="scrim" onClick={onClose} />}
      <nav className={open ? 'sidebar open' : 'sidebar'} aria-label={t.conversations}>
        <div className="sidebar-head">
          <h2>{t.conversations}</h2>
          <button className="icon-button" onClick={onClose} aria-label={t.closeMenu}>
            <X size={20} />
          </button>
        </div>
        <button className="new-chat" onClick={onNew}>
          <Plus size={16} /> {t.newChat}
        </button>

        <div className="conversation-list" ref={list} onScroll={maybeLoad}>
          {items.map((c) => (
            <div key={c.id} className={c.id === currentId ? 'conversation current' : 'conversation'}>
              {editing === c.id ? (
                <RenameInput
                  title={c.title}
                  label={t.rename}
                  onDone={(title) => {
                    setEditing(null);
                    if (title && title !== c.title) void rename(c.id, title).catch(() => {});
                  }}
                />
              ) : (
                <>
                  <button
                    className="conversation-title"
                    aria-current={c.id === currentId ? 'page' : undefined}
                    onClick={() => onSelect(c.id)}
                    title={c.title}
                  >
                    {c.title}
                  </button>
                  <button className="icon-button" onClick={() => setEditing(c.id)} aria-label={`${t.rename}: ${c.title}`}>
                    <Pencil size={15} />
                  </button>
                  <button className="icon-button" onClick={() => setDeleting(c)} aria-label={`${t.delete}: ${c.title}`}>
                    <Trash2 size={15} />
                  </button>
                </>
              )}
            </div>
          ))}
          {status === 'loading' && <div className="spinner" />}
          {status === 'error' && (
            <button className="text-button" onClick={() => load(items.length === 0)}>
              {t.retry}
            </button>
          )}
          {status === 'idle' && items.length === 0 && <p className="sidebar-empty">{t.noConversations}</p>}
        </div>

      </nav>

      {deleting && (
        <DeleteDialog
          conversation={deleting}
          onClose={() => setDeleting(null)}
          onDelete={async () => {
            await remove(deleting.id);
            setDeleting(null);
            onDeleted(deleting.id);
          }}
        />
      )}
    </>
  );
}

function RenameInput({ title, label, onDone }: { title: string; label: string; onDone: (title: string | null) => void }) {
  const cancelled = useRef(false);
  return (
    <input
      className="rename"
      defaultValue={title}
      aria-label={label}
      maxLength={80}
      autoFocus
      onFocus={(e) => e.target.select()}
      onBlur={(e) => onDone(cancelled.current ? null : e.target.value.trim())}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Escape') {
          e.stopPropagation();
          cancelled.current = true;
        }
        if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
      }}
    />
  );
}

function DeleteDialog(props: { conversation: Conversation; onClose: () => void; onDelete: () => Promise<void> }) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog ref={dialog} onClose={props.onClose} aria-labelledby="delete-title">
      <h2 id="delete-title">{t.deleteTitle}</h2>
      <p className="dialog-name">{props.conversation.title}</p>
      <p>{failed ? t.errors.offline : t.deleteBody}</p>
      <div className="dialog-actions">
        <button onClick={() => dialog.current?.close()} autoFocus>
          {t.cancel}
        </button>
        <button className="danger" onClick={() => props.onDelete().catch(() => setFailed(true))}>
          {t.delete}
        </button>
      </div>
    </dialog>
  );
}
