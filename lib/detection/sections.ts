import type { FormSection } from '../shared/canonicalKeys';
import { normalizeIdentifier, normalizeLabel } from '../shared/normalize';

const SECTION_PATTERNS: ReadonlyArray<{ section: FormSection; pattern: RegExp }> = [
  { section: 'shipping', pattern: /\b(?:shipping|delivery\s+address|ship\s+to)\b/i },
  { section: 'billing', pattern: /\b(?:billing|invoice\s+address|bill\s+to)\b/i },
  { section: 'reference', pattern: /\b(?:reference|referee|references)\b/i },
  { section: 'education', pattern: /\b(?:education|academic|school|university|college|degree|qualifications?)\b/i },
  { section: 'employment', pattern: /\b(?:employment|work\s+experience|work\s+history|career\s+history|experience|previous\s+jobs?|job\s+history|positions?\s+held)\b/i },
  { section: 'professional', pattern: /\b(?:links?|social\s+profiles?|online\s+profiles?|portfolio|websites?|skills?|professional\s+info|online\s+presence)\b/i },
  { section: 'address', pattern: /\b(?:address|location|residence|home\s+address|mailing\s+address)\b/i },
  { section: 'personal', pattern: /\b(?:personal|contact|applicant|candidate|basic\s+info|your\s+details|about\s+you)\b/i },
];

export interface SectionContextInfo {
  section: FormSection;
  groupIndex?: number;
  groupOrderHint: 'newest-first' | 'oldest-first' | 'unspecified';
  groupClueText?: string;
}

export function classifySectionFromText(raw: string): FormSection {
  const norm = normalizeLabel(raw);
  if (!norm) return 'general';
  for (const rule of SECTION_PATTERNS) {
    if (rule.pattern.test(norm)) return rule.section;
  }
  return 'general';
}

function detectOrderHint(text: string): 'newest-first' | 'oldest-first' | 'unspecified' {
  const norm = normalizeLabel(text);
  if (/\b(?:most\s+recent\s+first|newest\s+first|reverse\s+chronological|start\s+with\s+(?:your\s+)?(?:most\s+recent|current|latest))\b/.test(norm)) {
    return 'newest-first';
  }
  if (/\b(?:oldest\s+first|chronological\s+order|earliest\s+first)\b/.test(norm)) {
    return 'oldest-first';
  }
  return 'unspecified';
}

function findRepeatedGroupContainer(el: Element): Element | null {
  return el.closest(
    'fieldset, [data-employment-index], [data-education-index], [data-group-index], [data-repeatable-item], .employment-entry, .education-entry, .experience-item, .work-entry, .education-item, section',
  );
}

/**
 * Extracts non-sensitive identifying clue text (e.g., prefilled employer/school name)
 * from inside the same repeated group card to pair titles and dates accurately.
 */
function extractGroupClueText(container: Element | null, currentEl: Element): string | undefined {
  if (!container) return undefined;
  const clues: string[] = [];

  // Heading inside the card (e.g. "Acme Corp" or "Northstar Labs")
  const heading = container.querySelector('legend, h2, h3, h4, [data-group-title]');
  if (heading && heading.textContent) {
    clues.push(heading.textContent.trim().slice(0, 80));
  }

  // Prefilled employer/company/school text inside the same group card (excluding currentEl)
  const inputs = container.querySelectorAll('input[type="text"], input:not([type])');
  for (const inp of Array.from(inputs)) {
    if (inp === currentEl || !(inp instanceof HTMLInputElement)) continue;
    const hint = normalizeIdentifier(`${inp.name} ${inp.id} ${inp.placeholder}`);
    if (/\b(?:employer|company|organization|school|university|college)\b/.test(hint) && inp.value.trim()) {
      clues.push(inp.value.trim().slice(0, 80));
    }
  }

  const combined = clues.filter(Boolean).join(' | ').slice(0, 160);
  return combined || undefined;
}

