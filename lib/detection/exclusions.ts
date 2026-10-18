import { normalizeIdentifier, normalizeLabel } from '../shared/normalize';

const EXCLUDED_INPUT_TYPES = new Set([
  'hidden',
  'button',
  'submit',
  'reset',
  'image',
  'search',
  'color',
  'range',
  'file',
  'password',
]);

const SEARCH_CHAT_RE = /\b(?:search|find\s+(?:jobs?|people|items)|filter\s+by|chat\s*(?:box|message|input)?|send\s+a\s+message|write\s+a\s+comment|add\s+a\s+comment|leave\s+a\s+comment|reply\s+here|ask\s+(?:ai|assistant|anything)|command\s+palette|type\s+a\s+message)\b/i;

const CONSENT_CHECKBOX_RE = /\b(?:terms|conditions|privacy\s*policy|agree|accept|acknowledge|certify|attest|consent|opt[\s-]*in|newsletter|marketing|subscribe|sms\s*updates|authorized|legally|background\s*check|criminal|i\s+am\s+not\s+a\s+robot)\b/i;

export interface ExclusionResult {
  excluded: boolean;
  reason?: string;
}

export function isExcludedControl(el: Element, extractedLabel = ''): ExclusionResult {
  if (!(el instanceof HTMLElement)) {
    return { excluded: true, reason: 'Unsupported non-HTML element.' };
  }

  // Contenteditable rich text editors are explicitly excluded
  if (el.isContentEditable || el.getAttribute('contenteditable') === 'true' || el.getAttribute('contenteditable') === '') {
    return { excluded: true, reason: 'Rich-text / contenteditable editor skipped.' };
  }

  if (el instanceof HTMLInputElement) {
    const type = (el.type || 'text').toLowerCase();
    if (type === 'file') return { excluded: true, reason: 'File uploads are always left to the user.' };
    if (type === 'password') return { excluded: true, reason: 'Password fields are never filled or learned.' };
    if (type === 'search') return { excluded: true, reason: 'Search input excluded.' };
    if (EXCLUDED_INPUT_TYPES.has(type)) {
      return { excluded: true, reason: `Input type "${type}" excluded.` };
    }
  }

  // Honor explicit autocomplete="off"
  const ac = (el.getAttribute('autocomplete') ?? '').trim().toLowerCase();
  if (ac === 'off') {
    return { excluded: true, reason: 'Field sets autocomplete="off".' };
  }

  // Search role/landmark
  if (el.getAttribute('role') === 'searchbox' || el.closest('[role="search"]')) {
    return { excluded: true, reason: 'Search control excluded.' };
  }

  // Login / auth forms containing password inputs without application form cues
  const form = (el as HTMLInputElement).form ?? el.closest('form');
  if (form) {
    const formRole = form.getAttribute('role') ?? '';
    if (formRole === 'search') {
      return { excluded: true, reason: 'Search form excluded.' };
    }
    const hasPassword = form.querySelector('input[type="password"]') !== null;
    if (hasPassword) {
      return { excluded: true, reason: 'Authentication/password form excluded.' };
    }
    const formLabel = normalizeLabel(
      `${form.getAttribute('aria-label') ?? ''} ${form.getAttribute('name') ?? ''} ${form.id ?? ''}`,
    );
    if (/\b(?:search|login|log in|sign in|signin|sign up|forgot password|reset password|chat)\b/.test(formLabel)) {
      return { excluded: true, reason: 'Search, auth, or chat form excluded.' };
    }
  }

  // Chat / comment / search / unrelated editors
  const combinedHint = [
    normalizeLabel(extractedLabel),
    normalizeLabel(el.getAttribute('placeholder') ?? ''),
    normalizeLabel(el.getAttribute('aria-label') ?? ''),
    normalizeIdentifier(el.getAttribute('name') ?? ''),
    normalizeIdentifier(el.id ?? ''),
  ]
    .filter(Boolean)
    .join(' ');

  if (SEARCH_CHAT_RE.test(combinedHint)) {
    return { excluded: true, reason: 'Search, chat, or comment control excluded.' };
  }

  return { excluded: false };
}

export function isConsentOrLegalCheckbox(labelText: string): boolean {
  const norm = normalizeLabel(labelText);
  return CONSENT_CHECKBOX_RE.test(norm);
}
