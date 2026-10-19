import { CANONICAL_KEY_META, type CanonicalKey, type FormSection } from '../shared/canonicalKeys';
import {
  computeLabelFingerprint,
  formatPartialDateForInput,
  isValidEmailValue,
  isValidUrlInput,
  normalizeIdentifier,
  normalizeLabel,
  normalizeValueForComparison,
  type PartialDateValue,
} from '../shared/normalize';
import { isSensitiveField, isSensitiveValue } from '../shared/sensitive';
import type {
  AnswerRecord,
  EducationRecord,
  EmploymentRecord,
  FieldDescriptor,
  MappingRecord,
  MatchDecision,
  Profile,
} from '../shared/schemas';
import { EN_ALIASES, isEmployerWebsiteLabel, isGenericAmbiguousWebsiteLabel } from './aliases';
import { matchMultiOptions, matchSingleOption, optionContextCompatible } from './options';
import { computeCandidateScore, evaluateRanking, type MatchSignalKind, type RankedCandidate } from './scorer';

export interface MatchContext {
  origin: string;
  profile: Profile;
  answers: readonly AnswerRecord[];
  mappings: readonly MappingRecord[];
}

function parseAutocompleteToken(raw?: string): { section?: FormSection; fieldToken: string } {
  if (!raw) return { fieldToken: '' };
  const parts = raw.trim().toLowerCase().split(/\s+/).filter(Boolean);
  let section: FormSection | undefined;
  const filtered: string[] = [];
  for (const p of parts) {
    if (p === 'shipping') section = 'shipping';
    else if (p === 'billing') section = 'billing';
    else if (p.startsWith('section-')) continue;
    else filtered.push(p);
  }
  const fieldToken = filtered[filtered.length - 1] ?? '';
  return { section, fieldToken };
}

function dateSortScore(d?: PartialDateValue, isCurrent?: boolean): number {
  if (isCurrent) return 9999_99_99;
  if (!d) return 0;
  const y = Number(d.year ?? 0);
  const m = Number(d.month ?? 0);
  const day = Number(d.day ?? 0);
  return y * 10000 + m * 100 + day;
}

function resolveEmploymentRecord(
  profile: Profile,
  field: FieldDescriptor,
): { record?: EmploymentRecord; reason?: string } {
  const list = profile.employment;
  if (list.length === 0) return { reason: 'No employment records in profile.' };

  // 1. Check explicit clue text (e.g., prefilled employer name in the same card)
  const clue = normalizeValueForComparison(field.groupClueText ?? '');
  if (clue) {
    const matches = list.filter(
      (r) => r.employer && clue.includes(normalizeValueForComparison(r.employer)),
    );
    if (matches.length === 1 && matches[0]) {
      return { record: matches[0] };
    }
    if (matches.length > 1) {
      return { reason: 'Ambiguous repeated employment group: multiple matching employers.' };
    }
  }

  // 2. Single employment record + single group
  if (list.length === 1 && (field.groupIndex === undefined || field.groupIndex === 0)) {
    return { record: list[0] };
  }

  const labelNorm = normalizeLabel(`${field.label} ${field.sectionHeading ?? ''}`);

  // 3. Explicit "current" or "most recent" phrasing
  if (/\b(?:current|most\s+recent|latest)\b/.test(labelNorm)) {
    const sorted = [...list].sort(
      (a, b) =>
        dateSortScore(b.endDate, b.isCurrent) - dateSortScore(a.endDate, a.isCurrent) ||
        dateSortScore(b.startDate, false) - dateSortScore(a.startDate, false),
    );
    const idx = field.groupIndex ?? 0;
    if (sorted[idx]) return { record: sorted[idx] };
  }

  // 4. Explicit newest-first or oldest-first order stated by form
  if (field.groupOrderHint === 'newest-first' && field.groupIndex !== undefined) {
    const sorted = [...list].sort(
      (a, b) =>
        dateSortScore(b.endDate, b.isCurrent) - dateSortScore(a.endDate, a.isCurrent) ||
        dateSortScore(b.startDate, false) - dateSortScore(a.startDate, false),
    );
    const rec = sorted[field.groupIndex];
    return rec ? { record: rec } : { reason: 'No employment record at this index.' };
  }

  if (field.groupOrderHint === 'oldest-first' && field.groupIndex !== undefined) {
    const sorted = [...list].sort(
      (a, b) => dateSortScore(a.startDate, false) - dateSortScore(b.startDate, false),
    );
    const rec = sorted[field.groupIndex];
    return rec ? { record: rec } : { reason: 'No employment record at this index.' };
  }

  // 5. Explicit numbered group index matching user's saved profile order
  if (field.groupIndex !== undefined) {
    // Only use explicit index if form explicitly numbered the group (e.g. Employment 1 / Job 2)
    if (/\b(?:1|2|3|4|5|one|two|three|first|second|third|previous)\b/.test(normalizeLabel(field.sectionHeading ?? field.legend ?? ''))) {
      const rec = list[field.groupIndex];
      return rec ? { record: rec } : { reason: 'No employment record at this position.' };
    }
  }

  return {
    reason: 'Ambiguous repeated employment group: form order or employer identity is unclear.',
  };
}

