import { LIMITS, SESSION_KEYS } from '../shared/constants';
import type { CandidateEdit } from '../shared/schemas';

export interface TabStatusSnapshot {
  filledCount: number;
  skippedCount: number;
  pendingEditCount: number;
  lastSavedCount: number;
  lastSavedBatchId?: string;
  updatedAt: number;
}

interface StagedFlowRecord {
  tabId: number;
  frameId: number;
  origin: string;
  flowId: string;
  stepKey: string;
  candidates: CandidateEdit[];
  expiresAt: number;
}

// In-memory fallback for environments without storage.session
const memFallback = new Map<string, unknown>();

async function readSessionKey<T>(key: string, fallback: T): Promise<T> {
  try {
    if (typeof browser !== 'undefined' && browser.storage?.session) {
      const res = await browser.storage.session.get(key);
      return (res[key] as T | undefined) ?? fallback;
    }
  } catch {
    // Fall back to memory
  }
  return (memFallback.get(key) as T | undefined) ?? fallback;
}

async function writeSessionKey<T>(key: string, value: T): Promise<void> {
  memFallback.set(key, value);
  try {
    if (typeof browser !== 'undefined' && browser.storage?.session) {
      await browser.storage.session.set({ [key]: value });
    }
  } catch {
    // Already written to memory fallback
  }
}

export async function clearSessionState(): Promise<void> {
  memFallback.clear();
  try {
    if (typeof browser !== 'undefined' && browser.storage?.session) {
      await browser.storage.session.clear();
    }
  } catch {
    // Ignore
  }
}

export async function updateTabStatus(
  tabId: number,
  patch: Partial<TabStatusSnapshot>,
): Promise<void> {
  const all = await readSessionKey<Record<string, TabStatusSnapshot>>(SESSION_KEYS.TAB_STATUS, {});
  const prev = all[String(tabId)] ?? {
    filledCount: 0,
    skippedCount: 0,
    pendingEditCount: 0,
    lastSavedCount: 0,
    updatedAt: Date.now(),
  };
  all[String(tabId)] = {
    ...prev,
    ...patch,
    updatedAt: Date.now(),
  };
  // Prune old tabs (> 100 entries)
  const entries = Object.entries(all);
  if (entries.length > 100) {
    entries.sort((a, b) => a[1].updatedAt - b[1].updatedAt);
    for (const [oldKey] of entries.slice(0, entries.length - 100)) {
      delete all[oldKey];
    }
  }
  await writeSessionKey(SESSION_KEYS.TAB_STATUS, all);
}

export async function getTabStatus(tabId: number): Promise<TabStatusSnapshot> {
  const all = await readSessionKey<Record<string, TabStatusSnapshot>>(SESSION_KEYS.TAB_STATUS, {});
  return (
    all[String(tabId)] ?? {
      filledCount: 0,
      skippedCount: 0,
      pendingEditCount: 0,
      lastSavedCount: 0,
      updatedAt: 0,
    }
  );
}

export async function stageFlowCandidates(params: {
  tabId: number;
  frameId: number;
  origin: string;
  flowId: string;
  stepKey: string;
  candidates: CandidateEdit[];
}): Promise<void> {
  const now = Date.now();
  const list = (await readSessionKey<StagedFlowRecord[]>(SESSION_KEYS.FLOW_CANDIDATES, [])).filter(
    (r) => r.expiresAt > now,
  );
  const keyMatch = (r: StagedFlowRecord) =>
    r.tabId === params.tabId &&
    r.frameId === params.frameId &&
    r.origin === params.origin &&
    r.flowId === params.flowId &&
    r.stepKey === params.stepKey;

  const filtered = list.filter((r) => !keyMatch(r));
  filtered.push({
    ...params,
    expiresAt: now + LIMITS.FLOW_CANDIDATE_TTL_MS,
  });
  await writeSessionKey(SESSION_KEYS.FLOW_CANDIDATES, filtered.slice(-50));
}

export async function consumeFlowCandidates(params: {
  tabId: number;
  frameId: number;
  origin: string;
}): Promise<CandidateEdit[]> {
  const now = Date.now();
  const list = await readSessionKey<StagedFlowRecord[]>(SESSION_KEYS.FLOW_CANDIDATES, []);
  const matched: CandidateEdit[] = [];
  const remaining: StagedFlowRecord[] = [];
  for (const r of list) {
    if (r.expiresAt <= now) continue;
    if (r.tabId === params.tabId && r.frameId === params.frameId && r.origin === params.origin) {
      matched.push(...r.candidates);
    } else {
      remaining.push(r);
    }
  }
  await writeSessionKey(SESSION_KEYS.FLOW_CANDIDATES, remaining);
  return matched;
}

export async function discardFlowCandidates(tabId: number, flowId?: string): Promise<void> {
  const list = await readSessionKey<StagedFlowRecord[]>(SESSION_KEYS.FLOW_CANDIDATES, []);
  const remaining = list.filter((r) => {
    if (r.tabId !== tabId) return true;
    if (flowId && r.flowId !== flowId) return true;
    return false;
  });
  await writeSessionKey(SESSION_KEYS.FLOW_CANDIDATES, remaining);
}
