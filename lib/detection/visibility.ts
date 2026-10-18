import { normalizeIdentifier } from '../shared/normalize';

export type VisibilityState = 'visible' | 'deferred' | 'hidden' | 'disabled' | 'readonly' | 'decoy' | 'obscured';

const HONEYPOT_NAME_RE = /\b(?:honeypot|hp|bot\s*trap|trap|spam\s*check|leave\s*blank|do\s*not\s*fill|website\s*trap|confirm\s*email\s*hp|url\s*trap)\b/i;

function hasRealLayoutEngine(): boolean {
  try {
    const bodyRect = document.body?.getBoundingClientRect();
    return Boolean(bodyRect && (bodyRect.width > 0 || bodyRect.height > 0));
  } catch {
    return false;
  }
}

export function isHoneypotDecoy(el: Element): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const attrs = `${el.getAttribute('name') ?? ''} ${el.id ?? ''} ${el.getAttribute('class') ?? ''} ${el.getAttribute('data-testid') ?? ''}`;
  if (HONEYPOT_NAME_RE.test(normalizeIdentifier(attrs))) {
    return true;
  }
  const style = window.getComputedStyle(el);
  // Common CSS offscreen decoy patterns
  const left = parseFloat(style.left);
  const top = parseFloat(style.top);
  if ((style.position === 'absolute' || style.position === 'fixed') && ((left <= -500 && !Number.isNaN(left)) || (top <= -500 && !Number.isNaN(top)))) {
    return true;
  }
  const clip = style.clip || '';
  if (clip === 'rect(0px, 0px, 0px, 0px)' || clip === 'rect(0px 0px 0px 0px)') {
    return true;
  }
  const textIndent = parseFloat(style.textIndent);
  if (!Number.isNaN(textIndent) && textIndent <= -500) {
    return true;
  }
  const ariaHidden = el.getAttribute('aria-hidden') === 'true';
  const tabNeg = el.getAttribute('tabindex') === '-1';
  if (ariaHidden && tabNeg) {
    return true;
  }
  return false;
}

export function checkElementVisibility(el: Element): VisibilityState {
  if (!(el instanceof HTMLElement)) return 'hidden';

  if (el instanceof HTMLInputElement && el.type === 'hidden') {
    return 'hidden';
  }
  if (el.hasAttribute('hidden') || el.closest('[hidden]')) {
    return 'hidden';
  }
  if (el.closest('[inert]')) {
    return 'hidden';
  }
  if (el.closest('[aria-hidden="true"]')) {
    return 'hidden';
  }
  if (
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLSelectElement
  ) {
    if (el.disabled || el.closest('fieldset[disabled]')) return 'disabled';
    if (
      (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) &&
      el.readOnly
    ) {
      return 'readonly';
    }
  } else if (el.getAttribute('aria-disabled') === 'true') {
    return 'disabled';
  } else if (el.getAttribute('aria-readonly') === 'true') {
    return 'readonly';
  }

  // Walk ancestors for display:none / visibility:hidden / opacity:0
  let cur: Element | null = el;
  while (cur && cur instanceof HTMLElement) {
    const cs = window.getComputedStyle(cur);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') {
      return 'hidden';
    }
    cur = cur.parentElement;
  }

  if (isHoneypotDecoy(el)) {
    return 'decoy';
  }

  // Layout-dependent checks run only when a real browser layout engine exists
  if (hasRealLayoutEngine()) {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 1 || rect.height <= 1) {
      // Allow styled custom-appearance radios/checkboxes whose label is visible
      if (
        el instanceof HTMLInputElement &&
        (el.type === 'radio' || el.type === 'checkbox') &&
        el.labels &&
        el.labels.length > 0
      ) {
        const lblRect = el.labels[0]?.getBoundingClientRect();
        if (!lblRect || lblRect.width <= 1 || lblRect.height <= 1) {
          return 'hidden';
        }
      } else {
        return 'hidden';
      }
    }

    // Offscreen far left/right decoy
    if (rect.right < -200 || rect.left > window.innerWidth + 1500) {
      return 'decoy';
    }

    // Below-fold or above-fold legitimate control: defer until visible/scrolled into view
    const vh = window.innerHeight || document.documentElement.clientHeight;
    if (rect.bottom < -50 || rect.top > vh + 120) {
      return 'deferred';
    }

    // Check if obscured by an overlay/modal backdrop (skip check for custom label-backed radio/checkbox)
    if (
      !(el instanceof HTMLInputElement && (el.type === 'radio' || el.type === 'checkbox')) &&
      typeof document.elementFromPoint === 'function'
    ) {
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      if (cx >= 0 && cy >= 0 && cx <= window.innerWidth && cy <= vh) {
        const root = el.getRootNode();
        const hit =
          root instanceof ShadowRoot && typeof root.elementFromPoint === 'function'
            ? root.elementFromPoint(cx, cy)
            : document.elementFromPoint(cx, cy);
        if (hit && hit !== el && !el.contains(hit) && !hit.contains(el)) {
          // Ignore labels pointing to the same control
          const isOwnLabel = hit instanceof HTMLLabelElement && hit.control === el;
          if (!isOwnLabel) {
            return 'obscured';
          }
        }
      }
    }
  }

  return 'visible';
}
