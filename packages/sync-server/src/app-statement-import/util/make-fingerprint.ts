import { createHash } from 'node:crypto';

// Stable fingerprint for dedup. Using SHA-1 truncated to 16 hex chars is
// plenty for our size; we're not doing crypto — just collision resistance
// within one account's transactions.
export function makeFingerprint(parts: Array<string | number>): string {
  const hash = createHash('sha1');
  for (const p of parts) {
    hash.update(String(p));
    hash.update('\u0001'); // unlikely separator
  }
  return hash.digest('hex').slice(0, 16);
}
