import { describe, expect, it } from 'vitest';
import { matchField } from '@/lib/matching/matcher';
import { computeCandidateScore, evaluateRanking } from '@/lib/matching/scorer';
import { matchSingleOption } from '@/lib/matching/options';
import { computeLabelFingerprint } from '@/lib/shared/normalize';
import type { AnswerRecord, FieldDescriptor, MappingRecord, Profile } from '@/lib/shared/schemas';
import { createEmptyProfile } from '@/lib/storage/migrations';

function makeSyntheticProfile(): Profile {
  const p = createEmptyProfile('2026-01-01T00:00:00.000Z');
  p.contact = {
    fullName: 'Aarav Nãir',
    firstName: 'Aarav',
    middleName: '',
    lastName: 'Nãir',
    preferredName: '',
    email: 'aarav.test@example.invalid',
    phone: '0415 555 0199', // leading zero preserved!
    phoneCountryCode: '+61',
  };
  p.address = {
    line1: '123 Harbour Rd',
    line2: 'Apt 04B',
    city: 'Sydney',
    state: 'NSW',
    postalCode: '02138', // leading zero preserved!
    country: 'United States',
  };
  p.shippingAddress = {
    fullName: 'Shipping Desk',
    line1: '9 Warehouse Way',
    line2: '',
    city: 'Austin',
    state: 'TX',
    postalCode: '78701',
    country: 'US',
  };
  p.professional = {
    currentTitle: 'Staff Engineer',
    currentCompany: 'Northstar Systems',
    linkedinUrl: 'https://linkedin.com/in/aarav-synthetic',
    githubUrl: 'https://github.com/aarav-synthetic',
    portfolioUrl: 'https://aarav-portfolio.example',
    personalWebsite: 'https://aarav-notes.example',
    twitterUrl: '',
    otherUrl: '',
    skills: ['TypeScript', 'React', 'Accessibility'],
    languages: ['English', 'Hindi'],
    summary: 'Builds accessible web apps.',
  };
  p.employment = [
    {
      id: 'emp_1',
      employer: 'Northstar Systems',
      title: 'Staff Engineer',
      location: 'Remote',
      employmentType: 'Full-time',
      startDate: { year: '2024', month: '03' },
      isCurrent: true,
      description: '',
    },
    {
      id: 'emp_2',
      employer: 'Brightleaf Labs',
      title: 'Senior Developer',
      location: 'Seattle',
      employmentType: 'Full-time',
      startDate: { year: '2021', month: '06' },
      endDate: { year: '2024', month: '02' },
      isCurrent: false,
      description: '',
    },
  ];
  p.education = [
    {
      id: 'edu_1',
      school: 'State Technical University',
      degree: 'B.S.',
      fieldOfStudy: 'Computer Science',
      location: '',
      startDate: { year: '2016' },
      endDate: { year: '2020' },
      isCurrent: false,
      gpa: '3.8',
      description: '',
    },
  ];
  p.reference = {
    name: 'Priya Menon',
    relationship: 'Former Manager',
    company: 'Brightleaf Labs',
    title: 'Director',
    email: 'priya.ref@example.invalid',
    phone: '555-0102',
  };
  return p;
}

function makeField(partial: Partial<FieldDescriptor>): FieldDescriptor {
  return {
    fieldId: partial.fieldId ?? 'f1',
    formId: 'form1',
    inputType: 'text',
    controlKind: 'text',
    label: '',
    sectionHint: 'general',
    isEmpty: true,
    ...partial,
  };
}

