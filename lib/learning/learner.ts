import { EN_ALIASES, isEmployerWebsiteLabel, isGenericAmbiguousWebsiteLabel } from '../matching/aliases';
import { CANONICAL_KEY_META, GLOBAL_PROFILE_PROMOTE_KEYS, type CanonicalKey } from '../shared/canonicalKeys';
import {
  computeLabelFingerprint,
  isValidEmailValue,
  isValidUrlInput,
  makeId,
  normalizeLabel,
  normalizeOptionText,
  normalizeValueForComparison,
} from '../shared/normalize';
import { isEligibleForAutoLearning } from '../shared/sensitive';
import type { AnswerRecord, CandidateEdit, HistoryEntry, Profile } from '../shared/schemas';
import {
  applyProfileSlotValue,
  getAllAnswers,
  getProfile,
  putAnswersAndProfileBatch,
  readProfileSlotValue,
  recordDedupIfNew,
} from '../storage/db';

export interface LearnBatchResult {
  batchId: string;
  savedCount: number;
  skippedCount: number;
  promotedToProfile: string[];
  savedOriginScoped: number;
}

function inferCanonicalKeyForLearning(edit: CandidateEdit): CanonicalKey | undefined {
  const d = edit.descriptor;
  const primaryLabel = d.label || d.ariaLabel || '';
  const normLabel = normalizeLabel(primaryLabel);

  // Never learn employer website or ambiguous generic "Website" into a global URL slot
  if (isEmployerWebsiteLabel(primaryLabel) || isGenericAmbiguousWebsiteLabel(primaryLabel)) {
    return undefined;
  }

  const ac = (d.autocomplete ?? '').trim().toLowerCase().split(/\s+/).pop() ?? '';

  for (const entry of EN_ALIASES) {
    // Do not auto-learn repeatable employment/education items or isolated shipping/billing/reference
    if (
      entry.section === 'shipping' ||
      entry.section === 'billing' ||
      entry.section === 'reference'
    ) {
      continue;
    }

    if (ac && entry.autocompleteTokens.includes(ac)) {
      return entry.key;
    }
    if (normLabel && entry.exactLabels.includes(normLabel)) {
      return entry.key;
    }
  }
  return undefined;
}

/**
 * Validates and persists eligible submitted human edits.
 * - Re-applies shared sensitive-field & sensitive-value policy before persistence!
 * - Deduplicates by submissionId + fieldFingerprint.
 * - Promotes unambiguous reusable facts ONLY into empty global profile slots.
 * - Never silently replaces a manually maintained global fact — keeps conflicts origin-local for review!
 * - Saves recognized low-risk custom answers scoped to the origin.
 */
