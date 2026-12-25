import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
import type { Message } from '../types';

interface Props {
  conversationId: string;
  onPick: (messageId: string) => void;
  onClose: () => void;
}

export function SearchBox({ conversationId, onPick, onClose }: Props) {
  const { t, lang } = useI18n();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Message[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults(null);
      return;
    }
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        setResults((await api.search(conversationId, q, abort.signal)).items);
        setFailed(false);
      } catch {
        if (!abort.signal.aborted) setFailed(true);
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [conversationId, query]);

  return (
    <div className="search" role="search" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="search-row">
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.search} aria-label={t.search} maxLength={100} autoFocus />
        <button className="icon-button" onClick={onClose} aria-label={t.searchClose}>
          <X size={20} />
        </button>
      </div>
      {failed && <p>{t.errors.offline}</p>}
      {!failed && results?.length === 0 && <p>{t.searchEmpty}</p>}
      {!failed && !!results?.length && (
        <ul>
          {results.map((m) => (
            <li key={m.id}>
              <button onClick={() => onPick(m.id)}>
                <small>
                  {m.role === 'user' ? t.you : t.bot},{' '}
                  {new Date(m.createdAt).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' })}
                </small>
                <span>{excerpt(m.content, query.trim())}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();

function excerpt(content: string, query: string) {
  const text = content.replace(/[*#>`]/g, '').replace(/\s+/g, ' ');
  const at = Math.max(0, plain(text).indexOf(plain(query)) - 30);
  return `${at > 0 ? '…' : ''}${text.slice(at, at + 120)}`;
}
