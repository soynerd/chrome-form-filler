import { LIMITS } from '../shared/constants';
import { makeId, normalizeLabel } from '../shared/normalize';
import type { CandidateEdit } from '../shared/schemas';
import type { HumanEditTracker } from './tracker';

const FINAL_SUBMIT_BUTTON_RE = /\b(?:submit|apply(?:\s+now)?|send\s+application|complete\s+application|submit\s+application|finish\s+and\s+submit|save\s+application)\b/i;
const NON_FINAL_BUTTON_RE = /\b(?:next|continue|back|previous|cancel|close|skip|reset|clear|add\s+another|remove|delete|upload)\b/i;
const CONFIRMATION_TEXT_RE = /\b(?:application\s+(?:submitted|received|sent|complete)|thank\s+you\s+for\s+(?:applying|your\s+application|submitting)|successfully\s+(?:submitted|applied|saved)|we(?:'ve|\s+have)\s+received\s+your\s+application|submission\s+confirmed)\b/i;

export interface SubmissionCallbacks {
  isActive: () => boolean;
  onConfirmedSubmission: (
    trigger: 'native-submit' | 'confirmed-spa-submit',
    submissionId: string,
    candidates: CandidateEdit[],
  ) => void;
  onUncertainSpaSubmit: (candidates: CandidateEdit[]) => void;
}

/**
 * Passive submission evidence observer.
 * NEVER blocks, delays, cancels, or modifies submissions.
 * NEVER intercepts fetch/XMLHttpRequest request bodies.
 */
export class SubmissionObserver {
  private tracker: HumanEditTracker;
  private callbacks: SubmissionCallbacks;
  private attached = false;
  private lastUserSubmitIntentAt = 0;
  private lastUserSubmitTargetForm: Element | null = null;
  private invalidForms = new WeakSet<HTMLFormElement>();
  private spaPendingTimer: ReturnType<typeof setTimeout> | null = null;
  private spaConfirmationObserver: MutationObserver | null = null;

  private readonly handleClick = (event: Event) => {
    if (!this.callbacks.isActive() || !event.isTrusted) return;
    const target = (event.target as Element | null)?.closest('button, input[type="submit"], input[type="button"], [role="button"]');
    if (!target) return;

    const btnText = normalizeLabel(
      target instanceof HTMLInputElement
        ? target.value
        : (target.textContent ?? target.getAttribute('aria-label') ?? ''),
    );
    if (!btnText || NON_FINAL_BUTTON_RE.test(btnText)) return;

    const isSubmitInput =
      (target instanceof HTMLInputElement && target.type === 'submit') ||
      (target instanceof HTMLButtonElement &&
        (target.type === 'submit' || !target.getAttribute('type')));

    if (isSubmitInput || FINAL_SUBMIT_BUTTON_RE.test(btnText)) {
      this.lastUserSubmitIntentAt = Date.now();
      this.lastUserSubmitTargetForm =
        (target as HTMLButtonElement).form ??
        target.closest('form, [role="dialog"], dialog, [role="form"], section');

      // Watch for intercepted SPA / form-less confirmation state ONLY if user clicked final action
      if (FINAL_SUBMIT_BUTTON_RE.test(btnText) && this.tracker.getEditCount() > 0) {
        const snapshot = this.tracker.snapshotMatchingEdits(this.lastUserSubmitTargetForm);
        if (snapshot.length > 0) {
          this.armSpaConfirmationWatcher(this.lastUserSubmitTargetForm, snapshot);
        }
      }
    }
  };

  private readonly handleKeyDown = (event: KeyboardEvent) => {
    if (!this.callbacks.isActive() || !event.isTrusted) return;
    if (event.key !== 'Enter') return;
    const el = event.target;
    if (el instanceof HTMLInputElement && el.type !== 'textarea' && el.form) {
      this.lastUserSubmitIntentAt = Date.now();
      this.lastUserSubmitTargetForm = el.form;
    }
  };

  private readonly handleInvalid = (event: Event) => {
    const el = event.target as HTMLInputElement | null;
    if (el?.form) {
      this.invalidForms.add(el.form);
      // Clear flag after current validation cycle
      setTimeout(() => this.invalidForms.delete(el.form!), 500);
    }
  };

  private readonly handleNativeSubmit = (event: SubmitEvent) => {
    if (!this.callbacks.isActive()) return;
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;

    // Require user initiation (submitter from event OR recent trusted click/Enter)
    const recentIntent =
      Date.now() - this.lastUserSubmitIntentAt <= LIMITS.SUBMIT_INTENT_WINDOW_MS;
    const userInitiated = event.isTrusted || Boolean(event.submitter) || recentIntent;
    if (!userInitiated) return;

    // Require successful native validation (unless form explicitly opts out with novalidate)
    if (!form.noValidate && (this.invalidForms.has(form) || !form.checkValidity())) {
      return;
    }

    const candidates = this.tracker.snapshotMatchingEdits(form);
    if (candidates.length === 0) return;

    // Wait until event handlers finish synchronously via queueMicrotask to observe defaultPrevented!
    queueMicrotask(() => {
      if (!this.callbacks.isActive()) return;
      if (this.invalidForms.has(form)) return;
      if (event.defaultPrevented) {
        // Intercepted submission — do NOT assume success; wait for confirmation state or offer manual save
        this.armSpaConfirmationWatcher(form, candidates);
        this.callbacks.onUncertainSpaSubmit(candidates);
        return;
      }

      // Uncanceled native submit — send snapshot promptly before unload!
      const submissionId = makeId('sub');
      this.clearSpaWatcher();
      this.callbacks.onConfirmedSubmission('native-submit', submissionId, candidates);
      this.tracker.clearAfterSubmit(candidates.map((c) => c.fieldId));
    });
  };

  constructor(tracker: HumanEditTracker, callbacks: SubmissionCallbacks) {
    this.tracker = tracker;
    this.callbacks = callbacks;
  }

  private armSpaConfirmationWatcher(formContainer: Element | null, snapshot: CandidateEdit[]): void {
    this.clearSpaWatcher();

    const checkConfirmation = (): boolean => {
      if (!this.callbacks.isActive()) return false;
      const formHiddenOrGone =
        formContainer !== null &&
        (!formContainer.isConnected ||
          (formContainer instanceof HTMLElement && formContainer.hidden));

      // Look for clear confirmation text in live regions, status banners, or headings
      const statusNodes = document.querySelectorAll(
        '[role="status"], [role="alert"], [aria-live], .confirmation, .success, [data-confirmation], h1, h2, h3',
      );
      let sawConfirmation = false;
      for (const node of Array.from(statusNodes)) {
        const txt = (node.textContent ?? '').slice(0, 400);
        if (CONFIRMATION_TEXT_RE.test(txt)) {
          sawConfirmation = true;
          break;
        }
      }

      // Strict rule: confirmation replacing/confirming that form!
      if (sawConfirmation && (formHiddenOrGone || formContainer === null || !formContainer.querySelector('input[type="text"], input[type="email"]'))) {
        const submissionId = makeId('spa');
        this.clearSpaWatcher();
        this.callbacks.onConfirmedSubmission('confirmed-spa-submit', submissionId, snapshot);
        this.tracker.clearAfterSubmit(snapshot.map((c) => c.fieldId));
        return true;
      }
      return false;
    };

    if (checkConfirmation()) return;

    this.spaConfirmationObserver = new MutationObserver(() => {
      checkConfirmation();
    });
    if (document.body) {
      this.spaConfirmationObserver.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }

    // Timeout cleanly after 6 seconds — uncertain outcome stays available for manual save
    this.spaPendingTimer = setTimeout(() => {
      this.clearSpaWatcher();
    }, 6_000);
  }

  private clearSpaWatcher(): void {
    if (this.spaPendingTimer) {
      clearTimeout(this.spaPendingTimer);
      this.spaPendingTimer = null;
    }
    if (this.spaConfirmationObserver) {
      this.spaConfirmationObserver.disconnect();
      this.spaConfirmationObserver = null;
    }
  }

  attach(): void {
    if (this.attached) return;
    this.attached = true;
    document.addEventListener('click', this.handleClick, { capture: true, passive: true });
    document.addEventListener('keydown', this.handleKeyDown, { capture: true, passive: true });
    document.addEventListener('invalid', this.handleInvalid, { capture: true, passive: true });
    document.addEventListener('submit', this.handleNativeSubmit, { passive: true });
  }

  detach(): void {
    if (!this.attached) return;
    this.attached = false;
    this.clearSpaWatcher();
    document.removeEventListener('click', this.handleClick, true);
    document.removeEventListener('keydown', this.handleKeyDown, true);
    document.removeEventListener('invalid', this.handleInvalid, true);
    document.removeEventListener('submit', this.handleNativeSubmit);
  }
}
