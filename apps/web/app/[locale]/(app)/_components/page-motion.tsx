import { ViewTransition } from 'react';

// Only a link that names its direction animates; tabs and refreshes swap at once
const BY_TYPE = {
  'nav-forward': 'nav-forward',
  'nav-back': 'nav-back',
  default: 'none',
};

/**
 * A screen that slides in and out when a link says which way: into a page from a chat
 * answer, and back. In each page, not the layout, because a layout stays mounted.
 */
export function PageMotion({ children }: React.PropsWithChildren) {
  return (
    <ViewTransition default={'none'} enter={BY_TYPE} exit={BY_TYPE}>
      {children}
    </ViewTransition>
  );
}
