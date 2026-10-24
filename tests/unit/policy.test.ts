import { describe, expect, it } from 'vitest';
import { evaluateSitePolicy } from '@/lib/policy/accessPolicy';
import { validateIncomingMessage } from '@/lib/policy/senderGuard';
import { createDefaultSettings } from '@/lib/storage/migrations';

describe('access policy and sender validation', () => {
  it('enforces onboarding, pause, permissions, HTTPS default, HTTP opt-in, and frame approval', () => {
    const base = createDefaultSettings();

    expect(
      evaluateSitePolicy({ urlOrOrigin: 'https://jobs.example', settings: base, hasHostPermission: true }).status,
    ).toBe('onboarding-needed');

    const ready = { ...base, onboardingCompleted: true, masterEnabled: true };

    expect(
      evaluateSitePolicy({ urlOrOrigin: 'chrome://extensions', settings: ready, hasHostPermission: true }).status,
    ).toBe('blocked-url');

    expect(
      evaluateSitePolicy({ urlOrOrigin: 'https://jobs.example', settings: ready, hasHostPermission: false }).status,
    ).toBe('permission-needed');

    // Plain HTTP requires explicit per-origin opt-in (including localhost!)
    expect(
      evaluateSitePolicy({ urlOrOrigin: 'http://localhost:4173', settings: ready, hasHostPermission: true }).status,
    ).toBe('http-opt-in-needed');

    const optedIn = {
      ...ready,
      originRules: {
        'http://localhost:4173': { mode: 'allow' as const, allowHttp: true, updatedAt: new Date().toISOString() },
      },
    };
    expect(
      evaluateSitePolicy({ urlOrOrigin: 'http://localhost:4173/app', settings: optedIn, hasHostPermission: true }).status,
    ).toBe('enabled');

    // Embedded cross-origin iframe requires approval paired with top origin
    expect(
      evaluateSitePolicy({
        urlOrOrigin: 'https://ats.example',
        topOrigin: 'https://company.example',
        isTopFrame: false,
        settings: ready,
        hasHostPermission: true,
      }).status,
    ).toBe('frame-approval-needed');

    const frameApproved = {
      ...ready,
      frameApprovals: [
        { topOrigin: 'https://company.example', frameOrigin: 'https://ats.example', approvedAt: new Date().toISOString() },
      ],
    };
    expect(
      evaluateSitePolicy({
        urlOrOrigin: 'https://ats.example',
        topOrigin: 'https://company.example',
        isTopFrame: false,
        settings: frameApproved,
        hasHostPermission: true,
      }).status,
    ).toBe('enabled');

    // Site pause stops both filling and learning
    const sitePaused = {
      ...ready,
      originRules: {
        'https://jobs.example': { mode: 'pause' as const, allowHttp: false, updatedAt: new Date().toISOString() },
      },
    };
    const res = evaluateSitePolicy({ urlOrOrigin: 'https://jobs.example', settings: sitePaused, hasHostPermission: true });
    expect(res.status).toBe('paused-site');
    expect(res.canFill).toBe(false);
    expect(res.canLearn).toBe(false);
  });

  it('validates sender identity, restricts admin commands to extension pages, and catches origin spoofing', () => {
    const extId = 'ext-id-123';
    const baseUrl = 'chrome-extension://ext-id-123/';

    // Foreign extension ID rejected
    expect(
      validateIncomingMessage(
        { type: 'admin:get-state' },
        { id: 'evil-ext', url: baseUrl } as Browser.runtime.MessageSender,
        extId,
        baseUrl,
      ).ok,
    ).toBe(false);

    // Content script attempting admin command rejected!
    expect(
      validateIncomingMessage(
        { type: 'admin:clear-all-data' },
        {
          id: extId,
          url: 'https://evil.example/page',
          tab: { id: 1, url: 'https://evil.example/page' },
          frameId: 0,
        } as Browser.runtime.MessageSender,
        extId,
        baseUrl,
      ).ok,
    ).toBe(false);

    // Options page admin command allowed (both dialog without sender.tab AND tab with frameId 0)
    expect(
      validateIncomingMessage(
        { type: 'admin:get-state' },
        { id: extId, url: `${baseUrl}options.html` } as Browser.runtime.MessageSender,
        extId,
        baseUrl,
      ).ok,
    ).toBe(true);
    expect(
      validateIncomingMessage(
        { type: 'admin:get-state' },
        {
          id: extId,
          url: `${baseUrl}options.html`,
          tab: { id: 5, url: `${baseUrl}options.html` },
          frameId: 0,
        } as Browser.runtime.MessageSender,
        extId,
        baseUrl,
      ).ok,
    ).toBe(true);
    // Embedded subframe inside extension page rejected from admin commands
    expect(
      validateIncomingMessage(
        { type: 'admin:get-state' },
        {
          id: extId,
          url: `${baseUrl}options.html`,
          tab: { id: 5, url: `${baseUrl}options.html` },
          frameId: 2,
        } as Browser.runtime.MessageSender,
        extId,
        baseUrl,
      ).ok,
    ).toBe(false);

    // Spoofed frameOrigin in content message rejected!
    expect(
      validateIncomingMessage(
        {
          type: 'content:check-policy',
          docToken: 'doc_12345678',
          frameOrigin: 'https://trusted.example',
          isTopFrame: true,
        },
        {
          id: extId,
          url: 'https://attacker.example/form',
          tab: { id: 2, url: 'https://attacker.example/form' },
          frameId: 0,
        } as Browser.runtime.MessageSender,
        extId,
        baseUrl,
      ).ok,
    ).toBe(false);
  });
});
