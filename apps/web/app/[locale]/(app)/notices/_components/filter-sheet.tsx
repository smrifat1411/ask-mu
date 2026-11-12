'use client';

import { useState } from 'react';

import { ListFilter } from 'lucide-react';

import { cn } from '@kit/ui/utils';

import { Sheet } from '../../_components/sheet';
import { ICON } from '../../_components/ui';

/**
 * The filter button and its sheet. The form inside is a plain GET form; its navigation
 * remounts this, which closes the sheet.
 */
export function FilterSheet({
  label,
  title,
  closeLabel,
  active,
  className,
  children,
}: React.PropsWithChildren<{
  label: string;
  title: string;
  closeLabel: string;
  active: boolean;
  className?: string;
}>) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        aria-haspopup={'dialog'}
        aria-label={label}
        className={cn(
          'active:bg-brand-soft relative grid size-11 shrink-0 place-items-center rounded-full',
          className,
        )}
        data-test={'notice-filters-open'}
        onClick={() => setOpen(true)}
        type={'button'}
      >
        <ListFilter {...ICON} className={'size-5'} />

        {active ? (
          <span
            className={
              'bg-stamp absolute top-2.5 right-2.5 size-2 rounded-full'
            }
          />
        ) : null}
      </button>

      <Sheet
        closeLabel={closeLabel}
        onClose={() => setOpen(false)}
        open={open}
        title={title}
      >
        {children}
      </Sheet>
    </>
  );
}
