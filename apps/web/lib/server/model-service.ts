import 'server-only';

const MODEL_URL = process.env.MODEL_URL ?? 'http://127.0.0.1:8100';

// The service answers in about 100 ms, so this means a slow moment or trouble
const MODEL_TIMEOUT_MS = 2000;

// After hours with no question, both 2 s tries missed on the VPS (2026-11-16 to 19)
const RETRY_TIMEOUT_MS = 10_000;

// One slow answer must not read as "down" (one did on 2026-11-15, after a quiet night).
// The calls only compute, so asking twice is safe
export async function askModel<T>(path: string, body: object) {
  return postModel<T>(path, body, MODEL_TIMEOUT_MS).catch(() =>
    postModel<T>(path, body, RETRY_TIMEOUT_MS),
  );
}

async function postModel<T>(path: string, body: object, timeoutMs: number) {
  const response = await fetch(`${MODEL_URL}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    throw new Error(`Model service replied ${response.status}`);
  }

  return (await response.json()) as T;
}

// Reading a PDF or a page (Batch 19b) takes seconds, not milliseconds
const READ_TIMEOUT_MS = 60_000;

export async function readWithModel<T>(
  path: string,
  body: BodyInit,
  contentType: string,
) {
  const response = await fetch(`${MODEL_URL}${path}`, {
    method: 'POST',
    headers: { 'content-type': contentType },
    body,
    signal: AbortSignal.timeout(READ_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Model service replied ${response.status}`);
  }

  return (await response.json()) as T;
}
