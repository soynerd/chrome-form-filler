import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { DB_NAME, DB_VERSION, LIMITS } from '../shared/constants';
import { makeId } from '../shared/normalize';
import { isSensitiveField, isSensitiveValue } from '../shared/sensitive';
import type {
  AnswerRecord,
  FrameApproval,
  HistoryEntry,
  MappingRecord,
  OriginRule,
  Profile,
  Settings,
} from '../shared/schemas';
import { createDefaultSettings, createEmptyProfile, migrateProfile, migrateSettings } from './migrations';

interface DedupRecord {
  id: string;
  createdAt: number;
}

interface FormFillerDBSchema extends DBSchema {
  profile: {
    key: 'default';
    value: Profile;
  };
  settings: {
    key: 'default';
    value: Settings;
  };
  answers: {
    key: string;
    value: AnswerRecord;
    indexes: {
      'by-origin': string;
      'by-canonicalKey': string;
      'by-normalizedQuestion': string;
    };
  };
  mappings: {
    key: string;
    value: MappingRecord;
    indexes: {
      'by-origin': string;
      'by-fingerprint': string;
    };
  };
  history: {
    key: string;
    value: HistoryEntry;
    indexes: {
      'by-createdAt': string;
      'by-batchId': string;
      'by-entityId': string;
    };
  };
  meta: {
    key: string;
    value: DedupRecord;
  };
}

export class RevisionConflictError extends Error {
  constructor(
    public readonly expected: number,
    public readonly actual: number,
  ) {
    super(`Settings revision conflict (expected ${expected}, actual ${actual}).`);
    this.name = 'RevisionConflictError';
  }
}

let dbPromise: Promise<IDBPDatabase<FormFillerDBSchema>> | null = null;

export function getDb(): Promise<IDBPDatabase<FormFillerDBSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<FormFillerDBSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('profile')) {
          db.createObjectStore('profile', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('answers')) {
          const answers = db.createObjectStore('answers', { keyPath: 'id' });
          answers.createIndex('by-origin', 'origin');
          answers.createIndex('by-canonicalKey', 'canonicalKey');
          answers.createIndex('by-normalizedQuestion', 'normalizedQuestion');
        }
        if (!db.objectStoreNames.contains('mappings')) {
          const mappings = db.createObjectStore('mappings', { keyPath: 'id' });
          mappings.createIndex('by-origin', 'origin');
          mappings.createIndex('by-fingerprint', 'labelFingerprint');
        }
        if (!db.objectStoreNames.contains('history')) {
          const history = db.createObjectStore('history', { keyPath: 'id' });
          history.createIndex('by-createdAt', 'createdAt');
          history.createIndex('by-batchId', 'batchId');
          history.createIndex('by-entityId', 'entityId');
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'id' });
        }
      },
      blocked() {
        // Another tab holds an older connection.
      },
      blocking() {
        dbPromise?.then((db) => db.close()).catch(() => {});
        dbPromise = null;
      },
      terminated() {
        dbPromise = null;
      },
    });
  }
  return dbPromise;
}

export async function closeDbForTesting(): Promise<void> {
  if (dbPromise) {
    const db = await dbPromise;
    db.close();
    dbPromise = null;
  }
}

export async function getProfile(): Promise<Profile> {
  const db = await getDb();
  const stored = await db.get('profile', 'default');
  if (!stored) return createEmptyProfile();
  return migrateProfile(stored);
}

export async function saveProfile(profile: Profile): Promise<Profile> {
  const db = await getDb();
  const now = new Date().toISOString();
  const next: Profile = {
    ...profile,
    id: 'default',
    updatedAt: now,
  };
  await db.put('profile', next);
  return next;
}

export async function getSettings(): Promise<Settings> {
  const db = await getDb();
  const stored = await db.get('settings', 'default');
  if (!stored) return createDefaultSettings();
  return migrateSettings(stored);
}

export async function updateSettings(
  patch: Partial<Pick<Settings, 'masterEnabled' | 'learningEnabled' | 'autoFillHttps' | 'onboardingCompleted'>>,
  expectedRevision?: number,
): Promise<Settings> {
  const db = await getDb();
  const tx = db.transaction('settings', 'readwrite');
  const current = (await tx.store.get('default')) ?? createDefaultSettings();
  if (expectedRevision !== undefined && current.revision !== expectedRevision) {
    tx.done.catch(() => {});
    tx.abort();
    throw new RevisionConflictError(expectedRevision, current.revision);
  }
  const next: Settings = {
    ...current,
    ...patch,
    id: 'default',
    revision: current.revision + 1,
    updatedAt: new Date().toISOString(),
  };
  await tx.store.put(next);
  await tx.done;
  return next;
}

