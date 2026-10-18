import { CONTENT_SCRIPT_FILE, DYNAMIC_CONTENT_SCRIPT_ID } from '../shared/constants';
import { logSafe } from '../shared/logger';
import { originToMatchPattern, parseOriginInfo } from '../shared/origin';

export interface GrantedOriginsSummary {
  origins: string[];
  hasAllHttps: boolean;
  hasAllHttp: boolean;
}

export async function getGrantedOrigins(): Promise<GrantedOriginsSummary> {
  try {
    const perms = await browser.permissions.getAll();
    const origins = (perms.origins ?? []).filter(
      (o): o is string => typeof o === 'string' && /^https?:\/\//.test(o),
    );
    return {
      origins,
      hasAllHttps: origins.includes('https://*/*') || origins.includes('*://*/*'),
      hasAllHttp: origins.includes('http://*/*') || origins.includes('*://*/*'),
    };
  } catch (err) {
    logSafe('warn', 'permissions_read_failed', { errorName: (err as Error)?.name });
    return { origins: [], hasAllHttps: false, hasAllHttp: false };
  }
}

export async function hasPermissionForOrigin(urlOrOrigin: string): Promise<boolean> {
  const info = parseOriginInfo(urlOrOrigin);
  if (!info.valid || info.isBlockedBrowserPage) return false;
  try {
    return await browser.permissions.contains({ origins: [info.matchPattern] });
  } catch {
    return false;
  }
}

/**
 * Registers or unregisters the isolated content script dynamically based on actual grants.
 * Ensures zero duplicate registrations and cleanly removes registration when revoked/disabled.
 */
export async function syncDynamicContentScripts(options: {
  enabled: boolean;
  injectOpenTabs?: boolean;
}): Promise<{ registeredMatches: string[]; injectedTabs: number; needsReload: boolean }> {
  const granted = await getGrantedOrigins();

  try {
    const existing = await browser.scripting.getRegisteredContentScripts({
      ids: [DYNAMIC_CONTENT_SCRIPT_ID],
    });
    if (existing.length > 0) {
      await browser.scripting.unregisterContentScripts({ ids: [DYNAMIC_CONTENT_SCRIPT_ID] });
    }
  } catch (err) {
    logSafe('warn', 'content_script_unregister_failed', { errorName: (err as Error)?.name });
  }

  if (!options.enabled || granted.origins.length === 0) {
    return { registeredMatches: [], injectedTabs: 0, needsReload: false };
  }

  // Deduplicate safe HTTP/HTTPS patterns
  const matches = [...new Set(granted.origins)].filter((p) => /^https?:\/\//.test(p));
  if (matches.length === 0) {
    return { registeredMatches: [], injectedTabs: 0, needsReload: false };
  }

  let needsReload = false;
  try {
    await browser.scripting.registerContentScripts([
      {
        id: DYNAMIC_CONTENT_SCRIPT_ID,
        matches,
        js: [CONTENT_SCRIPT_FILE],
        runAt: 'document_idle',
        allFrames: true,
        persistAcrossSessions: true,
        world: 'ISOLATED',
      },
    ]);
  } catch (err) {
    logSafe('error', 'content_script_register_failed', { errorName: (err as Error)?.name });
    needsReload = true;
    return { registeredMatches: [], injectedTabs: 0, needsReload };
  }

  let injectedTabs = 0;
  if (options.injectOpenTabs) {
    injectedTabs = await injectIntoOpenPermittedTabs(matches);
  }

  return { registeredMatches: matches, injectedTabs, needsReload };
}

/**
 * Injects the content script into already-open tabs matching granted origins.
 * Note: Works without the broad `tabs` permission because host permission grants
 * visibility of matching tab URLs in `tabs.query({ url })`.
 */
export async function injectIntoOpenPermittedTabs(matchPatterns: string[]): Promise<number> {
  let count = 0;
  try {
    const tabs = await browser.tabs.query({ url: matchPatterns });
    for (const tab of tabs) {
      if (typeof tab.id !== 'number' || !tab.url) continue;
      const info = parseOriginInfo(tab.url);
      if (!info.valid || info.isBlockedBrowserPage) continue;
      try {
        await browser.scripting.executeScript({
          target: { tabId: tab.id, allFrames: true },
          files: ['/content-scripts/content.js'],
        });
        count += 1;
      } catch {
        // Individual frame or tab may be protected/discarded; ignore safely.
      }
    }
  } catch (err) {
    logSafe('warn', 'open_tabs_inject_failed', { errorName: (err as Error)?.name });
  }
  return count;
}

export async function injectSingleOriginTabs(origin: string): Promise<number> {
  const pattern = originToMatchPattern(origin);
  if (!pattern) return 0;
  return injectIntoOpenPermittedTabs([pattern]);
}
