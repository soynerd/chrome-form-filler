import { learnFromSubmittedCandidates } from '../lib/learning/learner';
import { matchFieldsBatch } from '../lib/matching/matcher';
import { evaluateSitePolicy } from '../lib/policy/accessPolicy';
import {
  getGrantedOrigins,
  hasPermissionForOrigin,
  injectSingleOriginTabs,
  syncDynamicContentScripts,
} from '../lib/policy/permissions';
import { validateIncomingMessage, type ValidatedMessage } from '../lib/policy/senderGuard';
import {
  clearSessionState,
  consumeFlowCandidates,
  discardFlowCandidates,
  getTabStatus,
  stageFlowCandidates,
  updateTabStatus,
} from '../lib/policy/session';
import { logSafe } from '../lib/shared/logger';
import type { AdminMessage, ContentMessage } from '../lib/shared/schemas';
import {
  applyDatabaseBackup,
  exportDatabaseBackup,
  previewDatabaseBackup,
} from '../lib/storage/backup';
import {
  clearAllData,
  clearHistory,
  deleteMapping,
  forgetAnswer,
  getAllAnswers,
  getAllMappings,
  getFullState,
  getProfile,
  getSettings,
  incrementAnswerUseCount,
  promoteAnswerToGlobal,
  saveProfile,
  setFrameApproval,
  setOriginRule,
  undoBatch,
  updateSettings,
  upsertAnswer,
  upsertMapping,
} from '../lib/storage/db';

async function broadcastPauseSync(): Promise<void> {
  const settings = await getSettings();
  try {
    const granted = await getGrantedOrigins();
    if (granted.origins.length === 0) return;
    const tabs = await browser.tabs.query({ url: granted.origins });
    for (const tab of tabs) {
      if (typeof tab.id !== 'number') continue;
      browser.tabs
        .sendMessage(tab.id, {
          type: 'tab:pause-sync',
          enabled: settings.masterEnabled,
          learningEnabled: settings.learningEnabled,
        })
        .catch(() => {
          // Tab may not have injected content script yet.
        });
    }
  } catch {
    // Ignore broadcast failures.
  }
}

async function handleContentMessage(
  validated: Extract<ValidatedMessage, { kind: 'content' }>,
): Promise<unknown> {
  const { message, tabId, frameId, senderOrigin, topOrigin, isTopFrame } = validated;
  const settings = await getSettings();
  const hasPerm = await hasPermissionForOrigin(senderOrigin);
  const policy = evaluateSitePolicy({
    urlOrOrigin: senderOrigin,
    settings,
    hasHostPermission: hasPerm,
    isTopFrame,
    topOrigin,
  });

  switch (message.type) {
    case 'content:check-policy': {
      return { ok: true, policy };
    }

    case 'content:match-fields': {
      if (!policy.canFill) {
        return { ok: true, policy, decisions: [] };
      }
      // Verify top-origin permission/policy before returning any profile values
      if (!isTopFrame && topOrigin) {
        const topPerm = await hasPermissionForOrigin(topOrigin);
        const topPolicy = evaluateSitePolicy({
          urlOrOrigin: topOrigin,
          settings,
          hasHostPermission: topPerm,
          isTopFrame: true,
        });
        if (!topPolicy.canFill) {
          return { ok: true, policy: topPolicy, decisions: [] };
        }
      }

      const [profile, answers, mappings] = await Promise.all([
        getProfile(),
        getAllAnswers(),
        getAllMappings(),
      ]);

      const decisions = matchFieldsBatch(message.fields, {
        origin: senderOrigin,
        profile,
        answers,
        mappings,
      });

      // Increment use counts asynchronously for matched learned answers
      const usedAnswerIds = new Set<string>();
      for (const d of decisions) {
        if (d.action === 'fill' && d.targetType === 'answer' && d.targetKey) {
          usedAnswerIds.add(d.targetKey);
        }
      }
      for (const id of usedAnswerIds) {
        incrementAnswerUseCount(id).catch(() => {});
      }

      return { ok: true, policy, decisions };
    }

    case 'content:stage-flow-candidates': {
      if (!policy.canLearn) {
        return { ok: false, reason: 'Learning paused or not permitted.' };
      }
      await stageFlowCandidates({
        tabId,
        frameId,
        origin: senderOrigin,
        flowId: message.flowId,
        stepKey: message.stepKey,
        candidates: message.candidates,
      });
      return { ok: true };
    }

    case 'content:discard-flow-candidates': {
      await discardFlowCandidates(tabId, message.flowId);
      return { ok: true };
    }

    case 'content:submit-candidates': {
      if (!policy.canLearn && message.trigger !== 'manual-save') {
        return { ok: true, savedCount: 0, skippedCount: message.candidates.length };
      }
      if (message.trigger === 'manual-save' && !policy.hasHostPermission) {
        return { ok: false, error: 'Site permission required.' };
      }
      // Include any staged multi-step edits from the same origin/tab/frame
      const staged = await consumeFlowCandidates({ tabId, frameId, origin: senderOrigin });
      const combined = [...staged, ...message.candidates];

      const result = await learnFromSubmittedCandidates({
        origin: senderOrigin,
        submissionId: message.submissionId,
        trigger: message.trigger,
        candidates: combined,
      });

      if (result.savedCount > 0) {
        await updateTabStatus(tabId, {
          lastSavedCount: result.savedCount,
          lastSavedBatchId: result.batchId,
        });
      }

      logSafe('info', 'learning_batch_complete', {
        count: result.savedCount,
        skipped: result.skippedCount,
      });
      return { ok: true, ...result };
    }

    case 'content:report-stats': {
      await updateTabStatus(tabId, {
        filledCount: message.filledCount,
        skippedCount: message.skippedCount,
        pendingEditCount: message.pendingEditCount,
        ...(message.lastSavedCount !== undefined ? { lastSavedCount: message.lastSavedCount } : {}),
        ...(message.lastSavedBatchId !== undefined ? { lastSavedBatchId: message.lastSavedBatchId } : {}),
      });
      return { ok: true };
    }

    default: {
      const _exhaustive: never = message satisfies ContentMessage;
      return { ok: false, error: `Unhandled content message: ${String(_exhaustive)}` };
    }
  }
}

