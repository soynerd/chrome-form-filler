import { BLOCKED_HOSTNAMES, DEFAULT_LOCAL_HOSTNAMES, PROTECTED_PROTOCOLS } from './constants';

export interface ParsedOriginInfo {
  valid: boolean;
  origin: string;
  protocol: 'https:' | 'http:' | 'other';
  hostname: string;
  isLocalhost: boolean;
  isBlockedBrowserPage: boolean;
  matchPattern: string;
}

export function parseOriginInfo(rawUrl: string | undefined | null): ParsedOriginInfo {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return invalidOrigin();
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return invalidOrigin();
  }

  if (PROTECTED_PROTOCOLS.has(parsed.protocol)) {
    return {
      valid: false,
      origin: '',
      protocol: 'other',
      hostname: parsed.hostname,
      isLocalhost: false,
      isBlockedBrowserPage: true,
      matchPattern: '',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return invalidOrigin();
  }

  if (!parsed.hostname) {
    return invalidOrigin();
  }

  const normalizedHost = parsed.hostname.toLowerCase();
  const isBlockedWebStore =
    BLOCKED_HOSTNAMES.has(normalizedHost) &&
    !(normalizedHost === 'chrome.google.com' && !parsed.pathname.startsWith('/webstore'));

  if (isBlockedWebStore) {
    return {
      valid: false,
      origin: parsed.origin,
      protocol: parsed.protocol,
      hostname: normalizedHost,
      isLocalhost: false,
      isBlockedBrowserPage: true,
      matchPattern: '',
    };
  }

  const isLocalhost = DEFAULT_LOCAL_HOSTNAMES.has(normalizedHost);
  const origin = parsed.origin;
  return {
    valid: true,
    origin,
    protocol: parsed.protocol,
    hostname: normalizedHost,
    isLocalhost,
    isBlockedBrowserPage: false,
    matchPattern: `${origin}/*`,
  };
}

function invalidOrigin(): ParsedOriginInfo {
  return {
    valid: false,
    origin: '',
    protocol: 'other',
    hostname: '',
    isLocalhost: false,
    isBlockedBrowserPage: true,
    matchPattern: '',
  };
}

export function normalizeOriginString(origin: string): string | null {
  try {
    const u = new URL(origin);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (!u.hostname) return null;
    return u.origin;
  } catch {
    return null;
  }
}

export function originToMatchPattern(origin: string): string | null {
  const normalized = normalizeOriginString(origin);
  if (!normalized) return null;
  return `${normalized}/*`;
}

export function isSameOrigin(a: string, b: string): boolean {
  const na = normalizeOriginString(a);
  const nb = normalizeOriginString(b);
  return na !== null && na === nb;
}

export function makeFramePairKey(topOrigin: string, frameOrigin: string): string {
  return `${topOrigin}|${frameOrigin}`;
}

export function isOpaqueOrigin(origin: string | undefined | null): boolean {
  return !origin || origin === 'null' || normalizeOriginString(origin) === null;
}

export function describeOriginProtocol(origin: string): 'https' | 'http' | 'other' {
  if (origin.startsWith('https://')) return 'https';
  if (origin.startsWith('http://')) return 'http';
  return 'other';
}