export async function setOriginRule(
  origin: string,
  patch: { mode?: OriginRule['mode']; allowHttp?: boolean },
): Promise<Settings> {
  const db = await getDb();
  const tx = db.transaction('settings', 'readwrite');
  const current = (await tx.store.get('default')) ?? createDefaultSettings();
  const existing = current.originRules[origin] ?? {
    mode: 'inherit' as const,
    allowHttp: false,
    updatedAt: new Date().toISOString(),
  };
  const updatedRule: OriginRule = {
    mode: patch.mode ?? existing.mode,
    allowHttp: patch.allowHttp ?? existing.allowHttp,
    updatedAt: new Date().toISOString(),
  };
  const originRules = { ...current.originRules };
  if (updatedRule.mode === 'inherit' && !updatedRule.allowHttp) {
    delete originRules[origin];
  } else {
    originRules[origin] = updatedRule;
  }
  const next: Settings = {
    ...current,
    originRules,
    revision: current.revision + 1,
    updatedAt: new Date().toISOString(),
  };
  await tx.store.put(next);
  await tx.done;
  return next;
}

export async function setFrameApproval(
  topOrigin: string,
  frameOrigin: string,
  approved: boolean,
): Promise<Settings> {
  const db = await getDb();
  const tx = db.transaction('settings', 'readwrite');
  const current = (await tx.store.get('default')) ?? createDefaultSettings();
  const filtered = current.frameApprovals.filter(
    (f) => !(f.topOrigin === topOrigin && f.frameOrigin === frameOrigin),
  );
  const frameApprovals: FrameApproval[] = approved
    ? [...filtered, { topOrigin, frameOrigin, approvedAt: new Date().toISOString() }]
    : filtered;
  const next: Settings = {
    ...current,
    frameApprovals,
    revision: current.revision + 1,
    updatedAt: new Date().toISOString(),
  };
  await tx.store.put(next);
  await tx.done;
  return next;
}

export async function getAllAnswers(): Promise<AnswerRecord[]> {
  const db = await getDb();
  return db.getAll('answers');
}

export async function getAllMappings(): Promise<MappingRecord[]> {
  const db = await getDb();
  return db.getAll('mappings');
}

