import { beforeEach, describe, expect, it } from 'vitest';
import { resetScannerRegistry, scanDocument } from '@/lib/detection/scanner';
import { normalizeIdentifier, normalizeLabel } from '@/lib/shared/normalize';

describe('DOM discovery and exclusions', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    resetScannerRegistry();
  });

  it('normalizes required markers and generated React IDs while preserving qualifiers', () => {
    expect(normalizeLabel('Previous Employer * (required)')).toBe('previous employer');
    expect(normalizeLabel('End Date:')).toBe('end date');
    expect(normalizeIdentifier('field_firstName_839201')).toBe('first name');
    expect(normalizeIdentifier(':r1a:email')).toBe('email');
  });

  it('discovers forms, externally associated controls, open shadow DOM, and skips decoys/excluded controls', () => {
    document.body.innerHTML = `
      <form id="app-form">
        <h2>Contact Information</h2>
        <label for="f-name">Full Name *</label>
        <input id="f-name" type="text" autocomplete="name" />
        <label for="f-email">Email</label>
        <input id="f-email" type="email" />
        <input type="text" name="honeypot_trap" style="position:absolute;left:-9999px" />
        <input type="text" aria-label="Offscreen" autocomplete="off" />
        <input type="hidden" name="csrf" value="tok" />
        <input type="file" aria-label="Upload Resume" />
        <label><input type="checkbox" /> I agree to the Terms and Conditions</label>
        <input type="search" placeholder="Search jobs" />
        <div contenteditable="true" aria-label="Rich editor"></div>
      </form>
      <label for="ext-phone">Phone Number</label>
      <input id="ext-phone" form="app-form" type="tel" />
      <form role="search"><input type="text" aria-label="Search site" /></form>
      <form id="login"><input type="email" aria-label="Email" /><input type="password" aria-label="Password" /></form>
      <div id="shadow-host"></div>
      <div id="closed-host"></div>
    `;

    const openHost = document.getElementById('shadow-host')!;
    const openRoot = openHost.attachShadow({ mode: 'open' });
    openRoot.innerHTML = `
      <form>
        <label for="sh-city">City</label>
        <input id="sh-city" type="text" />
        <label for="sh-zip">Postal Code</label>
        <input id="sh-zip" type="text" />
      </form>
    `;

    const closedHost = document.getElementById('closed-host')!;
    const closedRoot = closedHost.attachShadow({ mode: 'closed' });
    closedRoot.innerHTML = `<form><label>Secret</label><input type="text" /></form>`;

    const result = scanDocument(document);
    const labels = result.controls.map((c) => c.descriptor.label);

    expect(labels).toContain('Full Name *');
    expect(labels).toContain('Email');
    expect(labels).toContain('Phone Number');
    expect(labels).toContain('City');
    expect(labels).toContain('Postal Code');
    expect(result.openShadowRoots.length).toBe(1);

    // Excluded controls must NOT appear
    expect(labels.some((l) => /honeypot|csrf|search|agree|terms|secret|password/i.test(l))).toBe(
      false,
    );
    expect(result.controls.length).toBe(5);
    expect(result.skippedUnsupportedCount).toBeGreaterThanOrEqual(2); // file + consent checkbox
  });

  it('bounds scan time efficiently on a large mutation-heavy page', () => {
    const form = document.createElement('form');
    for (let i = 0; i < 120; i++) {
      const div = document.createElement('div');
      div.innerHTML = `<label for="fld_${i}">Field ${i}</label><input id="fld_${i}" type="text" />`;
      form.appendChild(div);
    }
    document.body.appendChild(form);
    const noise = document.createElement('div');
    for (let i = 0; i < 400; i++) {
      const span = document.createElement('span');
      span.textContent = `Row ${i}`;
      noise.appendChild(span);
    }
    document.body.appendChild(noise);

    const res = scanDocument(document);
    expect(res.controls.length).toBe(120);
    expect(res.scanDurationMs).toBeLessThan(1500);
  });
});
