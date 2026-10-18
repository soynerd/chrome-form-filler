import type { CanonicalControlKind } from '../shared/canonicalKeys';
import { LIMITS } from '../shared/constants';
import { computeLabelFingerprint, normalizeIdentifier } from '../shared/normalize';
import type { FieldConstraints, FieldDescriptor, FieldOption } from '../shared/schemas';
import { isConsentOrLegalCheckbox, isExcludedControl } from './exclusions';
import {
  extractChoiceGroupLabel,
  extractComboboxOptions,
  extractLabels,
  extractSelectOptions,
  extractSingleChoiceLabel,
} from './labels';
import { belongsToMeaningfulFormGroup, inferSectionContext } from './sections';
import { checkElementVisibility } from './visibility';

export interface ScannedControl {
  fieldId: string;
  descriptor: FieldDescriptor;
  element: Element; // primary element (or first radio/checkbox in group)
  groupElements?: HTMLInputElement[]; // for radio/checkbox groups
  formEl: Element | null;
  status: 'eligible' | 'deferred' | 'skipped';
  skipReason?: string;
}

export interface ScanResult {
  controls: ScannedControl[];
  openShadowRoots: ShadowRoot[];
  skippedUnsupportedCount: number;
  deferredCount: number;
  scanDurationMs: number;
  hitBudgetCap: boolean;
}

const elementToFieldId = new WeakMap<Element, string>();
const logicalFingerprintToId = new Map<string, string>();
let fieldSeq = 0;

const rootIds = new WeakMap<Node, string>();
let rootSeq = 0;

function getRootKey(el: Element): string {
  const root = el.getRootNode();
  const existing = rootIds.get(root);
  if (existing) return existing;
  const key = root === document ? 'doc' : `sr_${++rootSeq}`;
  rootIds.set(root, key);
  return key;
}

/**
 * Computes a stable logical field ID across React/SPA node replacements using
 * rootKey + formKey + section + groupIndex + normalized label/name + controlKind.
 */
function assignStableFieldId(
  el: Element,
  formKey: string,
  section: string,
  label: string,
  controlKind: string,
  groupKey = '',
  groupIndex?: number,
): string {
  const existing = elementToFieldId.get(el);
  if (existing) return existing;

  const rootKey = getRootKey(el);
  const idxSegment = groupIndex !== undefined ? `g${groupIndex}` : '';
  const fp = `${rootKey}|${formKey}|${idxSegment}|${computeLabelFingerprint(label || groupKey || el.getAttribute('name') || el.id || '', section)}|${controlKind}`;
  const isUniqueFp = Boolean(label || groupKey || el.getAttribute('name') || el.id);
  if (isUniqueFp) {
    const prev = logicalFingerprintToId.get(fp);
    if (prev) {
      elementToFieldId.set(el, prev);
      return prev;
    }
    const id = `fld_${++fieldSeq}_${normalizeIdentifier(label || groupKey).replace(/\s+/g, '').slice(0, 12) || 'x'}`;
    logicalFingerprintToId.set(fp, id);
    elementToFieldId.set(el, id);
    return id;
  }

  const id = `fld_${++fieldSeq}`;
  elementToFieldId.set(el, id);
  return id;
}

export function resetScannerRegistry(): void {
  logicalFingerprintToId.clear();
  fieldSeq = 0;
}

function getControlKind(el: Element): CanonicalControlKind | null {
  if (el instanceof HTMLTextAreaElement) return 'textarea';
  if (el instanceof HTMLSelectElement) return 'select';
  if (el instanceof HTMLInputElement) {
    const t = (el.type || 'text').toLowerCase();
    if (t === 'email') return 'email';
    if (t === 'tel') return 'tel';
    if (t === 'url') return 'url';
    if (t === 'number') return 'number';
    if (t === 'date') return 'date';
    if (t === 'month') return 'month';
    if (t === 'radio') return 'radio';
    if (t === 'checkbox') return 'checkbox-group';
    if (t === 'text' || t === '') {
      if (el.getAttribute('role') === 'combobox') return 'combobox';
      return 'text';
    }
    return null;
  }
  if (el.getAttribute('role') === 'combobox') return 'combobox';
  return null;
}

