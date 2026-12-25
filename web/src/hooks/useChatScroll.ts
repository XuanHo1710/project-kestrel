import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

/** Closer than this to an edge, the next page is fetched before the reader gets there. */
const PRELOAD_PX = 600;
/** Closer than this to the end counts as "at the end". */
const END_PX = 48;
/** Farther than this from an edge, the arrow leading to it appears. */
const ARROW_PX = 240;

/** Where the reader should be once the new messages are on the page. */
export type Place = 'keep' | 'start' | 'end' | { message: string };
export type Commit = (place: Place, update: () => void) => void;

const smooth = (): ScrollBehavior =>
  matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';

/**
 * Everything about scroll position. The rules:
 * - At the end, follow the text as it is written, until the reader scrolls up.
 * - Anywhere else, never move what the reader is looking at, whatever is added or removed.
 */
export function useChatScroll() {
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const touching = useRef(false);
  const lastTop = useRef(0);
  /** An arrow was pressed and its smooth scroll is still running. */
  const gliding = useRef(false);
  /** Set by the owner: whether the last message is loaded, and what to do near an edge. */
  const endLoaded = useRef(true);
  const onEdge = useRef<(edge: 'older' | 'newer') => void>(() => {});
  const [position, setPosition] = useState({ farFromStart: false, farFromEnd: false, atEnd: true });

  const measure = useCallback(() => {
    const el = viewport.current;
    if (!el) return;
    const toEnd = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (el.scrollTop < lastTop.current - 1 && toEnd > 4) following.current = false;
    else if (toEnd < END_PX && endLoaded.current) following.current = true;
    lastTop.current = el.scrollTop;

    const next = {
      farFromStart: el.scrollTop > ARROW_PX,
      farFromEnd: toEnd > ARROW_PX,
      atEnd: toEnd < END_PX && endLoaded.current,
    };
    setPosition((old) =>
      old.farFromStart === next.farFromStart && old.farFromEnd === next.farFromEnd && old.atEnd === next.atEnd
        ? old
        : next,
    );
    if (el.scrollTop < PRELOAD_PX) onEdge.current('older');
    if (toEnd < PRELOAD_PX) onEdge.current('newer');
  }, []);

  const pinToEnd = useCallback(() => {
    const el = viewport.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);

  useEffect(() => {
    const el = viewport.current!;
    // Covers streaming text, late fonts, the phone keyboard opening and the window resizing.
    const observer = new ResizeObserver(() => {
      if (following.current && !touching.current) pinToEnd();
      measure();
    });
    observer.observe(el);
    observer.observe(content.current!);

    // Let go on the gesture itself: during a fast stream the next word would pin the view
    // again before the scroll event arrives.
    const onWheel = (e: WheelEvent) => {
      if (e.deltaY < 0 && el.scrollTop > 0) following.current = false;
      if (gliding.current) {
        // The browser ignores the wheel until a smooth scroll is over, so end it here.
        gliding.current = false;
        el.scrollTo({ top: el.scrollTop, behavior: 'instant' });
      }
    };
    const onScrollEnd = () => (gliding.current = false);
    const onTouchStart = () => {
      touching.current = true;
      gliding.current = false;
    };
    const onTouchEnd = () => {
      touching.current = false;
      measure();
    };
    el.addEventListener('scroll', measure, { passive: true });
    el.addEventListener('scrollend', onScrollEnd);
    el.addEventListener('wheel', onWheel, { passive: true });
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', measure);
      el.removeEventListener('scrollend', onScrollEnd);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [measure, pinToEnd]);

  /** Renders `update` and fixes the scroll position before the browser paints: no visible jump. */
  const commit = useCallback<Commit>(
    (place, update) => {
      const el = viewport.current;
      const anchor = el && place === 'keep' ? firstVisible(el) : null;
      flushSync(update);
      if (!el) return;

      if (place === 'end') {
        following.current = true;
        pinToEnd();
      } else if (place === 'keep') {
        if (following.current && endLoaded.current) pinToEnd();
        else if (anchor?.node.isConnected) {
          el.scrollTop += anchor.node.getBoundingClientRect().top - anchor.top;
        }
      } else {
        following.current = false;
        const node = place === 'start' ? null : el.querySelector<HTMLElement>(`[data-message="${place.message}"]`);
        el.scrollTop = node
          ? el.scrollTop +
            node.getBoundingClientRect().top -
            el.getBoundingClientRect().top -
            Math.max(16, (el.clientHeight - node.offsetHeight) / 2)
          : 0;
      }
      lastTop.current = el.scrollTop;
      measure();
    },
    [measure, pinToEnd],
  );

  const glide = useCallback((edge: 'start' | 'end') => {
    const el = viewport.current;
    if (!el) return;
    const behavior = smooth();
    following.current = edge === 'end';
    gliding.current = behavior === 'smooth';
    el.scrollTo({ top: edge === 'end' ? el.scrollHeight : 0, behavior });
  }, []);

  const jumpToEnd = useCallback(() => {
    following.current = true;
    pinToEnd();
    measure();
  }, [measure, pinToEnd]);

  return { viewport, content, position, commit, endLoaded, onEdge, glide, jumpToEnd };
}

function firstVisible(viewport: HTMLElement) {
  const edge = viewport.getBoundingClientRect().top;
  for (const node of viewport.querySelectorAll<HTMLElement>('[data-message]')) {
    const { top, bottom } = node.getBoundingClientRect();
    if (bottom > edge) return { node, top };
  }
  return null;
}
