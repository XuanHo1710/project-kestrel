import type { Message, MessagePage } from '../types';

/**
 * The part of a conversation held in memory: always one unbroken run of messages.
 * It can touch the start, the end, both, or neither (after a jump into the middle).
 */
export interface MessageWindow {
  items: Message[];
  hasOlder: boolean;
  hasNewer: boolean;
}

/** Past this size, paging in one direction drops messages at the other end. */
export const MAX_ITEMS = 120;

const without = (items: Message[], known: Message[]) => {
  const ids = new Set(known.map((m) => m.id));
  return items.filter((m) => !ids.has(m.id));
};

export function prepend(win: MessageWindow, page: MessagePage, max = MAX_ITEMS): MessageWindow {
  const items = [...without(page.items, win.items), ...win.items];
  const trimmed = items.length > max;
  return {
    items: trimmed ? items.slice(0, max) : items,
    hasOlder: page.hasOlder,
    hasNewer: win.hasNewer || trimmed,
  };
}

export function append(win: MessageWindow, page: MessagePage, max = MAX_ITEMS): MessageWindow {
  const items = [...win.items, ...without(page.items, win.items)];
  const trimmed = items.length > max;
  return {
    items: trimmed ? items.slice(-max) : items,
    hasOlder: win.hasOlder || trimmed,
    hasNewer: page.hasNewer,
  };
}

/**
 * Puts a message in place. New ones are added only when the window touches the end:
 * anywhere else they would sit next to messages they do not follow.
 */
export function upsert(win: MessageWindow, message: Message): MessageWindow {
  if (win.items.some((m) => m.id === message.id)) {
    return { ...win, items: win.items.map((m) => (m.id === message.id ? message : m)) };
  }
  return win.hasNewer ? win : { ...win, items: [...win.items, message] };
}
