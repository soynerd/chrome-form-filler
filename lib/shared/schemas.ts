import { z } from 'zod';
import { CANONICAL_KEYS } from './canonicalKeys';
import { LIMITS } from './constants';

// Disable runtime Function() probing for strict MV3 CSP compliance.
if (typeof z.config === 'function') {
  z.config({ jitless: true });
}

const ShortText = (max = 200) => z.string().max(max);
const OptionalText = (max = 200) => z.string().max(max).optional();

export const PartialDateSchema = z.object({
  year: z.string().regex(/^\d{4}$/).optional(),
  month: z.string().regex(/^(0?[1-9]|1[0-2])$/).optional(),
  day: z.string().regex(/^(0?[1-9]|[12]\d|3[01])$/).optional(),
  raw: OptionalText(40),
});
export type PartialDate = z.infer<typeof PartialDateSchema>;

export const AddressSchema = z.object({
  fullName: OptionalText(120),
  line1: ShortText(200).default(''),
  line2: ShortText(200).default(''),
  city: ShortText(120).default(''),
  state: ShortText(120).default(''),
  postalCode: ShortText(40).default(''),
  country: ShortText(120).default(''),
});
export type Address = z.infer<typeof AddressSchema>;

export const EducationRecordSchema = z.object({
  id: z.string().min(1).max(80),
  school: ShortText(200),
  degree: ShortText(160),
  fieldOfStudy: ShortText(160),
  location: ShortText(160).default(''),
  startDate: PartialDateSchema.optional(),
  endDate: PartialDateSchema.optional(),
  isCurrent: z.boolean().default(false),
  gpa: ShortText(30).default(''),
  description: ShortText(600).default(''),
});
export type EducationRecord = z.infer<typeof EducationRecordSchema>;

export const EmploymentRecordSchema = z.object({
  id: z.string().min(1).max(80),
  employer: ShortText(200),
  title: ShortText(160),
  location: ShortText(160).default(''),
  employmentType: ShortText(80).default(''),
  startDate: PartialDateSchema.optional(),
  endDate: PartialDateSchema.optional(),
  isCurrent: z.boolean().default(false),
  description: ShortText(1000).default(''),
});
export type EmploymentRecord = z.infer<typeof EmploymentRecordSchema>;

export const ReferenceRecordSchema = z.object({
  name: ShortText(120).default(''),
  relationship: ShortText(120).default(''),
  company: ShortText(160).default(''),
  title: ShortText(160).default(''),
  email: ShortText(254).default(''),
  phone: ShortText(60).default(''),
});
export type ReferenceRecord = z.infer<typeof ReferenceRecordSchema>;

export const ProfileSchema = z.object({
  id: z.literal('default').default('default'),
  schemaVersion: z.number().int().min(1).default(1),
  contact: z.object({
    fullName: ShortText(160).default(''),
    firstName: ShortText(100).default(''),
    middleName: ShortText(100).default(''),
    lastName: ShortText(100).default(''),
    preferredName: ShortText(100).default(''),
    email: ShortText(254).default(''),
    phone: ShortText(60).default(''),
    phoneCountryCode: ShortText(16).default(''),
  }),
  address: AddressSchema,
  shippingAddress: AddressSchema.optional(),
  billingAddress: AddressSchema.optional(),
  professional: z.object({
    currentTitle: ShortText(160).default(''),
    currentCompany: ShortText(160).default(''),
    linkedinUrl: ShortText(300).default(''),
    githubUrl: ShortText(300).default(''),
    portfolioUrl: ShortText(300).default(''),
    personalWebsite: ShortText(300).default(''),
    twitterUrl: ShortText(300).default(''),
    otherUrl: ShortText(300).default(''),
    skills: z.array(ShortText(80)).max(100).default([]),
    languages: z.array(ShortText(80)).max(40).default([]),
    summary: ShortText(1200).default(''),
  }),
  education: z.array(EducationRecordSchema).max(20).default([]),
  employment: z.array(EmploymentRecordSchema).max(30).default([]),
  reference: ReferenceRecordSchema.optional(),
  updatedAt: z.string().min(1).max(64),
});
export type Profile = z.infer<typeof ProfileSchema>;

