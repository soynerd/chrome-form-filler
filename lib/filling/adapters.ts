import { normalizeOptionText } from '../shared/normalize';
import { setNativeChecked, setNativeValue, withExtensionWriteGuard } from './nativeSetter';

export interface WriteRecord {
  fieldId: string;
  controlKind: string;
  element: Element;
  groupElements?: HTMLInputElement[];
  previousValue: string;
  writtenValue: string;
  previousCheckedValues?: string[];
  writtenCheckedValues?: string[];
}

export interface AdapterWriteResult {
  ok: boolean;
  record?: WriteRecord;
  reason?: string;
}

export function writeTextControl(
  fieldId: string,
  el: HTMLInputElement | HTMLTextAreaElement,
  value: string,
): AdapterWriteResult {
  const previousValue = el.value;
  if (el.maxLength >= 0 && value.length > el.maxLength) {
    return { ok: false, reason: `Value exceeds maxLength (${el.maxLength}).` };
  }
  const ok = setNativeValue(el, value);
  if (!ok) return { ok: false, reason: 'Failed to set control value.' };
  return {
    ok: true,
    record: {
      fieldId,
      controlKind: el instanceof HTMLTextAreaElement ? 'textarea' : el.type || 'text',
      element: el,
      previousValue,
      writtenValue: value,
    },
  };
}

export function writeSelectControl(
  fieldId: string,
  el: HTMLSelectElement,
  optionValue: string,
): AdapterWriteResult {
  const previousValue = el.value;
  const targetOption = Array.from(el.options).find((o) => !o.disabled && o.value === optionValue);
  if (!targetOption) {
    return { ok: false, reason: 'Target option not found in select.' };
  }
  const ok = setNativeValue(el, targetOption.value);
  if (!ok) return { ok: false, reason: 'Failed to update select value.' };
  return {
    ok: true,
    record: {
      fieldId,
      controlKind: 'select',
      element: el,
      previousValue,
      writtenValue: targetOption.value,
    },
  };
}

export function writeRadioGroupControl(
  fieldId: string,
  radios: HTMLInputElement[],
  targetValue: string,
): AdapterWriteResult {
  const match = radios.find(
    (r) => !r.disabled && r.value === targetValue,
  );
  if (!match) {
    return { ok: false, reason: 'Target radio option not found.' };
  }
  const ok = setNativeChecked(match, true);
  if (!ok) return { ok: false, reason: 'Failed to select radio option.' };
  return {
    ok: true,
    record: {
      fieldId,
      controlKind: 'radio',
      element: match,
      groupElements: radios,
      previousValue: '',
      writtenValue: targetValue,
    },
  };
}

export function writeCheckboxGroupControl(
  fieldId: string,
  checkboxes: HTMLInputElement[],
  targetValues: string[],
): AdapterWriteResult {
  const prevChecked = checkboxes.filter((c) => c.checked).map((c) => c.value);
  const targets = checkboxes.filter((c) => !c.disabled && targetValues.includes(c.value));
  if (targets.length === 0) {
    return { ok: false, reason: 'No matching enabled checkboxes found.' };
  }
  for (const cb of targets) {
    if (!setNativeChecked(cb, true)) {
      return { ok: false, reason: 'Failed to check option.' };
    }
  }
  const writtenChecked = targets.map((t) => t.value);
  return {
    ok: true,
    record: {
      fieldId,
      controlKind: 'checkbox-group',
      element: targets[0]!,
      groupElements: checkboxes,
      previousValue: prevChecked.join(','),
      writtenValue: writtenChecked.join(','),
      previousCheckedValues: prevChecked,
      writtenCheckedValues: writtenChecked,
    },
  };
}

/**
 * Conservative ARIA combobox adapter.
 * Only interacts with clearly associated listbox options via exact normalized text match.
 * Never steals scroll, never clicks unrelated buttons, stops on rejection.
 */
export function writeComboboxControl(
  fieldId: string,
  el: Element,
  value: string,
): AdapterWriteResult {
  const listboxId = el.getAttribute('aria-controls') || el.getAttribute('aria-owns');
  if (listboxId) {
    const root = el.getRootNode();
    const lookup =
      root instanceof ShadowRoot || root instanceof Document
        ? (id: string) => root.getElementById(id)
        : (id: string) => document.getElementById(id);
    const listbox = lookup(listboxId.trim().split(/\s+/)[0] ?? '');
    if (listbox) {
      const normTarget = normalizeOptionText(value);
      const options = Array.from(listbox.querySelectorAll('[role="option"]'));
      const exact = options.filter((opt) => {
        const txt = normalizeOptionText(opt.textContent ?? '');
        const dv = normalizeOptionText(opt.getAttribute('data-value') ?? '');
        return txt === normTarget || (dv && dv === normTarget);
      });
      const optEl = exact[0];
      if (exact.length === 1 && optEl instanceof HTMLElement) {
        const prev = el instanceof HTMLInputElement ? el.value : (el.textContent ?? '').trim();
        withExtensionWriteGuard(() => {
          optEl.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, composed: true }));
          optEl.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, composed: true }));
          optEl.click();
        });
        return {
          ok: true,
          record: {
            fieldId,
            controlKind: 'combobox',
            element: el,
            previousValue: prev,
            writtenValue: value,
          },
        };
      }
      return { ok: false, reason: 'No exact unique ARIA combobox option found.' };
    }
  }

  // Fallback for input[role="combobox"] free-text autocomplete inputs
  if (el instanceof HTMLInputElement) {
    return writeTextControl(fieldId, el, value);
  }

  return { ok: false, reason: 'Unsupported custom combobox widget.' };
}

export function verifyWrittenValue(record: WriteRecord): boolean {
  if (!record.element.isConnected) return false;
  if (record.controlKind === 'radio' && record.groupElements) {
    return record.groupElements.some((r) => r.value === record.writtenValue && r.checked);
  }
  if (record.controlKind === 'checkbox-group' && record.groupElements && record.writtenCheckedValues) {
    return record.writtenCheckedValues.every((v) =>
      record.groupElements!.some((cb) => cb.value === v && cb.checked),
    );
  }
  if (record.element instanceof HTMLInputElement || record.element instanceof HTMLTextAreaElement || record.element instanceof HTMLSelectElement) {
    return record.element.value === record.writtenValue;
  }
  if (record.controlKind === 'combobox') {
    const val = (record.element.getAttribute('aria-valuetext') ?? record.element.textContent ?? '').trim();
    return normalizeOptionText(val) === normalizeOptionText(record.writtenValue);
  }
  return true;
}

/**
 * Undo strictly restores previousValue ONLY if current DOM value still equals the extension's last write.
 */
export function undoWriteRecord(record: WriteRecord): boolean {
  if (!record.element.isConnected) return false;
  if (record.controlKind === 'radio' && record.groupElements) {
    const current = record.groupElements.find((r) => r.checked);
    if (!current || current.value !== record.writtenValue) return false;
    return setNativeChecked(current, false);
  }
  if (record.controlKind === 'checkbox-group' && record.groupElements && record.writtenCheckedValues) {
    for (const val of record.writtenCheckedValues) {
      const cb = record.groupElements.find((c) => c.value === val);
      if (cb && cb.checked) {
        setNativeChecked(cb, false);
      }
    }
    return true;
  }
  if (
    record.element instanceof HTMLInputElement ||
    record.element instanceof HTMLTextAreaElement ||
    record.element instanceof HTMLSelectElement
  ) {
    if (record.element.value !== record.writtenValue) {
      return false; // User edited the field since autofill — never overwrite!
    }
    return setNativeValue(record.element, record.previousValue);
  }
  return false;
}
