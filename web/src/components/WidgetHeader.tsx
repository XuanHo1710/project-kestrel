import { History, Mail, Maximize2, Minimize2, Phone, Search, SquarePen, X } from 'lucide-react';
import { useI18n } from '../i18n';

const PHONE = '(832) 410-8132';
const EMAIL = 'support@optisigns.com';

interface Props {
  expanded: boolean;
  onHistory: () => void;
  onSearch: () => void;
  onExpand: () => void;
  onNew: () => void;
  onClose: () => void;
}

export function WidgetHeader({ expanded, onHistory, onSearch, onExpand, onNew, onClose }: Props) {
  const { t } = useI18n();
  const Expand = expanded ? Minimize2 : Maximize2;
  const expandLabel = expanded ? t.shrink : t.expand;
  return (
    <header className="head">
      <div className="head-row">
        <h1>{t.team}</h1>
        <button className="icon-button history" onClick={onHistory} aria-label={t.openMenu} title={t.openMenu}>
          <History size={19} />
        </button>
        <button className="icon-button" onClick={onSearch} aria-label={t.search} title={t.search}>
          <Search size={19} />
        </button>
        <button className="icon-button expand" onClick={onExpand} aria-label={expandLabel} title={expandLabel}>
          <Expand size={18} />
        </button>
        <button className="icon-button" onClick={onNew} aria-label={t.newChat} title={t.newChat}>
          <SquarePen size={19} />
        </button>
        <button className="icon-button close" onClick={onClose} aria-label={t.closeChat}>
          <X size={22} />
        </button>
      </div>
      <div className="contact">
        <p>{t.callUs}</p>
        <div>
          <a href={`tel:+1${PHONE.replace(/\D/g, '')}`}>
            <Phone size={14} aria-hidden="true" /> {PHONE}
          </a>
          <small>{t.phoneHours}</small>
        </div>
        <div>
          <a href={`mailto:${EMAIL}`}>
            <Mail size={14} aria-hidden="true" /> {EMAIL}
          </a>
          <small>{t.emailHours}</small>
        </div>
      </div>
      <svg className="wave" viewBox="0 0 412 26" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 19c62 9 128 8 203-5s143-17 209 4v8H0z" />
      </svg>
    </header>
  );
}
