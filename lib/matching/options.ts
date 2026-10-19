import { normalizeOptionText, parseYesNoPolarity } from '../shared/normalize';
import type { FieldOption } from '../shared/schemas';

const COUNTRY_SYNONYMS: readonly (readonly string[])[] = [
  ['united states', 'united states of america', 'usa', 'us', 'u s', 'u s a'],
  ['united kingdom', 'uk', 'u k', 'great britain', 'gb', 'gbr'],
  ['canada', 'ca', 'can'],
  ['india', 'in', 'ind'],
  ['germany', 'de', 'deu', 'deutschland'],
  ['france', 'fr', 'fra'],
  ['australia', 'au', 'aus'],
  ['netherlands', 'nl', 'nld'],
  ['singapore', 'sg', 'sgp'],
  ['japan', 'jp', 'jpn'],
  ['spain', 'es', 'esp'],
  ['italy', 'it', 'ita'],
  ['ireland', 'ie', 'irl'],
  ['sweden', 'se', 'swe'],
  ['switzerland', 'ch', 'che'],
  ['new zealand', 'nz', 'nzl'],
  ['brazil', 'br', 'bra'],
  ['mexico', 'mx', 'mex'],
];

const DEGREE_SYNONYMS: readonly (readonly string[])[] = [
  ['bachelor of science', 'b sc', 'bsc', 'bs', 'b s'],
  ['bachelor of arts', 'b a', 'ba'],
  ['bachelor of technology', 'b tech', 'btech'],
  ['bachelor of engineering', 'b eng', 'beng', 'be', 'b e'],
  ['master of science', 'm sc', 'msc', 'ms', 'm s'],
  ['master of arts', 'm a', 'ma'],
  ['master of business administration', 'mba'],
  ['master of technology', 'm tech', 'mtech'],
  ['doctor of philosophy', 'ph d', 'phd', 'doctorate'],
  ['associate degree', 'associates', 'associate'],
  ['high school', 'high school diploma', 'secondary school'],
];

const PLACEHOLDER_OPTIONS = new Set([
  '',
  'select',
  'select one',
  'select an option',
  'choose',
  'choose one',
  'please select',
  'none selected',
  'pick one',
]);

function areSynonyms(a: string, b: string, groups: readonly (readonly string[])[]): boolean {
  const na = normalizeOptionText(a);
  const nb = normalizeOptionText(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  for (const group of groups) {
    if (group.includes(na) && group.includes(nb)) return true;
  }
  return false;
}

export interface OptionMatchResult {
  matched: boolean;
  optionValue?: string;
  optionLabel?: string;
  reason: string;
}

/**
 * Matches a candidate value strictly against visible options.
 * Handles exact normalized match, yes/no polarity, and conservative country/degree synonyms.
 * Skips ambiguous or placeholder options rather than guessing.
 */
export function matchSingleOption(
  candidateValue: string,
  options: readonly FieldOption[],
  contextKey?: string,
): OptionMatchResult {
  const normCandidate = normalizeOptionText(candidateValue);
  if (!normCandidate) {
    return { matched: false, reason: 'Empty candidate value.' };
  }

  const realOptions = options.filter(
    (o) => !PLACEHOLDER_OPTIONS.has(normalizeOptionText(o.label)) || o.value.trim() !== '',
  );
  if (realOptions.length === 0) {
    return { matched: false, reason: 'No selectable options available.' };
  }

  // 1. Exact normalized match on label or value
  const exactMatches = realOptions.filter(
    (o) =>
      normalizeOptionText(o.label) === normCandidate ||
      normalizeOptionText(o.value) === normCandidate,
  );
  if (exactMatches.length === 1 && exactMatches[0]) {
    return {
      matched: true,
      optionValue: exactMatches[0].value,
      optionLabel: exactMatches[0].label,
      reason: 'Exact normalized option match.',
    };
  }
  if (exactMatches.length > 1) {
    return { matched: false, reason: 'Multiple options matched identically (ambiguous).' };
  }

  // 2. Yes / No polarity check (exact polarity only!)
  const candidatePolarity = parseYesNoPolarity(candidateValue);
  if (candidatePolarity) {
    const polarityMatches = realOptions.filter(
      (o) =>
        parseYesNoPolarity(o.label) === candidatePolarity ||
        parseYesNoPolarity(o.value) === candidatePolarity,
    );
    if (polarityMatches.length === 1 && polarityMatches[0]) {
      return {
        matched: true,
        optionValue: polarityMatches[0].value,
        optionLabel: polarityMatches[0].label,
        reason: `Exact yes/no polarity match (${candidatePolarity}).`,
      };
    }
    return { matched: false, reason: 'Ambiguous or missing yes/no option.' };
  }

  // 3. Country synonyms (only for country fields)
  if (contextKey && (contextKey === 'country' || contextKey.endsWith('Country'))) {
    const matches = realOptions.filter(
      (o) =>
        areSynonyms(candidateValue, o.label, COUNTRY_SYNONYMS) ||
        areSynonyms(candidateValue, o.value, COUNTRY_SYNONYMS),
    );
    if (matches.length === 1 && matches[0]) {
      return {
        matched: true,
        optionValue: matches[0].value,
        optionLabel: matches[0].label,
        reason: 'Exact country synonym match.',
      };
    }
  }

  // 4. Degree synonyms (only for degree fields)
  if (contextKey === 'education.degree') {
    const matches = realOptions.filter(
      (o) =>
        areSynonyms(candidateValue, o.label, DEGREE_SYNONYMS) ||
        areSynonyms(candidateValue, o.value, DEGREE_SYNONYMS),
    );
    if (matches.length === 1 && matches[0]) {
      return {
        matched: true,
        optionValue: matches[0].value,
        optionLabel: matches[0].label,
        reason: 'Exact degree synonym match.',
      };
    }
  }

  return { matched: false, reason: 'No exact compatible option found.' };
}

/**
 * Matches an array of values (e.g., skills/languages) against multi-choice checkbox options.
 */
export function matchMultiOptions(
  candidateValues: readonly string[],
  options: readonly FieldOption[],
): string[] {
  const matchedValues: string[] = [];
  const normSet = new Set(candidateValues.map((v) => normalizeOptionText(v)).filter(Boolean));
  for (const opt of options) {
    if (
      normSet.has(normalizeOptionText(opt.label)) ||
      normSet.has(normalizeOptionText(opt.value))
    ) {
      matchedValues.push(opt.value);
    }
  }
  return matchedValues;
}

export function optionContextCompatible(
  savedOptions: readonly string[],
  currentOptions: readonly FieldOption[] | undefined,
): boolean {
  if (savedOptions.length === 0) return true;
  if (!currentOptions || currentOptions.length === 0) return false;
  const savedSet = new Set(savedOptions.map(normalizeOptionText).filter(Boolean));
  const currentSet = new Set(currentOptions.map((o) => normalizeOptionText(o.label)).filter(Boolean));
  if (savedSet.size === 0 || currentSet.size === 0) return false;
  let overlap = 0;
  for (const s of savedSet) {
    if (currentSet.has(s)) overlap += 1;
  }
  return overlap / savedSet.size >= 0.5;
}