function resolveEducationRecord(
  profile: Profile,
  field: FieldDescriptor,
): { record?: EducationRecord; reason?: string } {
  const list = profile.education;
  if (list.length === 0) return { reason: 'No education records in profile.' };

  const clue = normalizeValueForComparison(field.groupClueText ?? '');
  if (clue) {
    const matches = list.filter(
      (r) => r.school && clue.includes(normalizeValueForComparison(r.school)),
    );
    if (matches.length === 1 && matches[0]) return { record: matches[0] };
  }

  if (list.length === 1 && (field.groupIndex === undefined || field.groupIndex === 0)) {
    return { record: list[0] };
  }

  if (field.groupOrderHint === 'newest-first' && field.groupIndex !== undefined) {
    const sorted = [...list].sort(
      (a, b) =>
        dateSortScore(b.endDate, b.isCurrent) - dateSortScore(a.endDate, a.isCurrent) ||
        dateSortScore(b.startDate, false) - dateSortScore(a.startDate, false),
    );
    const rec = sorted[field.groupIndex];
    return rec ? { record: rec } : { reason: 'No education record at this index.' };
  }

  if (field.groupIndex !== undefined) {
    if (/\b(?:1|2|3|4|5|one|two|three|first|second|third)\b/.test(normalizeLabel(field.sectionHeading ?? field.legend ?? ''))) {
      const rec = list[field.groupIndex];
      return rec ? { record: rec } : { reason: 'No education record at this position.' };
    }
  }

  return {
    reason: 'Ambiguous repeated education group: form order or school identity is unclear.',
  };
}

