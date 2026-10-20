import { checkElementVisibility } from '../detection/visibility';

export interface GuardCheckContext {
  isPaused: () => boolean;
  isDocumentCurrent: () => boolean;
  isUserEdited: (fieldId: string) => boolean;
  isUserCleared: (fieldId: string) => boolean;
  isAlreadyRejected: (fieldId: string) => boolean;
}

export function verifyBeforeWrite(
  el: Element,
  fieldId: string,
  groupElements: HTMLInputElement[] | undefined,
  ctx: GuardCheckContext,
): { allowed: boolean; reason?: string } {
  if (ctx.isPaused()) return { allowed: false, reason: 'Extension paused before write.' };
  if (!ctx.isDocumentCurrent()) return { allowed: false, reason: 'Document navigated or changed.' };
  if (ctx.isUserEdited(fieldId)) return { allowed: false, reason: 'Preserved manual user edit.' };
  if (ctx.isUserCleared(fieldId)) return { allowed: false, reason: 'Preserved intentionally cleared field.' };
  if (ctx.isAlreadyRejected(fieldId)) return { allowed: false, reason: 'Control previously rejected write.' };

  if (!el.isConnected) return { allowed: false, reason: 'Control detached from DOM.' };

  // Avoid disrupting the user while they are actively typing in this control
  const active = document.activeElement;
  if (active === el) {
    return { allowed: false, reason: 'User is currently focused on this field.' };
  }

  const vis = checkElementVisibility(el);
  if (vis !== 'visible') {
    return { allowed: false, reason: `Control is ${vis} at write time.` };
  }

  // Re-verify emptiness immediately before writing
  if (groupElements && groupElements.length > 0) {
    if (groupElements.some((inp) => inp.checked)) {
      return { allowed: false, reason: 'Choice group already has a selection.' };
    }
  } else if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    if (el.value.trim() !== '') {
      return { allowed: false, reason: 'Field already has a value.' };
    }
  } else if (el instanceof HTMLSelectElement) {
    const selectedOpt = el.options[el.selectedIndex];
    const txt = (selectedOpt?.textContent ?? '').trim().toLowerCase();
    const isPlaceholder =
      el.value.trim() === '' ||
      (el.selectedIndex === 0 && /^(select|choose|please select|--)/.test(txt));
    if (!isPlaceholder) {
      return { allowed: false, reason: 'Select already has a non-placeholder value.' };
    }
  }

  return { allowed: true };
}
