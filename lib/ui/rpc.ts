import type {
  AdminMessage,
  AnswerRecord,
  HistoryEntry,
  MappingRecord,
  Profile,
  Settings,
  SitePolicyStatus,
} from '../shared/schemas';
import type { BackupPreview } from '../storage/backup';
import type { TabStatusSnapshot } from '../policy/session';
import type { GrantedOriginsSummary } from '../policy/permissions';

export interface FullExtensionState {
  ok: boolean;
  error?: string;
  profile: Profile;
  settings: Settings;
  answers: AnswerRecord[];
  mappings: MappingRecord[];
  history: HistoryEntry[];
  grants: GrantedOriginsSummary;
}

export interface SiteStatusResponse {
  ok: boolean;
  error?: string;
  policy: SitePolicyStatus;
  tabStatus: TabStatusSnapshot;
}

export async function sendAdminMessage<T = { ok: boolean; error?: string }>(
  message: AdminMessage,
): Promise<T> {
  const response = (await browser.runtime.sendMessage(message)) as T;
  return response;
}

export async function sendTabMessage<T = { ok: boolean; error?: string }>(
  tabId: number,
  message: Record<string, unknown>,
): Promise<T> {
  return (await browser.tabs.sendMessage(tabId, message)) as T;
}

export async function requestHostPermission(origins: string[]): Promise<boolean> {
  try {
    return await browser.permissions.request({ origins });
  } catch {
    return false;
  }
}

export async function removeHostPermission(origins: string[]): Promise<boolean> {
  try {
    return await browser.permissions.remove({ origins });
  } catch {
    return false;
  }
}

export function formatRelativeTime(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  const diffSec = Math.floor((Date.now() - ms) / 1000);
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(ms).toLocaleDateString();
}

export type { BackupPreview, TabStatusSnapshot, GrantedOriginsSummary };
