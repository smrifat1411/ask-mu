import 'server-only';

const LIMIT = 30; // NFR-SEC-05
const WINDOW_MS = 60_000;

// 10,000 keys of at most 30 times each is a few MB, whatever an attacker sends
const MAX_KEYS = 10_000;

// NOTE: one process on one VPS, so memory holds this. It resets on a restart, and more
// than one process would need a shared counter.
const sent = new Map<string, number[]>();

export function allowMessage(key: string, now = Date.now()) {
  const recent = (sent.get(key) ?? []).filter((time) => now - time < WINDOW_MS);

  const allowed = recent.length < LIMIT;

  if (allowed) {
    recent.push(now);
  }

  // A Map keeps insertion order, so writing a key last leaves the idlest key first
  sent.delete(key);
  sent.set(key, recent);

  if (sent.size > MAX_KEYS) {
    sent.delete(sent.keys().next().value!);
  }

  return allowed;
}