export function inferSectionContext(
  el: Element,
  legend: string,
  sectionHeading: string,
  autocomplete: string,
  label: string,
): SectionContextInfo {
  // 1. Explicit autocomplete section prefix wins for shipping/billing
  const acLower = autocomplete.toLowerCase();
  if (acLower.includes('shipping')) {
    return { section: 'shipping', groupOrderHint: 'unspecified' };
  }
  if (acLower.includes('billing')) {
    return { section: 'billing', groupOrderHint: 'unspecified' };
  }

  // 2. Explicit field label qualifier (e.g., "Reference Email", "Shipping City", "Previous Employer")
  const lblNorm = normalizeLabel(label);
  if (/\b(?:shipping|delivery)\b/.test(lblNorm)) {
    return { section: 'shipping', groupOrderHint: 'unspecified' };
  }
  if (/\bbilling\b/.test(lblNorm)) {
    return { section: 'billing', groupOrderHint: 'unspecified' };
  }
  if (/\b(?:reference|referee)\b/.test(lblNorm)) {
    return { section: 'reference', groupOrderHint: 'unspecified' };
  }

  // 3. Container legend / section heading / data attributes
  const groupContainer = findRepeatedGroupContainer(el);
  const attrHint = groupContainer
    ? `${groupContainer.getAttribute('data-section') ?? ''} ${groupContainer.getAttribute('data-testid') ?? ''} ${groupContainer.className ?? ''}`
    : '';
  const combinedHeading = `${legend} ${sectionHeading} ${normalizeIdentifier(typeof attrHint === 'string' ? attrHint : '')}`;
  let section = classifySectionFromText(combinedHeading);

  // Check if a parent section carries employment/education context
  if (section === 'general' && groupContainer?.parentElement) {
    const parentText = groupContainer.parentElement.querySelector(':scope > h1, :scope > h2, :scope > h3, :scope > legend')?.textContent ?? '';
    section = classifySectionFromText(parentText);
  }

  // Determine order hint from enclosing section / parent text
  const orderSource = [
    legend,
    sectionHeading,
    groupContainer?.parentElement?.textContent?.slice(0, 260) ?? '',
    groupContainer?.textContent?.slice(0, 200) ?? '',
  ].join(' ');
  const groupOrderHint = detectOrderHint(orderSource);

  // Determine groupIndex for repeated employment/education groups
  let groupIndex: number | undefined;
  if (groupContainer && (section === 'employment' || section === 'education')) {
    const explicitAttr =
      groupContainer.getAttribute('data-employment-index') ??
      groupContainer.getAttribute('data-education-index') ??
      groupContainer.getAttribute('data-group-index');
    if (explicitAttr !== null && /^\d+$/.test(explicitAttr)) {
      groupIndex = Number(explicitAttr);
    } else if (groupContainer.parentElement) {
      const sameSiblings = Array.from(groupContainer.parentElement.children).filter(
        (child) => child.tagName === groupContainer.tagName,
      );
      if (sameSiblings.length >= 1) {
        const idx = sameSiblings.indexOf(groupContainer);
        if (idx >= 0) groupIndex = idx;
      }
    }

    // Check explicit ordinal inside heading: "Employment 2", "Job #1", "Work Experience 2"
    const ordMatch = /\b(?:job|role|employer|employment|position|experience|education|school|degree)\s*#?\s*(\d{1,2})\b/i.exec(
      `${legend} ${sectionHeading}`,
    );
    if (ordMatch && ordMatch[1]) {
      const parsed = Number(ordMatch[1]);
      if (parsed >= 1) groupIndex = parsed - 1;
    }
  }

  const groupClueText =
    section === 'employment' || section === 'education'
      ? extractGroupClueText(groupContainer, el)
      : undefined;

  return {
    section,
    groupIndex,
    groupOrderHint,
    groupClueText,
  };
}

/**
 * Only process controls belonging to a clearly identified <form> OR a meaningful
 * field group (dialog, form-role region, or container with >= 2 controls / clear application container).
 */
export function belongsToMeaningfulFormGroup(el: Element): { ok: boolean; formKey: string; formEl: Element | null } {
  const form = (el as HTMLInputElement).form ?? el.closest('form');
  if (form) {
    return { ok: true, formKey: ensureFormId(form), formEl: form };
  }

  const dialog = el.closest('[role="dialog"], dialog, [role="form"], [aria-modal="true"], .jobs-easy-apply-content, [data-test="apply-modal"], [data-test="JobApplicationForm"]');
  if (dialog) {
    return { ok: true, formKey: ensureFormId(dialog), formEl: dialog };
  }

  const fieldset = el.closest('fieldset, section, main, [data-form-group]');
  if (fieldset) {
    const controlCount = fieldset.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]), select, textarea, [role="combobox"]').length;
    if (controlCount >= 2) {
      return { ok: true, formKey: ensureFormId(fieldset), formEl: fieldset };
    }
  }

  // Allow root-level form-less container only if there are >= 2 editable controls on page
  const root = el.getRootNode();
  const scope: ParentNode = root instanceof ShadowRoot ? root : document;
  const totalControls = scope.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="search"]), select, textarea').length;
  if (totalControls >= 2) {
    return { ok: true, formKey: 'page-group', formEl: null };
  }

  return { ok: false, formKey: '', formEl: null };
}

const formIds = new WeakMap<Element, string>();
let formCounter = 0;

export function ensureFormId(container: Element): string {
  const existing = formIds.get(container);
  if (existing) return existing;
  const domId = container.id ? `f_${container.id.slice(0, 32)}` : `f_${++formCounter}`;
  formIds.set(container, domId);
  return domId;
}
