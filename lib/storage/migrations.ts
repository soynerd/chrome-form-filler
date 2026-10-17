import { LIMITS, SCHEMA_VERSION } from '../shared/constants';
import {
  BackupPayloadSchema,
  ProfileSchema,
  SettingsSchema,
  type AnswerRecord,
  type MappingRecord,
  type Profile,
  type Settings,
} from '../shared/schemas';

export function createEmptyProfile(now = new Date().toISOString()): Profile {
  return {
    id: 'default',
    schemaVersion: SCHEMA_VERSION,
    contact: {
      fullName: '',
      firstName: '',
      middleName: '',
      lastName: '',
      preferredName: '',
      email: '',
      phone: '',
      phoneCountryCode: '',
    },
    address: {
      line1: '',
      line2: '',
      city: '',
      state: '',
      postalCode: '',
      country: '',
    },
    professional: {
      currentTitle: '',
      currentCompany: '',
      linkedinUrl: '',
      githubUrl: '',
      portfolioUrl: '',
      personalWebsite: '',
      twitterUrl: '',
      otherUrl: '',
      skills: [],
      languages: [],
      summary: '',
    },
    education: [],
    employment: [],
    updatedAt: now,
  };
}

export function createDefaultSettings(now = new Date().toISOString()): Settings {
  return {
    id: 'default',
    schemaVersion: SCHEMA_VERSION,
    masterEnabled: false,
    learningEnabled: true,
    autoFillHttps: true,
    onboardingCompleted: false,
    originRules: {},
    frameApprovals: [],
    revision: 0,
    updatedAt: now,
  };
}

export function migrateProfile(raw: unknown): Profile {
  if (!raw || typeof raw !== 'object') {
    return createEmptyProfile();
  }
  const obj = { ...(raw as Record<string, unknown>) };
  if (typeof obj.schemaVersion !== 'number' || obj.schemaVersion < 1) {
    obj.schemaVersion = 1;
  }
  if (!obj.updatedAt) {
    obj.updatedAt = new Date().toISOString();
  }
  obj.id = 'default';
  return ProfileSchema.parse(obj);
}

export function migrateSettings(raw: unknown): Settings {
  if (!raw || typeof raw !== 'object') {
    return createDefaultSettings();
  }
  const obj = { ...(raw as Record<string, unknown>) };
  if (typeof obj.schemaVersion !== 'number' || obj.schemaVersion < 1) {
    obj.schemaVersion = 1;
  }
  if (!obj.updatedAt) {
    obj.updatedAt = new Date().toISOString();
  }
  obj.id = 'default';
  return SettingsSchema.parse(obj);
}

export interface MigratedBackupPayload {
  schemaVersion: number;
  exportedAt: string;
  profile: Profile;
  answers: AnswerRecord[];
  mappings: MappingRecord[];
  settings: Settings;
}

export function migrateBackupPayload(raw: unknown): MigratedBackupPayload {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Backup payload must be an object.');
  }
  const obj = raw as Record<string, unknown>;
  const version = typeof obj.schemaVersion === 'number' ? obj.schemaVersion : 1;
  if (version > SCHEMA_VERSION) {
    throw new Error(`Unsupported backup schema version (${version}). Update Form Filler first.`);
  }

  const normalized = {
    schemaVersion: SCHEMA_VERSION,
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
    profile: migrateProfile(obj.profile),
    answers: Array.isArray(obj.answers) ? obj.answers : [],
    mappings: Array.isArray(obj.mappings) ? obj.mappings : [],
    settings: migrateSettings(obj.settings),
  };

  const parsed = BackupPayloadSchema.parse(normalized);

  // Deduplicate/bound safety
  if (parsed.answers.length > 5000 || parsed.mappings.length > 2000) {
    throw new Error('Backup contains more records than allowed.');
  }

  // Enforce safe length bounds on history-free restore
  return {
    schemaVersion: parsed.schemaVersion,
    exportedAt: parsed.exportedAt,
    profile: parsed.profile,
    answers: parsed.answers.map((a) => ({
      ...a,
      value: a.value.slice(0, LIMITS.MAX_VALUE_LENGTH),
    })),
    mappings: parsed.mappings,
    settings: {
      ...parsed.settings,
      // Always pause autofill immediately after restore for user review
      masterEnabled: false,
    },
  };
}