export async function getAllHistory(): Promise<HistoryEntry[]> {
  const db = await getDb();
  const all = await db.getAll('history');
  return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getFullState(): Promise<{
  profile: Profile;
  settings: Settings;
  answers: AnswerRecord[];
  mappings: MappingRecord[];
  history: HistoryEntry[];
}> {
  const db = await getDb();
  const tx = db.transaction(['profile', 'settings', 'answers', 'mappings', 'history'], 'readonly');
  const [profileRaw, settingsRaw, answers, mappings, historyRaw] = await Promise.all([
    tx.objectStore('profile').get('default'),
    tx.objectStore('settings').get('default'),
    tx.objectStore('answers').getAll(),
    tx.objectStore('mappings').getAll(),
    tx.objectStore('history').getAll(),
  ]);
  await tx.done;
  return {
    profile: profileRaw ? migrateProfile(profileRaw) : createEmptyProfile(),
    settings: settingsRaw ? migrateSettings(settingsRaw) : createDefaultSettings(),
    answers: answers.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    mappings: mappings.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    history: historyRaw.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  };
}

async function pruneStoreByCount<T extends { createdAt: string; id: string }>(
  all: T[],
  max: number,
  del: (id: string) => Promise<unknown>,
): Promise<void> {
  if (all.length <= max) return;
  const sorted = [...all].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const excess = sorted.slice(0, sorted.length - max);
  for (const item of excess) {
    await del(item.id);
  }
}

export async function upsertAnswer(answer: AnswerRecord, originForHistory = 'settings'): Promise<AnswerRecord> {
  // Enforce shared sensitive policy before persistence
  if (
    isSensitiveField({ label: answer.questionLabel }).sensitive ||
    isSensitiveValue(answer.value, {
      isKnownNumericField: Boolean(answer.canonicalKey),
      fieldLabel: answer.questionLabel,
    }).sensitive
  ) {
    throw new Error('Cannot store sensitive information in saved answers.');
  }

  const db = await getDb();
  const tx = db.transaction(['answers', 'history'], 'readwrite');
  const existing = await tx.objectStore('answers').get(answer.id);
  const now = new Date().toISOString();
  const next: AnswerRecord = {
    ...answer,
    updatedAt: now,
    createdAt: existing?.createdAt ?? answer.createdAt ?? now,
  };
  await tx.objectStore('answers').put(next);

  const historyEntry: HistoryEntry = {
    id: makeId('hist'),
    batchId: makeId('batch'),
    entityType: 'answer',
    entityId: next.id,
    relatedKey: next.canonicalKey ?? next.normalizedQuestion,
    origin: originForHistory,
    action: existing ? 'update' : 'create',
    previousValue: existing?.value,
    newValue: next.value,
    summary: existing ? `Updated answer: ${next.questionLabel}` : `Saved answer: ${next.questionLabel}`,
    createdAt: now,
  };
  await tx.objectStore('history').put(historyEntry);

  const allHistory = await tx.objectStore('history').getAll();
  await pruneStoreByCount(allHistory, LIMITS.MAX_HISTORY_ENTRIES, (id) =>
    tx.objectStore('history').delete(id),
  );
  await tx.done;
  return next;
}

export async function promoteAnswerToGlobal(answerId: string): Promise<AnswerRecord | null> {
  const db = await getDb();
  const tx = db.transaction(['answers', 'history'], 'readwrite');
  const existing = await tx.objectStore('answers').get(answerId);
  if (!existing) {
    await tx.done;
    return null;
  }
  const now = new Date().toISOString();
  const promoted: AnswerRecord = {
    ...existing,
    scope: 'global',
    origin: undefined,
    source: 'promoted',
    conflictWithGlobal: false,
    updatedAt: now,
  };
  await tx.objectStore('answers').put(promoted);

  const historyEntry: HistoryEntry = {
    id: makeId('hist'),
    batchId: makeId('batch'),
    entityType: 'answer',
    entityId: promoted.id,
    relatedKey: promoted.canonicalKey ?? promoted.normalizedQuestion,
    origin: existing.origin ?? 'global',
    action: 'promote',
    previousValue: existing.origin ? `origin:${existing.origin}` : 'global',
    newValue: 'global',
    summary: `Promoted to global: ${promoted.questionLabel}`,
    createdAt: now,
  };
  await tx.objectStore('history').put(historyEntry);
  await tx.done;
  return promoted;
}

/**
 * Forgets an answer AND purges EVERY matching copy including undo history.
 */
export async function forgetAnswer(answerId: string): Promise<{ deletedCount: number; purgedHistory: number }> {
  const db = await getDb();
  const tx = db.transaction(['answers', 'history', 'mappings'], 'readwrite');
  const target = await tx.objectStore('answers').get(answerId);
  if (!target) {
    await tx.done;
    return { deletedCount: 0, purgedHistory: 0 };
  }

  let deletedCount = 0;
  let purgedHistory = 0;

  await tx.objectStore('answers').delete(answerId);
  deletedCount += 1;

  // Delete any mappings pointing directly to this answer ID
  const mappings = await tx.objectStore('mappings').getAll();
  for (const m of mappings) {
    if (m.targetType === 'answer' && m.targetKey === answerId) {
      await tx.objectStore('mappings').delete(m.id);
    }
  }

  // Purge every matching history entry (by entityId, relatedKey + matching value)
  const history = await tx.objectStore('history').getAll();
  const matchKeys = new Set<string>(
    [target.canonicalKey, target.normalizedQuestion].filter((v): v is string => Boolean(v)),
  );
  for (const h of history) {
    const matchesEntity = h.entityId === answerId;
    const matchesKeyAndVal =
      h.entityType === 'answer' &&
      Boolean(h.relatedKey && matchKeys.has(h.relatedKey)) &&
      (h.newValue === target.value || h.previousValue === target.value);
    if (matchesEntity || matchesKeyAndVal) {
      await tx.objectStore('history').delete(h.id);
      purgedHistory += 1;
    }
  }

  await tx.done;
  return { deletedCount, purgedHistory };
}

export async function upsertMapping(mapping: MappingRecord): Promise<MappingRecord> {
  const db = await getDb();
  const now = new Date().toISOString();
  const next: MappingRecord = { ...mapping, updatedAt: now };
  await db.put('mappings', next);
  return next;
}

export async function deleteMapping(mappingId: string): Promise<void> {
  const db = await getDb();
  await db.delete('mappings', mappingId);
}

export async function recordDedupIfNew(dedupId: string): Promise<boolean> {
  const db = await getDb();
  const tx = db.transaction('meta', 'readwrite');
  const existing = await tx.store.get(dedupId);
  if (existing) {
    await tx.done;
    return false;
  }
  await tx.store.put({ id: dedupId, createdAt: Date.now() });
  const all = await tx.store.getAll();
  if (all.length > LIMITS.MAX_DEDUP_ENTRIES) {
    const sorted = [...all].sort((a, b) => a.createdAt - b.createdAt);
    for (const old of sorted.slice(0, sorted.length - LIMITS.MAX_DEDUP_ENTRIES)) {
      await tx.store.delete(old.id);
    }
  }
  await tx.done;
  return true;
}

export async function incrementAnswerUseCount(answerId: string): Promise<void> {
  const db = await getDb();
  const tx = db.transaction('answers', 'readwrite');
  const ans = await tx.store.get(answerId);
  if (ans) {
    await tx.store.put({ ...ans, useCount: ans.useCount + 1 });
  }
  await tx.done;
}

export async function undoBatch(batchId: string): Promise<{ reverted: number }> {
  const db = await getDb();
  const tx = db.transaction(['profile', 'answers', 'history'], 'readwrite');
  const entries = await tx.objectStore('history').index('by-batchId').getAll(batchId);
  if (entries.length === 0) {
    await tx.done;
    return { reverted: 0 };
  }

  let profileChanged = false;
  let profile = (await tx.objectStore('profile').get('default')) ?? createEmptyProfile();
  let reverted = 0;

  for (const entry of entries) {
    if (entry.entityType === 'answer') {
      if (entry.action === 'create') {
        await tx.objectStore('answers').delete(entry.entityId);
        reverted += 1;
      } else if (entry.action === 'update' && entry.previousValue !== undefined) {
        const current = await tx.objectStore('answers').get(entry.entityId);
        if (current) {
          await tx.objectStore('answers').put({
            ...current,
            value: entry.previousValue,
            updatedAt: new Date().toISOString(),
          });
          reverted += 1;
        }
      } else if (entry.action === 'promote' && entry.previousValue?.startsWith('origin:')) {
        const current = await tx.objectStore('answers').get(entry.entityId);
        if (current) {
          await tx.objectStore('answers').put({
            ...current,
            scope: 'origin',
            origin: entry.previousValue.slice('origin:'.length),
            source: 'learned-submit',
            updatedAt: new Date().toISOString(),
          });
          reverted += 1;
        }
      }
    } else if (entry.entityType === 'profile' && entry.relatedKey) {
      const prev = entry.previousValue ?? '';
      if (applyProfileSlotValue(profile, entry.relatedKey, prev)) {
        profileChanged = true;
        reverted += 1;
      }
    }
    await tx.objectStore('history').delete(entry.id);
  }

  if (profileChanged) {
    profile = { ...profile, updatedAt: new Date().toISOString() };
    await tx.objectStore('profile').put(profile);
  }

  await tx.done;
  return { reverted };
}

export async function clearHistory(): Promise<void> {
  const db = await getDb();
  await db.clear('history');
}

export async function clearAllData(): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(
    ['profile', 'settings', 'answers', 'mappings', 'history', 'meta'],
    'readwrite',
  );
  await Promise.all([
    tx.objectStore('profile').clear(),
    tx.objectStore('settings').clear(),
    tx.objectStore('answers').clear(),
    tx.objectStore('mappings').clear(),
    tx.objectStore('history').clear(),
    tx.objectStore('meta').clear(),
  ]);
  await tx.done;
}

