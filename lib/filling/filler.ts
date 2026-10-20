import type { ScannedControl } from '../detection/scanner';
import type { MatchDecision } from '../shared/schemas';
import {
  undoWriteRecord,
  verifyWrittenValue,
  writeCheckboxGroupControl,
  writeComboboxControl,
  writeRadioGroupControl,
  writeSelectControl,
  writeTextControl,
  type WriteRecord,
} from './adapters';
import { verifyBeforeWrite, type GuardCheckContext } from './valueGuard';

export interface FillOutcome {
  fieldId: string;
  status: 'filled' | 'skipped' | 'rejected';
  reason: string;
}

export class FormFiller {
  private lastWrites = new Map<string, WriteRecord>();
  private rejectedFields = new Set<string>();
  private filledSnapshots = new Map<string, string>(); // fieldId -> lastWrittenValue

  getLastWrite(fieldId: string): WriteRecord | undefined {
    return this.lastWrites.get(fieldId);
  }

  hasWritten(fieldId: string): boolean {
    return this.lastWrites.has(fieldId);
  }

  getLastWrittenCount(): number {
    return this.lastWrites.size;
  }

  clearTracking(): void {
    this.lastWrites.clear();
    this.rejectedFields.clear();
    this.filledSnapshots.clear();
  }

  async applyDecisions(
    scannedControls: readonly ScannedControl[],
    decisions: readonly MatchDecision[],
    guardCtx: GuardCheckContext,
  ): Promise<FillOutcome[]> {
    const byId = new Map<string, ScannedControl>();
    for (const c of scannedControls) byId.set(c.fieldId, c);

    const outcomes: FillOutcome[] = [];
    const pendingVerify: WriteRecord[] = [];

    for (const decision of decisions) {
      if (guardCtx.isPaused() || !guardCtx.isDocumentCurrent()) {
        break;
      }

      if (decision.action !== 'fill') {
        outcomes.push({ fieldId: decision.fieldId, status: 'skipped', reason: decision.reason });
        continue;
      }

      const control = byId.get(decision.fieldId);
      if (!control || control.status !== 'eligible') {
        outcomes.push({
          fieldId: decision.fieldId,
          status: 'skipped',
          reason: control?.skipReason ?? 'Control no longer eligible.',
        });
        continue;
      }

      // Prevent duplicate writes to the exact same logical field if already filled with same value
      const targetKeyValue = decision.values ? decision.values.join(',') : (decision.value ?? '');
      if (this.filledSnapshots.get(decision.fieldId) === targetKeyValue) {
        const prevRec = this.lastWrites.get(decision.fieldId);
        if (prevRec && verifyWrittenValue(prevRec)) {
          outcomes.push({ fieldId: decision.fieldId, status: 'filled', reason: 'Already filled.' });
          continue;
        }
      }

      const guard = verifyBeforeWrite(control.element, control.fieldId, control.groupElements, {
        ...guardCtx,
        isAlreadyRejected: (id) => this.rejectedFields.has(id),
      });
      if (!guard.allowed) {
        outcomes.push({
          fieldId: decision.fieldId,
          status: 'skipped',
          reason: guard.reason ?? 'Blocked by safety check.',
        });
        continue;
      }

      let res;
      if (control.descriptor.controlKind === 'checkbox-group' && control.groupElements && decision.values) {
        res = writeCheckboxGroupControl(control.fieldId, control.groupElements, decision.values);
      } else if (control.descriptor.controlKind === 'radio' && control.groupElements && decision.value !== undefined) {
        res = writeRadioGroupControl(control.fieldId, control.groupElements, decision.value);
      } else if (control.element instanceof HTMLSelectElement && decision.value !== undefined) {
        res = writeSelectControl(control.fieldId, control.element, decision.value);
      } else if (control.descriptor.controlKind === 'combobox' && decision.value !== undefined) {
        res = writeComboboxControl(control.fieldId, control.element, decision.value);
      } else if (
        (control.element instanceof HTMLInputElement || control.element instanceof HTMLTextAreaElement) &&
        decision.value !== undefined
      ) {
        res = writeTextControl(control.fieldId, control.element, decision.value);
      } else {
        outcomes.push({ fieldId: decision.fieldId, status: 'skipped', reason: 'No compatible write adapter.' });
        continue;
      }

      if (!res.ok || !res.record) {
        this.rejectedFields.add(decision.fieldId);
        outcomes.push({
          fieldId: decision.fieldId,
          status: 'rejected',
          reason: res.reason ?? 'Write failed.',
        });
        continue;
      }

      this.lastWrites.set(decision.fieldId, res.record);
      this.filledSnapshots.set(decision.fieldId, res.record.writtenValue);
      pendingVerify.push(res.record);
      outcomes.push({ fieldId: decision.fieldId, status: 'filled', reason: decision.reason });
    }

    // Verify values survived one microtask / framework rerender tick (NO retry loops!)
    if (pendingVerify.length > 0) {
      await Promise.resolve();
      await new Promise<void>((resolve) => {
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => resolve());
        } else {
          setTimeout(resolve, 0);
        }
      });
      for (const rec of pendingVerify) {
        if (!verifyWrittenValue(rec)) {
          // Host page rejected or reverted our write — stop retrying this field.
          this.rejectedFields.add(rec.fieldId);
          this.lastWrites.delete(rec.fieldId);
          this.filledSnapshots.delete(rec.fieldId);
          const idx = outcomes.findIndex((o) => o.fieldId === rec.fieldId);
          if (idx >= 0) {
            outcomes[idx] = {
              fieldId: rec.fieldId,
              status: 'rejected',
              reason: 'Page rejected or reverted autofilled value.',
            };
          }
        }
      }
    }

    return outcomes;
  }

  undoAll(): { reverted: number; skipped: number } {
    let reverted = 0;
    let skipped = 0;
    for (const [fieldId, rec] of this.lastWrites.entries()) {
      if (undoWriteRecord(rec)) {
        this.lastWrites.delete(fieldId);
        this.filledSnapshots.delete(fieldId);
        reverted += 1;
      } else {
        skipped += 1;
      }
    }
    return { reverted, skipped };
  }
}