export async function learnFromSubmittedCandidates(params: {
  origin: string;
  submissionId: string;
  trigger: 'native-submit' | 'confirmed-spa-submit' | 'manual-save';
  candidates: readonly CandidateEdit[];
}): Promise<LearnBatchResult> {
  const batchId = makeId('learn');
  let profile: Profile = await getProfile();
  let profileModified = false;
  const existingAnswers = await getAllAnswers();

  const answersToPut: AnswerRecord[] = [];
  const historyEntries: HistoryEntry[] = [];
  const promotedToProfile: string[] = [];
  let savedOriginScoped = 0;
  let skippedCount = 0;
  const now = new Date().toISOString();

  for (const edit of params.candidates) {
    const d = edit.descriptor;
    const rawValue = edit.value.trim();
    if (!rawValue) {
      skippedCount += 1;
      continue;
    }

    const canonicalKey = inferCanonicalKeyForLearning(edit);
    const eligibility = isEligibleForAutoLearning(
      {
        inputType: d.inputType,
        autocomplete: d.autocomplete,
        label: d.label,
        ariaLabel: d.ariaLabel,
        legend: d.legend,
        sectionHeading: d.sectionHeading,
        name: d.name,
        id: d.domId,
        placeholder: d.placeholder,
      },
      rawValue,
      Boolean(canonicalKey),
    );
    if (eligibility.sensitive) {
      skippedCount += 1;
      continue;
    }

    // Basic format sanity for URL / email canonical keys
    if (canonicalKey && CANONICAL_KEY_META[canonicalKey].isUrl && !isValidUrlInput(rawValue)) {
      skippedCount += 1;
      continue;
    }
    if (canonicalKey && CANONICAL_KEY_META[canonicalKey].isEmail && !isValidEmailValue(rawValue)) {
      skippedCount += 1;
      continue;
    }

    // Deduplicate by submissionId + field fingerprint
    const labelText = d.label || d.ariaLabel || d.placeholder || '';
    const normQuestion = normalizeLabel(labelText);
    const fp = computeLabelFingerprint(labelText, d.sectionHint);
    const dedupKey = `${params.submissionId}::${fp}::${normalizeValueForComparison(rawValue).slice(0, 40)}`;
    const isNew = await recordDedupIfNew(dedupKey);
    if (!isNew) {
      skippedCount += 1;
      continue;
    }

    const optionContext = (d.options ?? [])
      .map((o) => normalizeOptionText(o.label))
      .filter(Boolean)
      .slice(0, 40);

    // Case A: Unambiguous global profile promotion slot (e.g., portfolioUrl, githubUrl, linkedinUrl, phone, city)
    if (canonicalKey && GLOBAL_PROFILE_PROMOTE_KEYS.has(canonicalKey)) {
      const currentSlotVal = readProfileSlotValue(profile, canonicalKey).trim();
      if (!currentSlotVal) {
        // Slot is empty -> promote into global profile!
        const nextProfile = structuredClone(profile);
        if (applyProfileSlotValue(nextProfile, canonicalKey, rawValue)) {
          profile = nextProfile;
          profileModified = true;
          promotedToProfile.push(canonicalKey);
          historyEntries.push({
            id: makeId('hist'),
            batchId,
            entityType: 'profile',
            entityId: 'default',
            relatedKey: canonicalKey,
            origin: params.origin,
            action: 'update',
            previousValue: '',
            newValue: rawValue,
            summary: `Learned ${CANONICAL_KEY_META[canonicalKey].label} from submission`,
            createdAt: now,
          });
          continue;
        }
      } else if (normalizeValueForComparison(currentSlotVal) === normalizeValueForComparison(rawValue)) {
        // Matches existing global profile fact — nothing new to store
        skippedCount += 1;
        continue;
      } else {
        // Conflicts with existing global profile fact! Keep local to THIS origin for review.
        const existingLocal = existingAnswers.find(
          (a) =>
            a.scope === 'origin' &&
            a.origin === params.origin &&
            a.canonicalKey === canonicalKey,
        );
        const answerId = existingLocal?.id ?? makeId('ans');
        const nextAns: AnswerRecord = {
          id: answerId,
          canonicalKey,
          normalizedQuestion: normQuestion,
          questionLabel: labelText,
          section: d.sectionHint,
          controlType: d.controlKind,
          optionContext,
          scope: 'origin',
          origin: params.origin,
          value: rawValue,
          source: 'learned-conflict-local',
          conflictWithGlobal: true,
          createdAt: existingLocal?.createdAt ?? now,
          updatedAt: now,
          useCount: existingLocal?.useCount ?? 0,
        };
        answersToPut.push(nextAns);
        savedOriginScoped += 1;
        historyEntries.push({
          id: makeId('hist'),
          batchId,
          entityType: 'answer',
          entityId: answerId,
          relatedKey: canonicalKey,
          origin: params.origin,
          action: existingLocal ? 'update' : 'create',
          previousValue: existingLocal?.value,
          newValue: rawValue,
          summary: `Saved site-local override for ${CANONICAL_KEY_META[canonicalKey].label}`,
          createdAt: now,
        });
        continue;
      }
    }

    // Case B: Ordinary low-risk custom answer OR non-global canonical field (origin-scoped by default!)
    const existingAnswer = existingAnswers.find(
      (a) =>
        a.scope === 'origin' &&
        a.origin === params.origin &&
        (a.normalizedQuestion === normQuestion || (canonicalKey && a.canonicalKey === canonicalKey)),
    );

    if (existingAnswer && normalizeValueForComparison(existingAnswer.value) === normalizeValueForComparison(rawValue)) {
      skippedCount += 1;
      continue;
    }

    const answerId = existingAnswer?.id ?? makeId('ans');
    const savedAnswer: AnswerRecord = {
      id: answerId,
      canonicalKey,
      normalizedQuestion: normQuestion,
      questionLabel: labelText,
      section: d.sectionHint,
      controlType: d.controlKind,
      optionContext,
      scope: 'origin',
      origin: params.origin,
      value: rawValue,
      source: params.trigger === 'manual-save' ? 'learned-manual-save' : 'learned-submit',
      createdAt: existingAnswer?.createdAt ?? now,
      updatedAt: now,
      useCount: existingAnswer?.useCount ?? 0,
    };
    answersToPut.push(savedAnswer);
    savedOriginScoped += 1;
    historyEntries.push({
      id: makeId('hist'),
      batchId,
      entityType: 'answer',
      entityId: answerId,
      relatedKey: canonicalKey ?? normQuestion,
      origin: params.origin,
      action: existingAnswer ? 'update' : 'create',
      previousValue: existingAnswer?.value,
      newValue: rawValue,
      summary: existingAnswer
        ? `Updated learned answer: ${labelText}`
        : `Learned site answer: ${labelText}`,
      createdAt: now,
    });
  }

  const savedCount = promotedToProfile.length + savedOriginScoped;
  if (savedCount > 0) {
    await putAnswersAndProfileBatch({
      profileUpdate: profileModified ? profile : undefined,
      answersToPut,
      historyEntries,
    });
  }

  return {
    batchId,
    savedCount,
    skippedCount,
    promotedToProfile,
    savedOriginScoped,
  };
}
