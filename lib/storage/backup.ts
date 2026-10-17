import { BACKUP_FORMAT_VERSION, LIMITS, SCHEMA_VERSION } from '../shared/constants';
import { byteLength } from '../shared/normalize';
import { isSensitiveField, isSensitiveValue } from '../shared/sensitive';
import {
  BackupEnvelopeSchema,
  type BackupEnvelope,
  type AnswerRecord,
  type MappingRecord,
  type Profile,
  type Settings,
} from '../shared/schemas';
import { getFullState, replaceAllDataAtomically } from './db';
import { migrateBackupPayload, type MigratedBackupPayload } from './migrations';

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) {
    throw new Error('Invalid base64 encoding in backup file.');
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function buildAdditionalData(
  formatVersion: number,
  algorithm: string,
  hash: string,
  iterations: number,
  saltB64: string,
  exportedAt: string,
): Uint8Array<ArrayBuffer> {
  const encoded = new TextEncoder().encode(
    `form-filler-encrypted-backup|v${formatVersion}|${algorithm}|${hash}|${iterations}|${saltB64}|${exportedAt}`,
  );
  const copy = new Uint8Array(new ArrayBuffer(encoded.byteLength));
  copy.set(encoded);
  return copy;
}

function toArrayBufferView(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const buf = new ArrayBuffer(bytes.byteLength);
  const view = new Uint8Array(buf);
  view.set(bytes);
  return view;
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
  usage: KeyUsage[],
): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );

  // Non-extractable AES-256-GCM key derived from passphrase
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBufferView(salt),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    {
      name: 'AES-GCM',
      length: 256,
    },
    false,
    usage,
  );
}

export interface BackupDataSnapshot {
  profile: Profile;
  answers: AnswerRecord[];
  mappings: MappingRecord[];
  settings: Settings;
}

export interface BackupPreview {
  exportedAt: string;
  schemaVersion: number;
  hasProfileData: boolean;
  educationCount: number;
  employmentCount: number;
  answerCount: number;
  mappingCount: number;
  originRuleCount: number;
  frameApprovalCount: number;
  droppedSensitiveAnswers: number;
}

/**
 * Encrypts profile, learned answers, mappings, and preferences (excluding history,
 * pending edits, and browser permission grants) into a versioned JSON envelope.
 */
export async function encryptBackupData(
  data: BackupDataSnapshot,
  passphrase: string,
  iterations: number = LIMITS.DEFAULT_KDF_ITERATIONS,
): Promise<string> {
  if (!passphrase || passphrase.length < 8) {
    throw new Error('Passphrase must be at least 8 characters long.');
  }
  if (
    !Number.isInteger(iterations) ||
    iterations < LIMITS.MIN_KDF_ITERATIONS ||
    iterations > LIMITS.MAX_KDF_ITERATIONS
  ) {
    throw new Error(
      `KDF iterations must be between ${LIMITS.MIN_KDF_ITERATIONS} and ${LIMITS.MAX_KDF_ITERATIONS}.`,
    );
  }

  // Filter any accidental sensitive answers before encrypting
  const safeAnswers = data.answers.filter(
    (a) =>
      !isSensitiveField({ label: a.questionLabel }).sensitive &&
      !isSensitiveValue(a.value, {
        isKnownNumericField: Boolean(a.canonicalKey),
        fieldLabel: a.questionLabel,
      }).sensitive,
  );

  const exportedAt = new Date().toISOString();
  const payload = {
    schemaVersion: SCHEMA_VERSION,
    exportedAt,
    profile: data.profile,
    answers: safeAnswers,
    mappings: data.mappings,
    settings: data.settings,
  };

  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const salt = crypto.getRandomValues(new Uint8Array(LIMITS.KDF_SALT_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(LIMITS.AES_IV_BYTES));
  const saltB64 = bytesToBase64(salt);
  const ivB64 = bytesToBase64(iv);
  const aad = buildAdditionalData(
    BACKUP_FORMAT_VERSION,
    'PBKDF2',
    'SHA-256',
    iterations,
    saltB64,
    exportedAt,
  );

  const key = await deriveAesKey(passphrase, salt, iterations, ['encrypt']);
  const ciphertextBuf = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBufferView(iv),
      additionalData: aad,
      tagLength: LIMITS.AES_TAG_BITS,
    },
    key,
    plaintext,
  );

  const envelope: BackupEnvelope = {
    format: 'form-filler-encrypted-backup',
    formatVersion: BACKUP_FORMAT_VERSION,
    kdf: {
      algorithm: 'PBKDF2',
      hash: 'SHA-256',
      iterations,
      salt: saltB64,
    },
    cipher: {
      algorithm: 'AES-GCM',
      iv: ivB64,
      tagLength: LIMITS.AES_TAG_BITS,
    },
    exportedAt,
    ciphertext: bytesToBase64(new Uint8Array(ciphertextBuf)),
  };

  const serialized = JSON.stringify(envelope, null, 2);
  if (byteLength(serialized) > LIMITS.MAX_BACKUP_BYTES) {
    throw new Error('Encrypted backup exceeds the maximum allowed file size.');
  }
  return serialized;
}