/**
 * Atomic full replacement used by encrypted backup restore.
 * Leaves autofill paused (masterEnabled: false) so the user can review restored data.
 */
export async function replaceAllDataAtomically(data: {
  profile: Profile;
  answers: AnswerRecord[];
  mappings: MappingRecord[];
  settings: Settings;
}): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(
    ['profile', 'settings', 'answers', 'mappings', 'history', 'meta'],
    'readwrite',
  );
  await Promise.all([
    tx.objectStore('profile').clear(),
    tx.objectStore('settings').clear(),
    tx.objectStore('answers').clear(),
    tx.objectStore('mappings').clear(),
    tx.objectStore('history').clear(),
    tx.objectStore('meta').clear(),
  ]);

  const now = new Date().toISOString();
  await tx.objectStore('profile').put({ ...data.profile, id: 'default', updatedAt: now });
  await tx.objectStore('settings').put({
    ...data.settings,
    id: 'default',
    masterEnabled: false, // Always paused for review after restore
    revision: (data.settings.revision ?? 0) + 1,
    updatedAt: now,
  });

  for (const answer of data.answers) {
    await tx.objectStore('answers').put(answer);
  }
  for (const mapping of data.mappings) {
    await tx.objectStore('mappings').put(mapping);
  }

  await tx.done;
}

