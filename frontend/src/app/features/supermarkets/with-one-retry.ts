/**
 * The one retry of the check (PD1, NFR1.1): run the call; if it answers `too-slow` or `unreachable` (the shared
 * package folds timeout into the first, and offline and blocked into the second), run it once more, but only while
 * the attempt is still the latest. Every other answer is returned at once. Pure; exported for U6's own repeat-safe reads.
 */
const RETRIED = new Set(['too-slow', 'unreachable']);

export async function withOneRetry<T extends { outcome: string }>(call: () => Promise<T>, isCurrent: () => boolean = () => true): Promise<T> {
  const first = await call();
  if (!RETRIED.has(first.outcome) || !isCurrent()) return first;
  return call();
}
