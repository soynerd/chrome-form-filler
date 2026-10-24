import { beforeEach, describe, expect, it, vi } from 'vitest';
import { scanDocument, resetScannerRegistry } from '@/lib/detection/scanner';
import { FormFiller } from '@/lib/filling/filler';
import type { MatchDecision } from '@/lib/shared/schemas';

describe('safe filling and undo guarantees', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    resetScannerRegistry();
  });

  it('fills native inputs via setter with bubbling events, preserves prefilled/edited/cleared fields, and undoes only untouched writes', async () => {
    document.body.innerHTML = `
      <form>
        <label for="a">Full Name</label>
        <input id="a" type="text" />
        <label for="b">Email</label>
        <input id="b" type="email" value="keep@example.invalid" />
        <label for="c">City</label>
        <input id="c" type="text" />
        <label for="d">Country</label>
        <select id="d">
          <option value="">Select</option>
          <option value="IN">India</option>
          <option value="US">United States</option>
        </select>
      </form>
    `;

    const inputA = document.getElementById('a') as HTMLInputElement;
    const inputB = document.getElementById('b') as HTMLInputElement;
    const inputC = document.getElementById('c') as HTMLInputElement;
    const selectD = document.getElementById('d') as HTMLSelectElement;

    const eventsSeen: string[] = [];
    inputA.addEventListener('input', () => eventsSeen.push('input'));
    inputA.addEventListener('change', () => eventsSeen.push('change'));

    const scan = scanDocument(document);
    const byDomId = (id: string) => scan.controls.find((c) => c.descriptor.domId === id)!;

    const decisions: MatchDecision[] = [
      { fieldId: byDomId('a').fieldId, action: 'fill', value: 'Aarav Nair', score: 95, lead: 95, reason: 'ok', candidates: [] },
      { fieldId: byDomId('b').fieldId, action: 'fill', value: 'new@example.invalid', score: 95, lead: 95, reason: 'ok', candidates: [] },
      { fieldId: byDomId('c').fieldId, action: 'fill', value: 'Pune', score: 95, lead: 95, reason: 'ok', candidates: [] },
      { fieldId: byDomId('d').fieldId, action: 'fill', value: 'IN', score: 95, lead: 95, reason: 'ok', candidates: [] },
    ];

    const filler = new FormFiller();
    const outcomes = await filler.applyDecisions(scan.controls, decisions, {
      isPaused: () => false,
      isDocumentCurrent: () => true,
      isUserEdited: () => false,
      isUserCleared: (id) => id === byDomId('c').fieldId, // intentionally cleared!
      isAlreadyRejected: () => false,
    });

    expect(inputA.value).toBe('Aarav Nair');
    expect(eventsSeen).toEqual(['input', 'change']);
    expect(inputB.value).toBe('keep@example.invalid'); // preserved prefilled!
    expect(inputC.value).toBe(''); // preserved intentional clear!
    expect(selectD.value).toBe('IN');
    expect(outcomes.find((o) => o.fieldId === byDomId('a').fieldId)?.status).toBe('filled');
    expect(outcomes.find((o) => o.fieldId === byDomId('b').fieldId)?.status).toBe('skipped');
    expect(outcomes.find((o) => o.fieldId === byDomId('c').fieldId)?.status).toBe('skipped');

    // User manually changes field A after autofill; Undo must NOT overwrite A, only revert D!
    inputA.value = 'User Override';
    const undoRes = filler.undoAll();
    expect(undoRes.reverted).toBe(1);
    expect(undoRes.skipped).toBe(1);
    expect(inputA.value).toBe('User Override');
    expect(selectD.value).toBe('');
  });

  it('stops immediately without writing if paused or document changed', async () => {
    document.body.innerHTML = `
      <form>
        <label for="f1">First Name</label><input id="f1" type="text" />
        <label for="f2">Last Name</label><input id="f2" type="text" />
      </form>
    `;
    const scan = scanDocument(document);
    const filler = new FormFiller();
    const paused = vi.fn().mockReturnValue(true);

    const outcomes = await filler.applyDecisions(
      scan.controls,
      scan.controls.map((c) => ({
        fieldId: c.fieldId,
        action: 'fill' as const,
        value: 'Test',
        score: 95,
        lead: 95,
        reason: 'ok',
        candidates: [],
      })),
      {
        isPaused: paused,
        isDocumentCurrent: () => true,
        isUserEdited: () => false,
        isUserCleared: () => false,
        isAlreadyRejected: () => false,
      },
    );

    expect(outcomes.length).toBe(0);
    expect((document.getElementById('f1') as HTMLInputElement).value).toBe('');
  });
});