export function resolveProfileValue(
  profile: Profile,
  key: CanonicalKey,
  field: FieldDescriptor,
): { value?: string; values?: string[]; reason?: string } {
  const c = profile.contact;
  const a = profile.address;
  const p = profile.professional;

  switch (key) {
    case 'fullName':
      // Never synthesize a missing surname by guessing; use saved fullName only
      // (or exact join only when both first AND last were explicitly entered by the user).
      if (c.fullName.trim()) return { value: c.fullName };
      if (c.firstName.trim() && c.lastName.trim()) {
        return { value: `${c.firstName.trim()} ${c.lastName.trim()}` };
      }
      return { reason: 'Full name not set in profile.' };
    case 'firstName':
      return c.firstName ? { value: c.firstName } : { reason: 'First name not set.' };
    case 'middleName':
      return c.middleName ? { value: c.middleName } : { reason: 'Middle name not set.' };
    case 'lastName':
      return c.lastName ? { value: c.lastName } : { reason: 'Last name not set.' };
    case 'preferredName':
      return c.preferredName ? { value: c.preferredName } : { reason: 'Preferred name not set.' };
    case 'email':
      return c.email ? { value: c.email } : { reason: 'Email not set.' };
    case 'phone':
      return c.phone ? { value: c.phone } : { reason: 'Phone not set.' };
    case 'phoneCountryCode':
      return c.phoneCountryCode ? { value: c.phoneCountryCode } : { reason: 'Phone country code not set.' };

    case 'addressLine1':
      return a.line1 ? { value: a.line1 } : { reason: 'Address line 1 not set.' };
    case 'addressLine2':
      return a.line2 ? { value: a.line2 } : { reason: 'Address line 2 not set.' };
    case 'city':
      return a.city ? { value: a.city } : { reason: 'City not set.' };
    case 'state':
      return a.state ? { value: a.state } : { reason: 'State not set.' };
    case 'postalCode':
      return a.postalCode ? { value: a.postalCode } : { reason: 'Postal code not set.' };
    case 'country':
      return a.country ? { value: a.country } : { reason: 'Country not set.' };

    // Shipping address strictly separate from home address
    case 'shippingFullName':
      return profile.shippingAddress?.fullName ? { value: profile.shippingAddress.fullName } : { reason: 'Shipping recipient not set.' };
    case 'shippingAddressLine1':
      return profile.shippingAddress?.line1 ? { value: profile.shippingAddress.line1 } : { reason: 'Shipping address not set.' };
    case 'shippingAddressLine2':
      return profile.shippingAddress?.line2 ? { value: profile.shippingAddress.line2 } : { reason: 'Shipping line 2 not set.' };
    case 'shippingCity':
      return profile.shippingAddress?.city ? { value: profile.shippingAddress.city } : { reason: 'Shipping city not set.' };
    case 'shippingState':
      return profile.shippingAddress?.state ? { value: profile.shippingAddress.state } : { reason: 'Shipping state not set.' };
    case 'shippingPostalCode':
      return profile.shippingAddress?.postalCode ? { value: profile.shippingAddress.postalCode } : { reason: 'Shipping postal code not set.' };
    case 'shippingCountry':
      return profile.shippingAddress?.country ? { value: profile.shippingAddress.country } : { reason: 'Shipping country not set.' };

    // Billing address strictly separate from home address
    case 'billingFullName':
      return profile.billingAddress?.fullName ? { value: profile.billingAddress.fullName } : { reason: 'Billing name not set.' };
    case 'billingAddressLine1':
      return profile.billingAddress?.line1 ? { value: profile.billingAddress.line1 } : { reason: 'Billing address not set.' };
    case 'billingAddressLine2':
      return profile.billingAddress?.line2 ? { value: profile.billingAddress.line2 } : { reason: 'Billing line 2 not set.' };
    case 'billingCity':
      return profile.billingAddress?.city ? { value: profile.billingAddress.city } : { reason: 'Billing city not set.' };
    case 'billingState':
      return profile.billingAddress?.state ? { value: profile.billingAddress.state } : { reason: 'Billing state not set.' };
    case 'billingPostalCode':
      return profile.billingAddress?.postalCode ? { value: profile.billingAddress.postalCode } : { reason: 'Billing postal code not set.' };
    case 'billingCountry':
      return profile.billingAddress?.country ? { value: profile.billingAddress.country } : { reason: 'Billing country not set.' };

    case 'currentTitle':
      return p.currentTitle ? { value: p.currentTitle } : { reason: 'Current title not set.' };
    case 'currentCompany':
      return p.currentCompany ? { value: p.currentCompany } : { reason: 'Current company not set.' };
    case 'linkedinUrl':
      return p.linkedinUrl ? { value: p.linkedinUrl } : { reason: 'LinkedIn URL not set.' };
    case 'githubUrl':
      return p.githubUrl ? { value: p.githubUrl } : { reason: 'GitHub URL not set.' };
    case 'portfolioUrl':
      return p.portfolioUrl ? { value: p.portfolioUrl } : { reason: 'Portfolio URL not set.' };
    case 'personalWebsite':
      return p.personalWebsite ? { value: p.personalWebsite } : { reason: 'Personal website not set.' };
    case 'twitterUrl':
      return p.twitterUrl ? { value: p.twitterUrl } : { reason: 'Twitter/X URL not set.' };
    case 'otherUrl':
      return p.otherUrl ? { value: p.otherUrl } : { reason: 'Other URL not set.' };
    case 'skills':
      if (p.skills.length === 0) return { reason: 'Skills not set.' };
      if (field.controlKind === 'checkbox-group') return { values: p.skills };
      return { value: p.skills.join(', ') };
    case 'languages':
      if (p.languages.length === 0) return { reason: 'Languages not set.' };
      if (field.controlKind === 'checkbox-group') return { values: p.languages };
      return { value: p.languages.join(', ') };
    case 'summary':
      return p.summary ? { value: p.summary } : { reason: 'Summary not set.' };

    case 'education.school':
    case 'education.degree':
    case 'education.fieldOfStudy':
    case 'education.location':
    case 'education.startDate':
    case 'education.endDate':
    case 'education.gpa':
    case 'education.description': {
      const { record, reason } = resolveEducationRecord(profile, field);
      if (!record) return { reason };
      switch (key) {
        case 'education.school':
          return record.school ? { value: record.school } : { reason: 'School empty.' };
        case 'education.degree':
          return record.degree ? { value: record.degree } : { reason: 'Degree empty.' };
        case 'education.fieldOfStudy':
          return record.fieldOfStudy ? { value: record.fieldOfStudy } : { reason: 'Field of study empty.' };
        case 'education.location':
          return record.location ? { value: record.location } : { reason: 'School location empty.' };
        case 'education.startDate': {
          const formatted = formatPartialDateForInput(record.startDate, field.inputType || field.controlKind);
          return formatted ? { value: formatted } : { reason: 'Start date lacks required precision.' };
        }
        case 'education.endDate': {
          const formatted = formatPartialDateForInput(record.endDate, field.inputType || field.controlKind);
          return formatted ? { value: formatted } : { reason: 'End date lacks required precision.' };
        }
        case 'education.gpa':
          return record.gpa ? { value: record.gpa } : { reason: 'GPA empty.' };
        case 'education.description':
          return record.description ? { value: record.description } : { reason: 'Description empty.' };
      }
      break;
    }

    case 'employment.employer':
    case 'employment.title':
    case 'employment.location':
    case 'employment.employmentType':
    case 'employment.startDate':
    case 'employment.endDate':
    case 'employment.description': {
      const { record, reason } = resolveEmploymentRecord(profile, field);
      if (!record) return { reason };
      switch (key) {
        case 'employment.employer':
          return record.employer ? { value: record.employer } : { reason: 'Employer empty.' };
        case 'employment.title':
          return record.title ? { value: record.title } : { reason: 'Job title empty.' };
        case 'employment.location':
          return record.location ? { value: record.location } : { reason: 'Work location empty.' };
        case 'employment.employmentType':
          return record.employmentType ? { value: record.employmentType } : { reason: 'Employment type empty.' };
        case 'employment.startDate': {
          const formatted = formatPartialDateForInput(record.startDate, field.inputType || field.controlKind);
          return formatted ? { value: formatted } : { reason: 'Start date lacks required precision.' };
        }
        case 'employment.endDate': {
          if (record.isCurrent) return { reason: 'Role is marked current; end date left blank.' };
          const formatted = formatPartialDateForInput(record.endDate, field.inputType || field.controlKind);
          return formatted ? { value: formatted } : { reason: 'End date lacks required precision.' };
        }
        case 'employment.description':
          return record.description ? { value: record.description } : { reason: 'Role description empty.' };
      }
      break;
    }

    case 'reference.name':
      return profile.reference?.name ? { value: profile.reference.name } : { reason: 'Reference name not set.' };
    case 'reference.relationship':
      return profile.reference?.relationship ? { value: profile.reference.relationship } : { reason: 'Reference relationship not set.' };
    case 'reference.company':
      return profile.reference?.company ? { value: profile.reference.company } : { reason: 'Reference company not set.' };
    case 'reference.title':
      return profile.reference?.title ? { value: profile.reference.title } : { reason: 'Reference title not set.' };
    case 'reference.email':
      return profile.reference?.email ? { value: profile.reference.email } : { reason: 'Reference email not set.' };
    case 'reference.phone':
      return profile.reference?.phone ? { value: profile.reference.phone } : { reason: 'Reference phone not set.' };

    default:
      return { reason: 'Custom key requires learned answer.' };
  }
}

