import 'server-only';

const MODEL_URL = process.env.MODEL_URL ?? 'http://127.0.0.1:8100';

// The service answers in milliseconds, so this only ever means it is in trouble
const MODEL_TIMEOUT_MS = 2000;

export async function askModel<T>(path: string, body: object) {
  const response = await fetch(`${MODEL_URL}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(MODEL_TIMEOUT_MS),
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
