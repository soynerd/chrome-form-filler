import { FormObserver } from '../../lib/detection/observer';
import { resetScannerRegistry, scanDocument, type ScannedControl } from '../../lib/detection/scanner';
import { FormFiller } from '../../lib/filling/filler';
import { isExtensionWriting } from '../../lib/filling/nativeSetter';
import { SubmissionObserver } from '../../lib/learning/submission';
import { HumanEditTracker } from '../../lib/learning/tracker';
import { matchFieldsBatch } from '../../lib/matching/matcher';
import type { AnswerRecord, MappingRecord, Profile } from '../../lib/shared/schemas';

let currentCtx: {
  origin: string;
  profile: Profile;
  answers: AnswerRecord[];
  mappings: MappingRecord[];
} | null = null;

let totalWrites = 0;
let lastSubmitted: Array<{ label: string; value: string }> = [];
let lastTrigger = '';
let elementLookup = new WeakMap<Element, ScannedControl>();
const filler = new FormFiller();

const tracker = new HumanEditTracker({
  isActive: () => currentCtx !== null,
  lookupField: (el) => {
    const c = elementLookup.get(el);
    return c ? { fieldId: c.fieldId, descriptor: c.descriptor } : undefined;
  },
  getStepKey: () => window.location.pathname,
});

const submissionObserver = new SubmissionObserver(tracker, {
  isActive: () => currentCtx !== null,
  onConfirmedSubmission: (trigger, _id, candidates) => {
    lastTrigger = trigger;
    lastSubmitted = candidates.map((c) => ({ label: c.descriptor.label, value: c.value }));
  },
  onUncertainSpaSubmit: () => {},
});

const observer = new FormObserver({
  onRescanNeeded: () => {
    if (currentCtx) runScanAndFill().catch(() => {});
  },
  isIgnoringMutations: () => isExtensionWriting(),
});

async function runScanAndFill() {
  if (!currentCtx) {
    return { filled: 0, skipped: 0, scanDurationMs: 0, decisions: [] };
  }
  const scan = scanDocument(document);
  elementLookup = new WeakMap<Element, ScannedControl>();
  for (const c of scan.controls) {
    elementLookup.set(c.element, c);
    if (c.groupElements) {
      for (const g of c.groupElements) elementLookup.set(g, c);
    }
  }
  observer.start(scan.openShadowRoots);
  tracker.attach(document);
  for (const sr of scan.openShadowRoots) tracker.attach(sr);
  submissionObserver.attach();

  const eligible = scan.controls.filter((c) => c.status === 'eligible');
  const decisions = matchFieldsBatch(
    eligible.map((c) => c.descriptor),
    currentCtx,
  );
  const beforeCount = filler.getLastWrittenCount();
  const outcomes = await filler.applyDecisions(eligible, decisions, {
    isPaused: () => false,
    isDocumentCurrent: () => true,
    isUserEdited: (id) => tracker.isUserEdited(id),
    isUserCleared: (id) => tracker.isUserCleared(id),
    isAlreadyRejected: () => false,
  });
  const afterCount = filler.getLastWrittenCount();
  totalWrites += Math.max(0, afterCount - beforeCount);

  return {
    filled: outcomes.filter((o) => o.status === 'filled').length,
    skipped: outcomes.filter((o) => o.status !== 'filled').length,
    scanDurationMs: scan.scanDurationMs,
    decisions,
  };
}

const win = window as unknown as Record<string, unknown>;
win.__ffHarnessRun = async (opts: NonNullable<typeof currentCtx>) => {
  resetScannerRegistry();
  filler.clearTracking();
  tracker.clearAll();
  totalWrites = 0;
  lastSubmitted = [];
  lastTrigger = '';
  currentCtx = opts;
  return runScanAndFill();
};
win.__ffHarnessStats = () => ({
  totalWrites,
  editCount: tracker.getEditCount(),
  lastSubmitted,
  lastTrigger,
});
