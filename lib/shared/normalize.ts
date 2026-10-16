/**
 * Unicode-safe normalization helpers for labels, option text, fingerprints,
 * identifiers, URLs, and partial dates.
 */

const REQUIRED_MARKER_RE = /\(\s*(required|optional|mandatory|if applicable)\s*\)|\[\s*(required|optional)\s*\]/gi;
const GENERATED_SUFFIX_RE = /(?:[-_:]|^)(?:r[0-9a-z]+|[a-f0-9]{8,}|[0-9]{4,}|uuid[-_a-z0-9]+)$/i;
const REACT_ID_RE = /:r[0-9a-z]+:/gi;
const TRAILING_PUNCT_RE = /[*†‡:：]+$/g;
const LEADING_NUM_RE = /^\s*\d{1,2}\s*[.)]\s+/;
const INVISIBLE_RE = /[\u200B-\u200D\uFEFF]/g;

/**
 * Normalizes a human-visible label while preserving meaningful words,
 * qualifiers ("previous", "current", "end", "employer", etc.), and Unicode letters.
 */
export function normalizeLabel(raw: string): string {
  if (!raw) return '';
  let text = raw.normalize('NFKC').replace(INVISIBLE_RE, '');
  text = text.replace(REQUIRED_MARKER_RE, ' ');
  text = text.replace(LEADING_NUM_RE, '');
  text = text.replace(TRAILING_PUNCT_RE, '');
  text = text.replace(/\brequired\s*$/i, '');
  // Collapse punctuation separators to spaces, keeping apostrophes/hyphens meaningful
  text = text
    .toLowerCase()
    .replace(/[/\\|•·]/g, ' ')
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Remove stray surrounding punctuation
  text = text.replace(/^[-'\s]+|[-'\s]+$/g, '').trim();
  return text;
}

/**
 * Normalizes a technical attribute (name, id, data-testid) by stripping
 * generated React/framework IDs and converting camelCase/snake_case to words.
 */
export function normalizeIdentifier(raw: string): string {
  if (!raw) return '';
  let text = raw.normalize('NFKC').replace(INVISIBLE_RE, '');
  text = text.replace(REACT_ID_RE, ' ');
  text = text.replace(GENERATED_SUFFIX_RE, '');
  // Split camelCase and PascalCase
  text = text.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
  text = text.replace(/[._[\]-]+/g, ' ');
  text = text.replace(/\b(?:input|field|ctrl|control|txt|el|elem|formfield|formcontrol)\b/gi, ' ');
  text = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text;
}

/**
 * Produces a stable fingerprint for user-approved mappings and deduplication.
 * Uses only normalized label + optional section, never raw HTML or page secrets.
 */
export function computeLabelFingerprint(label: string, section = 'general'): string {
  const normLabel = normalizeLabel(label);
  const normSection = normalizeLabel(section) || 'general';
  return `${normSection}::${normLabel}`;
}

export function normalizeOptionText(raw: string): string {
  if (!raw) return '';
  return raw
    .normalize('NFKC')
    .replace(INVISIBLE_RE, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s+-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeValueForComparison(raw: string): string {
  return raw.normalize('NFKC').replace(INVISIBLE_RE, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

export function countWords(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function parseYesNoPolarity(raw: string): 'yes' | 'no' | null {
  const norm = normalizeOptionText(raw);
  if (norm === 'yes' || norm === 'y' || norm === 'true' || norm === 'agree' || norm === 'si' || norm === 'sí') {
    return 'yes';
  }
  if (norm === 'no' || norm === 'n' || norm === 'false' || norm === 'disagree') {
    return 'no';
  }
  return null;
}

export interface PartialDateValue {
  year?: string;
  month?: string;
  day?: string;
  raw?: string;
}

/**
 * Formats a partial date preserving precision (never fabricates missing month or day!).
 */
export function formatPartialDateForInput(
  date: PartialDateValue | undefined,
  inputType: string,
): string | null {
  if (!date) return null;
  const year = date.year?.trim();
  const month = date.month?.trim();
  const day = date.day?.trim();

  if (year && !/^\d{4}$/.test(year)) return null;
  if (month && !/^(0?[1-9]|1[0-2])$/.test(month)) return null;
  if (day && !/^(0?[1-9]|[12]\d|3[01])$/.test(day)) return null;

  const mm = month ? month.padStart(2, '0') : undefined;
  const dd = day ? day.padStart(2, '0') : undefined;

  if (inputType === 'date') {
    // HTML date input strictly requires YYYY-MM-DD — never fabricate missing parts!
    if (year && mm && dd) return `${year}-${mm}-${dd}`;
    return null;
  }

  if (inputType === 'month') {
    if (year && mm) return `${year}-${mm}`;
    return null;
  }

  if (inputType === 'number') {
    if (year && !mm && !dd) return year;
    return null;
  }

  // Plain text input preserves exact precision
  if (year && mm && dd) return `${year}-${mm}-${dd}`;
  if (year && mm) return `${year}-${mm}`;
  if (year) return year;
  if (date.raw?.trim()) return date.raw.trim();
  return null;
}

/**
 * Parses a user-entered date string while keeping exact precision.
 */
export function parsePartialDateInput(raw: string): PartialDateValue | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const ymd = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(trimmed);
  if (ymd) {
    const [, y, m, d] = ymd;
    if (y && m && d) {
      const mNum = Number(m);
      const dNum = Number(d);
      if (mNum >= 1 && mNum <= 12 && dNum >= 1 && dNum <= 31) {
        return { year: y, month: m.padStart(2, '0'), day: d.padStart(2, '0') };
      }
    }
  }

  const ym = /^(\d{4})[-/](\d{1,2})$/.exec(trimmed);
  if (ym) {
    const [, y, m] = ym;
    if (y && m) {
      const mNum = Number(m);
      if (mNum >= 1 && mNum <= 12) {
        return { year: y, month: m.padStart(2, '0') };
      }
    }
  }

  const yOnly = /^(\d{4})$/.exec(trimmed);
  if (yOnly && yOnly[1]) {
    return { year: yOnly[1] };
  }

  return { raw: trimmed };
}

export function normalizeUrlValue(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > 500) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return u.href;
  } catch {
    return null;
  }
}

export function isValidUrlInput(raw: string): boolean {
  return normalizeUrlValue(raw) !== null;
}

export function isValidEmailValue(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

export function sanitizeIdSegment(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 48);
}

export function makeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${rand}`;
}

export function byteLength(str: string): number {
  return new TextEncoder().encode(str).length;
}