export const FormSectionSchema = z.enum([
  'personal',
  'address',
  'shipping',
  'billing',
  'professional',
  'education',
  'employment',
  'reference',
  'custom',
  'general',
]);

export const ControlKindSchema = z.enum([
  'text',
  'email',
  'tel',
  'url',
  'number',
  'date',
  'month',
  'textarea',
  'select',
  'radio',
  'checkbox-group',
  'combobox',
]);

export const CanonicalKeySchema = z.enum(CANONICAL_KEYS);

export const AnswerScopeSchema = z.enum(['global', 'origin']);
export type AnswerScope = z.infer<typeof AnswerScopeSchema>;

export const AnswerSourceSchema = z.enum([
  'manual',
  'learned-submit',
  'learned-manual-save',
  'learned-conflict-local',
  'promoted',
]);
export type AnswerSource = z.infer<typeof AnswerSourceSchema>;

export const AnswerRecordSchema = z.object({
  id: z.string().min(1).max(100),
  canonicalKey: CanonicalKeySchema.optional(),
  normalizedQuestion: ShortText(200),
  questionLabel: ShortText(240),
  section: FormSectionSchema,
  controlType: ControlKindSchema,
  optionContext: z.array(ShortText(120)).max(60).default([]),
  scope: AnswerScopeSchema,
  origin: OptionalText(200),
  value: ShortText(LIMITS.MAX_VALUE_LENGTH),
  source: AnswerSourceSchema,
  conflictWithGlobal: z.boolean().optional(),
  createdAt: z.string().min(1).max(64),
  updatedAt: z.string().min(1).max(64),
  useCount: z.number().int().min(0).default(0),
});
export type AnswerRecord = z.infer<typeof AnswerRecordSchema>;

export const MappingRecordSchema = z.object({
  id: z.string().min(1).max(100),
  origin: z.string().min(1).max(200),
  labelFingerprint: z.string().min(1).max(240),
  labelPreview: ShortText(200),
  section: FormSectionSchema,
  targetType: z.enum(['profile', 'answer']),
  targetKey: z.string().min(1).max(160),
  approvedAt: z.string().min(1).max(64),
  updatedAt: z.string().min(1).max(64),
});
export type MappingRecord = z.infer<typeof MappingRecordSchema>;

export const OriginRuleSchema = z.object({
  mode: z.enum(['inherit', 'allow', 'pause']).default('inherit'),
  allowHttp: z.boolean().default(false),
  updatedAt: z.string().min(1).max(64),
});
export type OriginRule = z.infer<typeof OriginRuleSchema>;

export const FrameApprovalSchema = z.object({
  topOrigin: z.string().min(1).max(200),
  frameOrigin: z.string().min(1).max(200),
  approvedAt: z.string().min(1).max(64),
});
export type FrameApproval = z.infer<typeof FrameApprovalSchema>;

export const SettingsSchema = z.object({
  id: z.literal('default').default('default'),
  schemaVersion: z.number().int().min(1).default(1),
  masterEnabled: z.boolean().default(false),
  learningEnabled: z.boolean().default(true),
  autoFillHttps: z.boolean().default(true),
  onboardingCompleted: z.boolean().default(false),
  originRules: z.record(z.string(), OriginRuleSchema).default({}),
  frameApprovals: z.array(FrameApprovalSchema).max(200).default([]),
  revision: z.number().int().min(0).default(0),
  updatedAt: z.string().min(1).max(64),
});
export type Settings = z.infer<typeof SettingsSchema>;

export const HistoryEntrySchema = z.object({
  id: z.string().min(1).max(100),
  batchId: z.string().min(1).max(100),
  entityType: z.enum(['profile', 'answer', 'mapping', 'settings']),
  entityId: z.string().min(1).max(120),
  relatedKey: OptionalText(160),
  origin: ShortText(200),
  action: z.enum(['create', 'update', 'delete', 'promote']),
  previousValue: z.string().max(LIMITS.MAX_VALUE_LENGTH).optional(),
  newValue: z.string().max(LIMITS.MAX_VALUE_LENGTH).optional(),
  summary: ShortText(200),
  createdAt: z.string().min(1).max(64),
});
export type HistoryEntry = z.infer<typeof HistoryEntrySchema>;

