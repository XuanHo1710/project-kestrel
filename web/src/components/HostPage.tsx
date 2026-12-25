import { useI18n } from '../i18n';
import type { Status } from '../types';

/** The page the widget sits on. It shows what the bot currently knows. */
export function HostPage({ status }: { status: Status | null }) {
  const { t, lang, toggle } = useI18n();
  const number = (n?: number) => (n === undefined ? '…' : n.toLocaleString(lang));
  const rows = [
    [t.hostArticles, number(status?.documents)],
    [t.hostChunks, number(status?.chunks)],
    [
      t.hostUpdated,
      status?.updatedAt
        ? new Date(status.updatedAt).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' })
        : status
          ? t.hostNever
          : '…',
    ],
    [t.hostModel, status ? (status.model ?? t.hostNoModel) : '…'],
  ];
  return (
    <div className="host">
      <header>
        <strong>OptiBot demo</strong>
        <button onClick={toggle}>{t.language}</button>
      </header>
      <main>
        <h2>{t.hostTitle}</h2>
        <p>{t.hostBody}</p>
        <dl>
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <p className="host-note">{t.hostNote}</p>
      </main>
    </div>
  );
}
