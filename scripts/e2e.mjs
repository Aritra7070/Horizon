import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = 'http://127.0.0.1:5000';
const SHOTS = 'e2e-shots';
mkdirSync(SHOTS, { recursive: true });

const results = [];
let failures = 0;
function check(name, ok, extra = '') {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  — ${extra}` : ''}`);
  if (!ok) failures += 1;
}
function note(msg) {
  console.log(`      · ${msg}`);
}

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--use-fake-ui-for-media-stream'],
});

const allConsoleErrors = [];
async function newPage(label, viewport = { width: 1440, height: 940 }) {
  const context = await browser.newContext({ viewport });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const page = await context.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error') {
      const text = m.text();
      allConsoleErrors.push({ label, text });
      console.log(`[console.error:${label}]`, text.slice(0, 300));
    }
  });
  page.on('pageerror', (e) => {
    allConsoleErrors.push({ label, text: `PAGEERROR ${e.message}` });
    console.log(`[pageerror:${label}]`, e.message);
  });
  return page;
}

const shot = (page, name, opts = {}) => page.screenshot({ path: `${SHOTS}/${name}.png`, ...opts });

const countPdfPages = (buffer) => (buffer.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length;

async function qrState(page) {
  return page.evaluate(() => {
    const card = document.querySelector('.pass-card');
    const toggle = document.querySelector('[data-action="toggle-qr"]');
    const plate = document.querySelector('[data-qr-plate]');
    const clip = document.querySelector('.pass-identity-clip');
    const caption = document.querySelector('[data-qr-caption]');
    if (!card || !toggle || !plate || !clip || !caption) return null;
    const p = plate.getBoundingClientRect();
    const qrSrc = document.querySelector('[data-pass-qr]')?.src || '';
    return {
      tag: toggle.tagName,
      expanded: card.classList.contains('is-qr-expanded'),
      aria: toggle.getAttribute('aria-expanded'),
      label: toggle.getAttribute('aria-label'),
      caption: caption.textContent.trim(),
      paletteDisplay: getComputedStyle(document.querySelector('.qr-palette')).display,
      swatches: document.querySelectorAll('[data-action="qr-color"]').length,
      activeColors: Array.from(document.querySelectorAll('.qr-swatch[aria-pressed="true"]')).map((el) => el.getAttribute('data-qr-color')),
      qrSig: `${qrSrc.length}:${qrSrc.slice(-32)}`,
      qrW: Math.round(p.width),
      qrH: Math.round(p.height),
      qrLeft: Math.round(p.left),
      qrRight: Math.round(p.right),
      qrTop: Math.round(p.top),
      qrBottom: Math.round(p.bottom),
      clipH: Math.round(clip.getBoundingClientRect().height),
      clipOpacity: Number(getComputedStyle(clip).opacity),
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
    };
  });
}

async function mobileHeaderLayout(page) {
  return page.evaluate(() => {
    const inner = document.querySelector('.app-header-inner');
    const brand = document.querySelector('.app-header .brand');
    const menu = document.querySelector('.app-header .user-menu');
    if (!inner || !brand || !menu) return null;
    const i = inner.getBoundingClientRect();
    const b = brand.getBoundingClientRect();
    const m = menu.getBoundingClientRect();
    return {
      innerCenter: i.left + i.width / 2,
      innerRight: i.right,
      padRight: parseFloat(getComputedStyle(inner).paddingRight),
      brandRight: b.right,
      menuLeft: m.left,
      menuRight: m.right,
    };
  });
}

async function gotoLanding(page) {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.hero-title', { timeout: 20000 });
  await page.waitForTimeout(300);
}

async function signIn(page, email, name) {
  const ctx = page.context();
  const popupPromise = ctx.waitForEvent('page', { timeout: 20000 });
  await page.locator('.hero-cta-row [data-action="signin"]').click();
  const popup = await popupPromise;
  await popup.waitForLoadState('domcontentloaded');
  await popup.waitForTimeout(700);
  const reuse = popup.locator('li.js-reuse-account', { hasText: email });
  if ((await reuse.count()) > 0) {
    const closed = popup.waitForEvent('close', { timeout: 15000 }).catch(() => {});
    await reuse.first().click();
    await closed;
    return;
  }
  const emailInput = popup.locator('#email-input');
  if (!(await emailInput.isVisible().catch(() => false))) {
    await popup.locator('#add-account-button').click();
    await emailInput.waitFor({ state: 'visible', timeout: 5000 });
  }
  await emailInput.fill(email);
  await popup.locator('#display-name-input').fill(name);
  const closed = popup.waitForEvent('close', { timeout: 15000 }).catch(() => {});
  await popup.locator('#sign-in').click();
  await closed;
}

const waitText = (page, selector, expected, timeout = 10000) =>
  page
    .waitForFunction(
      ({ selector, expected }) => {
        const el = document.querySelector(selector);
        return !!el && (el.textContent || '').trim() === expected;
      },
      { selector, expected },
      { timeout },
    )
    .then(() => true)
    .catch(() => false);

async function textOf(page, selector) {
  return (await page.locator(selector).first().textContent().catch(() => ''))?.trim() ?? '';
}

async function waitToast(page, timeout = 6000) {
  await page.waitForSelector('.toast .toast-text', { timeout });
  return textOf(page, '.toast-root .toast:last-child .toast-text');
}

async function waitToastMatch(page, pattern, timeout = 9000) {
  try {
    await page.waitForFunction(
      (source) => {
        const re = new RegExp(source);
        return Array.from(document.querySelectorAll('.toast-root .toast-text')).some((el) =>
          re.test(el.textContent || ''),
        );
      },
      pattern.source,
      { timeout },
    );
    return true;
  } catch {
    return false;
  }
}

async function studentSignOut(page) {
  await page.locator('.user-trigger').click();
  await page.locator('[data-user-dropdown] [data-action="sign-out"]').click();
  await page.waitForSelector('.hero-title', { timeout: 15000 });
  await page.waitForTimeout(200);
}

async function registerStudent(page, { name, roll, branch, other }) {
  await page.waitForSelector('#register-form', { timeout: 15000 });
  if (name !== undefined) await page.locator('#reg-name').fill(name);
  await page.locator('#reg-roll').fill(roll);
  await page.locator('#reg-branch').selectOption(branch);
  if (other) await page.locator('#reg-branch-other').fill(other);
  await page.locator('#register-form button[type="submit"]').click();
}

async function waitPass(page) {
  await page.waitForSelector('.pass-card', { timeout: 15000 });
  await page.waitForFunction(
    () => {
      const img = document.querySelector('[data-pass-qr]');
      return !!img && img.src.startsWith('data:image/png');
    },
    null,
    { timeout: 10000 },
  );
}

const deskRow = (page, text) => page.locator('.desk-table tbody tr.attendee-row', { hasText: text });

/* ====================================================================== */
/* A. Organizer bootstraps the desk with ?setup=1                         */
/* ====================================================================== */
const org = await newPage('organizer');
await gotoLanding(org);
await shot(org, '01-landing-desktop', { fullPage: false });

await signIn(org, 'organizer@campus.edu', 'Meera Nair');
await org.waitForSelector('[data-action="unlock"]', { timeout: 15000 });
check('organizer first sign-in lands on locked setup screen', (await org.evaluate(() => document.body.dataset.view)) === 'setup');
await shot(org, '02-setup-locked');

await org.locator('[data-action="unlock"]').click();
await org.waitForSelector('[data-action="claim"]', { timeout: 10000 });
check('unlock adds ?setup=1 to URL', org.url().includes('setup=1'));
await shot(org, '03-setup-unlocked');

await org.locator('[data-action="claim"]').click();
await org.waitForSelector('.desk', { timeout: 15000 });
check('claiming access opens the organizer desk', (await org.evaluate(() => document.body.dataset.view)) === 'organizer');
check('setup param is cleaned from URL after claim', !org.url().includes('setup='));
await org.waitForSelector('.desk-empty h3', { timeout: 15000 });
check('empty guest list state shown on fresh desk', (await textOf(org, '.desk-empty h3')) === 'The guest list is empty.');
check('stats start at 0 registered', await waitText(org, '[data-stat="total"]', '0'));
await shot(org, '04-organizer-empty');

/* ====================================================================== */
/* B. Student 1 registers (with inline validation first)                  */
/* ====================================================================== */
const s1 = await newPage('student1');
await gotoLanding(s1);
await signIn(s1, 'aarav.sharma@campus.edu', 'Aarav Sharma');
await s1.waitForSelector('#register-form', { timeout: 15000 });
check('new student lands on the one-time registration form', (await s1.evaluate(() => document.body.dataset.view)) === 'register');
check('email field is locked to Google account', (await s1.locator('#reg-email').inputValue()) === 'aarav.sharma@campus.edu');
check('name prefilled from Google profile', (await s1.locator('#reg-name').inputValue()) === 'Aarav Sharma');
await shot(s1, '05-register-desktop');

// validation: empty name + bad roll
await s1.locator('#reg-name').fill('');
await s1.locator('#reg-roll').fill('x');
await s1.locator('#register-form button[type="submit"]').click();
await s1.waitForSelector('.field-error', { timeout: 4000 });
const errCount = await s1.locator('.field-error').count();
check('client validation blocks invalid name, roll and branch', errCount === 3, `errors=${errCount}`);
await shot(s1, '06-register-validation');

await registerStudent(s1, {
  name: 'Aarav Sharma',
  roll: '22cs1042',
  branch: 'Computer Science & Engineering',
});
await waitPass(s1);
check('pass view opens after registration', (await s1.evaluate(() => document.body.dataset.view)) === 'pass');
check('roll number normalised to uppercase', (await textOf(s1, '[data-pass-roll]')) === '22CS1042');
check('branch stored and displayed', (await textOf(s1, '[data-pass-branch]')) === 'Computer Science & Engineering');
const passId1 = await textOf(s1, '.pass-id .mono');
check('pass ID uses HZ26-XXX-XXX format', /^HZ26-[A-Z0-9]{3}-[A-Z0-9]{3}$/.test(passId1), passId1);
check('pass starts as Registered', (await textOf(s1, '[data-pass-status]')) === 'Registered');
check('QR code generated as data URL', await s1.locator('[data-pass-qr]').evaluate((img) => img.src.startsWith('data:image/png') && img.naturalWidth > 0));
await s1.waitForTimeout(400);
await shot(s1, '07-pass-pending');

check('organizer sees student 1 appear live', await org.locator('.desk-table tbody tr.attendee-row', { hasText: 'Aarav Sharma' }).waitFor({ timeout: 10000 }).then(() => true).catch(() => false));
check('organizer total updates to 1', await waitText(org, '[data-stat="total"]', '1'));

// reloading keeps the student on their pass (returning user cannot register again)
await s1.reload({ waitUntil: 'domcontentloaded' });
await waitPass(s1);
check('returning student lands directly on pass after reload', (await s1.locator('#register-form').count()) === 0);
check('pass ID stable across reloads', (await textOf(s1, '.pass-id .mono')) === passId1);

/* ====================================================================== */
/* C. Student 2 registers                                                  */
/* ====================================================================== */
const s2 = await newPage('student2');
await gotoLanding(s2);
await signIn(s2, 'diya.patel@campus.edu', 'Diya Patel');
await registerStudent(s2, { name: 'Diya Patel', roll: '22IT2045', branch: 'Information Technology' });
await waitPass(s2);
const passId2 = await textOf(s2, '.pass-id .mono');
check('student 2 registered with own pass ID', /^HZ26-/.test(passId2) && passId2 !== passId1, passId2);
check('organizer total updates to 2', await waitText(org, '[data-stat="total"]', '2'));

/* ====================================================================== */
/* D. Student 3 hits duplicate roll number, then registers with another   */
/* ====================================================================== */
const s3 = await newPage('student3');
await gotoLanding(s3);
await signIn(s3, 'kabir.singh@campus.edu', 'Kabir Singh');
await s3.waitForSelector('#register-form', { timeout: 15000 });
await s3.locator('#reg-roll').fill('22CS1042');
await s3.locator('#reg-branch').selectOption('Electronics & Communication');
await s3.locator('#register-form button[type="submit"]').click();
await s3.waitForSelector('.field-error', { timeout: 8000 });
const dupError = await textOf(s3, '.field-error');
check('duplicate roll number blocked with clear message', /already been registered/i.test(dupError), dupError);
await shot(s3, '08-register-duplicate-roll');
check('duplicate attempt did not create a pass', (await org.locator('.desk-table tbody tr.attendee-row').count()) === 2);

await s3.locator('#reg-roll').fill('22EC3007');
await s3.locator('#register-form button[type="submit"]').click();
await waitPass(s3);
check('student 3 registers after fixing roll number', (await textOf(s3, '[data-pass-roll]')) === '22EC3007');
check('organizer total updates to 3', await waitText(org, '[data-stat="total"]', '3'));

/* ====================================================================== */
/* E. Organizer desk: search, filters, check-in, undo, live pass update   */
/* ====================================================================== */
check('organizer pending count is 3', await waitText(org, '[data-stat="pending"]', '3'));
check('organizer checked count is 0', await waitText(org, '[data-stat="checked"]', '0'));
check('organizer result count shows 3 attendees', await waitText(org, '[data-result-count]', '3 attendees'));

// search by name
await org.locator('#desk-search').fill('diya');
await org.waitForFunction(() => document.querySelectorAll('.desk-table tbody tr.attendee-row').length === 1);
check('search by name narrows to one attendee', (await textOf(org, '.desk-table tbody tr.attendee-row')).includes('Diya Patel'));
check('result count reflects filtered search', await waitText(org, '[data-result-count]', '1 of 3'));

// search by roll number
await org.locator('#desk-search').fill('22EC3007');
await org.waitForFunction(() => {
  const rows = document.querySelectorAll('.desk-table tbody tr.attendee-row');
  return rows.length === 1 && (rows[0].textContent || '').includes('Kabir Singh');
});
check('search by roll number finds Kabir', true);
await shot(org, '09-organizer-search');

// clear search
await org.locator('[data-search-clear]').click();
await org.waitForFunction(() => document.querySelectorAll('.desk-table tbody tr.attendee-row').length === 3);
check('clear search restores all rows', true);

// filter tabs
await org.locator('[data-filter="checkedIn"]').click();
await org.waitForSelector('.desk-empty');
check('checked-in filter shows empty state before any check-ins', (await textOf(org, '.desk-empty h3')) === 'No attendees match that search.');
await org.locator('[data-filter="registered"]').click();
await org.waitForFunction(() => document.querySelectorAll('.desk-table tbody tr.attendee-row').length === 3);
check('pending filter shows all 3 pending attendees', true);
await org.locator('[data-filter="all"]').click();

// sort by name A-Z
await org.locator('[data-sort]').selectOption('name');
await org.waitForFunction(() => {
  const rows = document.querySelectorAll('.desk-table tbody tr.attendee-row');
  return rows.length === 3 && (rows[0].textContent || '').includes('Aarav Sharma');
});
check('sort by name puts Aarav first', true);
await org.locator('[data-sort]').selectOption('newest');

// mark Aarav checked in via row button
await deskRow(org, 'Aarav Sharma').locator('[data-checkin]').click();
await deskRow(org, 'Aarav Sharma').locator('.undo-btn').waitFor({ timeout: 10000 });
check('row button marks Aarav checked in', (await deskRow(org, 'Aarav Sharma').locator('.pill-checked').count()) === 1);
const toastCheck = await waitToast(org);
check('check-in toast confirms the action', /Aarav Sharma checked in/.test(toastCheck), toastCheck);
check('organizer checked count becomes 1', await waitText(org, '[data-stat="checked"]', '1'));
check('organizer pending count becomes 2', await waitText(org, '[data-stat="pending"]', '2'));

// live update on student 1's pass (no reload)
await s1.waitForSelector('.pass-card.is-checked-in', { timeout: 10000 });
check('student pass flips to Checked in live', (await textOf(s1, '[data-pass-status]')) === 'Checked in');
check('student status card flips to Checked in live', (await textOf(s1, '[data-status-pill]')) === 'Checked in');
check('student status heading updates', (await textOf(s1, '[data-status-heading]')) === "You're inside.");
check('student timeline step marked done', (await s1.locator('[data-timeline-checked].is-done').count()) === 1);
const stampOpacity = await s1.locator('.pass-stamp').evaluate((el) => getComputedStyle(el).opacity);
check('checked-in stamp visible on pass', Number(stampOpacity) > 0.9, `opacity=${stampOpacity}`);
const passToast = await waitToast(s1);
check('student sees checked-in toast', /You're checked in/.test(passToast), passToast);
await s1.waitForTimeout(1500);
await shot(s1, '10-pass-checked');

// undo check-in via row button
await deskRow(org, 'Aarav Sharma').locator('.undo-btn').click();
await deskRow(org, 'Aarav Sharma').locator('[data-checkin]').waitFor({ timeout: 10000 });
check('undo check-in flips organizer row back to pending', (await deskRow(org, 'Aarav Sharma').locator('.pill-pending').count()) === 1);
check('organizer checked count returns to 0', await waitText(org, '[data-stat="checked"]', '0'));
await s1.waitForSelector('.pass-card:not(.is-checked-in)', { timeout: 10000 });
check('student pass reverts to Registered live after undo', (await textOf(s1, '[data-pass-status]')) === 'Registered');

/* ====================================================================== */
/* F. QR scanner modal: manual lookup, pass ID, errors, check-in          */
/* ====================================================================== */
await org.locator('.desk-hero-actions [data-action="scan"]').click();
await org.waitForSelector('.modal.modal-scanner', { timeout: 8000 });
await org.waitForTimeout(500);
await shot(org, '11-scanner-idle');
note(`scanner status: ${await textOf(org, '[data-scan-status]')}`);

// unknown code
await org.locator('#manual-code').fill('HZ26-ABC-999');
await org.locator('.manual-form button[type="submit"]').click();
await org.waitForFunction(() => /No attendee matches/.test(document.querySelector('[data-scan-status]')?.textContent || ''));
check('scanner manual lookup reports unknown pass', true);

// full QR payload format
await org.locator('#manual-code').fill(`HZ26:22CS1042:${passId1}`);
await org.locator('.manual-form button[type="submit"]').click();
await org.waitForSelector('.scan-pass.is-ready', { timeout: 8000 });
check('scanner resolves full QR payload to Aarav', (await textOf(org, '.scan-pass.is-ready h3')) === 'Aarav Sharma');
await shot(org, '12-scanner-found');

// wrong pass ID for that roll
await org.locator('[data-result-action="next"]').click();
await org.waitForTimeout(300);
await org.locator('#manual-code').fill('HZ26:22CS1042:HZ26-ZZZ-ZZZ');
await org.locator('.manual-form button[type="submit"]').click();
await org.waitForFunction(() => /No attendee matches/.test(document.querySelector('[data-scan-status]')?.textContent || ''));
check('scanner rejects mismatched pass ID for a roll', true);

// check in through scanner
await org.locator('#manual-code').fill('22CS1042');
await org.locator('.manual-form button[type="submit"]').click();
await org.waitForSelector('.scan-pass.is-ready', { timeout: 8000 });
await org.locator('[data-result-action="checkin"]').click();
await org.waitForSelector('.scan-pass.is-success', { timeout: 8000 });
check('scanner shows success state after check-in', /is checked in/.test(await textOf(org, '[data-scan-status]')));
await shot(org, '13-scanner-success');
await org.waitForSelector('.modal.modal-scanner', { state: 'detached', timeout: 6000 });
check('scanner closes automatically after success', true);
await deskRow(org, 'Aarav Sharma').locator('.undo-btn').waitFor({ timeout: 8000 });
check('organizer checked count becomes 1 after scan', await waitText(org, '[data-stat="checked"]', '1'));
await s1.waitForSelector('.pass-card.is-checked-in', { timeout: 10000 });
check('student 1 pass checked in again live', (await textOf(s1, '[data-pass-status]')) === 'Checked in');

// manual lookup by pass ID for Diya, then "Not now"
await org.locator('.desk-hero-actions [data-action="scan"]').click();
await org.waitForSelector('.modal.modal-scanner', { timeout: 8000 });
await org.locator('#manual-code').fill(passId2);
await org.locator('.manual-form button[type="submit"]').click();
await org.waitForSelector('.scan-pass.is-ready', { timeout: 8000 });
check('scanner resolves pass ID without roll number', (await textOf(org, '.scan-pass.is-ready h3')) === 'Diya Patel');
await org.locator('[data-result-action="next"]').click();
await org.waitForFunction(() => document.querySelector('[data-scan-result]')?.hidden === true, null, { timeout: 5000 });
check('scanner "Not now" resets to scanning state', true);
await org.keyboard.press('Escape');
await org.waitForSelector('.modal.modal-scanner', { state: 'detached', timeout: 5000 });
check('Escape closes the scanner modal', true);

/* ====================================================================== */
/* G. Check in Diya + Kabir via desk, export CSV, clipboard               */
/* ====================================================================== */
await deskRow(org, 'Diya Patel').locator('[data-checkin]').click();
await deskRow(org, 'Diya Patel').locator('.undo-btn').waitFor({ timeout: 10000 });
check('organizer checked count becomes 2', await waitText(org, '[data-stat="checked"]', '2'));

await org.locator('#desk-search').fill('22EC3007');
await org.waitForFunction(() => document.querySelectorAll('.desk-table tbody tr.attendee-row').length === 1);
await deskRow(org, 'Kabir Singh').locator('[data-checkin]').click();
await deskRow(org, 'Kabir Singh').locator('.undo-btn').waitFor({ timeout: 10000 });
check('search + check-in works for Kabir', true);
await org.locator('[data-search-clear]').click();
await org.waitForFunction(() => document.querySelectorAll('.desk-table tbody tr.attendee-row').length === 3);
check('organizer checked count becomes 3', await waitText(org, '[data-stat="checked"]', '3'));
check('organizer pending count becomes 0', await waitText(org, '[data-stat="pending"]', '0'));
check('turnout ring reads 100%', (await textOf(org, '.rate-center strong')) === '100%');
check('recent arrivals panel lists 3 checked-in students', (await org.locator('.activity-item').count()) === 3);
await org.waitForTimeout(600);
await shot(org, '14-organizer-desk');

// filter checked in
await org.locator('[data-filter="checkedIn"]').click();
await org.waitForFunction(() => document.querySelectorAll('.desk-table tbody tr.attendee-row').length === 3);
check('checked-in filter shows all 3 checked-in rows', true);
await org.locator('[data-filter="all"]').click();

// CSV export
const [csvDownload] = await Promise.all([
  org.waitForEvent('download', { timeout: 10000 }),
  org.locator('.desk-hero-actions [data-action="export"]').click(),
]);
const csvName = csvDownload.suggestedFilename();
const csvPath = `${SHOTS}/export-${csvName}`;
await csvDownload.saveAs(csvPath);
const csvContent = readFileSync(csvPath, 'utf8');
check('CSV filename follows event slug + date', /^horizon-26-attendees-\d{4}-\d{2}-\d{2}\.csv$/.test(csvName), csvName);
check('CSV has BOM, header and 3 attendee rows', csvContent.startsWith('\ufeff') && csvContent.split('\r\n').filter(Boolean).length === 4);
check('CSV contains checked-in status and organizer email', csvContent.includes('"Checked in"') && csvContent.includes('"organizer@campus.edu"') && csvContent.includes('"22CS1042"'));

// copy invite link
await org.locator('.desk-hero-actions [data-action="copy-link"]').click();
const inviteToast = await waitToastMatch(org, /Invite link copied/);
const clip = await org.evaluate(() => navigator.clipboard.readText());
check('copy invite link copies site origin', clip === BASE && inviteToast, clip);

await org.waitForTimeout(300);
await shot(org, '15-organizer-desk-full', { fullPage: true });

/* ====================================================================== */
/* H. Student pass actions: QR focus mode, copy ID, calendar, print       */
/* ====================================================================== */
const qrCompact = await qrState(s2);
check(
  'QR toggle is an accessible button collapsed by default',
  !!qrCompact && qrCompact.tag === 'BUTTON' && !qrCompact.expanded && qrCompact.aria === 'false' && qrCompact.label === 'Enlarge QR code' && qrCompact.caption === 'Tap to enlarge' && qrCompact.paletteDisplay === 'none' && qrCompact.swatches === 5 && qrCompact.activeColors[0] === '#131311',
  JSON.stringify(qrCompact),
);
await s2.locator('[data-action="toggle-qr"]').click();
await s2.waitForTimeout(650);
const qrDesktopExpanded = await qrState(s2);
check(
  'tapping QR expands it inline on desktop',
  !!qrDesktopExpanded && qrDesktopExpanded.expanded && qrDesktopExpanded.aria === 'true' && qrDesktopExpanded.label === 'Shrink QR code' && qrDesktopExpanded.caption === 'Tap to shrink' && qrDesktopExpanded.qrW >= 260 && Math.abs(qrDesktopExpanded.qrW - qrDesktopExpanded.qrH) <= 1 && qrDesktopExpanded.paletteDisplay === 'flex' && qrDesktopExpanded.swatches === 5,
  JSON.stringify(qrDesktopExpanded),
);
check(
  'expanded QR collapses the identity block',
  !!qrDesktopExpanded && qrDesktopExpanded.clipH <= 1 && qrDesktopExpanded.clipOpacity <= 0.05,
  JSON.stringify({ clipH: qrDesktopExpanded?.clipH, clipOpacity: qrDesktopExpanded?.clipOpacity }),
);
await shot(s2, '10b-pass-qr-expanded-desktop');
await s2.locator('[data-action="toggle-qr"]').click();
await s2.waitForTimeout(650);
const qrDesktopCollapsed = await qrState(s2);
check(
  'tapping expanded QR shrinks it back',
  !!qrDesktopCollapsed && !qrDesktopCollapsed.expanded && qrDesktopCollapsed.aria === 'false' && qrDesktopCollapsed.caption === 'Tap to enlarge' && qrDesktopCollapsed.qrW <= 150 && qrDesktopCollapsed.clipH > 40 && qrDesktopCollapsed.paletteDisplay === 'none',
  JSON.stringify(qrDesktopCollapsed),
);
await s2.locator('[data-action="toggle-qr"]').focus();
await s2.keyboard.press('Enter');
await s2.waitForTimeout(650);
const qrKeyboardExpanded = await qrState(s2);
check('keyboard Enter expands the QR', !!qrKeyboardExpanded && qrKeyboardExpanded.expanded && qrKeyboardExpanded.aria === 'true', JSON.stringify(qrKeyboardExpanded));
await s2.keyboard.press('Escape');
await s2.waitForTimeout(650);
const qrEscape = await qrState(s2);
check('Escape shrinks the expanded QR', !!qrEscape && !qrEscape.expanded && qrEscape.aria === 'false' && qrEscape.caption === 'Tap to enlarge', JSON.stringify(qrEscape));

await s2.locator('[data-action="copy-id"]').click();
const copyIdToast = await waitToastMatch(s2, /Pass ID copied/);
const clipId = await s2.evaluate(() => navigator.clipboard.readText());
check('pass ID copy works', clipId === passId2 && copyIdToast, clipId);

const [icsDownload] = await Promise.all([
  s2.waitForEvent('download', { timeout: 10000 }),
  s2.locator('.pass-actions [data-action="calendar"]').click(),
]);
const icsName = icsDownload.suggestedFilename();
const icsPath = `${SHOTS}/export-${icsName}`;
await icsDownload.saveAs(icsPath);
const icsContent = readFileSync(icsPath, 'utf8');
check('calendar .ics downloaded with event details', icsName.endsWith('.ics') && icsContent.includes('BEGIN:VEVENT') && icsContent.includes('DTSTART:20261220T043000Z') && icsContent.includes("SUMMARY:HORIZON '26"));
check('calendar .ics carries pass UID', icsContent.includes(`UID:${passId2}@horizon26`));

await s2.locator('.pass-actions [data-action="copy-link"]').click();
const s2LinkToast = await waitToastMatch(s2, /Invite link copied/);
check('student invite link copy shows toast', s2LinkToast);

await s2.locator('[data-action="toggle-qr"]').click();
await s2.waitForTimeout(650);
check('QR expanded again before print test', (await s2.locator('.pass-card.is-qr-expanded').count()) === 1);
await s2.emulateMedia({ media: 'print' });
await s2.waitForTimeout(300);
const printState = await s2.evaluate(() => ({
  header: getComputedStyle(document.querySelector('.app-header')).display,
  side: getComputedStyle(document.querySelector('.pass-side')).display,
  heading: getComputedStyle(document.querySelector('.pass-heading')).display,
  cardVisibility: getComputedStyle(document.querySelector('.pass-card')).visibility,
  identityOpacity: Number(getComputedStyle(document.querySelector('.pass-identity-clip')).opacity),
  identityRows: getComputedStyle(document.querySelector('.pass-identity-clip')).gridTemplateRows,
  qrWidth: Math.round(document.querySelector('.qr-plate').getBoundingClientRect().width),
  captionLive: getComputedStyle(document.querySelector('.qr-caption-live')).display,
  captionPrint: getComputedStyle(document.querySelector('.qr-caption-print')).display,
  palette: getComputedStyle(document.querySelector('.qr-palette')).display,
}));
check('print mode hides chrome and keeps pass visible', printState.header === 'none' && printState.side === 'none' && printState.heading === 'none' && printState.cardVisibility === 'visible', JSON.stringify(printState));
check(
  'print mode restores the compact pass even when QR is expanded on screen',
  printState.identityOpacity === 1 && printState.qrWidth <= 160 && printState.captionLive === 'none' && printState.captionPrint !== 'none' && printState.palette === 'none',
  JSON.stringify({ identityOpacity: printState.identityOpacity, identityRows: printState.identityRows, qrWidth: printState.qrWidth, captionLive: printState.captionLive, captionPrint: printState.captionPrint, palette: printState.palette }),
);
await shot(s2, '16-pass-print', { fullPage: false });

// page.pdf() follows the emulated media, so keep print media active while exporting.
const printPdfA4 = await s2.pdf({ printBackground: true, preferCSSPageSize: true });
writeFileSync(`${SHOTS}/16-pass-print-a4.pdf`, printPdfA4);
const a4Pages = countPdfPages(printPdfA4);
check('print / PDF (A4) fits the pass on exactly one page', a4Pages === 1, `pages=${a4Pages}`);
const printPdfLetter = await s2.pdf({ format: 'Letter', printBackground: true });
writeFileSync(`${SHOTS}/16-pass-print-letter.pdf`, printPdfLetter);
const letterPages = countPdfPages(printPdfLetter);
check('print / PDF (Letter) fits the pass on exactly one page', letterPages === 1, `pages=${letterPages}`);
await s2.emulateMedia({ media: 'screen' });

/* ====================================================================== */
/* I. Organizer settings: live event edit, registration toggle, team      */
/* ====================================================================== */
await org.locator('.desk-header [data-action="settings"]').click();
await org.waitForSelector('.modal.modal-settings', { timeout: 8000 });
await org.waitForTimeout(300);
await shot(org, '17-settings-event');

const newVenue = 'Open Air Theatre · East Campus';
await org.locator('#set-venue').fill(newVenue);
await org.locator('#set-tagline').fill('Two days of ideas, art and adrenaline. Rain or shine.');
await org.locator('#event-form button[type="submit"]').click();
await org.waitForFunction(() => /^Saved\./.test(document.querySelector('[data-event-status]')?.textContent || ''), null, { timeout: 8000 });
check('event settings save shows success status', true);
check('organizer hero venue updates after save', await waitText(org, '[data-desk-event-venue]', newVenue));
check('student header venue updates live from Firestore', await waitText(s1, '[data-header-venue]', newVenue));
check('student pass venue card updates live', await waitText(s1, '[data-pass-venue]', newVenue));

// close registration
await org.locator('#set-open').setChecked(false, { force: true });
await org.locator('#event-form button[type="submit"]').click();
await org.waitForFunction(() => {
  const btn = document.querySelector('#event-form button[type="submit"]');
  return btn && !btn.disabled && !btn.hasAttribute('aria-busy') && !document.querySelector('#set-open')?.checked;
}, null, { timeout: 8000 });
await org.waitForTimeout(400);
await org.locator('.modal-settings .modal-actions [data-modal-close]:visible').click();
await org.waitForSelector('.modal.modal-settings', { state: 'detached', timeout: 5000 });

// new student signs in while registration is closed
const s4 = await newPage('student4');
await gotoLanding(s4);
const heroPillClosed = await s4.locator('.hero-title').waitFor({ timeout: 10000 }).then(() => true);
check('landing still loads for new visitor', heroPillClosed);
await signIn(s4, 'nia.kapoor@campus.edu', 'Nia Kapoor');
await s4.waitForSelector('.closed-card', { timeout: 15000 });
check('unregistered student sees closed notice when registration is off', (await s4.evaluate(() => document.body.dataset.view)) === 'register' && (await textOf(s4, '.closed-card h1')).includes('closed'));
check('closed card reflects updated venue live', (await textOf(s4, '.closed-card [data-reg-event-venue]')) === newVenue);
await shot(s4, '18-register-closed');

// reopen registration
await org.locator('.desk-header [data-action="settings"]').click();
await org.waitForSelector('.modal.modal-settings', { timeout: 8000 });
await org.locator('#set-open').setChecked(true, { force: true });
await org.locator('#event-form button[type="submit"]').click();
await org.waitForFunction(() => {
  const btn = document.querySelector('#event-form button[type="submit"]');
  return btn && !btn.disabled && !btn.hasAttribute('aria-busy') && document.querySelector('#set-open')?.checked === true && /^Saved\./.test(document.querySelector('[data-event-status]')?.textContent || '');
}, null, { timeout: 8000 });
await s4.waitForSelector('#register-form', { timeout: 10000 });
check('open student view switches from closed notice to form live', (await s4.locator('.closed-card').count()) === 0);
await org.locator('.modal-settings .modal-actions [data-modal-close]:visible').click();
await org.waitForSelector('.modal.modal-settings', { state: 'detached', timeout: 5000 });

// Nia registers -> 4 attendees
await registerStudent(s4, { name: 'Nia Kapoor', roll: '22AI5011', branch: 'AI & Data Science' });
await waitPass(s4);
const passId4 = await textOf(s4, '.pass-id .mono');
check('student 4 registers after reopening', (await textOf(s4, '[data-pass-roll]')) === '22AI5011');
writeFileSync(
  `${SHOTS}/e2e-state.json`,
  JSON.stringify({ pending: { name: 'Nia Kapoor', roll: '22AI5011', passId: passId4 } }, null, 2),
);
check('organizer total updates to 4', await waitText(org, '[data-stat="total"]', '4'));
check('organizer checked stays 3', await waitText(org, '[data-stat="checked"]', '3'));
check('organizer pending becomes 1', await waitText(org, '[data-stat="pending"]', '1'));
check('turnout ring reads 75%', (await textOf(org, '.rate-center strong')) === '75%');

// team tab: add co-organizer
await org.locator('.desk-header [data-action="settings"]').click();
await org.waitForSelector('.modal.modal-settings', { timeout: 8000 });
await org.locator('[data-settings-tab="team"]').click();
await org.waitForSelector('#pane-team:not([hidden])');
check('team tab lists the current organizer with YOU badge', (await org.locator('.team-row').count()) === 1 && (await textOf(org, '.team-row .you-badge')) === 'you');
await shot(org, '19-settings-team');

await org.locator('#team-add-input').fill('not-an-email');
await org.locator('#team-add-form button[type="submit"]').click();
check('invalid organizer email rejected', /valid email/.test(await textOf(org, '[data-team-status]')));
await org.locator('#team-add-input').fill('CO-ORGANIZER@campus.edu');
await org.locator('#team-add-form button[type="submit"]').click();
check('added organizer appears in list before saving', (await org.locator('.team-row').count()) === 2 && (await org.locator('.team-row', { hasText: 'co-organizer@campus.edu' }).count()) === 1);
await org.locator('#team-save-btn').click();
await org.waitForFunction(() => /Organizer list saved/.test(document.querySelector('[data-team-status]')?.textContent || ''), null, { timeout: 8000 });
check('organizer list saved with success status', (await org.locator('.team-row').count()) === 2);
await shot(org, '20-settings-team-saved');
await org.locator('.modal-settings .modal-actions [data-modal-close]:visible').click();
await org.waitForSelector('.modal.modal-settings', { state: 'detached', timeout: 5000 });

// co-organizer signs in and gets the desk
const org2 = await newPage('co-organizer');
await gotoLanding(org2);
await signIn(org2, 'co-organizer@campus.edu', 'Rohan Verma');
await org2.waitForSelector('.desk', { timeout: 15000 });
check('added co-organizer opens organizer desk', (await org2.evaluate(() => document.body.dataset.view)) === 'organizer');
check('co-organizer sees the full guest list', await waitText(org2, '[data-stat="total"]', '4'));
check('co-organizer does not see registration form', (await org2.locator('#register-form').count()) === 0);

// co-organizer removes themselves -> access lost -> back to registration form
await org2.locator('.desk-header [data-action="settings"]').click();
await org2.waitForSelector('.modal.modal-settings', { timeout: 8000 });
await org2.locator('[data-settings-tab="team"]').click();
await org2.waitForSelector('#pane-team:not([hidden])');
check('co-organizer sees self warning only after removing own email', !(await org2.locator('[data-self-warning]').isVisible()));
await org2.locator('[data-remove-email="co-organizer@campus.edu"]').click();
check('self-removal warning appears', await org2.locator('[data-self-warning]').isVisible());
await shot(org2, '21-settings-self-removal');
await org2.locator('#team-save-btn').click();
await org2.waitForSelector('#register-form', { timeout: 15000 });
check('removed co-organizer loses desk and lands on registration form', (await org2.evaluate(() => document.body.dataset.view)) === 'register');
check('removed co-organizer is told why access closed', await waitToastMatch(org2, /removed your own organizer access/));

// original organizer reopens settings and sees fresh list (1 organizer)
await org.locator('.desk-header [data-action="settings"]').click();
await org.waitForSelector('.modal.modal-settings', { timeout: 8000 });
await org.locator('[data-settings-tab="team"]').click();
await org.waitForSelector('#pane-team:not([hidden])');
check('organizer settings refetch fresh team list (1 organizer)', (await org.locator('.team-row').count()) === 1);
await org.keyboard.press('Escape');
await org.waitForSelector('.modal.modal-settings', { state: 'detached', timeout: 5000 });

/* ====================================================================== */
/* J. Mobile screenshots (390 × 844)                                       */
/* ====================================================================== */
const mOrg = await newPage('mobile-organizer', { width: 390, height: 844 });
await gotoLanding(mOrg);
await shot(mOrg, '22-mobile-landing');
await signIn(mOrg, 'organizer@campus.edu', 'Meera Nair');
await mOrg.waitForSelector('.desk', { timeout: 15000 });
await waitText(mOrg, '[data-stat="total"]', '4');
await mOrg.waitForTimeout(700);
await shot(mOrg, '23-mobile-organizer', { fullPage: true });

const mStu = await newPage('mobile-student', { width: 390, height: 844 });
await gotoLanding(mStu);
await signIn(mStu, 'aarav.sharma@campus.edu', 'Aarav Sharma');
await waitPass(mStu);
await mStu.waitForSelector('.pass-card.is-checked-in', { timeout: 10000 });
await mStu.waitForTimeout(1300);
await shot(mStu, '24-mobile-pass', { fullPage: true });
const passHeader = await mobileHeaderLayout(mStu);
check(
  'mobile pass header pins the profile menu to the right edge',
  !!passHeader &&
    Math.abs(passHeader.innerRight - passHeader.padRight - passHeader.menuRight) <= 2 &&
    passHeader.menuLeft > passHeader.innerCenter &&
    passHeader.menuLeft - passHeader.brandRight > 24,
  JSON.stringify(passHeader),
);

// mobile QR focus mode
const mQrCompact = await qrState(mStu);
check(
  'mobile QR is a button with an enlarge hint in compact state',
  !!mQrCompact && mQrCompact.tag === 'BUTTON' && !mQrCompact.expanded && mQrCompact.caption === 'Tap to enlarge' && mQrCompact.qrW >= 112 && mQrCompact.qrW <= 132,
  JSON.stringify(mQrCompact),
);
await mStu.locator('[data-action="toggle-qr"]').click();
await mStu.waitForTimeout(700);
const mQrExpanded = await qrState(mStu);
check(
  'mobile tap dramatically enlarges the QR inline',
  !!mQrExpanded && mQrExpanded.expanded && mQrExpanded.aria === 'true' && mQrExpanded.caption === 'Tap to shrink' && mQrExpanded.qrW >= 240 && Math.abs(mQrExpanded.qrW - mQrExpanded.qrH) <= 1,
  JSON.stringify(mQrExpanded),
);
check(
  'mobile expanded QR fits the viewport with no horizontal overflow',
  !!mQrExpanded && mQrExpanded.qrLeft >= 0 && mQrExpanded.qrRight <= mQrExpanded.innerWidth && mQrExpanded.scrollWidth <= mQrExpanded.innerWidth && mQrExpanded.clipH <= 1,
  JSON.stringify({ qrLeft: mQrExpanded?.qrLeft, qrRight: mQrExpanded?.qrRight, qrTop: mQrExpanded?.qrTop, qrBottom: mQrExpanded?.qrBottom, innerWidth: mQrExpanded?.innerWidth, innerHeight: mQrExpanded?.innerHeight, scrollWidth: mQrExpanded?.scrollWidth, clipH: mQrExpanded?.clipH }),
);
await shot(mStu, '24b-mobile-pass-qr-expanded', { fullPage: false });
await shot(mStu, '24c-mobile-pass-qr-expanded-full', { fullPage: true });

// QR colour picker in focus mode
check(
  'expanded QR reveals five colour swatches with Ink active',
  !!mQrExpanded && mQrExpanded.paletteDisplay === 'flex' && mQrExpanded.swatches === 5 && mQrExpanded.activeColors.length === 1 && mQrExpanded.activeColors[0] === '#131311',
  JSON.stringify({ paletteDisplay: mQrExpanded?.paletteDisplay, swatches: mQrExpanded?.swatches, activeColors: mQrExpanded?.activeColors }),
);
const inkQrSig = mQrExpanded.qrSig;
await mStu.locator('[data-action="qr-color"][data-qr-color="#c2410c"]').click();
await mStu.waitForFunction(
  (prev) => {
    const img = document.querySelector('[data-pass-qr]');
    return !!img && `${img.src.length}:${img.src.slice(-32)}` !== prev;
  },
  inkQrSig,
  { timeout: 8000 },
);
await mStu.waitForTimeout(250);
const mQrOrange = await qrState(mStu);
check(
  'choosing a colour re-renders the QR and keeps focus mode open',
  !!mQrOrange && mQrOrange.expanded && mQrOrange.aria === 'true' && mQrOrange.qrW >= 240 && mQrOrange.qrSig !== inkQrSig && mQrOrange.activeColors.length === 1 && mQrOrange.activeColors[0] === '#c2410c' && (await mStu.locator('.qr-swatch[data-qr-color="#c2410c"]').getAttribute('aria-pressed')) === 'true' && (await mStu.locator('.qr-swatch[data-qr-color="#131311"]').getAttribute('aria-pressed')) === 'false',
  JSON.stringify({ expanded: mQrOrange?.expanded, qrW: mQrOrange?.qrW, activeColors: mQrOrange?.activeColors, sigChanged: mQrOrange?.qrSig !== inkQrSig }),
);
check('chosen QR colour is saved to local storage', (await mStu.evaluate(() => localStorage.getItem('horizon.qrColor'))) === '#c2410c');
await shot(mStu, '24e-mobile-pass-qr-expanded-orange', { fullPage: false });

await mStu.locator('[data-action="toggle-qr"]').click();
await mStu.waitForTimeout(700);
const mQrCollapsed = await qrState(mStu);
check(
  'mobile second tap shrinks the QR back',
  !!mQrCollapsed && !mQrCollapsed.expanded && mQrCollapsed.aria === 'false' && mQrCollapsed.caption === 'Tap to enlarge' && mQrCollapsed.qrW <= 132 && mQrCollapsed.clipH > 40,
  JSON.stringify(mQrCollapsed),
);

// narrow 360px phone check while expanded
await mStu.setViewportSize({ width: 360, height: 740 });
await mStu.locator('[data-action="toggle-qr"]').click();
await mStu.waitForTimeout(700);
const mQr360 = await qrState(mStu);
check(
  'expanded QR fits a 360px phone without overflow',
  !!mQr360 && mQr360.expanded && mQr360.qrW >= 220 && mQr360.qrLeft >= 0 && mQr360.qrRight <= 360 && mQr360.scrollWidth <= mQr360.innerWidth && mQr360.clipH <= 1,
  JSON.stringify(mQr360),
);
await shot(mStu, '24d-mobile-pass-qr-expanded-360', { fullPage: false });
await mStu.locator('[data-action="toggle-qr"]').click();
await mStu.waitForTimeout(650);
await mStu.setViewportSize({ width: 390, height: 844 });

// QR colour preference survives a reload
await mStu.reload({ waitUntil: 'domcontentloaded' });
await waitPass(mStu);
const mQrReloaded = await qrState(mStu);
check(
  'chosen QR colour persists after reload',
  !!mQrReloaded && !mQrReloaded.expanded && mQrReloaded.paletteDisplay === 'none' && mQrReloaded.activeColors.length === 1 && mQrReloaded.activeColors[0] === '#c2410c' && mQrReloaded.qrSig !== inkQrSig,
  JSON.stringify({ expanded: mQrReloaded?.expanded, paletteDisplay: mQrReloaded?.paletteDisplay, activeColors: mQrReloaded?.activeColors, sigChanged: mQrReloaded?.qrSig !== inkQrSig }),
);

// mobile registration form
await studentSignOut(mStu);
const mStu2 = await newPage('mobile-register', { width: 390, height: 844 });
await gotoLanding(mStu2);
await signIn(mStu2, 'isha.rao@campus.edu', 'Isha Rao');
await mStu2.waitForSelector('#register-form', { timeout: 15000 });
await mStu2.waitForTimeout(400);
await shot(mStu2, '25-mobile-register', { fullPage: true });
const registerHeader = await mobileHeaderLayout(mStu2);
check(
  'mobile register header pins the profile menu to the right edge',
  !!registerHeader &&
    Math.abs(registerHeader.innerRight - registerHeader.padRight - registerHeader.menuRight) <= 2 &&
    registerHeader.menuLeft > registerHeader.innerCenter &&
    registerHeader.menuLeft - registerHeader.brandRight > 24,
  JSON.stringify(registerHeader),
);

/* ====================================================================== */
/* Summary                                                                */
/* ====================================================================== */
const realConsoleErrors = allConsoleErrors.filter(
  (e) => !/Failed to load resource.*(401|403)|FirebaseError: (Missing or insufficient permissions|No document)/i.test(e.text),
);
console.log('\n================ SUMMARY ================');
console.log(`checks: ${results.length}  passed: ${results.length - failures}  failed: ${failures}`);
if (failures > 0) {
  for (const r of results.filter((x) => !x.ok)) console.log('  FAILED:', r.name);
}
console.log(`console/page errors captured: ${allConsoleErrors.length} (unexpected: ${realConsoleErrors.length})`);
for (const e of allConsoleErrors.slice(0, 12)) console.log(`  [${e.label}] ${e.text.slice(0, 220)}`);

await browser.close();
process.exit(failures > 0 ? 1 : 0);
