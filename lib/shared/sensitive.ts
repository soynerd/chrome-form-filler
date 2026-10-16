import { LIMITS } from './constants';
import { countWords, normalizeIdentifier, normalizeLabel } from './normalize';

export type SensitiveReason =
  | 'password'
  | 'otp-or-recovery'
  | 'payment-or-banking'
  | 'government-id'
  | 'health-or-biometric'
  | 'demographic-protected'
  | 'immigration-or-sponsorship'
  | 'compensation'
  | 'legal-or-consent'
  | 'signature'
  | 'file-upload'
  | 'essay-or-confidential'
  | 'sensitive-value-pattern'
  | 'not-in-allowlist';

export interface SensitiveCheckInput {
  inputType?: string;
  autocomplete?: string;
  label?: string;
  name?: string;
  id?: string;
  placeholder?: string;
  ariaLabel?: string;
  legend?: string;
  sectionHeading?: string;
  role?: string;
}

export interface SensitiveCheckResult {
  sensitive: boolean;
  reason?: SensitiveReason;
}

const SENSITIVE_AUTOCOMPLETE_RE =
  /^(?:current-password|new-password|one-time-code|cc-name|cc-given-name|cc-additional-name|cc-family-name|cc-number|cc-exp|cc-exp-month|cc-exp-year|cc-csc|cc-type|bday|bday-day|bday-month|bday-year|sex)$/i;

