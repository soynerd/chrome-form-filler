import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { startFixtureServers, type FixtureServers } from '../fixtures/server';

declare const chrome: {
  runtime: {
    sendMessage: (message: unknown) => Promise<Record<string, unknown>>;
  };
};

const EXTENSION_PATH = path.resolve(import.meta.dirname, '../../.output/chrome-mv3');
const CHROMIUM_EXECUTABLE =
  fs.existsSync('/usr/bin/brave-browser')
    ? '/usr/bin/brave-browser'
    : fs.existsSync('/snap/bin/chromium')
      ? '/snap/bin/chromium'
      : undefined;

const SCREENSHOTS_DIR = path.resolve(import.meta.dirname, '../../test-results/screenshots');

async function launchExtensionContext(userDataDir: string): Promise<{
  context: BrowserContext;
  extensionId: string;
  externalRequests: string[];
}> {
  const args = [
    `--disable-extensions-except=${EXTENSION_PATH}`,
    `--load-extension=${EXTENSION_PATH}`,
    '--no-first-run',
    '--no-default-browser-check',
  ];
  if (process.env.HEADLESS_EXT !== 'false') {
    args.push('--headless=new');
  }

  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: false, // '--headless=new' supports MV3 extensions in Chromium 116+
    executablePath: process.env.E2E_BROWSER_EXECUTABLE || CHROMIUM_EXECUTABLE,
    args,
    viewport: { width: 1280, height: 820 },
  });

  const externalRequests: string[] = [];
  context.on('request', (req) => {
    const url = req.url();
    if (
      /^https?:\/\//.test(url) &&
      !url.startsWith('http://127.0.0.1:') &&
      !url.startsWith('http://localhost:')
    ) {
      externalRequests.push(url);
    }
  });

  let sw = context.serviceWorkers()[0];
  if (!sw) {
    sw = await context.waitForEvent('serviceworker', { timeout: 15_000 });
  }
  const extensionId = new URL(sw.url()).host;
  return { context, extensionId, externalRequests };
}

async function openOptionsPage(context: BrowserContext, extensionId: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/options.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.opt-sidebar', { timeout: 10_000 });
  return page;
}

async function openPopupPage(context: BrowserContext, extensionId: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.popup-shell', { timeout: 10_000 });
  return page;
}

