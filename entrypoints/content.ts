import { FormObserver } from '../lib/detection/observer';
import { resetScannerRegistry, scanDocument, type ScannedControl } from '../lib/detection/scanner';
import { FormFiller } from '../lib/filling/filler';
import { isExtensionWriting } from '../lib/filling/nativeSetter';
import { SubmissionObserver } from '../lib/learning/submission';
import { HumanEditTracker } from '../lib/learning/tracker';
import { makeId } from '../lib/shared/normalize';
import { isOpaqueOrigin, parseOriginInfo } from '../lib/shared/origin';
import {
  TabCommandSchema,
  type CandidateEdit,
  type MatchDecision,
  type ReviewItem,
  type SitePolicyStatus,
} from '../lib/shared/schemas';

declare global {
  interface Window {
    __formFillerContentInitialized__?: boolean;
  }
}

export default defineContentScript({
  // Dynamic runtime registration ONLY — WXT excludes this from static manifest content_scripts.
  matches: ['https://*/*', 'http://*/*'],
  registration: 'runtime',
  runAt: 'document_idle',
  allFrames: true,
  main() {
    // Prevent duplicate initialization if injected twice into the same frame
    if (window.__formFillerContentInitialized__) return;
    window.__formFillerContentInitialized__ = true;

    const originInfo = parseOriginInfo(window.location.href);
    if (!originInfo.valid || originInfo.isBlockedBrowserPage || isOpaqueOrigin(originInfo.origin)) {
      return;
    }

    const frameOrigin = originInfo.origin;
    const isTopFrame = window === window.top;
    let topOrigin = frameOrigin;
    if (!isTopFrame) {
      try {
        const ancestor = window.location.ancestorOrigins?.[0];
        if (ancestor && !isOpaqueOrigin(ancestor)) {
          topOrigin = ancestor;
        } else if (document.referrer) {
          const refInfo = parseOriginInfo(document.referrer);
          if (refInfo.valid) topOrigin = refInfo.origin;
        } else {
          topOrigin = '';
        }
      } catch {
        topOrigin = '';
      }
    }

    let docToken = makeId('doc');
    let flowId = makeId('flow');
    let currentHref = window.location.href;
    let activePolicy: SitePolicyStatus | null = null;
    let destroyed = false;
    let scanInFlight = false;
    let queuedRescan = false;

    let lastDecisions = new Map<string, MatchDecision>();
    let lastReviewItems: ReviewItem[] = [];
    let elementLookup = new WeakMap<Element, ScannedControl>();
    let lastSavedCount = 0;
    let lastSavedBatchId: string | undefined;
    let pendingUncertainEdits: CandidateEdit[] = [];

    const filler = new FormFiller();

    const tracker = new HumanEditTracker({
      isActive: () => !destroyed && Boolean(activePolicy?.canLearn),
      lookupField: (el) => {
        const c = elementLookup.get(el);
        return c ? { fieldId: c.fieldId, descriptor: c.descriptor } : undefined;
      },
      getStepKey: () => `${window.location.pathname}${window.location.hash}`,
      onEditCountChanged: (count) => {
        reportStatsSafe(count);
      },
    });

    const submissionObserver = new SubmissionObserver(tracker, {
      isActive: () => !destroyed && Boolean(activePolicy?.canLearn),
      onConfirmedSubmission: (trigger, submissionId, candidates) => {
        if (candidates.length === 0) return;
        browser.runtime
          .sendMessage({
            type: 'content:submit-candidates',
            docToken,
            submissionId,
            frameOrigin,
            topOrigin: topOrigin || undefined,
            isTopFrame,
            trigger,
            candidates,
          })
          .then((res: { ok?: boolean; savedCount?: number; batchId?: string } | undefined) => {
            if (res?.ok && (res.savedCount ?? 0) > 0) {
              lastSavedCount = res.savedCount ?? 0;
              lastSavedBatchId = res.batchId;
              pendingUncertainEdits = [];
              reportStatsSafe(tracker.getEditCount());
            }
          })
          .catch(() => {});
      },
      onUncertainSpaSubmit: (candidates) => {
        pendingUncertainEdits = candidates;
        reportStatsSafe(Math.max(tracker.getEditCount(), candidates.length));
      },
    });

    const observer = new FormObserver({
      onRescanNeeded: (reason) => {
        if (destroyed || !activePolicy?.canFill) return;
        if (reason === 'navigation' && window.location.href !== currentHref) {
          // Stage multi-step edits only if staying on same origin
          const prevOrigin = parseOriginInfo(currentHref).origin;
          const nextOrigin = parseOriginInfo(window.location.href).origin;
          if (prevOrigin === nextOrigin && tracker.getEditCount() > 0 && activePolicy?.canLearn) {
            const staged = tracker.snapshotMatchingEdits(null);
            if (staged.length > 0) {
              browser.runtime
                .sendMessage({
                  type: 'content:stage-flow-candidates',
                  docToken,
                  flowId,
                  stepKey: `${new URL(currentHref).pathname}${new URL(currentHref).hash}`,
                  frameOrigin,
                  candidates: staged,
                })
                .catch(() => {});
            }
          } else if (prevOrigin !== nextOrigin) {
            browser.runtime
              .sendMessage({ type: 'content:discard-flow-candidates', docToken, flowId })
              .catch(() => {});
            flowId = makeId('flow');
          }
          currentHref = window.location.href;
          docToken = makeId('doc');
          filler.clearTracking();
          resetScannerRegistry();
        }
        runScanAndFill(false).catch(() => {});
      },
      isIgnoringMutations: () => isExtensionWriting(),
    });

    function reportStatsSafe(pendingEditCount = tracker.getEditCount()): void {
      if (!isTopFrame) return;
      const filledCount = lastReviewItems.filter((r) => r.status === 'filled').length;
      const skippedCount = lastReviewItems.filter((r) => r.status !== 'filled').length;
      browser.runtime
        .sendMessage({
          type: 'content:report-stats',
          docToken,
          frameOrigin,
          filledCount,
          skippedCount,
          pendingEditCount,
          lastSavedCount,
          lastSavedBatchId,
        })
        .catch(() => {});
    }

    function buildReviewItems(
      controls: readonly ScannedControl[],
      decisions: Map<string, MatchDecision>,
      outcomeMap: Map<string, { status: string; reason: string }>,
    ): ReviewItem[] {
      return controls.map((c) => {
        const d = decisions.get(c.fieldId);
        const o = outcomeMap.get(c.fieldId);
        const label =
          c.descriptor.label ||
          c.descriptor.ariaLabel ||
          c.descriptor.placeholder ||
          c.descriptor.name ||
          c.descriptor.domId ||
          `Unlabeled ${c.descriptor.controlKind}`;

        if (c.status === 'deferred') {
          return {
            fieldId: c.fieldId,
            label,
            controlKind: c.descriptor.controlKind,
            sectionHint: c.descriptor.sectionHint,
            status: 'deferred',
            reason: c.skipReason ?? 'Deferred until visible.',
            score: d?.score ?? 0,
            targetKey: d?.targetKey,
            targetLabel: d?.targetLabel,
            lastWritten: false,
          };
        }

        if (o?.status === 'filled') {
          return {
            fieldId: c.fieldId,
            label,
            controlKind: c.descriptor.controlKind,
            sectionHint: c.descriptor.sectionHint,
            status: 'filled',
            reason: o.reason,
            score: d?.score ?? 0,
            targetKey: d?.targetKey,
            targetLabel: d?.targetLabel,
            lastWritten: filler.hasWritten(c.fieldId),
          };
        }

        if (o?.status === 'rejected') {
          return {
            fieldId: c.fieldId,
            label,
            controlKind: c.descriptor.controlKind,
            sectionHint: c.descriptor.sectionHint,
            status: 'error',
            reason: o.reason,
            score: d?.score ?? 0,
            targetKey: d?.targetKey,
            targetLabel: d?.targetLabel,
            lastWritten: false,
          };
        }

        return {
          fieldId: c.fieldId,
          label,
          controlKind: c.descriptor.controlKind,
          sectionHint: c.descriptor.sectionHint,
          status: tracker.isUserCleared(c.fieldId) || tracker.isUserEdited(c.fieldId) ? 'protected' : 'skipped',
          reason: o?.reason ?? d?.reason ?? 'No confident match.',
          score: d?.score ?? 0,
          targetKey: d?.targetKey,
          targetLabel: d?.targetLabel,
          lastWritten: false,
        };
      });
    }

    async function refreshPolicy(): Promise<SitePolicyStatus | null> {
      try {
        const res = (await browser.runtime.sendMessage({
          type: 'content:check-policy',
          docToken,
          topOrigin: topOrigin || undefined,
          frameOrigin,
          isTopFrame,
        })) as { ok?: boolean; policy?: SitePolicyStatus } | undefined;
        if (res?.ok && res.policy) {
          activePolicy = res.policy;
          return res.policy;
        }
      } catch {
        // Extension context may be reloading or paused
      }
      return null;
    }

    function stopAllListeners(): void {
      observer.stop();
      tracker.detach(document);
      submissionObserver.detach();
    }

    async function runScanAndFill(manualTrigger: boolean): Promise<{ filled: number; skipped: number }> {
      if (destroyed) return { filled: 0, skipped: 0 };
      if (scanInFlight) {
        queuedRescan = true;
        return { filled: 0, skipped: 0 };
      }
      scanInFlight = true;
      try {
        const policy = await refreshPolicy();
        if (!policy || !policy.canFill) {
          stopAllListeners();
          if (manualTrigger && policy) {
            return { filled: 0, skipped: 0 };
          }
          return { filled: 0, skipped: 0 };
        }

        const scan = scanDocument(document);
        elementLookup = new WeakMap<Element, ScannedControl>();
        for (const c of scan.controls) {
          elementLookup.set(c.element, c);
          if (c.groupElements) {
            for (const g of c.groupElements) elementLookup.set(g, c);
          }
        }

        // Attach mutation observers & trusted input tracker to any open shadow roots
        observer.start(scan.openShadowRoots);
        tracker.attach(document);
        for (const sr of scan.openShadowRoots) {
          tracker.attach(sr);
        }
        if (policy.canLearn) {
          submissionObserver.attach();
        } else {
          submissionObserver.detach();
        }

        const eligible = scan.controls.filter((c) => c.status === 'eligible');
        if (eligible.length === 0) {
          lastReviewItems = buildReviewItems(scan.controls, new Map(), new Map());
          reportStatsSafe();
          return { filled: 0, skipped: scan.controls.length + scan.skippedUnsupportedCount };
        }

        const matchRes = (await browser.runtime.sendMessage({
          type: 'content:match-fields',
          docToken,
          frameOrigin,
          topOrigin: topOrigin || undefined,
          isTopFrame,
          fields: eligible.map((c) => c.descriptor),
        })) as { ok?: boolean; policy?: SitePolicyStatus; decisions?: MatchDecision[] } | undefined;

        if (!matchRes?.ok || !matchRes.decisions) {
          return { filled: 0, skipped: eligible.length };
        }
        if (matchRes.policy) activePolicy = matchRes.policy;
        if (!activePolicy?.canFill) {
          stopAllListeners();
          return { filled: 0, skipped: eligible.length };
        }

        const decisionMap = new Map<string, MatchDecision>();
        for (const d of matchRes.decisions) decisionMap.set(d.fieldId, d);
        lastDecisions = decisionMap;

        const tokenAtStart = docToken;
        const outcomes = await filler.applyDecisions(eligible, matchRes.decisions, {
          isPaused: () => destroyed || !activePolicy?.canFill,
          isDocumentCurrent: () => tokenAtStart === docToken,
          isUserEdited: (id) => tracker.isUserEdited(id),
          isUserCleared: (id) => tracker.isUserCleared(id),
          isAlreadyRejected: () => false,
        });

        const outcomeMap = new Map<string, { status: string; reason: string }>();
        for (const o of outcomes) outcomeMap.set(o.fieldId, { status: o.status, reason: o.reason });

        lastReviewItems = buildReviewItems(scan.controls, lastDecisions, outcomeMap);
        reportStatsSafe();

        const filled = outcomes.filter((o) => o.status === 'filled').length;
        const skipped =
          outcomes.filter((o) => o.status !== 'filled').length +
          scan.deferredCount +
          scan.skippedUnsupportedCount;
        return { filled, skipped };
      } finally {
        scanInFlight = false;
        if (queuedRescan && !destroyed && activePolicy?.canFill) {
          queuedRescan = false;
          setTimeout(() => runScanAndFill(false).catch(() => {}), 80);
        }
      }
    }

    // Listen to commands ONLY from extension popup/background (never window.postMessage!)
    browser.runtime.onMessage.addListener((rawMsg, sender, sendResponse) => {
      if (sender.id !== browser.runtime.id) return false;
      const parsed = TabCommandSchema.safeParse(rawMsg);
      if (!parsed.success) return false;

      const cmd = parsed.data;
      if (cmd.type === 'tab:pause-sync') {
        if (activePolicy) {
          activePolicy = {
            ...activePolicy,
            masterEnabled: cmd.enabled,
            learningEnabled: cmd.learningEnabled,
            canFill: cmd.enabled && activePolicy.status === 'enabled' ? true : false,
            canLearn: cmd.enabled && cmd.learningEnabled && activePolicy.status === 'enabled',
          };
        }
        if (!cmd.enabled) {
          stopAllListeners();
          browser.runtime
            .sendMessage({ type: 'content:discard-flow-candidates', docToken, flowId })
            .catch(() => {});
          sendResponse({ ok: true });
          return false;
        }
        runScanAndFill(false)
          .then((res) => sendResponse({ ok: true, ...res }))
          .catch(() => sendResponse({ ok: false }));
        return true;
      }

      if (cmd.type === 'tab:fill-now') {
        runScanAndFill(true)
          .then((res) => sendResponse({ ok: true, ...res, review: lastReviewItems }))
          .catch(() => sendResponse({ ok: false, error: 'Scan failed.' }));
        return true;
      }

      if (cmd.type === 'tab:get-review') {
        if (lastReviewItems.length === 0) {
          const scan = scanDocument(document);
          lastReviewItems = buildReviewItems(scan.controls, lastDecisions, new Map());
        }
        sendResponse({
          ok: true,
          review: lastReviewItems,
          origin: frameOrigin,
          filledCount: lastReviewItems.filter((r) => r.status === 'filled').length,
          skippedCount: lastReviewItems.filter((r) => r.status !== 'filled').length,
          lastSavedCount,
          lastSavedBatchId,
        });
        return false;
      }

      if (cmd.type === 'tab:undo-fill') {
        const result = filler.undoAll();
        sendResponse({ ok: true, ...result });
        return false;
      }

      if (cmd.type === 'tab:get-pending-saves') {
        const liveEdits = tracker.snapshotMatchingEdits(null);
        const byId = new Map<string, CandidateEdit>();
        for (const c of pendingUncertainEdits) byId.set(c.fieldId, c);
        for (const c of liveEdits) byId.set(c.fieldId, c);
        const candidates = [...byId.values()].map((c) => ({
          fieldId: c.fieldId,
          label: c.descriptor.label || c.descriptor.ariaLabel || c.descriptor.name || 'Field',
          sectionHint: c.descriptor.sectionHint,
          valuePreview: c.value.length > 60 ? `${c.value.slice(0, 60)}…` : c.value,
        }));
        sendResponse({ ok: true, candidates });
        return false;
      }

      if (cmd.type === 'tab:save-selected-answers') {
        const live = tracker.snapshotByFieldIds(cmd.fieldIds);
        const uncertain = pendingUncertainEdits.filter((c) => cmd.fieldIds.includes(c.fieldId));
        const merged = new Map<string, CandidateEdit>();
        for (const c of uncertain) merged.set(c.fieldId, c);
        for (const c of live) merged.set(c.fieldId, c);
        const toSave = [...merged.values()];
        if (toSave.length === 0) {
          sendResponse({ ok: true, savedCount: 0 });
          return false;
        }
        browser.runtime
          .sendMessage({
            type: 'content:submit-candidates',
            docToken,
            submissionId: makeId('man'),
            frameOrigin,
            topOrigin: topOrigin || undefined,
            isTopFrame,
            trigger: 'manual-save',
            candidates: toSave,
          })
          .then((res: { ok?: boolean; savedCount?: number; batchId?: string }) => {
            if (res?.ok && (res.savedCount ?? 0) > 0) {
              lastSavedCount = res.savedCount ?? 0;
              lastSavedBatchId = res.batchId;
              tracker.clearAfterSubmit(toSave.map((c) => c.fieldId));
              pendingUncertainEdits = pendingUncertainEdits.filter(
                (c) => !cmd.fieldIds.includes(c.fieldId),
              );
              reportStatsSafe();
            }
            sendResponse(res ?? { ok: false });
          })
          .catch(() => sendResponse({ ok: false, error: 'Failed to save answers.' }));
        return true;
      }

      return false;
    });

    window.addEventListener('pagehide', () => {
      destroyed = true;
      stopAllListeners();
    });

    // Kick off initial scan once DOM is idle
    runScanAndFill(false).catch(() => {});
  },
});
