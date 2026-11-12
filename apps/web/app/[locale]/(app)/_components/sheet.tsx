'use client';

import { useEffect, useId, useRef } from 'react';

import { X } from 'lucide-react';

import { ICON } from './ui';

/**
 * A sheet: a native modal dialog, so focus, Escape and the page behind are handled by the
 * browser. It rises from the foot on a phone and sits in the middle on a laptop.
 */
export function Sheet({
  open,
  onClose,
  title,
  closeLabel,
  children,
  ...props
}: React.PropsWithChildren<{
  open: boolean;
  onClose: () => void;
  title: string;
  closeLabel: string;
  'data-test'?: string;
}>) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const element = dialog.current;

    if (open && !element?.open) {
      element?.showModal();
    } else if (!open && element?.open) {
      element.close();
    }
  }, [open]);

  return (
    // The dialog has no padding of its own, so a click on it is a click on the backdrop
    <dialog
      aria-labelledby={titleId}
      className={
        'bg-surface-raised text-ink shadow-elev-3 backdrop:bg-scrim open:animate-rise m-0 mt-auto max-h-[88dvh] w-full max-w-none rounded-t-[22px] p-0 md:m-auto md:max-w-[480px] md:rounded-[22px]'
      }
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          event.currentTarget.close();
        }
      }}
      onClose={onClose}
      ref={dialog}
      {...props}
    >
      <div className={'flex flex-col gap-3 px-4 pt-2 pb-6'}>
        <div
          className={
            'bg-line-strong mx-auto mb-1 h-1 w-9 rounded-full md:hidden'
          }
        />

        <div className={'flex items-center justify-between gap-2'}>
          <h2 className={'text-lg leading-[26px] font-semibold'} id={titleId}>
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

        {open ? children : null}
      </div>
    </dialog>
  );
}