/**
 * Validates envelope bounds BEFORE deriving any key, decrypts with AES-256-GCM
 * authentication (including AAD version/KDF metadata), validates schema & migrates.
 */
export async function decryptBackupEnvelope(
  rawJson: string,
  passphrase: string,
): Promise<{ payload: MigratedBackupPayload; droppedSensitiveAnswers: number }> {
  if (!rawJson || byteLength(rawJson) > LIMITS.MAX_BACKUP_BYTES) {
    throw new Error('Backup file is empty or exceeds the 10 MB size limit.');
  }
  if (!passphrase) {
    throw new Error('Enter the backup passphrase to unlock this file.');
  }

  let parsedEnvelope: unknown;
  try {
    parsedEnvelope = JSON.parse(rawJson);
  } catch {
    throw new Error('Backup file is not valid JSON.');
  }

  const envelopeResult = BackupEnvelopeSchema.safeParse(parsedEnvelope);
  if (!envelopeResult.success) {
    throw new Error('Backup file format or encryption parameters are invalid or unsupported.');
  }
  const envelope = envelopeResult.data;

  const salt = base64ToBytes(envelope.kdf.salt);
  const iv = base64ToBytes(envelope.cipher.iv);
  const ciphertext = base64ToBytes(envelope.ciphertext);

  if (salt.byteLength !== LIMITS.KDF_SALT_BYTES) {
    throw new Error('Invalid backup salt length.');
  }
  if (iv.byteLength !== LIMITS.AES_IV_BYTES) {
    throw new Error('Invalid backup IV length.');
  }
  if (ciphertext.byteLength < 16) {
    throw new Error('Backup ciphertext is truncated or corrupted.');
  }

  const aad = buildAdditionalData(
    envelope.formatVersion,
    envelope.kdf.algorithm,
    envelope.kdf.hash,
    envelope.kdf.iterations,
    envelope.kdf.salt,
    envelope.exportedAt,
  );

  const key = await deriveAesKey(passphrase, salt, envelope.kdf.iterations, ['decrypt']);

  let plaintextBuf: ArrayBuffer;
  try {
    plaintextBuf = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBufferView(iv),
        additionalData: aad,
        tagLength: envelope.cipher.tagLength,
      },
      key,
      toArrayBufferView(ciphertext),
    );
  } catch {
    throw new Error('Incorrect passphrase or backup file has been modified or corrupted.');
  }

  let decodedJson: unknown;
  try {
    decodedJson = JSON.parse(new TextDecoder().decode(plaintextBuf));
  } catch {
    throw new Error('Decrypted backup contents are malformed.');
  }

  const migrated = migrateBackupPayload(decodedJson);

  // Re-apply sensitivity guard on restored answers
  const safeAnswers = migrated.answers.filter(
    (a) =>
      !isSensitiveField({ label: a.questionLabel }).sensitive &&
      !isSensitiveValue(a.value, {
        isKnownNumericField: Boolean(a.canonicalKey),
        fieldLabel: a.questionLabel,
      }).sensitive,
  );
  const droppedSensitiveAnswers = migrated.answers.length - safeAnswers.length;

  return {
    payload: {
      ...migrated,
      answers: safeAnswers,
    },
    droppedSensitiveAnswers,
  };
}

export function buildBackupPreview(
  payload: MigratedBackupPayload,
  droppedSensitiveAnswers: number,
): BackupPreview {
  const c = payload.profile.contact;
  const hasProfileData = Boolean(
    c.fullName || c.firstName || c.lastName || c.email || c.phone || payload.profile.education.length || payload.profile.employment.length,
  );
  return {
    exportedAt: payload.exportedAt,
    schemaVersion: payload.schemaVersion,
    hasProfileData,
    educationCount: payload.profile.education.length,
    employmentCount: payload.profile.employment.length,
    answerCount: payload.answers.length,
    mappingCount: payload.mappings.length,
    originRuleCount: Object.keys(payload.settings.originRules).length,
    frameApprovalCount: payload.settings.frameApprovals.length,
    droppedSensitiveAnswers,
  };
}

export async function exportDatabaseBackup(
  passphrase: string,
  iterations?: number,
): Promise<string> {
  const state = await getFullState();
  return encryptBackupData(
    {
      profile: state.profile,
      answers: state.answers,
      mappings: state.mappings,
      settings: state.settings,
    },
    passphrase,
    iterations,
  );
}

export async function previewDatabaseBackup(
  rawJson: string,
  passphrase: string,
): Promise<BackupPreview> {
  const { payload, droppedSensitiveAnswers } = await decryptBackupEnvelope(rawJson, passphrase);
  return buildBackupPreview(payload, droppedSensitiveAnswers);
}

export async function applyDatabaseBackup(
  rawJson: string,
  passphrase: string,
): Promise<BackupPreview> {
  const { payload, droppedSensitiveAnswers } = await decryptBackupEnvelope(rawJson, passphrase);
  await replaceAllDataAtomically({
    profile: payload.profile,
    answers: payload.answers,
    mappings: payload.mappings,
    settings: payload.settings,
  });
  return buildBackupPreview(payload, droppedSensitiveAnswers);
}
