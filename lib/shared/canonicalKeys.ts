export type FormSection =
  | 'personal'
  | 'address'
  | 'shipping'
  | 'billing'
  | 'professional'
  | 'education'
  | 'employment'
  | 'reference'
  | 'custom'
  | 'general';

export type CanonicalControlKind =
  | 'text'
  | 'email'
  | 'tel'
  | 'url'
  | 'number'
  | 'date'
  | 'month'
  | 'textarea'
  | 'select'
  | 'radio'
  | 'checkbox-group'
  | 'combobox';

export const CANONICAL_KEYS = [
  // Contact / personal
  'fullName',
  'firstName',
  'middleName',
  'lastName',
  'preferredName',
  'email',
  'phone',
  'phoneCountryCode',
  // Home address
  'addressLine1',
  'addressLine2',
  'city',
  'state',
  'postalCode',
  'country',
  // Shipping address (separate!)
  'shippingFullName',
  'shippingAddressLine1',
  'shippingAddressLine2',
  'shippingCity',
  'shippingState',
  'shippingPostalCode',
  'shippingCountry',
  // Billing address (separate!)
  'billingFullName',
  'billingAddressLine1',
  'billingAddressLine2',
  'billingCity',
  'billingState',
  'billingPostalCode',
  'billingCountry',
  // Professional identity & links (kept strictly distinct!)
  'currentTitle',
  'currentCompany',
  'linkedinUrl',
  'githubUrl',
  'portfolioUrl',
  'personalWebsite',
  'twitterUrl',
  'otherUrl',
  'skills',
  'languages',
  'summary',
  // Repeatable education fields
  'education.school',
  'education.degree',
  'education.fieldOfStudy',
  'education.location',
  'education.startDate',
  'education.endDate',
  'education.gpa',
  'education.description',
  // Repeatable employment fields
  'employment.employer',
  'employment.title',
  'employment.location',
  'employment.employmentType',
  'employment.startDate',
  'employment.endDate',
  'employment.description',
  // Separate reference fields
  'reference.name',
  'reference.relationship',
  'reference.company',
  'reference.title',
  'reference.email',
  'reference.phone',
  // Recognized low-risk custom categories (eligible for origin-scoped auto-learning)
  'custom.preferredOfficeLocation',
  'custom.workModePreference',
  'custom.preferredStartDate',
  'custom.noticePeriod',
  'custom.preferredContactMethod',
  'custom.referralSource',
] as const;

export type CanonicalKey = (typeof CANONICAL_KEYS)[number];

export interface CanonicalKeyMeta {
  key: CanonicalKey;
  label: string;
  section: FormSection;
  controlKinds: readonly CanonicalControlKind[];
  allowGlobalAutoPromote: boolean;
  isUrl?: boolean;
  isEmail?: boolean;
  isPhone?: boolean;
  isDate?: boolean;
  isRepeatable?: boolean;
}