async function handleAdminMessage(message: AdminMessage): Promise<unknown> {
  switch (message.type) {
    case 'admin:get-state': {
      const [state, grants] = await Promise.all([getFullState(), getGrantedOrigins()]);
      return { ok: true, ...state, grants };
    }

    case 'admin:get-site-status': {
      const [settings, hasPerm, tabStatus] = await Promise.all([
        getSettings(),
        hasPermissionForOrigin(message.url),
        typeof message.tabId === 'number'
          ? getTabStatus(message.tabId)
          : Promise.resolve({
              filledCount: 0,
              skippedCount: 0,
              pendingEditCount: 0,
              lastSavedCount: 0,
              updatedAt: 0,
            }),
      ]);
      const policy = evaluateSitePolicy({
        urlOrOrigin: message.url,
        settings,
        hasHostPermission: hasPerm,
      });
      return { ok: true, policy, tabStatus };
    }

    case 'admin:update-profile': {
      const profile = await saveProfile(message.profile);
      return { ok: true, profile };
    }

    case 'admin:update-settings': {
      const settings = await updateSettings(message.patch, message.expectedRevision);
      const syncResult = await syncDynamicContentScripts({
        enabled: settings.masterEnabled && settings.onboardingCompleted,
        injectOpenTabs: message.patch.masterEnabled === true,
      });
      if (message.patch.masterEnabled === false) {
        await clearSessionState();
      }
      await broadcastPauseSync();
      return { ok: true, settings, syncResult };
    }

    case 'admin:set-origin-rule': {
      const settings = await setOriginRule(message.origin, message.rule);
      if (message.rule.allowHttp === true || message.rule.mode === 'allow') {
        await syncDynamicContentScripts({
          enabled: settings.masterEnabled && settings.onboardingCompleted,
          injectOpenTabs: false,
        });
        await injectSingleOriginTabs(message.origin);
      }
      await broadcastPauseSync();
      return { ok: true, settings };
    }

    case 'admin:set-frame-approval': {
      const settings = await setFrameApproval(
        message.topOrigin,
        message.frameOrigin,
        message.approved,
      );
      await broadcastPauseSync();
      return { ok: true, settings };
    }

    case 'admin:upsert-answer': {
      const answer = await upsertAnswer(message.answer);
      return { ok: true, answer };
    }

    case 'admin:promote-answer': {
      const answer = await promoteAnswerToGlobal(message.answerId);
      return { ok: true, answer };
    }

    case 'admin:forget-answer': {
      const result = await forgetAnswer(message.answerId);
      return { ok: true, ...result };
    }

    case 'admin:upsert-mapping': {
      const mapping = await upsertMapping(message.mapping);
      return { ok: true, mapping };
    }

    case 'admin:delete-mapping': {
      await deleteMapping(message.mappingId);
      return { ok: true };
    }

    case 'admin:undo-batch': {
      const result = await undoBatch(message.batchId);
      return { ok: true, ...result };
    }

    case 'admin:clear-history': {
      await clearHistory();
      return { ok: true };
    }

    case 'admin:clear-all-data': {
      await clearAllData();
      await clearSessionState();
      await syncDynamicContentScripts({ enabled: false });
      return { ok: true };
    }

    case 'admin:sync-permissions': {
      const settings = await getSettings();
      const syncResult = await syncDynamicContentScripts({
        enabled: settings.masterEnabled && settings.onboardingCompleted,
        injectOpenTabs: message.injectOpenTabs ?? false,
      });
      await broadcastPauseSync();
      const grants = await getGrantedOrigins();
      return { ok: true, syncResult, grants };
    }

    case 'admin:export-backup': {
      const envelopeJson = await exportDatabaseBackup(message.passphrase, message.iterations);
      return { ok: true, envelopeJson };
    }

    case 'admin:preview-backup': {
      const preview = await previewDatabaseBackup(message.rawJson, message.passphrase);
      return { ok: true, preview };
    }

    case 'admin:apply-backup': {
      const preview = await applyDatabaseBackup(message.rawJson, message.passphrase);
      await clearSessionState();
      await syncDynamicContentScripts({ enabled: false });
      await broadcastPauseSync();
      return { ok: true, preview };
    }

    case 'admin:open-options': {
      const base = browser.runtime.getURL('/options.html');
      const url = message.section ? `${base}#${encodeURIComponent(message.section)}` : base;
      await browser.tabs.create({ url });
      return { ok: true };
    }
  }
}

