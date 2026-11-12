'use client';

import { useRef } from 'react';

import { ListFilter, X } from 'lucide-react';

import { cn } from '@kit/ui/utils';

const ICON = { 'aria-hidden': true, strokeWidth: 1.75 } as const;

/**
 * The filter button and its sheet: a native modal dialog, so focus, Escape and the page
 * behind are handled by the browser. It rises from the foot on a phone and sits in the
 * middle on a laptop. The form inside is a plain GET form; its navigation remounts this.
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
  const dialog = useRef<HTMLDialogElement>(null);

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
        onClick={() => dialog.current?.showModal()}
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

      {/* The dialog has no padding of its own, so a click on it is a click on the backdrop */}
      <dialog
        aria-labelledby={'notice-filters-title'}
        className={
          'bg-surface-raised text-ink shadow-elev-3 backdrop:bg-scrim open:animate-rise m-0 mt-auto max-h-[88dvh] w-full max-w-none rounded-t-[22px] p-0 md:m-auto md:max-w-[480px] md:rounded-[22px]'
        }
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            event.currentTarget.close();
          }
        }}
        ref={dialog}
      >
        <div className={'flex flex-col gap-3 px-4 pt-2 pb-6'}>
          <div
            className={
              'bg-line-strong mx-auto mb-1 h-1 w-9 rounded-full md:hidden'
            }
          />

          <div className={'flex items-center justify-between gap-2'}>
            <h2
              className={'text-lg leading-[26px] font-semibold'}
              id={'notice-filters-title'}
            >
              {title}
            </h2>

            <button
              aria-label={closeLabel}
              className={
                'active:bg-brand-soft grid size-11 place-items-center rounded-full'
              }
              onClick={() => dialog.current?.close()}
              type={'button'}
            >
              <X {...ICON} className={'size-5'} />
            </button>
          </div>

          {children}
        </div>
      </dialog>
    </>
  );
}
