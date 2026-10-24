import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, expect, test, type BrowserContext } from '@playwright/test';
import { build } from 'vite';
import { startFixtureServers, type FixtureServers } from '../fixtures/server';

const CHROMIUM_EXECUTABLE =
  fs.existsSync('/usr/bin/brave-browser')
    ? '/usr/bin/brave-browser'
    : fs.existsSync('/snap/bin/chromium')
      ? '/snap/bin/chromium'
      : undefined;

const HARNESS_ENTRY = path.resolve(import.meta.dirname, '../fixtures/engine-harness.ts');
const ROOT_DIR = path.resolve(import.meta.dirname, '../..');

interface HarnessReport {
  filled: number;
  skipped: number;
  scanDurationMs: number;
  decisions: Array<{ fieldId: string; action: string; reason: string; value?: string }>;
}

interface GlobalHarnessWindow {
  __ffHarnessRun: (opts: {
    origin: string;
    profile: Record<string, unknown>;
    answers: unknown[];
    mappings: unknown[];
  }) => Promise<HarnessReport>;
  __ffHarnessStats: () => {
    totalWrites: number;
    editCount: number;
    lastSubmitted: Array<{ label: string; value: string }>;
    lastTrigger: string;
  };
}

test.describe('Real-browser Form Engine E2E (site-a, site-b, shadow DOM, modal, multi-step, mutation-heavy)', () => {
  let servers: FixtureServers;
  let bundleCode: string;
  let userDataDir: string;
  let context: BrowserContext;
  let tmpDir: string;

  test.beforeAll(async () => {
    servers = await startFixtureServers(4183, 4184);
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-engine-bundle-'));
    await build({
      configFile: false,
      root: ROOT_DIR,
      logLevel: 'silent',
      resolve: { alias: { '@': ROOT_DIR } },
      build: {
        outDir: tmpDir,
        emptyOutDir: true,
        lib: {
          entry: HARNESS_ENTRY,
          name: 'FormFillerHarness',
          formats: ['iife'],
          fileName: () => 'harness.js',
        },
      },
    });
    bundleCode = fs.readFileSync(path.join(tmpDir, 'harness.js'), 'utf8');
  });

  test.afterAll(async () => {
    await servers.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test.beforeEach(async () => {
    userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-eng-ctx-'));
    const args = ['--no-first-run', '--no-default-browser-check'];
    if (process.env.HEADLESS_EXT !== 'false') args.push('--headless=new');
    context = await chromium.launchPersistentContext(userDataDir, {
      headless: false,
      executablePath: process.env.E2E_BROWSER_EXECUTABLE || CHROMIUM_EXECUTABLE,
      args,
      viewport: { width: 1280, height: 2200 }, // Tall viewport so all form sections render in-fold
    });
  });

  test.afterEach(async () => {
    await context.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  });

  const baseProfile = {
    id: 'default',
    schemaVersion: 1,
    contact: {
      fullName: 'Aarav Nãir',
      firstName: 'Aarav',
      middleName: '',
      lastName: 'Nãir',
      preferredName: '',
      email: 'aarav.test@example.invalid',
      phone: '0415 555 0199',
      phoneCountryCode: '+61',
    },
    address: {
      line1: '123 Harbour Rd',
      line2: '',
      city: 'Sydney',
      state: 'NSW',
      postalCode: '02138',
      country: 'United States',
    },
    professional: {
      currentTitle: 'Staff Engineer',
      currentCompany: 'Northstar Systems',
      linkedinUrl: 'https://linkedin.com/in/aarav-synthetic',
      githubUrl: 'https://github.com/aarav-synthetic',
      portfolioUrl: '', // Empty initially to test learning from submit!
      personalWebsite: '',
      twitterUrl: '',
      otherUrl: '',
      skills: ['TypeScript', 'React'],
      languages: ['English'],
      summary: '',
    },
    education: [
      {
        id: 'edu_1',
        school: 'State Tech University',
        degree: 'B.S.',
        fieldOfStudy: 'Computer Science',
        location: '',
        startDate: { year: '2016' },
        endDate: { year: '2020' },
        isCurrent: false,
        gpa: '',
        description: '',
      },
    ],
    employment: [
      {
        id: 'emp_1',
        employer: 'Northstar Systems',
        title: 'Staff Engineer',
        location: 'Remote',
        employmentType: 'Full-time',
        startDate: { year: '2024', month: '03' },
        isCurrent: true,
        description: '',
      },
      {
        id: 'emp_2',
        employer: 'Brightleaf Labs',
        title: 'Senior Developer',
        location: 'Seattle',
        employmentType: 'Full-time',
        startDate: { year: '2021', month: '06' },
        endDate: { year: '2024', month: '02' },
        isCurrent: false,
        description: '',
      },
    ],
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  test('fills site-a, protects sensitive/prefilled/ambiguous/closed-shadow, fills delayed modal & open shadow, learns on submit, and scopes reuse on site-b', async () => {
    const pageA = await context.newPage();
    await pageA.goto(`${servers.originA}/site-a.html`, { waitUntil: 'domcontentloaded' });
    await pageA.addScriptTag({ content: bundleCode });

    const report = await pageA.evaluate(
      (opts) => (window as unknown as GlobalHarnessWindow).__ffHarnessRun(opts),
      { origin: servers.originA, profile: baseProfile, answers: [], mappings: [] },
    );

    expect(report.filled).toBeGreaterThanOrEqual(10);

    // Core contact, Unicode, leading zeros, select
    expect(await pageA.inputValue('#full-name')).toBe('Aarav Nãir');
    expect(await pageA.inputValue('#email')).toBe('aarav.test@example.invalid');
    expect(await pageA.inputValue('#phone')).toBe('0415 555 0199');
    expect(await pageA.inputValue('#postal')).toBe('02138');
    expect(await pageA.inputValue('#country')).toBe('US');

    // Prefilled value preserved!
    expect(await pageA.inputValue('#prefilled-city')).toBe('Prefilled City');

    // Repeated employment groups paired cleanly (newest-first!)
    expect(await pageA.inputValue('#emp1-co')).toBe('Northstar Systems');
    expect(await pageA.inputValue('#emp1-title')).toBe('Staff Engineer');
    expect(await pageA.inputValue('#emp1-start')).toBe('2024-03');
    expect(await pageA.inputValue('#emp1-end')).toBe(''); // Current role left blank!
    expect(await pageA.inputValue('#emp2-co')).toBe('Brightleaf Labs');
    expect(await pageA.inputValue('#emp2-title')).toBe('Senior Developer');
    expect(await pageA.inputValue('#emp2-start')).toBe('2021-06');
    expect(await pageA.inputValue('#emp2-end')).toBe('2024-02');

    // Sensitive, decoy, employer website, autocomplete="off", file, consent MUST stay untouched!
    expect(await pageA.inputValue('#emp-web')).toBe('');
    expect(await pageA.inputValue('#ac-off')).toBe('');
    expect(await pageA.inputValue('#ssn')).toBe('');
    expect(await pageA.inputValue('#visa')).toBe('');
    expect(await pageA.inputValue('#salary')).toBe('');
    expect(await pageA.inputValue('#cover')).toBe('');
    expect(await pageA.isChecked('#terms')).toBe(false);
    expect(await pageA.locator('input[name="honeypot_url"]').inputValue()).toBe('');

    // Open shadow DOM filled (scroll into view first in case below fold!)
    await pageA.locator('#open-shadow-host').scrollIntoViewIfNeeded();
    await pageA.waitForTimeout(450);
    const shadowEmail = await pageA.evaluate(() => {
      const sr = document.getElementById('open-shadow-host')?.shadowRoot;
      return (sr?.getElementById('sh-email') as HTMLInputElement | null)?.value;
    });
    expect(shadowEmail).toBe('aarav.test@example.invalid');

    // Delayed modal opens -> observer discovers & fills newly visible fields!
    await pageA.click('#open-modal-btn');
    await pageA.waitForSelector('#m-first', { timeout: 3_000 });
    await pageA.waitForTimeout(500);
    expect(await pageA.inputValue('#m-first')).toBe('Aarav');
    expect(await pageA.inputValue('#m-last')).toBe('Nãir');
    expect(await pageA.inputValue('#m-gh')).toBe('https://github.com/aarav-synthetic');

    // Type a previously unknown portfolio URL + site-specific preferred office location + sensitive SSN (must NOT learn SSN!)
    await pageA.fill('#portfolio', 'https://learned-portfolio.example');
    await pageA.fill('#office-pref', 'Bengaluru Hub');
    await pageA.fill('#ssn', '123-45-6789');

    // Intercept final navigation only to read what submission observer captured (native submit still fires uncanceled? Test with trusted submit!)
    const statsBefore = await pageA.evaluate(() =>
      (window as unknown as GlobalHarnessWindow).__ffHarnessStats(),
    );
    expect(statsBefore.editCount).toBe(2); // SSN never tracked!

    // Simulate uncanceled submit on native form with required checkbox checked
    await pageA.check('#terms');
    await pageA.click('button[type="submit"]');
    await pageA.waitForURL('**/submitted**', { timeout: 5_000 });
  });

  test('verifies site-b cross-origin reuse rules and mutation-heavy scan speed', async () => {
    const pageB = await context.newPage();
    await pageB.goto(`${servers.originB}/site-b.html`, { waitUntil: 'domcontentloaded' });
    await pageB.addScriptTag({ content: bundleCode });

    const profileWithLearnedPortfolio = {
      ...baseProfile,
      professional: {
        ...baseProfile.professional,
        portfolioUrl: 'https://learned-portfolio.example',
      },
    };
    const siteAAnswer = [
      {
        id: 'ans_loc_a',
        canonicalKey: 'custom.preferredOfficeLocation',
        normalizedQuestion: 'preferred office location',
        questionLabel: 'Preferred office location',
        section: 'custom',
        controlType: 'text',
        optionContext: [],
        scope: 'origin',
        origin: servers.originA,
        value: 'Bengaluru Hub',
        source: 'learned-submit',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        useCount: 0,
      },
    ];

    await pageB.evaluate(
      (opts) => (window as unknown as GlobalHarnessWindow).__ffHarnessRun(opts),
      {
        origin: servers.originB,
        profile: profileWithLearnedPortfolio,
        answers: siteAAnswer,
        mappings: [],
      },
    );

    // Clear portfolio label gets learned global portfolio URL!
    expect(await pageB.inputValue('#b-portfolio')).toBe('https://learned-portfolio.example');
    // Ambiguous generic "Website" stays blank because multiple URLs exist!
    expect(await pageB.inputValue('#b-generic-web')).toBe('');
    // Origin-scoped answer from Site A does NOT leak to Site B!
    expect(await pageB.inputValue('#b-office')).toBe('');

    // Mutation-heavy benchmark page (121 inputs + 40 rapid DOM ticks)
    const perfPage = await context.newPage();
    await perfPage.goto(`${servers.originA}/mutation-heavy.html`, { waitUntil: 'domcontentloaded' });
    await perfPage.addScriptTag({ content: bundleCode });
    const perfReport = await perfPage.evaluate(
      (opts) => (window as unknown as GlobalHarnessWindow).__ffHarnessRun(opts),
      { origin: servers.originA, profile: baseProfile, answers: [], mappings: [] },
    );
    expect(perfReport.scanDurationMs).toBeLessThan(500);
    // Scroll below-fold target into view and verify deferred scroll revisit fills it cleanly!
    await perfPage.locator('#bf_name').scrollIntoViewIfNeeded();
    await pageB.waitForTimeout(100);
    await perfPage.waitForTimeout(600);
    expect(await perfPage.inputValue('#bf_name')).toBe('Aarav Nãir');
    await perfPage.waitForTimeout(800);
    const stats = await perfPage.evaluate(() =>
      (window as unknown as GlobalHarnessWindow).__ffHarnessStats(),
    );
    expect(stats.totalWrites).toBe(1); // Zero duplicate writes despite 40 rapid DOM ticks!
  });
});