test.describe('Form Filler Chromium MV3 E2E', () => {
  let servers: FixtureServers;
  let userDataDir: string;

  test.beforeAll(async () => {
    fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
    servers = await startFixtureServers(4173, 4174);
  });

  test.afterAll(async () => {
    await servers.close();
  });

  test.beforeEach(() => {
    userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-e2e-'));
  });

  test.afterEach(() => {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  });

  test('onboarding, profile save, restart persistence, ungranted site blocking, encrypted backup round-trip, and zero external traffic', async () => {
    const first = await launchExtensionContext(userDataDir);
    const consoleErrors: string[] = [];

    try {
      // 1. Check popup initially reports Setup needed
      const popupInitial = await openPopupPage(first.context, first.extensionId);
      popupInitial.on('pageerror', (e) => consoleErrors.push(e.message));
      await expect(popupInitial.getByTestId('popup-status-badge')).toContainText(/Setup needed|Blocked/);
      await popupInitial.setViewportSize({ width: 400, height: 600 });
      await popupInitial.screenshot({ path: path.join(SCREENSHOTS_DIR, 'popup-initial.png') });
      await popupInitial.close();

      // 2. Open Options page -> complete onboarding (enable autofill)
      const options = await openOptionsPage(first.context, first.extensionId);
      options.on('pageerror', (e) => consoleErrors.push(e.message));
      await options.screenshot({ path: path.join(SCREENSHOTS_DIR, 'options-onboarding.png') });
      await options.getByTestId('btn-onboarding-enable').click();
      await options.waitForSelector('#p-fullname', { timeout: 5_000 });

      // 3. Enter full synthetic profile with Unicode, leading-zero postal code, 2 jobs & 1 education
      await options.fill('#p-fullname', 'Aarav Nãir');
      await options.fill('#p-first', 'Aarav');
      await options.fill('#p-last', 'Nãir');
      await options.fill('#p-email', 'aarav.test@example.invalid');
      await options.fill('#p-phone', '0415 555 0199');
      await options.fill('#a-city', 'Sydney');
      await options.fill('#a-zip', '02138');
      await options.fill('#a-country', 'United States');
      await options.fill('#pr-gh', 'https://github.com/aarav-synthetic');

      await options.getByTestId('btn-add-employment').click();
      const empInputs = options.locator('.opt-subcard input.ff-input');
      await empInputs.nth(0).fill('Northstar Systems');
      await empInputs.nth(1).fill('Staff Engineer');
      await empInputs.nth(2).fill('2024-03');
      await empInputs.nth(2).blur();

      await options.getByTestId('btn-add-education').click();
      const eduInputs = options.locator('.opt-card:has-text("Education (1)") .opt-subcard input.ff-input');
      await eduInputs.nth(0).fill('State Tech University');
      await eduInputs.nth(1).fill('B.S.');
      await eduInputs.nth(2).fill('Computer Science');
      await eduInputs.nth(5).fill('2020');
      await eduInputs.nth(5).blur();

      await options.getByTestId('btn-save-profile').click();
      await expect(options.getByRole('status')).toContainText('Profile saved');
      await options.screenshot({ path: path.join(SCREENSHOTS_DIR, 'options-profile.png') });

      // 4. Verify ungranted site receives ZERO profile values
      const siteA = await first.context.newPage();
      await siteA.goto(`${servers.originA}/site-a.html`, { waitUntil: 'networkidle' });
      await siteA.waitForTimeout(400);
      expect(await siteA.inputValue('#full-name')).toBe('');
      expect(await siteA.inputValue('#email')).toBe('');
      expect(await siteA.inputValue('#ssn')).toBe('');
      await siteA.close();

      // 5. Export encrypted backup via extension RPC & verify wrong password rejection + preview
      const exported = (await options.evaluate(async () => {
        return chrome.runtime.sendMessage({
          type: 'admin:export-backup',
          passphrase: 'synthetic-strong-passphrase',
        });
      })) as { ok: boolean; envelopeJson: string };
      expect(exported.ok).toBe(true);
      expect(exported.envelopeJson).not.toContain('Aarav');
      expect(exported.envelopeJson).not.toContain('aarav.test@example.invalid');

      const badRestore = (await options.evaluate(async (rawJson: string) => {
        return chrome.runtime.sendMessage({
          type: 'admin:preview-backup',
          rawJson,
          passphrase: 'wrong-password',
        });
      }, exported.envelopeJson)) as { ok: boolean };
      expect(badRestore.ok).toBe(false);

      const goodPreview = (await options.evaluate(async (rawJson: string) => {
        return chrome.runtime.sendMessage({
          type: 'admin:preview-backup',
          rawJson,
          passphrase: 'synthetic-strong-passphrase',
        });
      }, exported.envelopeJson)) as {
        ok: boolean;
        preview: { employmentCount: number; educationCount: number };
      };
      expect(goodPreview.ok).toBe(true);
      expect(goodPreview.preview.employmentCount).toBe(1);
      expect(goodPreview.preview.educationCount).toBe(1);

      // 6. Verify admin RPC rejects spoofed or invalid calls gracefully
      const malformed = await options.evaluate(async () => {
        return chrome.runtime.sendMessage({ type: 'admin:unknown-command' });
      });
      expect(malformed.ok).toBe(false);

      expect(first.externalRequests, 'Extension made external network requests').toEqual([]);
      expect(consoleErrors, 'Uncaught JS errors in extension UI').toEqual([]);
    } finally {
      await first.context.close();
    }

    // 7. Reopen browser context (REAL RESTART!) and verify profile persisted in IndexedDB
    const second = await launchExtensionContext(userDataDir);
    try {
      const options2 = await openOptionsPage(second.context, second.extensionId);
      await expect(options2.locator('#p-fullname')).toHaveValue('Aarav Nãir');
      await expect(options2.locator('#a-zip')).toHaveValue('02138');
      await expect(options2.locator('#p-phone')).toHaveValue('0415 555 0199');
      await expect(options2.locator('#pr-gh')).toHaveValue('https://github.com/aarav-synthetic');

      // Delete all data via admin RPC and verify clean wipe resets to onboarding
      await options2.evaluate(() => chrome.runtime.sendMessage({ type: 'admin:clear-all-data' }));
      await options2.goto(`chrome-extension://${second.extensionId}/options.html`, {
        waitUntil: 'domcontentloaded',
      });
      await options2.waitForSelector('.opt-sidebar');
      await expect(options2.getByRole('heading', { name: 'Welcome to Form Filler' })).toBeVisible();

      expect(second.externalRequests).toEqual([]);
    } finally {
      await second.context.close();
    }
  });

  test('verifies fixture suite invariants: mutation-heavy page loads smoothly and never auto-submits', async () => {
    const { context, externalRequests } = await launchExtensionContext(userDataDir);
    try {
      const page = await context.newPage();
      await page.goto(`${servers.originA}/mutation-heavy.html`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(800);
      expect(page.url()).toContain('/mutation-heavy.html');
      expect(await page.locator('#big-form input').count()).toBe(121);

      // Verify multi-step fixture loads cleanly
      await page.goto(`${servers.originA}/multistep.html`, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('#s1-name')).toBeVisible();

      // Verify site B cross-origin fixture loads cleanly
      await page.goto(`${servers.originB}/site-b.html`, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('#b-portfolio')).toBeVisible();

      expect(externalRequests).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