const RULES: ReadonlyArray<{ reason: SensitiveReason; pattern: RegExp }> = [
  {
    reason: 'password',
    pattern: /\b(?:password|passwd|passphrase|pwd|confirm\s*pass|secret\s*key|api\s*key|access\s*token|private\s*key|bearer\s*token|auth\s*token)\b/i,
  },
  {
    reason: 'otp-or-recovery',
    pattern: /\b(?:otp|one[\s-]*time\s*(?:code|password)|2fa|mfa|totp|verification\s*code|security\s*code|auth(?:enticator)?\s*code|recovery\s*(?:code|answer|question|phrase)|security\s*question|pin\s*code|passcode|seed\s*phrase|mnemonic)\b/i,
  },
  {
    reason: 'payment-or-banking',
    pattern: /\b(?:credit\s*card|debit\s*card|card\s*number|cardholder|cvv|cvc|csc|expir(?:y|ation)\s*date|routing\s*number|iban|swift\s*code|bic\s*code|sort\s*code|ifsc|bank\s*account|checking\s*account|savings\s*account|account\s*number|billing\s*card|payment\s*info|stripe|paypal\s*password)\b/i,
  },
  {
    reason: 'government-id',
    pattern: /\b(?:ssn|social\s*security|national\s*insurance|nin\b|national\s*id|tax\s*(?:id|number|identification)|tin\b|ein\b|pan\s*(?:number|card)|aadhaa?r|passport(?:\s*number)?|driver(?:'s|s)?\s*licen[cs]e|state\s*id|government\s*id|voter\s*id|green\s*card\s*number|alien\s*registration|medicare\s*number|sin\b)\b/i,
  },
  {
    reason: 'health-or-biometric',
    pattern: /\b(?:medical|health\s*(?:condition|history|insurance)|disability|disabled|handicap|allerg(?:y|ies)|vaccin(?:e|ation)|medication|diagnosis|prescription|pregnancy|pregnant|mental\s*health|blood\s*type|biometric|fingerprint|face\s*id|accommodation\s*request)\b/i,
  },
  {
    reason: 'demographic-protected',
    pattern: /\b(?:gender|pronouns?|sex\b|sexual\s*orientation|lgbtq|race|racial|ethnicity|ethnic|hispanic|latino|veteran|military\s*status|armed\s*forces|religion|religious|faith|political|marital\s*status|date\s*of\s*birth|dob\b|birth\s*date|birthday|age\b|nationality|citizenship|citizen\s*of|country\s*of\s*birth|place\s*of\s*birth|caste|ethnicity)\b/i,
  },
  {
    reason: 'immigration-or-sponsorship',
    pattern: /\b(?:visa|sponsorship|sponsor\s+(?:a\s+)?visa|work\s*authorization|authorized\s*to\s*work|legally\s*authorized|right\s*to\s*work|immigration|h1[\s-]*b|f1\s*opt|cpt\b|ead\b|permanent\s*resident|green\s*card|export\s*control|security\s*clearance|itar\b|citizenship\s*status)\b/i,
  },
  {
    reason: 'compensation',
    pattern: /\b(?:salary|compensation|expected\s*pay|desired\s*pay|current\s*pay|base\s*pay|hourly\s*rate|day\s*rate|ctc|remuneration|bonus|equity|stock\s*options|ote\b|wage|pay\s*range|pay\s*expectation)\b/i,
  },
  {
    reason: 'legal-or-consent',
    pattern: /\b(?:terms\s*(?:and|&|of)\s*(?:conditions|service|use)|privacy\s*policy|consent|agree\s+to|i\s+accept|i\s+certify|i\s+acknowledge|i\s+attest|attestation|declare|declaration|background\s*check|criminal\s*(?:history|record)|felon(?:y|ies)|misdemeanor|convicted|non[\s-]*compete|non[\s-]*disclosure|nda\b|arbitration|gdpr|marketing\s*emails|newsletter\s*opt|opt[\s-]*in\s*to\s*sms|subscribe\s*to\s*marketing)\b/i,
  },
  {
    reason: 'signature',
    pattern: /\b(?:signature|e[\s-]*sign(?:ature)?|electronic\s*signature|digital\s*signature|sign\s*here|typed\s*signature|initials)\b/i,
  },
  {
    reason: 'essay-or-confidential',
    pattern: /\b(?:cover\s*letter|why\s+do\s+you\s+want|why\s+are\s+you\s+interested|tell\s+us\s+about\s+yourself|describe\s+(?:a\s+time|your\s+experience|a\s+project)|confidential|proprietary|trade\s*secret|internal\s*notes|additional\s*information\s*you\s*would\s*like\s*to\s*share|personal\s*statement|motivation\s*letter)\b/i,
  },
];

/**
 * Positive allowlist of low-risk ordinary custom question categories eligible
 * for automatic origin-scoped learning even if the exact phrasing is new.
 */
const LOW_RISK_CUSTOM_LEARNING_PATTERNS: readonly RegExp[] = [
  /\bpreferred\s+(?:office|work|job|campus|hub|city|site|branch)\s*(?:location|city|office|site)?\b/i,
  /\boffice\s+location(?:\s+preference)?\b/i,
  /\bwork\s+(?:mode|arrangement|style|setting|preference|environment)\b/i,
  /\b(?:remote|hybrid|on[\s-]*site|in[\s-]*office)\s+preference\b/i,
  /\bpreferred\s+(?:start\s+date|joining\s+date|contact\s+method|communication\s+method|interview\s+time|timezone|time\s+zone)\b/i,
  /\b(?:earliest\s+)?(?:start|joining|available)\s+date\b/i,
  /\bnotice\s+period\b/i,
  /\bhow\s+did\s+you\s+hear\s+about\s+(?:us|this\s+role|this\s+job|this\s+position|this\s+opening)\b/i,
  /\breferral\s+source\b/i,
  /\bpreferred\s+shift\b/i,
  /\btime\s*zone\b/i,
  /\bportfolio\s+(?:url|link|website|site)?\b/i,
  /\b(?:personal|blog|project)\s+(?:website|url|link|site)\b/i,
  /\b(?:github|gitlab|bitbucket|linkedin|behance|dribbble|twitter|x\.com)\s*(?:url|link|profile|handle)?\b/i,
];

function stripAutocompleteSection(raw: string): string {
  const parts = raw.trim().toLowerCase().split(/\s+/);
  // Filter out section-* shipping/billing prefixes to find field token
  const filtered = parts.filter((p) => !p.startsWith('section-') && p !== 'shipping' && p !== 'billing');
  return filtered[filtered.length - 1] ?? '';
}

export function isSensitiveField(input: SensitiveCheckInput): SensitiveCheckResult {
  const type = (input.inputType ?? '').trim().toLowerCase();
  if (type === 'password') {
    return { sensitive: true, reason: 'password' };
  }
  if (type === 'file') {
    return { sensitive: true, reason: 'file-upload' };
  }
  if (type === 'hidden') {
    return { sensitive: true, reason: 'not-in-allowlist' };
  }

  const ac = (input.autocomplete ?? '').trim().toLowerCase();
  if (ac) {
    const token = stripAutocompleteSection(ac);
    if (SENSITIVE_AUTOCOMPLETE_RE.test(token)) {
      if (token.includes('password')) return { sensitive: true, reason: 'password' };
      if (token === 'one-time-code') return { sensitive: true, reason: 'otp-or-recovery' };
      if (token.startsWith('cc-')) return { sensitive: true, reason: 'payment-or-banking' };
      if (token.startsWith('bday') || token === 'sex') {
        return { sensitive: true, reason: 'demographic-protected' };
      }
    }
  }

  // Check strong direct labels separately from weaker hints
  const strongSignals = [
    normalizeLabel(input.label ?? ''),
    normalizeLabel(input.ariaLabel ?? ''),
    normalizeLabel(input.legend ?? ''),
    normalizeLabel(input.placeholder ?? ''),
    normalizeIdentifier(input.name ?? ''),
    normalizeIdentifier(input.id ?? ''),
  ]
    .filter(Boolean)
    .join(' | ');

  if (strongSignals) {
    for (const rule of RULES) {
      if (rule.pattern.test(strongSignals)) {
        return { sensitive: true, reason: rule.reason };
      }
    }
  }

  // Also check short section headings for legal/consent/demographic/payment sections
  const heading = normalizeLabel(input.sectionHeading ?? '');
  if (heading) {
    const headingRules: SensitiveReason[] = [
      'payment-or-banking',
      'government-id',
      'health-or-biometric',
      'demographic-protected',
      'immigration-or-sponsorship',
      'compensation',
      'legal-or-consent',
      'signature',
    ];
    for (const rule of RULES) {
      if (headingRules.includes(rule.reason) && rule.pattern.test(heading)) {
        return { sensitive: true, reason: rule.reason };
      }
    }
  }

  return { sensitive: false };
}

/**
 * Luhn checksum for rejecting real or test payment card numbers under generic labels.
 */
function passesLuhn(digits: string): boolean {
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

const SSN_RE = /^\d{3}[-\s]\d{2}[-\s]\d{4}$/;
const IBAN_RE = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/;
const JWT_RE = /^eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}$/;
const API_KEY_RE = /^(?:sk|pk|ghp|gho|ghu|ghs|glpat|xoxb|xoxp|AKIA|AIza)[-_A-Za-z0-9]{16,}$/;
const BEARER_RE = /^bearer\s+\S{16,}$/i;
const PRIVATE_KEY_RE = /-----BEGIN\s+(?:[A-Z]+\s+)?PRIVATE\s+KEY-----/i;
const CARD_CANDIDATE_RE = /^(?:\d[\s-]?){13,19}$/;
const OTP_SHORT_RE = /^\d{6}$/;

export function isSensitiveValue(
  value: string,
  options?: { isKnownNumericField?: boolean; fieldLabel?: string },
): SensitiveCheckResult {
  const trimmed = value.trim();
  if (!trimmed) return { sensitive: false };

  if (PRIVATE_KEY_RE.test(trimmed) || JWT_RE.test(trimmed) || API_KEY_RE.test(trimmed) || BEARER_RE.test(trimmed)) {
    return { sensitive: true, reason: 'sensitive-value-pattern' };
  }

  // SSN format
  if (SSN_RE.test(trimmed)) {
    return { sensitive: true, reason: 'government-id' };
  }

  // IBAN format (spaces stripped)
  const compactUpper = trimmed.replace(/\s+/g, '').toUpperCase();
  if (IBAN_RE.test(compactUpper)) {
    return { sensitive: true, reason: 'payment-or-banking' };
  }

  // Credit card candidate (13-19 digits passing Luhn)
  if (CARD_CANDIDATE_RE.test(trimmed)) {
    const digits = trimmed.replace(/[\s-]/g, '');
    if (digits.length >= 13 && digits.length <= 19 && passesLuhn(digits)) {
      return { sensitive: true, reason: 'payment-or-banking' };
    }
  }

  // Long free text / essay protection
  if (
    trimmed.length > LIMITS.MAX_CUSTOM_AUTO_LEARN_LENGTH ||
    countWords(trimmed) > LIMITS.MAX_CUSTOM_AUTO_LEARN_WORDS
  ) {
    return { sensitive: true, reason: 'essay-or-confidential' };
  }

  // Standalone 6-digit code under non-postal/year label looks like OTP
  if (OTP_SHORT_RE.test(trimmed) && !options?.isKnownNumericField) {
    const lbl = normalizeLabel(options?.fieldLabel ?? '');
    if (!/\b(?:zip|postal|postcode|pin\s*code\s*area)\b/i.test(lbl)) {
      return { sensitive: true, reason: 'otp-or-recovery' };
    }
  }

  return { sensitive: false };
}

/**
 * Positive allowlist check for custom (non-canonical) questions.
 * Returns true ONLY if the question clearly belongs to an ordinary low-risk category.
 */
export function isLowRiskCustomQuestion(label: string): boolean {
  const norm = normalizeLabel(label);
  if (!norm || norm.length < 3 || norm.length > 140) return false;
  return LOW_RISK_CUSTOM_LEARNING_PATTERNS.some((re) => re.test(norm));
}

export function isEligibleForAutoLearning(
  field: SensitiveCheckInput,
  value: string,
  hasKnownCanonicalKey: boolean,
): SensitiveCheckResult {
  const fieldCheck = isSensitiveField(field);
  if (fieldCheck.sensitive) return fieldCheck;

  const isPostal = /\b(?:zip|postal|postcode)\b/i.test(
    normalizeLabel(field.label ?? field.name ?? ''),
  );
  const valueCheck = isSensitiveValue(value, {
    isKnownNumericField: hasKnownCanonicalKey || isPostal,
    fieldLabel: field.label,
  });
  if (valueCheck.sensitive) return valueCheck;

  if (!hasKnownCanonicalKey) {
    const primaryLabel = field.label || field.ariaLabel || field.placeholder || '';
    if (!isLowRiskCustomQuestion(primaryLabel)) {
      return { sensitive: true, reason: 'not-in-allowlist' };
    }
  }

  return { sensitive: false };
}
