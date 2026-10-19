import { SCORE_LEAD_THRESHOLD, SCORE_MAX, SCORE_THRESHOLD, SCORES } from '../shared/constants';

export type MatchSignalKind =
  | 'exact-user-mapping'
  | 'autocomplete-token'
  | 'exact-canonical-label'
  | 'exact-learned-question'
  | 'partial-phrase'
  | 'attr-only';

export interface ScoreInput {
  baseSignal: MatchSignalKind;
  contextCompatible: boolean;
  inputTypeCompatible: boolean;
}

export function getBaseScore(signal: MatchSignalKind): number {
  switch (signal) {
    case 'exact-user-mapping':
      return SCORES.EXACT_USER_MAPPING;
    case 'autocomplete-token':
      return SCORES.AUTOCOMPLETE_TOKEN;
    case 'exact-canonical-label':
    case 'exact-learned-question':
      return SCORES.EXACT_CANONICAL_OR_LEARNED;
    case 'partial-phrase':
      return SCORES.PARTIAL_PHRASE;
    case 'attr-only':
      return SCORES.ATTR_ONLY;
  }
}

/**
 * Computes candidate score using the strongest base signal + at most one context
 * bonus (+10) + at most one input type bonus (+5), capped at 100.
 */
export function computeCandidateScore(input: ScoreInput): number {
  let score = getBaseScore(input.baseSignal);
  if (input.contextCompatible) {
    score += SCORES.CONTEXT_BONUS;
  }
  if (input.inputTypeCompatible) {
    score += SCORES.INPUT_TYPE_BONUS;
  }
  return Math.min(SCORE_MAX, score);
}

export interface RankedCandidate {
  targetType: 'profile' | 'answer';
  targetKey: string;
  label: string;
  baseSignal: MatchSignalKind;
  score: number;
  value?: string;
  values?: string[];
  scope?: 'global' | 'origin';
  source?: string;
  answerId?: string;
  canonicalKey?: string;
}

export function evaluateRanking(candidates: RankedCandidate[]): {
  accepted: boolean;
  winner?: RankedCandidate;
  lead: number;
  reason: string;
} {
  if (candidates.length === 0) {
    return { accepted: false, lead: 0, reason: 'No matching profile or learned answer found.' };
  }

  // Keep highest score per distinct targetKey
  const byTarget = new Map<string, RankedCandidate>();
  for (const c of candidates) {
    const existing = byTarget.get(`${c.targetType}:${c.targetKey}`);
    if (!existing || c.score > existing.score) {
      byTarget.set(`${c.targetType}:${c.targetKey}`, c);
    }
  }

  const sorted = [...byTarget.values()].sort((a, b) => b.score - a.score);
  const best = sorted[0];
  if (!best) {
    return { accepted: false, lead: 0, reason: 'No matching candidate.' };
  }

  const second = sorted[1];
  const lead = second ? best.score - second.score : best.score;

  // User-approved exact mapping always wins over heuristics in matching context
  if (best.baseSignal === 'exact-user-mapping' && (!second || second.baseSignal !== 'exact-user-mapping')) {
    return {
      accepted: true,
      winner: best,
      lead: second ? Math.max(lead, SCORE_LEAD_THRESHOLD) : best.score,
      reason: `Matched user-approved mapping (${best.label}).`,
    };
  }

  if (best.score < SCORE_THRESHOLD) {
    return {
      accepted: false,
      winner: best,
      lead,
      reason: `Low confidence match (${best.score}/${SCORE_THRESHOLD} minimum).`,
    };
  }

  if (second && lead < SCORE_LEAD_THRESHOLD) {
    return {
      accepted: false,
      winner: best,
      lead,
      reason: `Ambiguous match: "${best.label}" (${best.score}) too close to "${second.label}" (${second.score}).`,
    };
  }

  return {
    accepted: true,
    winner: best,
    lead,
    reason: `Matched ${best.label} via ${best.baseSignal} (score ${best.score}, lead ${lead}).`,
  };
}