export default defineBackground(() => {
  // Register ALL listeners synchronously at module load (required for MV3 wake-ups!)

  browser.runtime.onInstalled.addListener(async () => {
    try {
      const settings = await getSettings();
      await syncDynamicContentScripts({
        enabled: settings.masterEnabled && settings.onboardingCompleted,
        injectOpenTabs: false,
      });
      logSafe('info', 'installed', { version: 1 });
    } catch (err) {
      logSafe('error', 'on_installed_failed', { errorName: (err as Error)?.name });
    }
  });

  browser.runtime.onStartup.addListener(async () => {
    try {
      const settings = await getSettings();
      await syncDynamicContentScripts({
        enabled: settings.masterEnabled && settings.onboardingCompleted,
        injectOpenTabs: false,
      });
    } catch (err) {
      logSafe('error', 'on_startup_failed', { errorName: (err as Error)?.name });
    }
  });

  browser.permissions.onAdded.addListener(async () => {
    try {
      const settings = await getSettings();
      await syncDynamicContentScripts({
        enabled: settings.masterEnabled && settings.onboardingCompleted,
        injectOpenTabs: settings.masterEnabled && settings.onboardingCompleted,
      });
    } catch (err) {
      logSafe('warn', 'permissions_added_sync_failed', { errorName: (err as Error)?.name });
    }
  });

  browser.permissions.onRemoved.addListener(async () => {
    try {
      const settings = await getSettings();
      await syncDynamicContentScripts({
        enabled: settings.masterEnabled && settings.onboardingCompleted,
        injectOpenTabs: false,
      });
      await broadcastPauseSync();
    } catch (err) {
      logSafe('warn', 'permissions_removed_sync_failed', { errorName: (err as Error)?.name });
    }
  });

  browser.tabs.onRemoved.addListener((tabId) => {
    discardFlowCandidates(tabId).catch(() => {});
  });

  browser.runtime.onMessage.addListener((rawMessage, sender, sendResponse) => {
    const extensionId = browser.runtime.id;
    const extensionBaseUrl = browser.runtime.getURL('');

    const validated = validateIncomingMessage(rawMessage, sender, extensionId, extensionBaseUrl);
    if (!validated.ok) {
      sendResponse({ ok: false, error: validated.error });
      return false;
    }

    const task =
      validated.value.kind === 'admin'
        ? handleAdminMessage(validated.value.message)
        : handleContentMessage(validated.value);

    task
      .then((res) => sendResponse(res))
      .catch((err: unknown) => {
        const error = err as Error;
        logSafe('error', 'message_handler_error', { errorName: error?.name ?? 'Error' });
        sendResponse({
          ok: false,
          error: error?.message ? error.message.slice(0, 200) : 'Unexpected extension error.',
        });
      });

    return true; // Async response
  });
});