// ===== Detection & Matching Descriptor Schemas =====

export const FieldOptionSchema = z.object({
  value: ShortText(LIMITS.MAX_OPTION_TEXT_LENGTH),
  label: ShortText(LIMITS.MAX_OPTION_TEXT_LENGTH),
});
export type FieldOption = z.infer<typeof FieldOptionSchema>;

export const FieldConstraintsSchema = z.object({
  required: z.boolean().optional(),
  minLength: z.number().int().min(0).max(10000).optional(),
  maxLength: z.number().int().min(0).max(100000).optional(),
  min: OptionalText(40),
  max: OptionalText(40),
  pattern: OptionalText(200),
});
export type FieldConstraints = z.infer<typeof FieldConstraintsSchema>;

export const FieldDescriptorSchema = z.object({
  fieldId: z.string().min(1).max(120),
  formId: z.string().min(1).max(120),
  inputType: ShortText(32),
  controlKind: ControlKindSchema,
  autocomplete: OptionalText(120),
  label: ShortText(LIMITS.MAX_LABEL_LENGTH),
  ariaLabel: OptionalText(LIMITS.MAX_LABEL_LENGTH),
  legend: OptionalText(LIMITS.MAX_LABEL_LENGTH),
  sectionHeading: OptionalText(LIMITS.MAX_LABEL_LENGTH),
  name: OptionalText(120),
  domId: OptionalText(120),
  placeholder: OptionalText(LIMITS.MAX_LABEL_LENGTH),
  sectionHint: FormSectionSchema,
  groupIndex: z.number().int().min(0).max(20).optional(),
  groupOrderHint: z.enum(['newest-first', 'oldest-first', 'unspecified']).optional(),
  groupClueText: OptionalText(160),
  options: z.array(FieldOptionSchema).max(LIMITS.MAX_OPTIONS_PER_FIELD).optional(),
  constraints: FieldConstraintsSchema.optional(),
  isEmpty: z.boolean(),
});
export type FieldDescriptor = z.infer<typeof FieldDescriptorSchema>;

export const MatchCandidateSummarySchema = z.object({
  targetType: z.enum(['profile', 'answer']),
  targetKey: ShortText(160),
  label: ShortText(160),
  score: z.number().min(0).max(100),
  signal: ShortText(80),
});
export type MatchCandidateSummary = z.infer<typeof MatchCandidateSummarySchema>;

export const MatchDecisionSchema = z.object({
  fieldId: z.string().min(1).max(120),
  action: z.enum(['fill', 'skip']),
  targetType: z.enum(['profile', 'answer']).optional(),
  targetKey: OptionalText(160),
  targetLabel: OptionalText(160),
  value: z.string().max(LIMITS.MAX_VALUE_LENGTH).optional(),
  values: z.array(ShortText(160)).max(40).optional(), // for safe checkbox groups
  score: z.number().min(0).max(100),
  lead: z.number().min(0).max(100),
  reason: ShortText(240),
  scope: AnswerScopeSchema.optional(),
  source: OptionalText(60),
  candidates: z.array(MatchCandidateSummarySchema).max(5).default([]),
});
export type MatchDecision = z.infer<typeof MatchDecisionSchema>;

// ===== Access Policy Status =====

export const AccessStatusCodeSchema = z.enum([
  'enabled',
  'onboarding-needed',
  'paused-global',
  'paused-site',
  'permission-needed',
  'http-opt-in-needed',
  'blocked-url',
  'frame-approval-needed',
]);
export type AccessStatusCode = z.infer<typeof AccessStatusCodeSchema>;

export const SitePolicyStatusSchema = z.object({
  status: AccessStatusCodeSchema,
  origin: ShortText(200),
  protocol: z.enum(['https', 'http', 'other']),
  isLocalhost: z.boolean(),
  canFill: z.boolean(),
  canLearn: z.boolean(),
  hasHostPermission: z.boolean(),
  masterEnabled: z.boolean(),
  learningEnabled: z.boolean(),
  onboardingCompleted: z.boolean(),
  sitePaused: z.boolean(),
  httpOptIn: z.boolean(),
  frameApproved: z.boolean(),
  reason: ShortText(240),
});
export type SitePolicyStatus = z.infer<typeof SitePolicyStatusSchema>;