export const CANONICAL_KEY_META: Record<CanonicalKey, CanonicalKeyMeta> = {
  fullName: {
    key: 'fullName',
    label: 'Full Name',
    section: 'personal',
    controlKinds: ['text'],
    allowGlobalAutoPromote: false,
  },
  firstName: {
    key: 'firstName',
    label: 'First Name',
    section: 'personal',
    controlKinds: ['text'],
    allowGlobalAutoPromote: false,
  },
  middleName: {
    key: 'middleName',
    label: 'Middle Name',
    section: 'personal',
    controlKinds: ['text'],
    allowGlobalAutoPromote: true,
  },
  lastName: {
    key: 'lastName',
    label: 'Last Name',
    section: 'personal',
    controlKinds: ['text'],
    allowGlobalAutoPromote: false,
  },
  preferredName: {
    key: 'preferredName',
    label: 'Preferred Name',
    section: 'personal',
    controlKinds: ['text'],
    allowGlobalAutoPromote: true,
  },
  email: {
    key: 'email',
    label: 'Email',
    section: 'personal',
    controlKinds: ['email', 'text'],
    allowGlobalAutoPromote: true,
    isEmail: true,
  },
  phone: {
    key: 'phone',
    label: 'Phone',
    section: 'personal',
    controlKinds: ['tel', 'text'],
    allowGlobalAutoPromote: true,
    isPhone: true,
  },
  phoneCountryCode: {
    key: 'phoneCountryCode',
    label: 'Phone Country Code',
    section: 'personal',
    controlKinds: ['tel', 'text', 'select', 'combobox'],
    allowGlobalAutoPromote: false,
  },
  addressLine1: {
    key: 'addressLine1',
    label: 'Address Line 1',
    section: 'address',
    controlKinds: ['text'],
    allowGlobalAutoPromote: true,
  },
  addressLine2: {
    key: 'addressLine2',
    label: 'Address Line 2',
    section: 'address',
    controlKinds: ['text'],
    allowGlobalAutoPromote: true,
  },
  city: {
    key: 'city',
    label: 'City',
    section: 'address',
    controlKinds: ['text', 'select', 'combobox'],
    allowGlobalAutoPromote: true,
  },
  state: {
    key: 'state',
    label: 'State / Province',
    section: 'address',
    controlKinds: ['text', 'select', 'combobox'],
    allowGlobalAutoPromote: true,
  },
  postalCode: {
    key: 'postalCode',
    label: 'Postal Code',
    section: 'address',
    controlKinds: ['text', 'number'],
    allowGlobalAutoPromote: true,
  },
  country: {
    key: 'country',
    label: 'Country',
    section: 'address',
    controlKinds: ['text', 'select', 'combobox'],
    allowGlobalAutoPromote: true,
  },
  shippingFullName: {
    key: 'shippingFullName',
    label: 'Shipping Recipient',
    section: 'shipping',
    controlKinds: ['text'],
    allowGlobalAutoPromote: false,
  },
  shippingAddressLine1: {
    key: 'shippingAddressLine1',
    label: 'Shipping Address Line 1',
    section: 'shipping',
    controlKinds: ['text'],
    allowGlobalAutoPromote: false,
  },
  shippingAddressLine2: {
    key: 'shippingAddressLine2',
    label: 'Shipping Address Line 2',
    section: 'shipping',
    controlKinds: ['text'],
    allowGlobalAutoPromote: false,
  },
  shippingCity: {
    key: 'shippingCity',
    label: 'Shipping City',
    section: 'shipping',
    controlKinds: ['text', 'select', 'combobox'],
    allowGlobalAutoPromote: false,
  },
  shippingState: {
    key: 'shippingState',
    label: 'Shipping State / Province',
    section: 'shipping',
    controlKinds: ['text', 'select', 'combobox'],
    allowGlobalAutoPromote: false,
  },
  shippingPostalCode: {
    key: 'shippingPostalCode',
    label: 'Shipping Postal Code',
    section: 'shipping',
    controlKinds: ['text', 'number'],
    allowGlobalAutoPromote: false,
  },
  shippingCountry: {
    key: 'shippingCountry',
    label: 'Shipping Country',
    section: 'shipping',
    controlKinds: ['text', 'select', 'combobox'],
    allowGlobalAutoPromote: false,
  },
  billingFullName: {
    key: 'billingFullName',
    label: 'Billing Name',
    section: 'billing',
    controlKinds: ['text'],
    allowGlobalAutoPromote: false,
  },
  billingAddressLine1: {
    key: 'billingAddressLine1',
    label: 'Billing Address Line 1',
    section: 'billing',
    controlKinds: ['text'],
    allowGlobalAutoPromote: false,
  },
  billingAddressLine2: {
    key: 'billingAddressLine2',
    label: 'Billing Address Line 2',
    section: 'billing',
    controlKinds: ['text'],
    allowGlobalAutoPromote: false,
  },
  billingCity: {
    key: 'billingCity',
    label: 'Billing City',
    section: 'billing',
    controlKinds: ['text', 'select', 'combobox'],
    allowGlobalAutoPromote: false,
  },
  billingState: {
    key: 'billingState',
    label: 'Billing State / Province',
    section: 'billing',
    controlKinds: ['text', 'select', 'combobox'],
    allowGlobalAutoPromote: false,
  },
  billingPostalCode: {
    key: 'billingPostalCode',
    label: 'Billing Postal Code',
    section: 'billing',
    controlKinds: ['text', 'number'],
    allowGlobalAutoPromote: false,
  },
  billingCountry: {
    key: 'billingCountry',
    label: 'Billing Country',
    section: 'billing',
    controlKinds: ['text', 'select', 'combobox'],
    allowGlobalAutoPromote: false,
  },
  currentTitle: {
    key: 'currentTitle',
    label: 'Current Job Title',
    section: 'professional',
    controlKinds: ['text'],
    allowGlobalAutoPromote: false,
  },
  currentCompany: {
    key: 'currentCompany',
    label: 'Current Company',
    section: 'professional',
    controlKinds: ['text'],
    allowGlobalAutoPromote: false,
  },
  linkedinUrl: {
    key: 'linkedinUrl',
    label: 'LinkedIn URL',
    section: 'professional',
    controlKinds: ['url', 'text'],
    allowGlobalAutoPromote: true,
    isUrl: true,
  },
  githubUrl: {
    key: 'githubUrl',
    label: 'GitHub URL',
    section: 'professional',
    controlKinds: ['url', 'text'],
    allowGlobalAutoPromote: true,
    isUrl: true,
  },
  portfolioUrl: {
    key: 'portfolioUrl',
    label: 'Portfolio URL',
    section: 'professional',
    controlKinds: ['url', 'text'],
    allowGlobalAutoPromote: true,
    isUrl: true,
  },
  personalWebsite: {
    key: 'personalWebsite',
    label: 'Personal Website',
    section: 'professional',
    controlKinds: ['url', 'text'],
    allowGlobalAutoPromote: true,
    isUrl: true,
  },
  twitterUrl: {
    key: 'twitterUrl',
    label: 'Twitter / X URL',
    section: 'professional',
    controlKinds: ['url', 'text'],
    allowGlobalAutoPromote: true,
    isUrl: true,
  },
  otherUrl: {
    key: 'otherUrl',
    label: 'Other Link',
    section: 'professional',
    controlKinds: ['url', 'text'],
    allowGlobalAutoPromote: false,
    isUrl: true,
  },
  skills: {
    key: 'skills',
    label: 'Skills',
    section: 'professional',
    controlKinds: ['text', 'textarea', 'checkbox-group'],
    allowGlobalAutoPromote: false,
  },
  languages: {
    key: 'languages',
    label: 'Languages',
    section: 'professional',
    controlKinds: ['text', 'textarea', 'checkbox-group', 'select'],
    allowGlobalAutoPromote: false,
  },
  summary: {
    key: 'summary',
    label: 'Professional Summary',
    section: 'professional',
    controlKinds: ['textarea'],
    allowGlobalAutoPromote: false,
  },
  'education.school': {
    key: 'education.school',
    label: 'School / University',
    section: 'education',
    controlKinds: ['text', 'combobox'],
    allowGlobalAutoPromote: false,
    isRepeatable: true,
  },
  'education.degree': {
    key: 'education.degree',
    label: 'Degree',
    section: 'education',
    controlKinds: ['text', 'select', 'combobox'],
    allowGlobalAutoPromote: false,
    isRepeatable: true,
  },
  'education.fieldOfStudy': {
    key: 'education.fieldOfStudy',
    label: 'Field of Study',
    section: 'education',
    controlKinds: ['text', 'combobox'],
    allowGlobalAutoPromote: false,
    isRepeatable: true,
  },
  'education.location': {
    key: 'education.location',
    label: 'School Location',
    section: 'education',
    controlKinds: ['text'],
    allowGlobalAutoPromote: false,
    isRepeatable: true,
  },
  'education.startDate': {
    key: 'education.startDate',
    label: 'Education Start Date',
    section: 'education',
    controlKinds: ['date', 'month', 'number', 'text'],
    allowGlobalAutoPromote: false,
    isDate: true,
    isRepeatable: true,
  },
  'education.endDate': {
    key: 'education.endDate',
    label: 'Education End Date',
    section: 'education',
    controlKinds: ['date', 'month', 'number', 'text'],
    allowGlobalAutoPromote: false,
    isDate: true,
    isRepeatable: true,
  },
  'education.gpa': {
    key: 'education.gpa',
    label: 'GPA / Grade',
    section: 'education',
    controlKinds: ['text', 'number'],
    allowGlobalAutoPromote: false,
    isRepeatable: true,
  },
  'education.description': {
    key: 'education.description',
    label: 'Education Description',
    section: 'education',
    controlKinds: ['textarea'],
    allowGlobalAutoPromote: false,
    isRepeatable: true,
  },
  'employment.employer': {
    key: 'employment.employer',
    label: 'Employer / Company',
    section: 'employment',
    controlKinds: ['text', 'combobox'],
    allowGlobalAutoPromote: false,
    isRepeatable: true,
  },
  'employment.title': {
    key: 'employment.title',
    label: 'Job Title',
    section: 'employment',
    controlKinds: ['text'],
    allowGlobalAutoPromote: false,
    isRepeatable: true,
  },
  'employment.location': {
    key: 'employment.location',
    label: 'Work Location',
    section: 'employment',
    controlKinds: ['text'],
    allowGlobalAutoPromote: false,
    isRepeatable: true,
  },
  'employment.employmentType': {
    key: 'employment.employmentType',
    label: 'Employment Type',
    section: 'employment',
    controlKinds: ['select', 'radio', 'text', 'combobox'],
    allowGlobalAutoPromote: false,
    isRepeatable: true,
  },
  'employment.startDate': {
    key: 'employment.startDate',
    label: 'Employment Start Date',
    section: 'employment',
    controlKinds: ['date', 'month', 'number', 'text'],
    allowGlobalAutoPromote: false,
    isDate: true,
    isRepeatable: true,
  },
  'employment.endDate': {
    key: 'employment.endDate',
    label: 'Employment End Date',
    section: 'employment',
    controlKinds: ['date', 'month', 'number', 'text'],
    allowGlobalAutoPromote: false,
    isDate: true,
    isRepeatable: true,
  },
  'employment.description': {
    key: 'employment.description',
    label: 'Role Description',
    section: 'employment',
    controlKinds: ['textarea'],
    allowGlobalAutoPromote: false,
    isRepeatable: true,
  },
  'reference.name': {
    key: 'reference.name',
    label: 'Reference Name',
    section: 'reference',
    controlKinds: ['text'],
    allowGlobalAutoPromote: false,
  },
  'reference.relationship': {
    key: 'reference.relationship',
    label: 'Reference Relationship',
    section: 'reference',
    controlKinds: ['text'],
    allowGlobalAutoPromote: false,
  },
  'reference.company': {
    key: 'reference.company',
    label: 'Reference Company',
    section: 'reference',
    controlKinds: ['text'],
    allowGlobalAutoPromote: false,
  },
  'reference.title': {
    key: 'reference.title',
    label: 'Reference Title',
    section: 'reference',
    controlKinds: ['text'],
    allowGlobalAutoPromote: false,
  },
  'reference.email': {
    key: 'reference.email',
    label: 'Reference Email',
    section: 'reference',
    controlKinds: ['email', 'text'],
    allowGlobalAutoPromote: false,
    isEmail: true,
  },
  'reference.phone': {
    key: 'reference.phone',
    label: 'Reference Phone',
    section: 'reference',
    controlKinds: ['tel', 'text'],
    allowGlobalAutoPromote: false,
    isPhone: true,
  },
  'custom.preferredOfficeLocation': {
    key: 'custom.preferredOfficeLocation',
    label: 'Preferred Office Location',
    section: 'custom',
    controlKinds: ['text', 'select', 'radio', 'combobox'],
    allowGlobalAutoPromote: false,
  },
  'custom.workModePreference': {
    key: 'custom.workModePreference',
    label: 'Work Mode Preference',
    section: 'custom',
    controlKinds: ['text', 'select', 'radio', 'combobox'],
    allowGlobalAutoPromote: false,
  },
  'custom.preferredStartDate': {
    key: 'custom.preferredStartDate',
    label: 'Preferred Start Date',
    section: 'custom',
    controlKinds: ['date', 'month', 'text', 'select'],
    allowGlobalAutoPromote: false,
    isDate: true,
  },
  'custom.noticePeriod': {
    key: 'custom.noticePeriod',
    label: 'Notice Period',
    section: 'custom',
    controlKinds: ['text', 'select', 'radio', 'combobox'],
    allowGlobalAutoPromote: false,
  },
  'custom.preferredContactMethod': {
    key: 'custom.preferredContactMethod',
    label: 'Preferred Contact Method',
    section: 'custom',
    controlKinds: ['select', 'radio', 'text'],
    allowGlobalAutoPromote: false,
  },
  'custom.referralSource': {
    key: 'custom.referralSource',
    label: 'How Did You Hear About Us',
    section: 'custom',
    controlKinds: ['text', 'select', 'radio', 'combobox'],
    allowGlobalAutoPromote: false,
  },
};

export function isCanonicalKey(value: string): value is CanonicalKey {
  return Object.prototype.hasOwnProperty.call(CANONICAL_KEY_META, value);
}

export const GLOBAL_PROFILE_PROMOTE_KEYS = new Set<CanonicalKey>(
  CANONICAL_KEYS.filter((k) => CANONICAL_KEY_META[k].allowGlobalAutoPromote),
);