export function applyProfileSlotValue(profile: Profile, key: string, value: string): boolean {
  switch (key) {
    case 'middleName':
      profile.contact.middleName = value;
      return true;
    case 'preferredName':
      profile.contact.preferredName = value;
      return true;
    case 'email':
      profile.contact.email = value;
      return true;
    case 'phone':
      profile.contact.phone = value;
      return true;
    case 'addressLine1':
      profile.address.line1 = value;
      return true;
    case 'addressLine2':
      profile.address.line2 = value;
      return true;
    case 'city':
      profile.address.city = value;
      return true;
    case 'state':
      profile.address.state = value;
      return true;
    case 'postalCode':
      profile.address.postalCode = value;
      return true;
    case 'country':
      profile.address.country = value;
      return true;
    case 'linkedinUrl':
      profile.professional.linkedinUrl = value;
      return true;
    case 'githubUrl':
      profile.professional.githubUrl = value;
      return true;
    case 'portfolioUrl':
      profile.professional.portfolioUrl = value;
      return true;
    case 'personalWebsite':
      profile.professional.personalWebsite = value;
      return true;
    case 'twitterUrl':
      profile.professional.twitterUrl = value;
      return true;
    default:
      return false;
  }
}

export function readProfileSlotValue(profile: Profile, key: string): string {
  switch (key) {
    case 'middleName':
      return profile.contact.middleName;
    case 'preferredName':
      return profile.contact.preferredName;
    case 'email':
      return profile.contact.email;
    case 'phone':
      return profile.contact.phone;
    case 'addressLine1':
      return profile.address.line1;
    case 'addressLine2':
      return profile.address.line2;
    case 'city':
      return profile.address.city;
    case 'state':
      return profile.address.state;
    case 'postalCode':
      return profile.address.postalCode;
    case 'country':
      return profile.address.country;
    case 'linkedinUrl':
      return profile.professional.linkedinUrl;
    case 'githubUrl':
      return profile.professional.githubUrl;
    case 'portfolioUrl':
      return profile.professional.portfolioUrl;
    case 'personalWebsite':
      return profile.professional.personalWebsite;
    case 'twitterUrl':
      return profile.professional.twitterUrl;
    default:
      return '';
  }
}

export async function appendHistoryEntries(entries: HistoryEntry[]): Promise<void> {
  if (entries.length === 0) return;
  const db = await getDb();
  const tx = db.transaction('history', 'readwrite');
  for (const e of entries) {
    await tx.store.put(e);
  }
  const all = await tx.store.getAll();
  await pruneStoreByCount(all, LIMITS.MAX_HISTORY_ENTRIES, (id) => tx.store.delete(id));
  await tx.done;
}

export async function putAnswersAndProfileBatch(params: {
  profileUpdate?: Profile;
  answersToPut: AnswerRecord[];
  historyEntries: HistoryEntry[];
}): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['profile', 'answers', 'history'], 'readwrite');
  if (params.profileUpdate) {
    await tx.objectStore('profile').put({
      ...params.profileUpdate,
      id: 'default',
      updatedAt: new Date().toISOString(),
    });
  }
  for (const ans of params.answersToPut) {
    await tx.objectStore('answers').put(ans);
  }
  for (const h of params.historyEntries) {
    await tx.objectStore('history').put(h);
  }
  const allHistory = await tx.objectStore('history').getAll();
  await pruneStoreByCount(allHistory, LIMITS.MAX_HISTORY_ENTRIES, (id) =>
    tx.objectStore('history').delete(id),
  );
  await tx.done;
}
