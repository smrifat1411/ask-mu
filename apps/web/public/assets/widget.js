/*
 * Ask MU on another website, with one line before </body>:
 *
 *   <script src="https://<Ask MU's address>/assets/widget.js" defer></script>
 *
 * Add data-lang="bn" for Bangla; otherwise it follows the page's own lang.
 *
 * The chat runs in an iframe from Ask MU's address, so the host page cannot read it and
 * Ask MU cannot read the host page. Ask MU allows the iframe only on the sites listed in
 * EMBED_ORIGINS (deploy/RUNBOOK.md). The button and its styles sit in a shadow root, so
 * the host's CSS cannot reach them, and the styles are a constructed sheet, so a host
 * Content Security Policy needs no 'unsafe-inline' for them.
 */
(() => {
  const script = document.currentScript;

  // Pasted twice, it still makes one button
  if (!script || document.querySelector('ask-mu-widget')) {
    return;
  }

  const origin = new URL(script.src).origin;
  const bangla = (script.dataset.lang || document.documentElement.lang || '')
    .toLowerCase()
    .startsWith('bn');

  const LABELS = bangla
    ? {
        open: 'Ask MU-কে প্রশ্ন করুন',
        close: 'Ask MU বন্ধ করুন',
        title: 'Ask MU চ্যাট',
      }
    : {
        open: 'Ask MU a question',
        close: 'Close Ask MU',
        title: 'Ask MU chat',
      };

  // Doel on the mascot plate, the same drawing as DoelMark in the app
  const DOEL = `<svg class="doel" viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="60" fill="#e3e6fb"/><g transform="translate(6 2) scale(.9)"><g fill="#14194b"><rect x="22" y="30" width="14" height="40" rx="7" transform="rotate(-30 29 68)"/><ellipse cx="60" cy="76" rx="32" ry="27"/><circle cx="70" cy="47" r="22"/></g><ellipse cx="66" cy="86" rx="22" ry="14" fill="#fff"/><ellipse cx="48" cy="76" rx="18" ry="11" fill="#0b0e2a" transform="rotate(-18 48 76)"/><rect x="36" y="73" width="22" height="5" rx="2.5" fill="#fff" transform="rotate(-18 47 75.5)"/><path d="M90 44 103 48.5 90 53Z" fill="#0b0e2a"/><circle cx="77" cy="43" r="6.5" fill="#fff"/><circle cx="78.5" cy="43.5" r="3.6" fill="#0b0e2a"/><circle cx="79.6" cy="42" r="1.3" fill="#fff"/><path d="M52 63Q68 71 86 61" fill="none" stroke="#ea1d22" stroke-width="4" stroke-linecap="round"/><path d="M54 101 52 110M66 102V110" stroke="#0b0e2a" stroke-width="3" stroke-linecap="round"/></g></svg>`;
  const CLOSE = `<svg class="close" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="#fff" stroke-width="2.25" stroke-linecap="round"/></svg>`;

  // Transform and opacity only; the panel leaves room for the button on a phone
  const CSS = `
    :host { all: initial; }
    button {
      position: fixed; right: 20px; bottom: calc(20px + env(safe-area-inset-bottom));
      z-index: 2147483000; display: grid; place-items: center;
      width: 60px; height: 60px; padding: 4px; border: 0; border-radius: 50%;
      background: #14194b; cursor: pointer; -webkit-tap-highlight-color: transparent;
      box-shadow: 0 6px 20px rgb(20 25 75 / .3);
      transition: transform 120ms ease-out;
      animation: pop 320ms cubic-bezier(.34, 1.56, .64, 1);
    }
    button:hover { transform: translateY(-2px); }
    button:active { transform: scale(.94); }
    button:focus-visible { outline: 3px solid #14194b; outline-offset: 3px; box-shadow: 0 0 0 3px #fff; }
    svg { display: block; width: 100%; height: 100%; }
    .close { display: none; width: 26px; height: 26px; }
    .open .doel { display: none; }
    .open .close { display: block; }
    iframe {
      position: fixed; right: 20px; bottom: calc(92px + env(safe-area-inset-bottom));
      z-index: 2147483000; width: 400px; height: min(640px, calc(100dvh - 112px));
      border: 0; border-radius: 20px; background: #fff; color-scheme: light;
      box-shadow: 0 12px 40px rgb(20 25 75 / .28);
      opacity: 0; visibility: hidden; transform: translateY(12px) scale(.98);
      transform-origin: bottom right;
      transition: opacity 200ms ease-out, transform 200ms ease-out, visibility 0s 200ms;
    }
    .open iframe { opacity: 1; visibility: visible; transform: none; transition-delay: 0s; }
    @media (max-width: 480px) {
      button { right: 16px; bottom: calc(16px + env(safe-area-inset-bottom)); width: 56px; height: 56px; }
      /* An iframe keeps its own 300 x 150 size under inset alone, so both are set */
      iframe {
        right: 8px; bottom: calc(84px + env(safe-area-inset-bottom));
        width: calc(100vw - 16px); height: calc(100dvh - 92px - env(safe-area-inset-bottom));
      }
    }
    @media (prefers-reduced-motion: reduce) {
      button, iframe { animation: none; transition: none; }
    }
    @keyframes pop { from { opacity: 0; transform: scale(.6); } }
  `;

  function start() {
    const host = document.createElement('ask-mu-widget');
    const root = host.attachShadow({ mode: 'open' });
    const sheet = new CSSStyleSheet();

    sheet.replaceSync(CSS);
    root.adoptedStyleSheets = [sheet];

    const panel = document.createElement('div');
    const button = document.createElement('button');
    let frame = null;

    button.type = 'button';
    button.innerHTML = DOEL + CLOSE;
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-label', LABELS.open);

    // The chat loads on the first open, so a page that never opens it pays only for this file
    button.addEventListener('click', () => {
      const open = !panel.classList.contains('open');

      if (!frame) {
        frame = document.createElement('iframe');
        frame.id = 'ask-mu-chat';
        frame.title = LABELS.title;
        frame.src = `${origin}${bangla ? '/bn' : ''}/embed`;
        button.setAttribute('aria-controls', frame.id);
        panel.prepend(frame);
      }

      panel.classList.toggle('open', open);
      button.setAttribute('aria-expanded', String(open));
      button.setAttribute('aria-label', open ? LABELS.close : LABELS.open);

      if (open) {
        frame.focus();
      }
    });

    // Escape on the button closes it. Inside the chat, keys stay in the iframe.
    button.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && panel.classList.contains('open')) {
        button.click();
      }
    });

    panel.append(button);
    root.append(panel);
    document.body.append(host);
  }

  if (document.body) {
    start();
  } else {
    document.addEventListener('DOMContentLoaded', start);
  }
})();