function isSectionCompatible(entrySection: FormSection, fieldSection: FormSection): boolean {
  if (entrySection === fieldSection) return true;
  // Home address fields can live in generic 'personal' or 'general' forms
  if (entrySection === 'address' && (fieldSection === 'personal' || fieldSection === 'general')) return true;
  if (entrySection === 'personal' && (fieldSection === 'general' || fieldSection === 'address')) return true;
  if (entrySection === 'professional' && (fieldSection === 'personal' || fieldSection === 'general')) return true;
  if (entrySection === 'custom' && fieldSection === 'general') return true;
  return false;
}

function isSectionStrictlyIsolatedMismatch(entrySection: FormSection, fieldSection: FormSection): boolean {
  // Never cross-fill between personal/home/shipping/billing/reference/education/employment!
  if (fieldSection === 'shipping' && entrySection !== 'shipping') return true;
  if (fieldSection === 'billing' && entrySection !== 'billing') return true;
  if (fieldSection === 'reference' && entrySection !== 'reference') return true;
  if (entrySection === 'shipping' && fieldSection !== 'shipping') return true;
  if (entrySection === 'billing' && fieldSection !== 'billing') return true;
  if (entrySection === 'reference' && fieldSection !== 'reference') return true;
  if (fieldSection === 'employment' && entrySection !== 'employment') return true;
  if (fieldSection === 'education' && entrySection !== 'education') return true;
  return false;
}

