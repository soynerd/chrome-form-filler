import { LIMITS } from '../shared/constants';
import { normalizeLabel } from '../shared/normalize';
import type { FieldOption } from '../shared/schemas';

export interface ExtractedLabels {
  label: string;
  ariaLabel: string;
  legend: string;
  sectionHeading: string;
  autocomplete: string;
  name: string;
  domId: string;
  placeholder: string;
}

function cleanText(raw: string | null | undefined, max: number = LIMITS.MAX_LABEL_LENGTH): string {
  if (!raw) return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, max);
}

/**
 * Extracts text from a label element while ignoring nested inputs/selects/buttons/tooltips.
 */
function readLabelElementText(labelEl: Element): string {
  const clone = labelEl.cloneNode(true) as Element;
  clone
    .querySelectorAll('input, textarea, select, button, [role="tooltip"], .sr-only-error, .error, [aria-hidden="true"]')
    .forEach((n) => n.remove());
  return cleanText(clone.textContent);
}

function resolveIdListText(el: Element, attr: string): string {
  const ids = (el.getAttribute(attr) ?? '').trim().split(/\s+/).filter(Boolean);
  if (ids.length === 0) return '';
  const root = el.getRootNode();
  const lookup =
    root instanceof ShadowRoot || root instanceof Document
      ? (id: string) => root.getElementById(id)
      : (id: string) => document.getElementById(id);
  const parts: string[] = [];
  for (const id of ids) {
    const ref = lookup(id);
    if (ref) {
      const txt = readLabelElementText(ref);
      if (txt) parts.push(txt);
    }
  }
  return cleanText(parts.join(' '));
}