// ===== Learning Submission Schemas =====

export const CandidateEditSchema = z.object({
  fieldId: z.string().min(1).max(120),
  descriptor: FieldDescriptorSchema,
  value: ShortText(LIMITS.MAX_VALUE_LENGTH),
  editedAt: z.string().min(1).max(64),
  stepKey: OptionalText(120),
});
export type CandidateEdit = z.infer<typeof CandidateEditSchema>;

export const ReviewItemSchema = z.object({
  fieldId: z.string().min(1).max(120),
  label: ShortText(LIMITS.MAX_LABEL_LENGTH),
  controlKind: ControlKindSchema,
  sectionHint: FormSectionSchema,
  status: z.enum(['filled', 'skipped', 'deferred', 'protected', 'error']),
  reason: ShortText(240),
  score: z.number().min(0).max(100),
  targetKey: OptionalText(160),
  targetLabel: OptionalText(160),
  lastWritten: z.boolean().default(false),
});
export type ReviewItem = z.infer<typeof ReviewItemSchema>;

// ===== Encrypted Backup Envelope Schema =====

export const BackupEnvelopeSchema = z.object({
  format: z.literal('form-filler-encrypted-backup'),
  formatVersion: z.literal(1),
  kdf: z.object({
    algorithm: z.literal('PBKDF2'),
    hash: z.literal('SHA-256'),
    iterations: z.number().int().min(LIMITS.MIN_KDF_ITERATIONS).max(LIMITS.MAX_KDF_ITERATIONS),
    salt: z.string().min(16).max(64),
  }),
  cipher: z.object({
    algorithm: z.literal('AES-GCM'),
    iv: z.string().min(12).max(32),
    tagLength: z.literal(LIMITS.AES_TAG_BITS),
  }),
  exportedAt: z.string().min(1).max(64),
  ciphertext: z.string().min(16).max(LIMITS.MAX_BACKUP_BYTES),
});
export type BackupEnvelope = z.infer<typeof BackupEnvelopeSchema>;

export const BackupPayloadSchema = z.object({
  schemaVersion: z.number().int().min(1).max(10),
  exportedAt: z.string().min(1).max(64),
  profile: ProfileSchema,
  answers: z.array(AnswerRecordSchema).max(5000),
  mappings: z.array(MappingRecordSchema).max(2000),
  settings: SettingsSchema,
});
export type BackupPayload = z.infer<typeof BackupPayloadSchema>;

// ===== Message Schemas (Strictly Discriminated) =====

export const ContentMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('content:check-policy'),
    docToken: z.string().min(8).max(80),
    topOrigin: OptionalText(200),
    frameOrigin: z.string().min(1).max(200),
    isTopFrame: z.boolean(),
  }),
  z.object({
    type: z.literal('content:match-fields'),
    docToken: z.string().min(8).max(80),
    frameOrigin: z.string().min(1).max(200),
    topOrigin: OptionalText(200),
    isTopFrame: z.boolean(),
    fields: z.array(FieldDescriptorSchema).max(LIMITS.MAX_FIELDS_PER_SCAN),
  }),
  z.object({
    type: z.literal('content:submit-candidates'),
    docToken: z.string().min(8).max(80),
    submissionId: z.string().min(8).max(120),
    frameOrigin: z.string().min(1).max(200),
    topOrigin: OptionalText(200),
    isTopFrame: z.boolean(),
    trigger: z.enum(['native-submit', 'confirmed-spa-submit', 'manual-save']),
    candidates: z.array(CandidateEditSchema).max(80),
  }),
  z.object({
    type: z.literal('content:stage-flow-candidates'),
    docToken: z.string().min(8).max(80),
    flowId: z.string().min(4).max(120),
    stepKey: z.string().min(1).max(120),
    frameOrigin: z.string().min(1).max(200),
    candidates: z.array(CandidateEditSchema).max(60),
  }),
  z.object({
    type: z.literal('content:discard-flow-candidates'),
    docToken: z.string().min(8).max(80),
    flowId: z.string().min(4).max(120),
  }),
  z.object({
    type: z.literal('content:report-stats'),
    docToken: z.string().min(8).max(80),
    frameOrigin: z.string().min(1).max(200),
    filledCount: z.number().int().min(0).max(500),
    skippedCount: z.number().int().min(0).max(500),
    pendingEditCount: z.number().int().min(0).max(200),
    lastSavedCount: z.number().int().min(0).max(200).optional(),
    lastSavedBatchId: OptionalText(120),
  }),
]);
export type ContentMessage = z.infer<typeof ContentMessageSchema>;

