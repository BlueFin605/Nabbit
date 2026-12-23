// Test support (not shipped): finds token-like text in a recorded reply (BR6.1, NFR3.6, S6).
// The placeholder below is what the recording script writes in place of a secret.

export const PLACEHOLDER = '<REDACTED>';

const PATTERNS: { label: string; pattern: RegExp }[] = [
  { label: 'sign-in token (three-part)', pattern: /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/ },
  { label: 'three-part token', pattern: /\b(?=[A-Za-z0-9_.-]*\d)[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
  { label: 'Bearer value', pattern: /\bBearer\s+(?!<REDACTED>)\S+/i },
  { label: 'credential header value', pattern: /\b(authorization|set-cookie|cookie)\b["']?\s*[:=]\s*["']?(?!<REDACTED>)[^\s"',]+/i },
  { label: 'email address', pattern: /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/ },
];

const LONG_RUN = /[A-Za-z0-9]{32,}/g;

/** Returns what was found, as labels only (never the secret text itself). Empty means clean. */
export function scanForSecrets(text: string, knownProductIds: readonly string[]): string[] {
  const found: string[] = [];
  for (const { label, pattern } of PATTERNS) if (pattern.test(text)) found.push(label);
  const known = new Set(knownProductIds);
  for (const run of text.match(LONG_RUN) ?? []) {
    if (!known.has(run)) {
      found.push('unlisted long identifier');
      break;
    }
  }
  return found;
}