function findForLabel(el: Element): string {
  // Check native .labels first (handles same-root labels)
  if ('labels' in el) {
    const labels = (el as HTMLInputElement).labels;
    if (labels && labels.length > 0) {
      const texts = [...labels].map(readLabelElementText).filter(Boolean);
      if (texts.length > 0) return cleanText(texts.join(' '));
    }
  }

  // Fallback for shadow roots & externally associated labels via `for="id"`
  const id = el.id;
  if (id) {
    const root = el.getRootNode();
    const container: ParentNode = root instanceof ShadowRoot ? root : document;
    const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(id) : id.replace(/"/g, '\\"');
    const explicit = container.querySelector(`label[for="${escaped}"]`);
    if (explicit) return readLabelElementText(explicit);
  }

  // Wrapping <label>
  const parentLabel = el.closest('label');
  if (parentLabel) {
    return readLabelElementText(parentLabel);
  }

  return '';
}

function findVisualAdjacentLabel(el: Element): string {
  // Table row header: <tr><th>Label</th><td><input></td></tr>
  const cell = el.closest('td');
  if (cell) {
    const row = cell.parentElement;
    const th = row?.querySelector('th');
    if (th && !th.contains(el)) {
      const t = readLabelElementText(th);
      if (t && t.length <= 100) return t;
    }
  }

  // Definition list: <dt>Label</dt><dd><input></dd>
  const dd = el.closest('dd');
  if (dd?.previousElementSibling?.tagName === 'DT') {
    const t = readLabelElementText(dd.previousElementSibling);
    if (t && t.length <= 100) return t;
  }

  // Immediate previous sibling label/span/div within a compact field wrapper
  const prev = el.previousElementSibling;
  if (prev && ['LABEL', 'SPAN', 'DIV', 'P'].includes(prev.tagName)) {
    const hasNestedControls = prev.querySelector('input, select, textarea, button') !== null;
    if (!hasNestedControls) {
      const t = readLabelElementText(prev);
      if (t && t.length > 1 && t.length <= 90) return t;
    }
  }

  // Parent wrapper's first direct label child (common React form-field layout)
  const parent = el.parentElement;
  if (parent && parent.querySelectorAll('input, select, textarea').length === 1) {
    const lbl = parent.querySelector(':scope > label, :scope > .label, :scope > [data-label]');
    if (lbl && !lbl.contains(el)) {
      const t = readLabelElementText(lbl);
      if (t && t.length > 1 && t.length <= 90) return t;
    }
  }

  return '';
}

function findNearestLegend(el: Element): string {
  const fs = el.closest('fieldset');
  const legend = fs?.querySelector(':scope > legend');
  return legend ? readLabelElementText(legend) : '';
}

export function findNearestHeading(el: Element): string {
  let cur: Element | null = el.parentElement;
  let depth = 0;
  while (cur && depth < 6) {
    const tag = cur.tagName;
    if (tag === 'BODY' || tag === 'HTML') break;

    const heading = cur.querySelector(':scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > h5, :scope > h6, :scope > [role="heading"], :scope > header > h1, :scope > header > h2, :scope > header > h3');
    if (heading && !heading.contains(el)) {
      const txt = readLabelElementText(heading);
      if (txt) return txt;
    }

    // Check previous sibling heading
    let sib = cur.previousElementSibling;
    let steps = 0;
    while (sib && steps < 2) {
      if (/^H[1-6]$/.test(sib.tagName) || sib.getAttribute('role') === 'heading') {
        const txt = readLabelElementText(sib);
        if (txt) return txt;
      }
      sib = sib.previousElementSibling;
      steps += 1;
    }

    cur = cur.parentElement;
    depth += 1;
  }
  return '';
}

export function extractLabels(el: Element): ExtractedLabels {
  const ariaLabelledBy = resolveIdListText(el, 'aria-labelledby');
  const forOrWrapLabel = findForLabel(el);
  const ariaLabel = cleanText(el.getAttribute('aria-label'));
  const adjacent = findVisualAdjacentLabel(el);
  const legend = findNearestLegend(el);
  const sectionHeading = findNearestHeading(el);

  const label = forOrWrapLabel || ariaLabelledBy || ariaLabel || adjacent || '';

  return {
    label,
    ariaLabel,
    legend,
    sectionHeading,
    autocomplete: cleanText(el.getAttribute('autocomplete'), 120),
    name: cleanText(el.getAttribute('name'), 120),
    domId: cleanText(el.id, 120),
    placeholder: cleanText(el.getAttribute('placeholder')),
  };
}

export function extractSelectOptions(select: HTMLSelectElement): FieldOption[] {
  const out: FieldOption[] = [];
  for (const opt of Array.from(select.options)) {
    if (out.length >= LIMITS.MAX_OPTIONS_PER_FIELD) break;
    if (opt.disabled) continue;
    const label = cleanText(opt.textContent || opt.label, LIMITS.MAX_OPTION_TEXT_LENGTH);
    const value = cleanText(opt.value, LIMITS.MAX_OPTION_TEXT_LENGTH);
    if (!label && !value) continue;
    out.push({ value, label });
  }
  return out;
}

export function extractChoiceGroupLabel(inputs: HTMLInputElement[]): {
  label: string;
  ariaLabel: string;
  legend: string;
  sectionHeading: string;
} {
  const first = inputs[0];
  if (!first) return { label: '', ariaLabel: '', legend: '', sectionHeading: '' };
  const legend = findNearestLegend(first);
  const sectionHeading = findNearestHeading(first);
  const groupContainer = first.closest('[role="radiogroup"], [role="group"], fieldset');
  const ariaLabel = groupContainer ? cleanText(groupContainer.getAttribute('aria-label')) : '';
  const ariaLabelledBy = groupContainer ? resolveIdListText(groupContainer, 'aria-labelledby') : '';
  let label = legend || ariaLabelledBy || ariaLabel || '';
  if (!label && groupContainer) {
    const firstHeading = groupContainer.querySelector(':scope > p, :scope > div, :scope > label');
    if (firstHeading && !firstHeading.querySelector('input')) {
      label = readLabelElementText(firstHeading);
    }
  }
  // Fallback: normalize group name attribute only if no visual label found
  if (!label && first.name) {
    label = normalizeLabel(first.name.replace(/[_-]+/g, ' '));
  }
  return { label, ariaLabel, legend, sectionHeading };
}

export function extractSingleChoiceLabel(input: HTMLInputElement): string {
  return findForLabel(input) || cleanText(input.getAttribute('aria-label')) || cleanText(input.value);
}

export function extractComboboxOptions(el: Element): FieldOption[] {
  const listboxId = el.getAttribute('aria-controls') || el.getAttribute('aria-owns');
  if (!listboxId) return [];
  const root = el.getRootNode();
  const lookup =
    root instanceof ShadowRoot || root instanceof Document
      ? (id: string) => root.getElementById(id)
      : (id: string) => document.getElementById(id);
  const listbox = lookup(listboxId.trim().split(/\s+/)[0] ?? '');
  if (!listbox) return [];
  const out: FieldOption[] = [];
  listbox.querySelectorAll('[role="option"]').forEach((opt) => {
    if (out.length >= LIMITS.MAX_OPTIONS_PER_FIELD) return;
    const label = cleanText(opt.textContent, LIMITS.MAX_OPTION_TEXT_LENGTH);
    const value = cleanText(opt.getAttribute('data-value') || label, LIMITS.MAX_OPTION_TEXT_LENGTH);
    if (label) out.push({ value, label });
  });
  return out;
}
