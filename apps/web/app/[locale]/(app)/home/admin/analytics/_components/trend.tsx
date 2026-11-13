'use client';

import { useState } from 'react';

import { cn } from '@kit/ui/utils';

export type TrendBar = {
  // What the bar says when picked, also its accessible name
  label: string;
  answered: number;
  missed: number;
  other: number;
};

/**
 * Stacked columns: answered at the base, not answered above, the rest on top. Hover,
 * focus or a tap picks a bar and the line above reads it out; the latest is picked first.
 */
export function Trend({
  bars,
  top,
  ticks,
  axis,
}: {
  bars: TrendBar[];
  top: number;
  ticks: string[];
  axis: [string, string];
}) {
  const [picked, setPicked] = useState(bars.length - 1);
  const height = (value: number) => ({ height: `${(value / top) * 100}%` });

  return (
    <>
      <p
        aria-live={'polite'}
        className={'text-sm leading-5 font-semibold'}
        data-test={'analytics-readout'}
      >
        {bars[picked]?.label}
      </p>

      <div className={'relative mt-3.5 h-[148px]'}>
        <div
          aria-hidden
          className={
            'pointer-events-none absolute inset-0 flex flex-col justify-between'
          }
        >
          {ticks.map((tick, i) => (
            <span className={'border-line relative ml-[34px] border-t'} key={i}>
              <em
                className={
                  'text-ink-muted absolute -top-2 -left-[34px] w-7 text-right text-[11px] leading-[14px] not-italic tabular-nums'
                }
              >
                {tick}
              </em>
            </span>
          ))}
        </div>

        <div
          className={
            'absolute inset-y-0 right-0 left-[34px] flex items-end justify-around gap-0.5'
          }
        >
          {bars.map((bar, i) => (
            <button
              aria-label={bar.label}
              aria-pressed={i === picked}
              className={cn(
                'focus-visible:outline-ring flex h-full max-w-6 min-w-0 flex-1 cursor-pointer flex-col-reverse gap-0.5 rounded-t-[4px] focus-visible:outline-2 [&>i:last-child]:rounded-t-[4px]',
                i === picked && 'bg-surface-sunken',
              )}
              data-test={'analytics-bar'}
              key={i}
              onClick={() => setPicked(i)}
              onFocus={() => setPicked(i)}
              onPointerEnter={() => setPicked(i)}
              type={'button'}
            >
              {bar.answered ? (
                <i
                  className={'bg-chart-yes block'}
                  style={height(bar.answered)}
                />
              ) : null}
              {bar.missed ? (
                <i className={'bg-chart-no block'} style={height(bar.missed)} />
              ) : null}
              {bar.other ? (
                <i
                  className={'bg-chart-other block'}
                  style={height(bar.other)}
                />
              ) : null}
            </button>
          ))}
        </div>
      </div>

      <div
        className={
          'text-ink-muted flex justify-between pl-[34px] text-[11px] leading-[14px]'
        }
      >
        <span>{axis[0]}</span>
        <span>{axis[1]}</span>
      </div>
    </>
  );
}