function checkConstraints(value: string, field: FieldDescriptor): string | null {
  const c = field.constraints;
  if (c?.maxLength !== undefined && value.length > c.maxLength) {
    return `Value exceeds field maxLength (${c.maxLength}).`;
  }
  if (c?.minLength !== undefined && value.length < c.minLength) {
    return `Value shorter than field minLength (${c.minLength}).`;
  }
  if (field.inputType === 'email' && !isValidEmailValue(value)) {
    return 'Value is not a valid email address.';
  }
  if (field.inputType === 'url' && !isValidUrlInput(value)) {
    return 'Value is not a valid HTTP/HTTPS URL.';
  }
  if (field.inputType === 'number') {
    const num = Number(value);
    if (Number.isNaN(num)) return 'Value is not numeric.';
    if (c?.min !== undefined && c.min !== '' && num < Number(c.min)) {
      return `Value below minimum (${c.min}).`;
    }
    if (c?.max !== undefined && c.max !== '' && num > Number(c.max)) {
      return `Value above maximum (${c.max}).`;
    }
  }
  if (c?.pattern) {
    try {
      const re = new RegExp(`^(?:${c.pattern})$`);
      if (!re.test(value)) return 'Value does not match field pattern constraint.';
    } catch {
      // Ignore invalid page regex
    }
  }
  return null;
}

function isControlKindCompatible(key: CanonicalKey, field: FieldDescriptor): boolean {
  const meta = CANONICAL_KEY_META[key];
  return meta.controlKinds.includes(field.controlKind);
}

function hasStrongInputTypeBonus(preferred: readonly string[], field: FieldDescriptor): boolean {
  if (preferred.includes(field.inputType)) return true;
  if (preferred.includes(field.controlKind) && field.controlKind !== 'text') return true;
  return false;
}

