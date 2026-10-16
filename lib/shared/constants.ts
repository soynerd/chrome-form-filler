export const EXTENSION_NAME = 'Form Filler';
export const EXTENSION_VERSION = '1.0.0';
export const SCHEMA_VERSION = 1;
export const BACKUP_FORMAT_VERSION = 1;

export const DB_NAME = 'form-filler-db';
export const DB_VERSION = 1;

export const DYNAMIC_CONTENT_SCRIPT_ID = 'form-filler-content';
export const CONTENT_SCRIPT_FILE = 'content-scripts/content.js';

export const SCORE_THRESHOLD = 85;
export const SCORE_LEAD_THRESHOLD = 15;
export const SCORE_MAX = 100;

export const SCORES = {
  EXACT_USER_MAPPING: 100,
  AUTOCOMPLETE_TOKEN: 95,
  EXACT_CANONICAL_OR_LEARNED: 85,
  PARTIAL_PHRASE: 50,
  ATTR_ONLY: 25,
  CONTEXT_BONUS: 10,
  INPUT_TYPE_BONUS: 5,
} as const;

export const LIMITS = {
  MAX_MESSAGE_BYTES: 256 * 1024,
  MAX_FIELDS_PER_SCAN: 250,
  MAX_OPTIONS_PER_FIELD: 120,
  MAX_OPTION_TEXT_LENGTH: 160,
  MAX_LABEL_LENGTH: 240,
  MAX_VALUE_LENGTH: 2000,
  MAX_CUSTOM_AUTO_LEARN_LENGTH: 200,
  MAX_CUSTOM_AUTO_LEARN_WORDS: 30,
  MAX_HISTORY_ENTRIES: 200,
  MAX_DEDUP_ENTRIES: 500,
  MAX_SCAN_TIME_BATCH_MS: 25,
  MUTATION_DEBOUNCE_MS: 180,
  FLOW_CANDIDATE_TTL_MS: 30 * 60 * 1000, // 30 minutes
  SUBMIT_INTENT_WINDOW_MS: 8_000,
  MAX_BACKUP_BYTES: 10 * 1024 * 1024, // 10 MB
  MIN_KDF_ITERATIONS: 100_000,
  DEFAULT_KDF_ITERATIONS: 600_000,
  MAX_KDF_ITERATIONS: 2_000_000,
  KDF_SALT_BYTES: 16,
  AES_IV_BYTES: 12,
  AES_TAG_BITS: 128,
} as const;

export const SESSION_KEYS = {
  FLOW_CANDIDATES: 'ff_flow_candidates_v1',
  TAB_STATUS: 'ff_tab_status_v1',
  PENDING_MANUAL_SAVES: 'ff_pending_saves_v1',
} as const;

export const DEFAULT_LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

export const PROTECTED_PROTOCOLS = new Set([
  'chrome:',
  'chrome-extension:',
  'chrome-search:',
  'chrome-untrusted:',
  'devtools:',
  'edge:',
  'brave:',
  'about:',
  'moz-extension:',
  'view-source:',
  'data:',
  'blob:',
  'javascript:',
  'file:',
  'resource:',
]);

export const BLOCKED_HOSTNAMES = new Set([
  'chrome.google.com',
  'chromewebstore.google.com',
  'microsoftedge.microsoft.com',
  'addons.mozilla.org',
  'accounts-static.cdn.mozilla.net',
]);
