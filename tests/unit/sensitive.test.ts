import { describe, expect, it } from 'vitest';
import {
  isEligibleForAutoLearning,
  isLowRiskCustomQuestion,
  isSensitiveField,
  isSensitiveValue,
} from '@/lib/shared/sensitive';

describe('sensitive-field and sensitive-value protections', () => {
  it('blocks passwords, OTPs, payment, government IDs, health, demographics, sponsorship, salary, consent, signatures, uploads, and essays', () => {
    const blockedFields = [
      { inputType: 'password', label: 'Account password' },
      { autocomplete: 'new-password', label: 'Create key' },
      { autocomplete: 'one-time-code', label: 'Code' },
      { label: 'Two-factor verification code' },
      { label: 'Security recovery question' },
      { autocomplete: 'cc-number', label: 'Card' },
      { label: 'IBAN / Bank account number' },
      { label: 'CVV' },
      { label: 'Social Security Number (SSN)' },
      { label: 'Passport number' },
      { label: "Driver's license" },
      { label: 'Aadhaar number' },
      { label: 'Disability accommodation status' },
      { label: 'Gender identity' },
      { label: 'Preferred pronouns' },
      { label: 'Race / Ethnicity' },
      { label: 'Veteran status' },
      { label: 'Religion' },
      { label: 'Date of birth' },
      { label: 'Nationality' },
      { label: 'Will you require visa sponsorship?' },
      { label: 'Are you legally authorized to work in the US?' },
      { label: 'Expected salary' },
      { label: 'Desired compensation' },
      { label: 'I agree to the Terms and Conditions' },
      { label: 'Background check consent' },
      { label: 'Electronic signature' },
      { inputType: 'file', label: 'Resume' },
      { label: 'Cover letter' },
      { label: 'Why do you want to work here?' },
      { label: 'Confidential notes' },
    ];

    for (const field of blockedFields) {
      expect(isSensitiveField(field).sensitive, `Expected blocked: ${JSON.stringify(field)}`).toBe(
        true,
      );
    }
  });

  it('rejects sensitive-looking values even under generic labels', () => {
    // Valid Luhn test card (4111...)
    expect(isSensitiveValue('4111 1111 1111 1111').sensitive).toBe(true);
    // SSN pattern
    expect(isSensitiveValue('123-45-6789').sensitive).toBe(true);
    // IBAN pattern
    expect(isSensitiveValue('DE89370400440532013000').sensitive).toBe(true);
    // JWT / API key / private key
    expect(isSensitiveValue('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcDEF123456').sensitive).toBe(true);
    expect(isSensitiveValue('sk_test_1234567890abcdef12345').sensitive).toBe(true);
    expect(isSensitiveValue('-----BEGIN PRIVATE KEY-----\nabc').sensitive).toBe(true);
    // 6-digit OTP under generic label
    expect(isSensitiveValue('482913', { fieldLabel: 'Code' }).sensitive).toBe(true);
    // 6-digit postal code under postal label allowed
    expect(isSensitiveValue('560001', { fieldLabel: 'Postal Code' }).sensitive).toBe(false);
    // Long essay (> 30 words)
    const essay = Array.from({ length: 35 }, (_, i) => `word${i}`).join(' ');
    expect(isSensitiveValue(essay).sensitive).toBe(true);
  });

  it('allows ordinary low-risk custom questions via positive allowlist and rejects unknown ones', () => {
    expect(isLowRiskCustomQuestion('Preferred office location')).toBe(true);
    expect(isLowRiskCustomQuestion('Work mode preference')).toBe(true);
    expect(isLowRiskCustomQuestion('Earliest start date')).toBe(true);
    expect(isLowRiskCustomQuestion('Notice period')).toBe(true);
    expect(isLowRiskCustomQuestion('How did you hear about us?')).toBe(true);
    expect(isLowRiskCustomQuestion('Personal portfolio website')).toBe(true);

    // Unknown/ambiguous custom question rejected automatically
    expect(isLowRiskCustomQuestion('Favorite childhood memory')).toBe(false);
    expect(isLowRiskCustomQuestion('Internal reference code')).toBe(false);
    expect(
      isEligibleForAutoLearning({ label: 'Arbitrary note' }, 'Something random', false).sensitive,
    ).toBe(true);
    expect(
      isEligibleForAutoLearning({ label: 'Preferred office location' }, 'Bengaluru', false).sensitive,
    ).toBe(false);
  });
});
