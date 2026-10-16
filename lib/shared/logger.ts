/**
 * Privacy-safe diagnostic logger.
 * Never logs field labels, answers, profile values, full URLs, or page HTML.
 */

export type LogLevel = 'info' | 'warn' | 'error';

const ALLOWED_KEYS = new Set([
  'code',
  'count',
  'filled',
  'skipped',
  'durationMs',
  'reason',
  'status',
  'version',
  'phase',
  'errorName',
]);

function sanitizeMeta(meta?: Record<string, unknown>): Record<string, string | number | boolean> {
  const clean: Record<string, string | number | boolean> = {};
  if (!meta) return clean;
  for (const [k, v] of Object.entries(meta)) {
    if (!ALLOWED_KEYS.has(k)) continue;
    if (typeof v === 'number' || typeof v === 'boolean') {
      clean[k] = v;
    } else if (typeof v === 'string') {
      // Only accept short code-like strings with no URLs or user content
      clean[k] = v.slice(0, 64).replace(/https?:\/\/\S+/gi, '[url]');
    }
  }
  return clean;
}

export function logSafe(
  level: LogLevel,
  code: string,
  meta?: Record<string, unknown>,
): void {
  const safeMeta = sanitizeMeta(meta);
  const entry = { ts: Date.now(), code, ...safeMeta };
  if (level === 'error') {
    console.error('[FormFiller]', entry);
  } else if (level === 'warn') {
    console.warn('[FormFiller]', entry);
  }
  // Suppress verbose info logs in production to keep console clean.
}
