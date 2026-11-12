'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';

import dynamic from 'next/dynamic';

import { cn } from '@kit/ui/utils';

// The renderer is self-hosted because the player's CDN default breaks the CSP. It must match
// the installed @lottiefiles/dotlottie-web (pinned through dotlottie-react in the catalog):
// copy dist/dotlottie-player.wasm again, under the new version, on an upgrade.
const WASM_URL = '/assets/lottie/dotlottie-player-0.82.1.wasm';

// Loaded on the client only, so the 1.2 MB renderer never blocks the first paint
const Player = dynamic(
  () =>
    import('@lottiefiles/dotlottie-react').then((module) => {
      module.setWasmUrl(WASM_URL);

      return module.DotLottieReact;
    }),
  { ssr: false },
);

// Each animation's still frame for reduced motion, from design/doel_lottie.py
const REST_FRAME = {
  greet: 0,
  think: 24,
  empty: 0,
  success: 26,
  offline: 20,
  idle: 0,
};

const LOOPS: Record<DoelMood, { loop: boolean; loopCount?: number }> = {
  greet: { loop: false },
  think: { loop: true },
  empty: { loop: false },
  success: { loop: false },
  offline: { loop: true, loopCount: 3 },
  idle: { loop: true },
};

export type DoelMood = keyof typeof REST_FRAME;

// Each file is fetched once per page and kept, so a reply while offline still animates,
// and a failed fetch is handled here: the still mark simply stays
const files = new Map<DoelMood, Promise<ArrayBuffer>>();

function loadFile(mood: DoelMood) {
  let file = files.get(mood);

  if (!file) {
    file = fetch(`/assets/lottie/doel-${mood}.lottie`).then((response) => {
      if (!response.ok) {
        throw new Error(`Doel ${mood}: ${response.status}`);
      }

      return response.arrayBuffer();
    });

    file.catch(() => files.delete(mood));
    files.set(mood, file);
  }

  return file;
}

/**
 * Fetches the renderer and these animations ahead, so the first message's thinking Doel
 * plays at once: fetched on demand, the reply often arrived before the animation did.
 */
export function preloadDoel(moods: DoelMood[]) {
  void import('@lottiefiles/dotlottie-react').then((module) =>
    module.setWasmUrl(WASM_URL),
  );

  for (const mood of moods) {
    loadFile(mood).catch(() => undefined);
  }
}

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

function useReducedMotion() {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia(REDUCED_MOTION);

      query.addEventListener('change', onChange);

      return () => query.removeEventListener('change', onChange);
    },
    () => window.matchMedia(REDUCED_MOTION).matches,
    () => true,
  );
}

/** Doel, the Ask MU bird: fixed colours, always on the mascot plate. */
export function DoelMark({ className }: { className?: string }) {
  return (
    <svg aria-hidden className={className} viewBox={'0 0 120 120'}>
      <g fill={'#14194b'}>
        <rect
          height={40}
          rx={7}
          transform={'rotate(-30 29 68)'}
          width={14}
          x={22}
          y={30}
        />
        <ellipse cx={60} cy={76} rx={32} ry={27} />
        <circle cx={70} cy={47} r={22} />
      </g>
      <ellipse cx={66} cy={86} fill={'#ffffff'} rx={22} ry={14} />
      <ellipse
        cx={48}
        cy={76}
        fill={'#0b0e2a'}
        rx={18}
        ry={11}
        transform={'rotate(-18 48 76)'}
      />
      <rect
        fill={'#ffffff'}
        height={5}
        rx={2.5}
        transform={'rotate(-18 47 75.5)'}
        width={22}
        x={36}
        y={73}
      />
      <path d={'M90 44 103 48.5 90 53Z'} fill={'#0b0e2a'} />
      <circle cx={77} cy={43} fill={'#ffffff'} r={6.5} />
      <circle cx={78.5} cy={43.5} fill={'#0b0e2a'} r={3.6} />
      <circle cx={79.6} cy={42} fill={'#ffffff'} r={1.3} />
      <path
        d={'M52 63Q68 71 86 61'}
        fill={'none'}
        stroke={'#ea1d22'}
        strokeLinecap={'round'}
        strokeWidth={4}
      />
      <path
        d={'M54 101 52 110M66 102V110'}
        stroke={'#0b0e2a'}
        strokeLinecap={'round'}
        strokeWidth={3}
      />
    </svg>
  );
}

/**
 * One of Doel's animations. The still mark shows until the player has loaded, and under
 * reduced motion the animation holds its rest frame instead of playing. `then` follows a
 * one-time animation, so the greeting settles into idle instead of freezing.
 */
export function DoelLottie({
  mood,
  then,
  className,
}: {
  mood: DoelMood;
  then?: DoelMood;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const [data, setData] = useState<ArrayBuffer | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let live = true;

    loadFile(mood)
      .then((file) => live && setData(file.slice(0)))
      .catch(() => undefined);

    return () => {
      live = false;
    };
  }, [mood]);

  return (
    <span
      aria-hidden
      className={cn('relative inline-grid shrink-0', className)}
      data-mood={mood}
      data-test={'doel'}
    >
      {loaded ? null : <DoelMark className={'absolute inset-0 size-full'} />}

      {data ? (
        <Player
          autoplay={!reduced}
          className={'size-full'}
          dotLottieRefCallback={(player) => {
            player?.addEventListener('load', () => {
              if (reduced) {
                player.setFrame(REST_FRAME[mood]);
              }

              setLoaded(true);
            });

            // The same canvas loads the next animation, so nothing flashes between them;
            // both start and end on the rest pose
            if (then && !reduced) {
              player?.addEventListener('complete', () =>
                loadFile(then)
                  .then((file) =>
                    player.load({
                      data: file.slice(0),
                      autoplay: true,
                      ...LOOPS[then],
                    }),
                  )
                  .catch(() => undefined),
              );
            }
          }}
          data={data}
          {...LOOPS[mood]}
        />
      ) : null}
    </span>
  );
}