export function matchField(field: FieldDescriptor, ctx: MatchContext): MatchDecision {
  const baseSkip = (reason: string, score = 0, lead = 0, candidates: RankedCandidate[] = []): MatchDecision => ({
    fieldId: field.fieldId,
    action: 'skip',
    score,
    lead,
    reason,
    candidates: candidates.slice(0, 5).map((c) => ({
      targetType: c.targetType,
      targetKey: c.targetKey,
      label: c.label,
      score: c.score,
      signal: c.baseSignal,
    })),
  });

  // 1. Respect non-empty fields unconditionally
  if (!field.isEmpty) {
    return baseSkip('Field already contains a value.');
  }

  // 2. Shared sensitive-field gate
  const sensitiveCheck = isSensitiveField({
    inputType: field.inputType,
    autocomplete: field.autocomplete,
    label: field.label,
    ariaLabel: field.ariaLabel,
    legend: field.legend,
    sectionHeading: field.sectionHeading,
    name: field.name,
    id: field.domId,
    placeholder: field.placeholder,
  });
  if (sensitiveCheck.sensitive) {
    return baseSkip(`Skipped sensitive category (${sensitiveCheck.reason}).`);
  }

  const primaryLabel = field.label || field.ariaLabel || '';
  const normLabel = normalizeLabel(primaryLabel);
  const normPlaceholder = normalizeLabel(field.placeholder ?? '');
  const normName = normalizeIdentifier(field.name ?? '');
  const normId = normalizeIdentifier(field.domId ?? '');
  const acParsed = parseAutocompleteToken(field.autocomplete);
  const fullAcToken = acParsed.section ? `${acParsed.section} ${acParsed.fieldToken}` : acParsed.fieldToken;

  // 3. Employer website is NEVER filled with personal/portfolio URLs
  if (isEmployerWebsiteLabel(primaryLabel || normPlaceholder)) {
    return baseSkip('Employer/company website kept blank — never filled with personal URLs.');
  }

  const candidates: RankedCandidate[] = [];
  let blockedReason: string | undefined;

  // 4. Exact user-approved mappings (origin + label fingerprint + section)
  const fingerprint = computeLabelFingerprint(primaryLabel, field.sectionHint);
  const generalFingerprint = computeLabelFingerprint(primaryLabel, 'general');
  const matchingMappings = ctx.mappings.filter(
    (m) =>
      m.origin === ctx.origin &&
      (m.labelFingerprint === fingerprint || m.labelFingerprint === generalFingerprint) &&
      (m.section === field.sectionHint || m.section === 'general'),
  );
  for (const mapping of matchingMappings) {
    if (mapping.targetType === 'profile') {
      const key = mapping.targetKey as CanonicalKey;
      const resolved = resolveProfileValue(ctx.profile, key, field);
      if (resolved.value || resolved.values) {
        candidates.push({
          targetType: 'profile',
          targetKey: key,
          label: CANONICAL_KEY_META[key]?.label ?? key,
          baseSignal: 'exact-user-mapping',
          score: computeCandidateScore({
            baseSignal: 'exact-user-mapping',
            contextCompatible: true,
            inputTypeCompatible: true,
          }),
          value: resolved.value,
          values: resolved.values,
          source: 'user-mapping',
          canonicalKey: key,
        });
      }
    } else {
      const ans = ctx.answers.find((a) => a.id === mapping.targetKey);
      if (ans && ans.value) {
        candidates.push({
          targetType: 'answer',
          targetKey: ans.id,
          label: ans.questionLabel,
          baseSignal: 'exact-user-mapping',
          score: computeCandidateScore({
            baseSignal: 'exact-user-mapping',
            contextCompatible: true,
            inputTypeCompatible: true,
          }),
          value: ans.value,
          scope: ans.scope,
          source: ans.source,
          answerId: ans.id,
          canonicalKey: ans.canonicalKey,
        });
      }
    }
  }

  // 5. Ambiguous generic "Website" guard when multiple URLs exist in profile
  const isGenericWebsite = isGenericAmbiguousWebsiteLabel(primaryLabel || normPlaceholder);
  if (isGenericWebsite && candidates.length === 0) {
    const populatedUrls = [
      ['linkedinUrl', ctx.profile.professional.linkedinUrl],
      ['githubUrl', ctx.profile.professional.githubUrl],
      ['portfolioUrl', ctx.profile.professional.portfolioUrl],
      ['personalWebsite', ctx.profile.professional.personalWebsite],
      ['twitterUrl', ctx.profile.professional.twitterUrl],
    ].filter(([, val]) => Boolean(val));

    // Also include any learned global URL answers
    const hasMultipleUrls = populatedUrls.length >= 2;
    if (hasMultipleUrls) {
      return baseSkip(
        `Ambiguous "${primaryLabel || 'Website'}" field: ${populatedUrls.length} saved URLs could fit.`,
        85,
        0,
      );
    }
    if (populatedUrls.length === 1 && populatedUrls[0]) {
      const [onlyKey] = populatedUrls[0];
      // Even with a single URL, do not put LinkedIn/GitHub into a generic "Website" field unless it's personal/portfolio
      if (onlyKey === 'linkedinUrl' || onlyKey === 'githubUrl' || onlyKey === 'twitterUrl') {
        return baseSkip(
          'Generic "Website" field left blank rather than inserting a social profile URL.',
        );
      }
    }
  }

  // 6. Strong conflicting signal check: autocomplete says one section/key while label says another
  let acMatchedKey: CanonicalKey | undefined;
  let labelMatchedKey: CanonicalKey | undefined;

  // 7. Canonical dictionary matching
  for (const entry of EN_ALIASES) {
    if (isSectionStrictlyIsolatedMismatch(entry.section, field.sectionHint)) {
      continue;
    }

    if (!isControlKindCompatible(entry.key, field)) {
      continue;
    }

    let bestSignal: MatchSignalKind | null = null;

    // Autocomplete token match
    if (
      acParsed.fieldToken &&
      (entry.autocompleteTokens.includes(fullAcToken) ||
        (!acParsed.section && entry.autocompleteTokens.includes(acParsed.fieldToken)))
    ) {
      bestSignal = 'autocomplete-token';
      acMatchedKey = entry.key;
    }

    // Exact canonical label match
    if (normLabel && entry.exactLabels.includes(normLabel)) {
      labelMatchedKey = entry.key;
      if (!bestSignal) {
        bestSignal = 'exact-canonical-label';
      }
    }

    // Partial phrase match (only if label is short and unambiguous, never long essays)
    if (!bestSignal && normLabel && normLabel.length <= 60) {
      if (entry.partialPhrases.some((ph) => normLabel.includes(ph))) {
        bestSignal = 'partial-phrase';
      }
    }

    // Name / ID / placeholder alone (weak signal: 25)
    if (!bestSignal) {
      const attrTokens = [normName, normId, normPlaceholder].filter(Boolean);
      if (attrTokens.some((tok) => entry.attrHints.includes(tok))) {
        bestSignal = 'attr-only';
      }
    }

    if (!bestSignal) continue;

    // Prefer section-specific entries when field is in that exact section
    const contextCompatible = isSectionCompatible(entry.section, field.sectionHint);
    const inputTypeCompatible = hasStrongInputTypeBonus(entry.preferredInputTypes, field);
    const score = computeCandidateScore({
      baseSignal: bestSignal,
      contextCompatible,
      inputTypeCompatible,
    });

    // Resolve value from profile first, else matching global/origin answer
    const resolved = resolveProfileValue(ctx.profile, entry.key, field);
    if (resolved.value || resolved.values) {
      // Skip if this is an origin-conflict answer — handle origin answers in step 8 below
      candidates.push({
        targetType: 'profile',
        targetKey: entry.key,
        label: CANONICAL_KEY_META[entry.key].label,
        baseSignal: bestSignal,
        score,
        value: resolved.value,
        values: resolved.values,
        source: 'profile',
        canonicalKey: entry.key,
      });
    } else if (
      (entry.key === 'employment.employer' ||
        entry.key === 'employment.title' ||
        entry.key === 'employment.startDate' ||
        entry.key === 'employment.endDate' ||
        entry.key === 'education.school' ||
        entry.key === 'education.degree' ||
        entry.key === 'education.startDate' ||
        entry.key === 'education.endDate') &&
      score >= 85 &&
      resolved.reason?.startsWith('Ambiguous repeated')
    ) {
      blockedReason = resolved.reason;
    }
  }

  // Detect conflicting strong signals between autocomplete and explicit label
  if (acMatchedKey && labelMatchedKey && acMatchedKey !== labelMatchedKey) {
    // Special allowed pair: autocomplete="name" with "Full Name" already matches identically;
    // any real mismatch (e.g. autocomplete="email" labeled "Reference Email") blocks auto-fill!
    return baseSkip(
      `Conflicting strong signals: autocomplete (${acMatchedKey}) vs label (${labelMatchedKey}).`,
    );
  }

  // 8. Learned & custom answers matching (origin-scoped strictly limited to same origin!)
  for (const ans of ctx.answers) {
    if (ans.scope === 'origin' && ans.origin !== ctx.origin) continue;
    if (isSectionStrictlyIsolatedMismatch(ans.section, field.sectionHint)) continue;

    // Sensitive value re-check before reuse
    if (
      isSensitiveField({ label: ans.questionLabel }).sensitive ||
      isSensitiveValue(ans.value, {
        isKnownNumericField: Boolean(ans.canonicalKey),
        fieldLabel: ans.questionLabel,
      }).sensitive
    ) {
      continue;
    }

    const questionMatch =
      Boolean(normLabel && ans.normalizedQuestion === normLabel) ||
      Boolean(
        ans.canonicalKey &&
          EN_ALIASES.some(
            (e) =>
              e.key === ans.canonicalKey &&
              (e.exactLabels.includes(normLabel) ||
                (acParsed.fieldToken && e.autocompleteTokens.includes(fullAcToken))),
          ),
      );

    if (!questionMatch) continue;

    // Choice option compatibility check for select/radio/combobox
    if (
      (field.controlKind === 'select' || field.controlKind === 'radio' || field.controlKind === 'combobox') &&
      !optionContextCompatible(ans.optionContext, field.options)
    ) {
      continue;
    }

    const contextCompatible = isSectionCompatible(ans.section, field.sectionHint);
    const inputTypeCompatible = ans.controlType === field.controlKind;

    // Origin-specific learned correction wins over generic profile value ONLY for this origin
    const score = computeCandidateScore({
      baseSignal: 'exact-learned-question',
      contextCompatible,
      inputTypeCompatible,
    }) + (ans.scope === 'origin' && ans.conflictWithGlobal ? 1 : 0);

    candidates.push({
      targetType: 'answer',
      targetKey: ans.canonicalKey ?? ans.id,
      label: ans.questionLabel,
      baseSignal: 'exact-learned-question',
      score: Math.min(100, score),
      value: ans.value,
      scope: ans.scope,
      source: ans.source,
      answerId: ans.id,
      canonicalKey: ans.canonicalKey,
    });
  }

  // If a repeated group was explicitly ambiguous, skip rather than guessing!
  if (blockedReason && !candidates.some((c) => c.baseSignal === 'exact-user-mapping')) {
    return baseSkip(blockedReason, 0, 0, candidates);
  }

  // Prefer origin-local conflict answer cleanly when scores tie with profile
  const dedupedForRank = resolveOriginConflictPreference(candidates);
  const ranking = evaluateRanking(dedupedForRank);

  if (!ranking.accepted || !ranking.winner) {
    return baseSkip(ranking.reason, ranking.winner?.score ?? 0, ranking.lead, dedupedForRank);
  }

  const winner = ranking.winner;

  // 9. Handle checkbox groups (safe multi-choice only)
  if (field.controlKind === 'checkbox-group') {
    if (!field.options || !winner.values || winner.values.length === 0) {
      return baseSkip('No matching checkbox options for multi-choice field.', winner.score, ranking.lead, dedupedForRank);
    }
    const matchedValues = matchMultiOptions(winner.values, field.options);
    if (matchedValues.length === 0) {
      return baseSkip('No checkbox options matched profile entries.', winner.score, ranking.lead, dedupedForRank);
    }
    return {
      fieldId: field.fieldId,
      action: 'fill',
      targetType: winner.targetType,
      targetKey: winner.answerId ?? winner.targetKey,
      targetLabel: winner.label,
      values: matchedValues,
      score: winner.score,
      lead: ranking.lead,
      reason: ranking.reason,
      scope: winner.scope,
      source: winner.source,
      candidates: dedupedForRank.slice(0, 5).map((c) => ({
        targetType: c.targetType,
        targetKey: c.targetKey,
        label: c.label,
        score: c.score,
        signal: c.baseSignal,
      })),
    };
  }

  const rawValue = winner.value ?? '';
  if (!rawValue) {
    return baseSkip('Matched target value is empty.', winner.score, ranking.lead, dedupedForRank);
  }

  // 10. Validate option match for select / radio / combobox with options
  let finalValue = rawValue;
  if (
    (field.controlKind === 'select' || field.controlKind === 'radio' || (field.controlKind === 'combobox' && field.options && field.options.length > 0)) &&
    field.options &&
    field.options.length > 0
  ) {
    const optMatch = matchSingleOption(rawValue, field.options, winner.canonicalKey);
    if (!optMatch.matched || optMatch.optionValue === undefined) {
      return baseSkip(optMatch.reason, winner.score, ranking.lead, dedupedForRank);
    }
    finalValue = optMatch.optionValue;
  } else {
    // 11. Validate field constraints before filling
    const constraintErr = checkConstraints(rawValue, field);
    if (constraintErr) {
      return baseSkip(constraintErr, winner.score, ranking.lead, dedupedForRank);
    }
  }

  return {
    fieldId: field.fieldId,
    action: 'fill',
    targetType: winner.targetType,
    targetKey: winner.answerId ?? winner.targetKey,
    targetLabel: winner.label,
    value: finalValue,
    score: winner.score,
    lead: ranking.lead,
    reason: ranking.reason,
    scope: winner.scope ?? (winner.targetType === 'profile' ? 'global' : 'origin'),
    source: winner.source ?? 'profile',
    candidates: dedupedForRank.slice(0, 5).map((c) => ({
      targetType: c.targetType,
      targetKey: c.targetKey,
      label: c.label,
      score: c.score,
      signal: c.baseSignal,
    })),
  };
}

/**
 * When a user intentionally saved an origin-local correction matching the same canonical key
 * as the global profile value, prefer the origin-local answer for this origin without losing
 * ambiguity checks against distinct keys.
 */
function resolveOriginConflictPreference(candidates: RankedCandidate[]): RankedCandidate[] {
  const originAnswersByKey = new Set<string>();
  for (const c of candidates) {
    if (c.targetType === 'answer' && c.scope === 'origin' && c.canonicalKey) {
      originAnswersByKey.add(c.canonicalKey);
    }
  }
  return candidates.filter((c) => {
    if (c.targetType === 'profile' && c.canonicalKey && originAnswersByKey.has(c.canonicalKey)) {
      return false;
    }
    return true;
  });
}

export function matchFieldsBatch(
  fields: readonly FieldDescriptor[],
  ctx: MatchContext,
): MatchDecision[] {
  return fields.map((f) => matchField(f, ctx));
}
