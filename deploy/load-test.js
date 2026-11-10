// Load test (T8.7): NFR-PRF-01 (95% of chat answers within 2 s at 100 users) and
// NFR-PRF-03 (200 users with errors under 1%). Runs in k6 on the stack's own network:
//
//   docker run --rm --network askmu_default -v "$PWD/load-test.js:/test.js:ro" \
//     -e USERS=100 -e ACTION=<id> grafana/k6:1.3.0 run /test.js
//
// ACTION is the chat action's id, which changes with every build. From deploy/:
//   docker compose exec web node -p "Object.entries(require('./apps/web/.next/server/server-reference-manifest.json').node).find(([, a]) => a.exportedName === 'sendMessageAction')[0]"
//
// The request carries no router state, so the app renders the whole chat page into
// each reply as well (about 29 KB). A browser does not ask for that, so this test is
// harsher than real use.
//
// A user here sends a chat message 7 times in 10, opens the Notice Hub otherwise, and
// waits 3 to 7 seconds in between. The test goes to the app directly, not through Caddy:
// through Caddy every user would share this one machine's address, and the limiter
// allows an address 30 messages a minute. Each user gets an address of its own instead.

import { check, sleep } from 'k6';
import http from 'k6/http';
import { Rate } from 'k6/metrics';

// Share of chat replies that came with at least one approved row
const withRow = new Rate('chat_with_row');

const SITE = __ENV.SITE || 'http://web:3000';
const ACTION = __ENV.ACTION;
const USERS = Number(__ENV.USERS || 100);

// The three styles the chat answers in, over the topics people ask most
const QUESTIONS = [
  'What is the tuition fee for CSE?',
  'How many credits is the BBA programme?',
  'When does the library open?',
  'How do I apply for a scholarship?',
  'Who is the head of the English department?',
  'Is there a waiver for siblings?',
  'সিএসই এর টিউশন ফি কত?',
  'লাইব্রেরি কখন খোলে?',
  'ভর্তির শেষ তারিখ কবে?',
  'cse er tuition fee koto?',
  'library kokhon khola thake?',
  'scholarship kivabe pabo?',
];

export const options = {
  scenarios: {
    users: {
      executor: 'ramping-vus',
      stages: [
        { duration: '1m', target: USERS },
        { duration: '3m', target: USERS },
        { duration: '20s', target: 0 },
      ],
      gracefulRampDown: '10s',
    },
  },
  thresholds: {
    'http_req_duration{kind:chat}': ['p(95)<2000'],
    'checks{kind:chat}': ['rate>0.99'],
    http_req_failed: ['rate<0.01'],
  },
};

export function setup() {
  if (!ACTION) {
    throw new Error(
      'Set ACTION to the chat action id (see the top of this file)',
    );
  }
}

export default function () {
  const address = `10.${100 + Math.floor(__VU / 250)}.${__VU % 250}.1`;

  if (Math.random() < 0.7) {
    const text = QUESTIONS[Math.floor(Math.random() * QUESTIONS.length)];

    const reply = http.post(`${SITE}/chat`, JSON.stringify([{ text }]), {
      headers: {
        'Next-Action': ACTION,
        'Content-Type': 'text/plain;charset=UTF-8',
        Accept: 'text/x-component',
        'X-Forwarded-For': address,
      },
      tags: { kind: 'chat' },
    });

    // The body also carries the page, translations included, so only the action's own
    // line counts: "1:{...}". A refusal (rate limit) or an unknown error is still a 200.
    const line = reply.body
      ? reply.body.split('\n').find((l) => l.startsWith('1:'))
      : null;
    const result = line ? JSON.parse(line.slice(2)) : {};

    check(
      reply,
      {
        'chat answered': (r) =>
          r.status === 200 && result.data && !result.data.refused,
      },
      { kind: 'chat' },
    );
    withRow.add(Boolean(result.data && result.data.answers.length));
  } else {
    const page = http.get(`${SITE}/notices`, {
      headers: { 'X-Forwarded-For': address },
      tags: { kind: 'notices' },
    });

    check(
      page,
      { 'notice hub loaded': (r) => r.status === 200 },
      { kind: 'notices' },
    );
  }

  sleep(3 + Math.random() * 4);
}