describe('conservative matching and ranking', () => {
  it('follows the exact scoring table and threshold/lead rules', () => {
    expect(
      computeCandidateScore({
        baseSignal: 'exact-user-mapping',
        contextCompatible: true,
        inputTypeCompatible: true,
      }),
    ).toBe(100);
    expect(
      computeCandidateScore({
        baseSignal: 'autocomplete-token',
        contextCompatible: false,
        inputTypeCompatible: false,
      }),
    ).toBe(95);
    expect(
      computeCandidateScore({
        baseSignal: 'exact-canonical-label',
        contextCompatible: true,
        inputTypeCompatible: true,
      }),
    ).toBe(100);
    expect(
      computeCandidateScore({
        baseSignal: 'partial-phrase',
        contextCompatible: true,
        inputTypeCompatible: true,
      }),
    ).toBe(65);
    expect(
      computeCandidateScore({
        baseSignal: 'attr-only',
        contextCompatible: true,
        inputTypeCompatible: true,
      }),
    ).toBe(40);

    // Lead < 15 blocks
    const close = evaluateRanking([
      { targetType: 'profile', targetKey: 'a', label: 'A', baseSignal: 'exact-canonical-label', score: 90 },
      { targetType: 'profile', targetKey: 'b', label: 'B', baseSignal: 'exact-canonical-label', score: 85 },
    ]);
    expect(close.accepted).toBe(false);

    // Score < 85 blocks
    const low = evaluateRanking([
      { targetType: 'profile', targetKey: 'a', label: 'A', baseSignal: 'partial-phrase', score: 65 },
    ]);
    expect(low.accepted).toBe(false);
  });

  it('preserves Unicode and leading zeros while matching contact fields', () => {
    const profile = makeSyntheticProfile();
    const ctx = { origin: 'https://jobs.example', profile, answers: [], mappings: [] };

    const full = matchField(makeField({ label: 'Full Name *', autocomplete: 'name' }), ctx);
    expect(full.action).toBe('fill');
    expect(full.value).toBe('Aarav Nãir');

    const zip = matchField(makeField({ label: 'Postal Code', autocomplete: 'postal-code' }), ctx);
    expect(zip.action).toBe('fill');
    expect(zip.value).toBe('02138');

    const phone = matchField(makeField({ label: 'Phone Number', inputType: 'tel', controlKind: 'tel' }), ctx);
    expect(phone.action).toBe('fill');
    expect(phone.value).toBe('0415 555 0199');
  });

  it('fills clear portfolio URL but leaves ambiguous generic Website blank and never fills employer website', () => {
    const profile = makeSyntheticProfile();
    const ctx = { origin: 'https://jobs.example', profile, answers: [], mappings: [] };

    const portfolio = matchField(
      makeField({ label: 'Personal portfolio website', inputType: 'url', controlKind: 'url' }),
      ctx,
    );
    expect(portfolio.action).toBe('fill');
    expect(portfolio.value).toBe('https://aarav-portfolio.example');

    const generic = matchField(makeField({ label: 'Website', inputType: 'url', controlKind: 'url' }), ctx);
    expect(generic.action).toBe('skip');
    expect(generic.reason).toContain('Ambiguous');

    const employerWeb = matchField(
      makeField({ label: 'Employer website', inputType: 'url', controlKind: 'url' }),
      ctx,
    );
    expect(employerWeb.action).toBe('skip');
  });

  it('isolates shipping, billing, home, and reference sections strictly', () => {
    const profile = makeSyntheticProfile();
    const ctx = { origin: 'https://shop.example', profile, answers: [], mappings: [] };

    // Shipping address uses shippingAddress, NOT home address
    const shipCity = matchField(
      makeField({ label: 'Shipping City', autocomplete: 'shipping address-level2', sectionHint: 'shipping' }),
      ctx,
    );
    expect(shipCity.action).toBe('fill');
    expect(shipCity.value).toBe('Austin');

    // Billing city is empty in profile — must NOT fall back to home city 'Sydney'!
    const billCity = matchField(
      makeField({ label: 'Billing City', autocomplete: 'billing address-level2', sectionHint: 'billing' }),
      ctx,
    );
    expect(billCity.action).toBe('skip');

    // Reference email uses reference.email, NOT applicant email!
    const refEmail = matchField(
      makeField({ label: 'Reference Email', inputType: 'email', controlKind: 'email', sectionHint: 'reference' }),
      ctx,
    );
    expect(refEmail.action).toBe('fill');
    expect(refEmail.value).toBe('priya.ref@example.invalid');
  });

  it('pairs repeated employment records by clue text or explicit newest-first, skips ambiguous groups, and preserves date precision', () => {
    const profile = makeSyntheticProfile();
    const ctx = { origin: 'https://ats.example', profile, answers: [], mappings: [] };

    // Ambiguous repeated group with 2 employers and no order/clue -> SKIP!
    const ambig = matchField(
      makeField({ label: 'Job Title', sectionHint: 'employment', groupOrderHint: 'unspecified' }),
      ctx,
    );
    expect(ambig.action).toBe('skip');

    // Explicit clue text matches Brightleaf Labs -> Senior Developer (NOT Northstar's title!)
    const matchedTitle = matchField(
      makeField({
        label: 'Job Title',
        sectionHint: 'employment',
        groupClueText: 'Brightleaf Labs',
      }),
      ctx,
    );
    expect(matchedTitle.action).toBe('fill');
    expect(matchedTitle.value).toBe('Senior Developer');

    // Current role end date left blank
    const currentEnd = matchField(
      makeField({
        label: 'End Date',
        sectionHint: 'employment',
        inputType: 'month',
        controlKind: 'month',
        groupClueText: 'Northstar Systems',
      }),
      ctx,
    );
    expect(currentEnd.action).toBe('skip');

    // Education has year-only precision (2020) — must NOT fabricate 2020-01-01 for input[type=date]!
    const eduDate = matchField(
      makeField({
        label: 'Graduation Date',
        sectionHint: 'education',
        inputType: 'date',
        controlKind: 'date',
      }),
      ctx,
    );
    expect(eduDate.action).toBe('skip');

    const eduYearText = matchField(
      makeField({
        label: 'Graduation Year',
        sectionHint: 'education',
        inputType: 'text',
        controlKind: 'text',
      }),
      ctx,
    );
    expect(eduYearText.action).toBe('fill');
    expect(eduYearText.value).toBe('2020');
  });

  it('blocks conflicting strong signals and respects origin-scoped learned answers and user mappings', () => {
    const profile = makeSyntheticProfile();
    const answers: AnswerRecord[] = [
      {
        id: 'ans_1',
        canonicalKey: 'custom.preferredOfficeLocation',
        normalizedQuestion: 'preferred office location',
        questionLabel: 'Preferred office location',
        section: 'custom',
        controlType: 'text',
        optionContext: [],
        scope: 'origin',
        origin: 'https://site-a.example',
        value: 'Bengaluru Hub',
        source: 'learned-submit',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        useCount: 0,
      },
    ];
    const mappings: MappingRecord[] = [
      {
        id: 'map_1',
        origin: 'https://site-a.example',
        labelFingerprint: computeLabelFingerprint('Website', 'general'),
        labelPreview: 'Website',
        section: 'general',
        targetType: 'profile',
        targetKey: 'portfolioUrl',
        approvedAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];

    // Site A reuses origin-scoped learned answer
    const siteA = matchField(
      makeField({ label: 'Preferred office location', sectionHint: 'custom' }),
      { origin: 'https://site-a.example', profile, answers, mappings },
    );
    expect(siteA.action).toBe('fill');
    expect(siteA.value).toBe('Bengaluru Hub');

    // Site B does NOT receive Site A's origin-scoped answer!
    const siteB = matchField(
      makeField({ label: 'Preferred office location', sectionHint: 'custom' }),
      { origin: 'https://site-b.example', profile, answers, mappings },
    );
    expect(siteB.action).toBe('skip');

    // User mapping overrides ambiguous "Website" on Site A only
    const mapped = matchField(
      makeField({ label: 'Website', inputType: 'url', controlKind: 'url' }),
      { origin: 'https://site-a.example', profile, answers, mappings },
    );
    expect(mapped.action).toBe('fill');
    expect(mapped.value).toBe('https://aarav-portfolio.example');
    expect(mapped.score).toBe(100);

    // Conflicting autocomplete vs label blocks auto-fill
    const conflict = matchField(
      makeField({ label: 'First Name', autocomplete: 'email' }),
      { origin: 'https://site-a.example', profile, answers, mappings },
    );
    expect(conflict.action).toBe('skip');
    expect(conflict.reason).toContain('Conflicting');
  });

  it('matches yes/no polarity and country/degree synonyms strictly', () => {
    expect(
      matchSingleOption('yes', [{ value: '1', label: 'Yes' }, { value: '0', label: 'No' }]).optionValue,
    ).toBe('1');
    expect(
      matchSingleOption(
        'United States',
        [{ value: 'US', label: 'USA' }, { value: 'CA', label: 'Canada' }],
        'country',
      ).optionValue,
    ).toBe('US');
    expect(
      matchSingleOption(
        'B.S.',
        [{ value: 'bachelor_sci', label: 'Bachelor of Science' }, { value: 'mba', label: 'MBA' }],
        'education.degree',
      ).optionValue,
    ).toBe('bachelor_sci');
  });
});
