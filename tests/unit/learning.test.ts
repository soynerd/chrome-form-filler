import { beforeEach, describe, expect, it } from 'vitest';
import { learnFromSubmittedCandidates } from '@/lib/learning/learner';
import {
  clearAllData,
  closeDbForTesting,
  forgetAnswer,
  getAllAnswers,
  getAllHistory,
  getProfile,
  saveProfile,
  undoBatch,
} from '@/lib/storage/db';
import { createEmptyProfile } from '@/lib/storage/migrations';
import type { CandidateEdit } from '@/lib/shared/schemas';

function makeCandidate(overrides: Partial<CandidateEdit> & { label: string; value: string }): CandidateEdit {
  return {
    fieldId: overrides.fieldId ?? `fld_${overrides.label.replace(/\W+/g, '_')}`,
    descriptor: {
      fieldId: overrides.fieldId ?? `fld_${overrides.label.replace(/\W+/g, '_')}`,
      formId: 'f1',
      inputType: overrides.descriptor?.inputType ?? 'text',
      controlKind: overrides.descriptor?.controlKind ?? 'text',
      label: overrides.label,
      sectionHint: overrides.descriptor?.sectionHint ?? 'general',
      isEmpty: false,
      ...overrides.descriptor,
    },
    value: overrides.value,
    editedAt: new Date().toISOString(),
  };
}

describe('learning policy, scoping, deduplication, undo, and forget', () => {
  beforeEach(async () => {
    await closeDbForTesting();
    await clearAllData();
  });

  it('promotes empty unambiguous portfolioUrl globally, isolates custom answers to origin, and rejects sensitive inputs', async () => {
    const profile = createEmptyProfile();
    profile.contact.email = 'existing@example.invalid';
    await saveProfile(profile);

    const res = await learnFromSubmittedCandidates({
      origin: 'https://site-a.example',
      submissionId: 'sub_001',
      trigger: 'native-submit',
      candidates: [
        makeCandidate({
          label: 'Personal portfolio website',
          value: 'https://portfolio-a.example',
          descriptor: {
            fieldId: 'f_port',
            formId: 'f1',
            inputType: 'url',
            controlKind: 'url',
            label: 'Personal portfolio website',
            sectionHint: 'professional',
            isEmpty: false,
          },
        }),
        makeCandidate({
          label: 'Preferred office location',
          value: 'Hyderabad Hub',
          descriptor: {
            fieldId: 'f_off',
            formId: 'f1',
            inputType: 'text',
            controlKind: 'text',
            label: 'Preferred office location',
            sectionHint: 'custom',
            isEmpty: false,
          },
        }),
        // Must be rejected even if passed directly!
        makeCandidate({ label: 'Visa sponsorship', value: 'No' }),
        makeCandidate({ label: 'Password', value: 'Hunter2!' }),
        makeCandidate({ label: 'Preferred office location', value: '4111 1111 1111 1111' }),
      ],
    });

    expect(res.promotedToProfile).toEqual(['portfolioUrl']);
    expect(res.savedOriginScoped).toBe(1);
    expect(res.skippedCount).toBe(3);

    const updatedProfile = await getProfile();
    expect(updatedProfile.professional.portfolioUrl).toBe('https://portfolio-a.example');

    const answers = await getAllAnswers();
    expect(answers).toHaveLength(1);
    expect(answers[0]?.scope).toBe('origin');
    expect(answers[0]?.origin).toBe('https://site-a.example');
    expect(answers[0]?.value).toBe('Hyderabad Hub');

    // Duplicate submission with same submissionId is deduplicated
    const dup = await learnFromSubmittedCandidates({
      origin: 'https://site-a.example',
      submissionId: 'sub_001',
      trigger: 'native-submit',
      candidates: [
        makeCandidate({
          label: 'Preferred office location',
          value: 'Hyderabad Hub',
          descriptor: {
            fieldId: 'f_off',
            formId: 'f1',
            inputType: 'text',
            controlKind: 'text',
            label: 'Preferred office location',
            sectionHint: 'custom',
            isEmpty: false,
          },
        }),
      ],
    });
    expect(dup.savedCount).toBe(0);

    // Forget removes the saved answer AND purges its history!
    const ansId = answers[0]!.id;
    const forgot = await forgetAnswer(ansId);
    expect(forgot.deletedCount).toBe(1);
    expect(forgot.purgedHistory).toBeGreaterThanOrEqual(1);
    expect(await getAllAnswers()).toHaveLength(0);
    const remainingHistory = await getAllHistory();
    expect(remainingHistory.some((h) => h.entityId === ansId)).toBe(false);

    // Undo reverts portfolioUrl promotion cleanly back to empty
    const undo = await undoBatch(res.batchId);
    expect(undo.reverted).toBe(1);
    expect((await getProfile()).professional.portfolioUrl).toBe('');
  });

  it('keeps conflicting edits to an existing global profile fact origin-local instead of overwriting', async () => {
    const profile = createEmptyProfile();
    profile.contact.email = 'global@example.invalid';
    await saveProfile(profile);

    const res = await learnFromSubmittedCandidates({
      origin: 'https://site-b.example',
      submissionId: 'sub_conflict',
      trigger: 'native-submit',
      candidates: [
        makeCandidate({
          label: 'Email',
          value: 'local-alias@example.invalid',
          descriptor: {
            fieldId: 'f_email',
            formId: 'f1',
            inputType: 'email',
            controlKind: 'email',
            label: 'Email',
            sectionHint: 'personal',
            isEmpty: false,
          },
        }),
      ],
    });

    expect(res.promotedToProfile).toHaveLength(0);
    expect(res.savedOriginScoped).toBe(1);
    expect((await getProfile()).contact.email).toBe('global@example.invalid');

    const answers = await getAllAnswers();
    expect(answers[0]?.scope).toBe('origin');
    expect(answers[0]?.origin).toBe('https://site-b.example');
    expect(answers[0]?.conflictWithGlobal).toBe(true);
    expect(answers[0]?.value).toBe('local-alias@example.invalid');
  });
});