export const AdminMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('admin:get-state') }),
  z.object({ type: z.literal('admin:get-site-status'), url: ShortText(2048), tabId: z.number().int().min(0).optional() }),
  z.object({
    type: z.literal('admin:update-profile'),
    profile: ProfileSchema,
  }),
  z.object({
    type: z.literal('admin:update-settings'),
    patch: z
      .object({
        masterEnabled: z.boolean().optional(),
        learningEnabled: z.boolean().optional(),
        autoFillHttps: z.boolean().optional(),
        onboardingCompleted: z.boolean().optional(),
      })
      .strict(),
    expectedRevision: z.number().int().min(0).optional(),
  }),
  z.object({
    type: z.literal('admin:set-origin-rule'),
    origin: z.string().min(1).max(200),
    rule: z.object({
      mode: z.enum(['inherit', 'allow', 'pause']).optional(),
      allowHttp: z.boolean().optional(),
    }),
  }),
  z.object({
    type: z.literal('admin:set-frame-approval'),
    topOrigin: z.string().min(1).max(200),
    frameOrigin: z.string().min(1).max(200),
    approved: z.boolean(),
  }),
  z.object({
    type: z.literal('admin:upsert-answer'),
    answer: AnswerRecordSchema,
  }),
  z.object({
    type: z.literal('admin:promote-answer'),
    answerId: z.string().min(1).max(100),
  }),
  z.object({
    type: z.literal('admin:forget-answer'),
    answerId: z.string().min(1).max(100),
  }),
  z.object({
    type: z.literal('admin:upsert-mapping'),
    mapping: MappingRecordSchema,
  }),
  z.object({
    type: z.literal('admin:delete-mapping'),
    mappingId: z.string().min(1).max(100),
  }),
  z.object({
    type: z.literal('admin:undo-batch'),
    batchId: z.string().min(1).max(100),
  }),
  z.object({
    type: z.literal('admin:clear-history'),
  }),
  z.object({
    type: z.literal('admin:clear-all-data'),
  }),
  z.object({
    type: z.literal('admin:sync-permissions'),
    injectOpenTabs: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('admin:export-backup'),
    passphrase: z.string().min(8).max(256),
    iterations: z.number().int().min(LIMITS.MIN_KDF_ITERATIONS).max(LIMITS.MAX_KDF_ITERATIONS).optional(),
  }),
  z.object({
    type: z.literal('admin:preview-backup'),
    rawJson: z.string().min(20).max(LIMITS.MAX_BACKUP_BYTES),
    passphrase: z.string().min(1).max(256),
  }),
  z.object({
    type: z.literal('admin:apply-backup'),
    rawJson: z.string().min(20).max(LIMITS.MAX_BACKUP_BYTES),
    passphrase: z.string().min(1).max(256),
  }),
  z.object({
    type: z.literal('admin:open-options'),
    section: OptionalText(40),
  }),
]);
export type AdminMessage = z.infer<typeof AdminMessageSchema>;

export const TabCommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('tab:fill-now') }),
  z.object({ type: z.literal('tab:get-review') }),
  z.object({ type: z.literal('tab:undo-fill') }),
  z.object({ type: z.literal('tab:get-pending-saves') }),
  z.object({
    type: z.literal('tab:save-selected-answers'),
    fieldIds: z.array(z.string().min(1).max(120)).max(60),
  }),
  z.object({ type: z.literal('tab:pause-sync'), enabled: z.boolean(), learningEnabled: z.boolean() }),
]);
export type TabCommand = z.infer<typeof TabCommandSchema>;
