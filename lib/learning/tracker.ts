import { isConsentOrLegalCheckbox, isExcludedControl } from '../detection/exclusions';
import { extractLabels, extractSelectOptions, extractSingleChoiceLabel } from '../detection/labels';
import { inferSectionContext } from '../detection/sections';
import { isExtensionWriting } from '../filling/nativeSetter';
import { isSensitiveField } from '../shared/sensitive';
import type { CandidateEdit, FieldDescriptor } from '../shared/schemas';

export interface TrackedEdit {
  fieldId: string;
  formId: string;
  element: Element;
  descriptor: FieldDescriptor;
  value: string;
  editedAt: string;
  stepKey: string;
}

export interface TrackerCallbacks {
  isActive: () => boolean;
  lookupField: (el: Element) => { fieldId: string; descriptor: FieldDescriptor } | undefined;
  getStepKey: () => string;
  onEditCountChanged?: (count: number) => void;
}

/**
 * Tracks ONLY trusted human edits (`event.isTrusted === true`) on eligible, non-sensitive controls.
 * Never reads password/sensitive control values.
 * Marks intentionally cleared fields so autofill never refills them (without deleting saved data!).
 */
export class HumanEditTracker {
  private edits = new Map<string, TrackedEdit>(); // fieldId -> latest edit
  private editedFields = new Set<string>();
  private clearedFields = new Set<string>();
  private attachedRoots = new WeakSet<EventTarget>();
  private callbacks: TrackerCallbacks;

  private readonly handleInputOrChange = (event: Event) => {
    if (!this.callbacks.isActive()) return;
    if (!event.isTrusted) return; // Ignore synthetic / scripted page events!
    if (isExtensionWriting()) return; // Ignore extension's own writes!

    const target = event.composedPath ? event.composedPath()[0] : event.target;
    if (!(target instanceof HTMLElement)) return;
    if (
      !(
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement
      )
    ) {
      return;
    }

    // Never read value from password, file, hidden, or excluded controls
    const labels = extractLabels(target);
    const excl = isExcludedControl(target, labels.label);
    if (excl.excluded) return;
    if (target instanceof HTMLInputElement && target.type === 'checkbox') {
      const cbLabel = extractSingleChoiceLabel(target);
      if (isConsentOrLegalCheckbox(cbLabel)) return;
    }

    // Apply sensitive-field gate BEFORE reading target.value!
    const sens = isSensitiveField({
      inputType: target instanceof HTMLInputElement ? target.type : target.tagName.toLowerCase(),
      autocomplete: labels.autocomplete,
      label: labels.label,
      ariaLabel: labels.ariaLabel,
      legend: labels.legend,
      sectionHeading: labels.sectionHeading,
      name: labels.name,
      id: labels.domId,
      placeholder: labels.placeholder,
    });
    if (sens.sensitive) return;

    const known = this.callbacks.lookupField(target);
    const secInfo = inferSectionContext(
      target,
      labels.legend,
      labels.sectionHeading,
      labels.autocomplete,
      labels.label,
    );

    const fieldId =
      known?.fieldId ?? `user_${target.name || target.id || labels.label.slice(0, 20)}`;

    let currentValue = '';
    if (target instanceof HTMLInputElement && target.type === 'radio') {
      if (!target.checked) return;
      currentValue = target.value;
    } else if (target instanceof HTMLInputElement && target.type === 'checkbox') {
      // Do not auto-learn individual checkboxes; user manages skills in profile
      this.editedFields.add(fieldId);
      return;
    } else {
      currentValue = target.value;
    }

    this.editedFields.add(fieldId);

    // If user explicitly cleared the control, protect it from refilling and remove pending candidate
    if (currentValue.trim() === '') {
      this.clearedFields.add(fieldId);
      this.edits.delete(fieldId);
      this.callbacks.onEditCountChanged?.(this.edits.size);
      return;
    }

    this.clearedFields.delete(fieldId);

    const descriptor: FieldDescriptor =
      known?.descriptor ?? {
        fieldId,
        formId: target.form?.id || 'dynamic-form',
        inputType: target instanceof HTMLInputElement ? target.type || 'text' : target.tagName.toLowerCase(),
        controlKind:
          target instanceof HTMLTextAreaElement
            ? 'textarea'
            : target instanceof HTMLSelectElement
              ? 'select'
              : target instanceof HTMLInputElement && target.type === 'radio'
                ? 'radio'
                : target instanceof HTMLInputElement && target.type === 'email'
                  ? 'email'
                  : target instanceof HTMLInputElement && target.type === 'url'
                    ? 'url'
                    : target instanceof HTMLInputElement && target.type === 'tel'
                      ? 'tel'
                      : target instanceof HTMLInputElement && target.type === 'date'
                        ? 'date'
                        : 'text',
        autocomplete: labels.autocomplete || undefined,
        label: labels.label,
        ariaLabel: labels.ariaLabel || undefined,
        legend: labels.legend || undefined,
        sectionHeading: labels.sectionHeading || undefined,
        name: labels.name || undefined,
        domId: labels.domId || undefined,
        placeholder: labels.placeholder || undefined,
        sectionHint: secInfo.section,
        groupIndex: secInfo.groupIndex,
        groupOrderHint: secInfo.groupOrderHint,
        groupClueText: secInfo.groupClueText,
        options: target instanceof HTMLSelectElement ? extractSelectOptions(target) : undefined,
        isEmpty: false,
      };

    this.edits.set(fieldId, {
      fieldId,
      formId: descriptor.formId,
      element: target,
      descriptor: { ...descriptor, isEmpty: false },
      value: currentValue.slice(0, 2000),
      editedAt: new Date().toISOString(),
      stepKey: this.callbacks.getStepKey(),
    });
    this.callbacks.onEditCountChanged?.(this.edits.size);
  };

