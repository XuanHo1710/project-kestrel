import { Send, Square } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { storage } from '../lib/storage';

const MAX = 2000;

interface Props {
  conversationId: string;
  visible: boolean;
  busy: boolean;
  disabled: boolean;
  onSend: (text: string) => Promise<boolean>;
  onStop: () => void;
}

export function Composer({ conversationId, visible, busy, disabled, onSend, onStop }: Props) {
  const { t } = useI18n();
  const draftKey = `draft.${conversationId}`;
  const [text, setText] = useState(() => storage.get(draftKey) ?? '');
  const box = useRef<HTMLTextAreaElement>(null);
  const over = text.trim().length - MAX;
  const canSend = !!text.trim() && over <= 0 && !busy && !disabled;

  // A half-written question survives a reload and a look at another conversation.
  useEffect(() => storage.set(draftKey, text), [draftKey, text]);

  useLayoutEffect(() => {
    const el = box.current!;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`; // CSS sets the maximum.
  }, [text]);

  // On a phone, focusing would open the keyboard over the conversation.
  useEffect(() => {
    if (visible && matchMedia('(pointer: fine)').matches) box.current?.focus();
  }, [visible]);

  const submit = async () => {
    if (!canSend) return;
    const sent = text;
    setText('');
    if (!(await onSend(sent.trim()))) setText((now) => now || sent);
  };

  return (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <textarea
        ref={box}
        rows={1}
        value={text}
        placeholder={t.placeholder}
        aria-label={t.placeholder}
        aria-invalid={over > 0}
        enterKeyHint="enter"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          // isComposing: this Enter only confirms a word in a Vietnamese or Japanese keyboard.
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
          if (matchMedia('(pointer: coarse)').matches) return; // Phones have the send button.
          e.preventDefault();
          void submit();
        }}
      />
      {over > 0 && <span className="too-long">{t.tooLong(over)}</span>}
      {busy ? (
        <button type="button" className="send" onClick={onStop} aria-label={t.stop} title={t.stop}>
          <Square size={14} fill="currentColor" />
        </button>
      ) : (
        <button type="submit" className="send" disabled={!canSend} aria-label={t.send} title={t.send}>
          <Send size={19} />
        </button>
      )}
    </form>
  );
}