function readConstraints(el: Element): FieldConstraints | undefined {
  const out: FieldConstraints = {};
  if (
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLSelectElement
  ) {
    if (el.required) out.required = true;
  }
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    if (el.minLength >= 0) out.minLength = el.minLength;
    if (el.maxLength >= 0 && el.maxLength < 100_000) out.maxLength = el.maxLength;
  }
  if (el instanceof HTMLInputElement) {
    if (el.min) out.min = el.min.slice(0, 40);
    if (el.max) out.max = el.max.slice(0, 40);
    if (el.pattern) out.pattern = el.pattern.slice(0, 200);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Recursively collects candidate form controls across the document and any OPEN shadow roots.
 * Closed shadow roots are naturally inaccessible and never probed or bypassed.
 */
function collectElementsAndShadowRoots(
  root: Document | ShadowRoot,
  elements: Element[],
  shadowRoots: ShadowRoot[],
  maxNodes: number,
): boolean {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
  let visited = 0;
  let hitCap = false;

  let current = walker.nextNode();
  while (current) {
    visited += 1;
    if (visited > maxNodes) {
      hitCap = true;
      break;
    }
    const el = current as Element;
    const tag = el.tagName;
    if (
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      el.getAttribute('role') === 'combobox' ||
      tag === 'CANVAS'
    ) {
      elements.push(el);
    }

    // Traverse OPEN shadow roots only (el.shadowRoot is null for closed shadow roots)
    if (el.shadowRoot && el.shadowRoot.mode === 'open') {
      shadowRoots.push(el.shadowRoot);
      const childCap = collectElementsAndShadowRoots(
        el.shadowRoot,
        elements,
        shadowRoots,
        Math.max(0, maxNodes - visited),
      );
      if (childCap) {
        hitCap = true;
        break;
      }
    }

    current = walker.nextNode();
  }

  return hitCap;
}

export function scanDocument(root: Document | ShadowRoot = document): ScanResult {
  const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const rawElements: Element[] = [];
  const openShadowRoots: ShadowRoot[] = [];
  const hitDomCap = collectElementsAndShadowRoots(root, rawElements, openShadowRoots, 8000);

  const controls: ScannedControl[] = [];
  const radioGroups = new Map<string, HTMLInputElement[]>();
  const checkboxGroups = new Map<string, HTMLInputElement[]>();
  let skippedUnsupportedCount = 0;
  let deferredCount = 0;
  let hitBudgetCap = hitDomCap;

  for (const el of rawElements) {
    if (controls.length >= LIMITS.MAX_FIELDS_PER_SCAN) {
      hitBudgetCap = true;
      break;
    }

    // Report form-labeled canvas controls and file uploads as unsupported/user-only
    if (el.tagName === 'CANVAS') {
      const lbl = el.getAttribute('aria-label') || el.id || '';
      if (/signature|sign|form|input|draw/i.test(lbl)) {
        skippedUnsupportedCount += 1;
      }
      continue;
    }
    if (el instanceof HTMLInputElement && el.type === 'file') {
      skippedUnsupportedCount += 1;
      continue;
    }

    // Group radio buttons logically per root + form + name
    if (el instanceof HTMLInputElement && el.type === 'radio') {
      const vis = checkElementVisibility(el);
      if (vis === 'hidden' || vis === 'decoy' || vis === 'disabled' || vis === 'readonly') continue;
      const groupKey = `${el.form?.id ?? 'noform'}::${el.name || el.id}`;
      const bucket = radioGroups.get(groupKey) ?? [];
      bucket.push(el);
      radioGroups.set(groupKey, bucket);
      continue;
    }

    // Group checkboxes logically (multi-choice groups only; skip standalone consent/terms!)
    if (el instanceof HTMLInputElement && el.type === 'checkbox') {
      const vis = checkElementVisibility(el);
      if (vis === 'hidden' || vis === 'decoy' || vis === 'disabled' || vis === 'readonly') continue;
      const singleLabel = extractSingleChoiceLabel(el);
      if (isConsentOrLegalCheckbox(singleLabel)) {
        skippedUnsupportedCount += 1;
        continue;
      }
      const fs = el.closest('fieldset, [role="group"]');
      const groupKey = el.name
        ? `${el.form?.id ?? 'noform'}::name::${el.name}`
        : fs
          ? `${el.form?.id ?? 'noform'}::fs::${fs.id || fs.querySelector('legend')?.textContent || 'grp'}`
          : '';
      if (!groupKey) {
        // Standalone non-consent checkbox left untouched unless part of a multi-choice group
        skippedUnsupportedCount += 1;
        continue;
      }
      const bucket = checkboxGroups.get(groupKey) ?? [];
      bucket.push(el);
      checkboxGroups.set(groupKey, bucket);
      continue;
    }

    const kind = getControlKind(el);
    if (!kind) continue;

    // Check exclusion rules before visibility/label work
    const labels = extractLabels(el);
    const excl = isExcludedControl(el, labels.label);
    if (excl.excluded) {
      if (el instanceof HTMLInputElement && el.type === 'file') {
        skippedUnsupportedCount += 1;
      }
      continue;
    }

    const groupInfo = belongsToMeaningfulFormGroup(el);
    if (!groupInfo.ok) {
      continue;
    }

    const vis = checkElementVisibility(el);
    if (vis === 'hidden' || vis === 'decoy' || vis === 'disabled' || vis === 'readonly' || vis === 'obscured') {
      continue;
    }

    const secInfo = inferSectionContext(
      el,
      labels.legend,
      labels.sectionHeading,
      labels.autocomplete,
      labels.label,
    );

    let isEmpty = true;
    let options: FieldOption[] | undefined;
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      isEmpty = el.value.trim() === '';
    } else if (el instanceof HTMLSelectElement) {
      const selectedOpt = el.options[el.selectedIndex];
      const val = el.value.trim();
      const txt = (selectedOpt?.textContent ?? '').trim().toLowerCase();
      isEmpty =
        val === '' ||
        (el.selectedIndex === 0 && /^(select|choose|please select|--)/.test(txt));
      options = extractSelectOptions(el);
    } else if (kind === 'combobox') {
      const txt =
        el instanceof HTMLInputElement
          ? el.value.trim()
          : (el.getAttribute('aria-valuetext') ?? el.textContent ?? '').trim();
      isEmpty = txt === '' || /^(select|choose|please select)/i.test(txt);
      options = extractComboboxOptions(el);
    }

    const fieldId = assignStableFieldId(
      el,
      groupInfo.formKey,
      secInfo.section,
      labels.label,
      kind,
      '',
      secInfo.groupIndex,
    );
    const descriptor: FieldDescriptor = {
      fieldId,
      formId: groupInfo.formKey,
      inputType:
        el instanceof HTMLInputElement
          ? (el.type || 'text').toLowerCase()
          : el instanceof HTMLTextAreaElement
            ? 'textarea'
            : el instanceof HTMLSelectElement
              ? 'select'
              : 'combobox',
      controlKind: kind,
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
      options,
      constraints: readConstraints(el),
      isEmpty,
    };

    if (vis === 'deferred') {
      deferredCount += 1;
      controls.push({
        fieldId,
        descriptor,
        element: el,
        formEl: groupInfo.formEl,
        status: 'deferred',
        skipReason: 'Below viewport — will revisit when scrolled into view.',
      });
    } else {
      controls.push({
        fieldId,
        descriptor,
        element: el,
        formEl: groupInfo.formEl,
        status: 'eligible',
      });
    }
  }

  // Add logical radio groups
  for (const [groupKey, inputs] of radioGroups.entries()) {
    if (controls.length >= LIMITS.MAX_FIELDS_PER_SCAN) break;
    const first = inputs[0];
    if (!first) continue;
    const groupInfo = belongsToMeaningfulFormGroup(first);
    if (!groupInfo.ok) continue;

    const grpLabels = extractChoiceGroupLabel(inputs);
    const secInfo = inferSectionContext(
      first,
      grpLabels.legend,
      grpLabels.sectionHeading,
      '',
      grpLabels.label,
    );
    const options: FieldOption[] = inputs.map((r) => ({
      value: r.value,
      label: extractSingleChoiceLabel(r),
    }));
    const isEmpty = !inputs.some((r) => r.checked);
    const fieldId = assignStableFieldId(
      first,
      groupInfo.formKey,
      secInfo.section,
      grpLabels.label,
      'radio',
      groupKey,
      secInfo.groupIndex,
    );

    controls.push({
      fieldId,
      descriptor: {
        fieldId,
        formId: groupInfo.formKey,
        inputType: 'radio',
        controlKind: 'radio',
        label: grpLabels.label,
        ariaLabel: grpLabels.ariaLabel || undefined,
        legend: grpLabels.legend || undefined,
        sectionHeading: grpLabels.sectionHeading || undefined,
        name: first.name || undefined,
        sectionHint: secInfo.section,
        groupIndex: secInfo.groupIndex,
        groupOrderHint: secInfo.groupOrderHint,
        groupClueText: secInfo.groupClueText,
        options,
        isEmpty,
      },
      element: first,
      groupElements: inputs,
      formEl: groupInfo.formEl,
      status: 'eligible',
    });
  }

  // Add logical multi-choice checkbox groups (>= 2 checkboxes only!)
  for (const [groupKey, inputs] of checkboxGroups.entries()) {
    if (inputs.length < 2) {
      skippedUnsupportedCount += inputs.length;
      continue;
    }
    if (controls.length >= LIMITS.MAX_FIELDS_PER_SCAN) break;
    const first = inputs[0];
    if (!first) continue;
    const groupInfo = belongsToMeaningfulFormGroup(first);
    if (!groupInfo.ok) continue;

    const grpLabels = extractChoiceGroupLabel(inputs);
    if (isConsentOrLegalCheckbox(grpLabels.label)) {
      skippedUnsupportedCount += 1;
      continue;
    }
    const secInfo = inferSectionContext(
      first,
      grpLabels.legend,
      grpLabels.sectionHeading,
      '',
      grpLabels.label,
    );
    const options: FieldOption[] = inputs.map((c) => ({
      value: c.value,
      label: extractSingleChoiceLabel(c),
    }));
    const isEmpty = !inputs.some((c) => c.checked);
    const fieldId = assignStableFieldId(
      first,
      groupInfo.formKey,
      secInfo.section,
      grpLabels.label,
      'checkbox-group',
      groupKey,
      secInfo.groupIndex,
    );

    controls.push({
      fieldId,
      descriptor: {
        fieldId,
        formId: groupInfo.formKey,
        inputType: 'checkbox',
        controlKind: 'checkbox-group',
        label: grpLabels.label,
        ariaLabel: grpLabels.ariaLabel || undefined,
        legend: grpLabels.legend || undefined,
        sectionHeading: grpLabels.sectionHeading || undefined,
        name: first.name || undefined,
        sectionHint: secInfo.section,
        groupIndex: secInfo.groupIndex,
        groupOrderHint: secInfo.groupOrderHint,
        groupClueText: secInfo.groupClueText,
        options,
        isEmpty,
      },
      element: first,
      groupElements: inputs,
      formEl: groupInfo.formEl,
      status: 'eligible',
    });
  }

  const end = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    controls,
    openShadowRoots,
    skippedUnsupportedCount,
    deferredCount,
    scanDurationMs: Math.round((end - start) * 100) / 100,
    hitBudgetCap,
  };
}
