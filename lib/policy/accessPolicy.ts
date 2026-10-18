import { isSameOrigin, parseOriginInfo } from '../shared/origin';
import type { Settings, SitePolicyStatus } from '../shared/schemas';

export interface EvaluatePolicyInput {
  urlOrOrigin: string;
  settings: Settings;
  hasHostPermission: boolean;
  isTopFrame?: boolean;
  topOrigin?: string;
}

export function evaluateSitePolicy(input: EvaluatePolicyInput): SitePolicyStatus {
  const { settings, hasHostPermission } = input;
  const isTopFrame = input.isTopFrame ?? true;
  const originInfo = parseOriginInfo(input.urlOrOrigin);

  if (!originInfo.valid || originInfo.isBlockedBrowserPage) {
    return {
      status: 'blocked-url',
      origin: originInfo.origin || '',
      protocol: 'other',
      isLocalhost: false,
      canFill: false,
      canLearn: false,
      hasHostPermission: false,
      masterEnabled: settings.masterEnabled,
      learningEnabled: settings.learningEnabled,
      onboardingCompleted: settings.onboardingCompleted,
      sitePaused: false,
      httpOptIn: false,
      frameApproved: false,
      reason: 'Browser-protected or unsupported page.',
    };
  }

  const rule = settings.originRules[originInfo.origin];
  const sitePaused = rule?.mode === 'pause';
  const httpOptIn = Boolean(rule?.allowHttp);
  const topOrigin = isTopFrame ? originInfo.origin : (input.topOrigin ?? '');
  const topRule = topOrigin && !isTopFrame ? settings.originRules[topOrigin] : undefined;
  const topPaused = topRule?.mode === 'pause';

  const frameApproved =
    isTopFrame ||
    (Boolean(topOrigin) && isSameOrigin(topOrigin, originInfo.origin)) ||
    (Boolean(topOrigin) &&
      settings.frameApprovals.some(
        (f) => f.topOrigin === topOrigin && f.frameOrigin === originInfo.origin,
      ));

  const protocolLabel = originInfo.protocol === 'https:' ? 'https' : 'http';

  const base = {
    origin: originInfo.origin,
    protocol: protocolLabel as 'https' | 'http',
    isLocalhost: originInfo.isLocalhost,
    hasHostPermission,
    masterEnabled: settings.masterEnabled,
    learningEnabled: settings.learningEnabled,
    onboardingCompleted: settings.onboardingCompleted,
    sitePaused: sitePaused || topPaused,
    httpOptIn,
    frameApproved,
  };

  if (!settings.onboardingCompleted) {
    return {
      ...base,
      status: 'onboarding-needed',
      canFill: false,
      canLearn: false,
      reason: 'Complete setup to review privacy details and enable autofill.',
    };
  }

  if (!settings.masterEnabled) {
    return {
      ...base,
      status: 'paused-global',
      canFill: false,
      canLearn: false,
      reason: 'Form Filler is paused everywhere.',
    };
  }

  if (sitePaused || topPaused) {
    return {
      ...base,
      status: 'paused-site',
      canFill: false,
      canLearn: false,
      reason: topPaused
        ? 'Form Filler is paused on the parent site.'
        : 'Form Filler is paused on this site.',
    };
  }

  if (!hasHostPermission) {
    return {
      ...base,
      status: 'permission-needed',
      canFill: false,
      canLearn: false,
      reason: 'Grant site access so Form Filler can detect and fill fields.',
    };
  }

  if (originInfo.protocol === 'http:' && !httpOptIn) {
    return {
      ...base,
      status: 'http-opt-in-needed',
      canFill: false,
      canLearn: false,
      reason: originInfo.isLocalhost
        ? 'Local HTTP origin requires explicit opt-in before automatic autofill.'
        : 'Unencrypted HTTP sites require explicit per-origin opt-in.',
    };
  }

  if (!isTopFrame && !frameApproved) {
    return {
      ...base,
      status: 'frame-approval-needed',
      canFill: false,
      canLearn: false,
      reason: 'Embedded third-party frame requires explicit approval paired with the top site.',
    };
  }

  return {
    ...base,
    status: 'enabled',
    canFill: true,
    canLearn: settings.learningEnabled,
    reason: 'Active on this site.',
  };
}
