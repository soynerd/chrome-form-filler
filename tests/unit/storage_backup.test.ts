import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyDatabaseBackup,
  decryptBackupEnvelope,
  encryptBackupData,
  previewDatabaseBackup,
} from '@/lib/storage/backup';
import {
  RevisionConflictError,
  clearAllData,
  closeDbForTesting,
  getAllAnswers,
  getProfile,
  getSettings,
  saveProfile,
  updateSettings,
  upsertAnswer,
} from '@/lib/storage/db';
import { createDefaultSettings, createEmptyProfile } from '@/lib/storage/migrations';

const TEST_ITERATIONS = 100_000; // Minimum allowed by policy for fast deterministic unit tests

describe('storage transactions and encrypted backup/restore', () => {
  beforeEach(async () => {
    await closeDbForTesting();
    await clearAllData();
  });

  it('rejects stale concurrent settings revisions cleanly', async () => {
    const s1 = await getSettings();
    const updated = await updateSettings({ onboardingCompleted: true }, s1.revision);
    expect(updated.revision).toBe(1);

    await expect(
      updateSettings({ masterEnabled: true }, s1.revision),
    ).rejects.toBeInstanceOf(RevisionConflictError);
  });

  it('round-trips encrypted backup, rejects wrong password or tampering, and pauses autofill on restore', async () => {
    const profile = createEmptyProfile();
    profile.contact.fullName = 'Maya Lin';
    profile.contact.email = 'maya@example.invalid';
    profile.professional.portfolioUrl = 'https://maya.example';
    const settings = { ...createDefaultSettings(), onboardingCompleted: true, masterEnabled: true };

    const answer = {
      id: 'ans_1',
      normalizedQuestion: 'preferred office location',
      questionLabel: 'Preferred office location',
      section: 'custom' as const,
      controlType: 'text' as const,
      optionContext: [],
      scope: 'origin' as const,
      origin: 'https://example.org',
      value: 'Toronto',
      source: 'learned-submit' as const,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      useCount: 2,
    };

    // Seed original DB with different data
    const oldProfile = createEmptyProfile();
    oldProfile.contact.fullName = 'Existing User';
    await saveProfile(oldProfile);

    const encrypted = await encryptBackupData(
      { profile, answers: [answer], mappings: [], settings },
      'correct horse battery staple',
      TEST_ITERATIONS,
    );

    // Must NOT contain plaintext
    expect(encrypted).not.toContain('Maya Lin');
    expect(encrypted).not.toContain('maya@example.invalid');
    expect(encrypted).not.toContain('Toronto');

    // Wrong passphrase fails and leaves DB intact
    await expect(
      applyDatabaseBackup(encrypted, 'wrong passphrase!'),
    ).rejects.toThrow(/Incorrect passphrase/);
    expect((await getProfile()).contact.fullName).toBe('Existing User');

    // Tampered metadata (AAD) fails authentication!
    const parsed = JSON.parse(encrypted);
    parsed.kdf.iterations = 100_001;
    await expect(
      decryptBackupEnvelope(JSON.stringify(parsed), 'correct horse battery staple'),
    ).rejects.toThrow(/Incorrect passphrase|modified/);

    // Out-of-bounds KDF iterations rejected BEFORE derivation
    const evil = JSON.parse(encrypted);
    evil.kdf.iterations = 99_999_999;
    await expect(
      decryptBackupEnvelope(JSON.stringify(evil), 'correct horse battery staple'),
    ).rejects.toThrow(/invalid or unsupported/);

    // Preview succeeds without mutating DB
    const preview = await previewDatabaseBackup(encrypted, 'correct horse battery staple');
    expect(preview.hasProfileData).toBe(true);
    expect(preview.answerCount).toBe(1);
    expect((await getProfile()).contact.fullName).toBe('Existing User');

    // Confirmed restore replaces atomically and leaves masterEnabled FALSE (paused!)
    await applyDatabaseBackup(encrypted, 'correct horse battery staple');
    expect((await getProfile()).contact.fullName).toBe('Maya Lin');
    expect((await getAllAnswers())[0]?.value).toBe('Toronto');
    expect((await getSettings()).masterEnabled).toBe(false);
  });

  it('refuses to persist sensitive answers into IndexedDB', async () => {
    await expect(
      upsertAnswer({
        id: 'bad_1',
        normalizedQuestion: 'ssn',
        questionLabel: 'Social Security Number',
        section: 'general',
        controlType: 'text',
        optionContext: [],
        scope: 'origin',
        origin: 'https://example.org',
        value: '123-45-6789',
        source: 'manual',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        useCount: 0,
      }),
    ).rejects.toThrow(/sensitive/i);
  });
});
