'use client';

import { useEffect, useRef } from 'react';

const SPLIT = '(min-width: 1024px)';

/**
 * Opening a notice reloads the laptop split, and the list starts at the top again. This
 * scrolls the open notice's card back into view. Phones show the list alone, so not there.
 */
export function KeepInView() {
  const mark = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (window.matchMedia(SPLIT).matches) {
      mark.current?.parentElement?.scrollIntoView({ block: 'nearest' });
    }
  }, []);

  return <span hidden ref={mark} />;
}