  constructor(callbacks: TrackerCallbacks) {
    this.callbacks = callbacks;
  }

  attach(root: EventTarget = document): void {
    if (this.attachedRoots.has(root)) return;
    this.attachedRoots.add(root);
    root.addEventListener('input', this.handleInputOrChange, { capture: true, passive: true });
    root.addEventListener('change', this.handleInputOrChange, { capture: true, passive: true });
  }

  detach(root: EventTarget = document): void {
    if (!this.attachedRoots.has(root)) return;
    this.attachedRoots.delete(root);
    root.removeEventListener('input', this.handleInputOrChange, true);
    root.removeEventListener('change', this.handleInputOrChange, true);
  }

  isUserEdited(fieldId: string): boolean {
    return this.editedFields.has(fieldId);
  }

  isUserCleared(fieldId: string): boolean {
    return this.clearedFields.has(fieldId);
  }

  getEditCount(): number {
    return this.edits.size;
  }

  getAllEdits(): TrackedEdit[] {
    return [...this.edits.values()];
  }

  /**
   * Returns only edits whose CURRENT element value still equals the last trusted user edit.
   */
  snapshotMatchingEdits(formEl?: Element | null): CandidateEdit[] {
    const out: CandidateEdit[] = [];
    for (const edit of this.edits.values()) {
      if (formEl && edit.element.isConnected && !formEl.contains(edit.element)) {
        // Also support externally associated controls with form="id"
        if (!((edit.element as HTMLInputElement).form === formEl)) {
          continue;
        }
      }
      if (edit.element.isConnected) {
        if (
          edit.element instanceof HTMLInputElement ||
          edit.element instanceof HTMLTextAreaElement ||
          edit.element instanceof HTMLSelectElement
        ) {
          if (edit.element.value !== edit.value) continue;
        }
      }
      out.push({
        fieldId: edit.fieldId,
        descriptor: edit.descriptor,
        value: edit.value,
        editedAt: edit.editedAt,
        stepKey: edit.stepKey,
      });
    }
    return out;
  }

  snapshotByFieldIds(fieldIds: readonly string[]): CandidateEdit[] {
    const allowed = new Set(fieldIds);
    return this.snapshotMatchingEdits(null).filter((c) => allowed.has(c.fieldId));
  }

  clearAfterSubmit(submittedFieldIds: readonly string[]): void {
    for (const id of submittedFieldIds) {
      this.edits.delete(id);
    }
    this.callbacks.onEditCountChanged?.(this.edits.size);
  }

  clearAll(): void {
    this.edits.clear();
    this.editedFields.clear();
    this.clearedFields.clear();
    this.callbacks.onEditCountChanged?.(0);
  }
}
