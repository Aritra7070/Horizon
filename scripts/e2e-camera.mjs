import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import QRCode from 'qrcode';

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = 'http://127.0.0.1:5000';
const SHOTS = 'e2e-shots';
mkdirSync(SHOTS, { recursive: true });

const state = JSON.parse(readFileSync(`${SHOTS}/e2e-state.json`, 'utf8'));
const { name, roll, passId } = state.pending;
const payload = `HZ26:${roll}:${passId}`;

/* Build a Y4M clip of the student's QR on a white card so Chrome's fake camera can serve it. */
const qr = QRCode.create(payload, { errorCorrectionLevel: 'M' });
const size = qr.modules.size;
const W = 640;
const H = 480;
const quiet = 4;
const total = size + quiet * 2;
const scale = Math.floor((Math.min(W, H) * 0.84) / total);
const qrPx = total * scale;
const left = Math.floor((W - qrPx) / 2);
const top = Math.floor((H - qrPx) / 2);
const Y = Buffer.alloc(W * H, 232);
for (let my = 0; my < size; my++) {
  for (let mx = 0; mx < size; mx++) {
    if (!qr.modules.data[my * size + mx]) continue;
    const x0 = left + (mx + quiet) * scale;
    const y0 = top + (my + quiet) * scale;
    for (let dy = 0; dy < scale; dy++) {
      Y.fill(16, (y0 + dy) * W + x0, (y0 + dy) * W + x0 + scale);
    }
  }
}
const U = Buffer.alloc((W / 2) * (H / 2), 128);
const V = Buffer.alloc((W / 2) * (H / 2), 128);
const header = Buffer.from(`YUV4MPEG2 W${W} H${H} F30:1 Ip A1:1 C420jpeg\n`);
const frame = Buffer.concat([Buffer.from('FRAME\n'), Y, U, V]);
const frames = Buffer.concat(Array.from({ length: 6 }, () => frame));
const y4mPath = resolve(`${SHOTS}/fake-camera-qr.y4m`);
writeFileSync(y4mPath, Buffer.concat([header, frames]));
console.log(`QR payload: ${payload} | modules: ${size} | scale: ${scale}px | clip: ${y4mPath}`);

const results = [];
let failures = 0;
function check(label, ok, extra = '') {
  results.push({ label, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? `  — ${extra}` : ''}`);
  if (!ok) failures += 1;
}

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: [
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    `--use-file-for-fake-video-capture=${y4mPath}`,
  ],
});
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 940 } });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.hero-title', { timeout: 20000 });

  const popupPromise = context.waitForEvent('page', { timeout: 20000 });
  await page.locator('.hero-cta-row [data-action="signin"]').click();
  const popup = await popupPromise;
  await popup.waitForLoadState('domcontentloaded');
  await popup.waitForTimeout(700);
  const reuse = popup.locator('li.js-reuse-account', { hasText: 'organizer@campus.edu' });
  const closed = popup.waitForEvent('close', { timeout: 15000 }).catch(() => {});
  await reuse.first().click();
  await closed;

  await page.waitForSelector('.desk', { timeout: 15000 });
  await page.waitForFunction(
    () => (document.querySelector('[data-stat="total"]')?.textContent || '').trim() === '4',
    null,
    { timeout: 10000 },
  );
  check('organizer opens desk with 4 registered students', true);

  await page.locator('.desk-hero-actions [data-action="scan"]').click();
  await page.waitForSelector('.modal.modal-scanner', { timeout: 8000 });

  // The fake camera feeds the QR in at 30fps, so the scanner may detect it before the stage even shows as live.
  const found = await page
    .waitForSelector('.scan-pass.is-ready', { timeout: 20000 })
    .then(() => true)
    .catch(() => false);
  check('fake camera stream is served as video input', await page.evaluate(async () => (await navigator.mediaDevices.enumerateDevices()).some((d) => d.kind === 'videoinput' && d.label.length > 0)));
  check('camera scan decodes the QR and finds the student', found);
  if (found) {
    const foundName = (await page.locator('.scan-pass.is-ready h3').textContent())?.trim();
    check('decoded QR resolves to the right pending attendee', foundName === name, foundName);
    const status = (await page.locator('[data-scan-status]').textContent())?.trim();
    check('scanner reports pass recognised', status === 'Pass recognised. Confirm below to check in.', status);
    await page.waitForTimeout(450);
    await page.screenshot({ path: `${SHOTS}/26-scanner-camera-found.png` });
    await page.locator('[data-result-action="checkin"]').click();
    const success = await page
      .waitForSelector('.scan-pass.is-success', { timeout: 10000 })
      .then(() => true)
      .catch(() => false);
    check('camera flow checks the student in', success);
    if (success) {
      await page.waitForTimeout(350);
      await page.screenshot({ path: `${SHOTS}/27-scanner-camera-success.png` });
      await page.waitForSelector('.modal.modal-scanner', { state: 'detached', timeout: 8000 });
      const settled = await page
        .waitForFunction(
          () =>
            (document.querySelector('[data-stat="checked"]')?.textContent || '').trim() === '4' &&
            (document.querySelector('[data-stat="pending"]')?.textContent || '').trim() === '0',
          null,
          { timeout: 10000 },
        )
        .then(() => true)
        .catch(() => false);
      check('desk stats settle at 4 checked in / 0 pending', settled);
      check('turnout ring reads 100%', ((await page.locator('.rate-center strong').textContent()) || '').trim() === '100%');
      check('student Nia now has a checked-in row', (await page.locator('.desk-table tbody tr.attendee-row', { hasText: name }).locator('.pill-checked').count()) === 1);
      await page.waitForTimeout(900);
      await page.screenshot({ path: `${SHOTS}/28-organizer-desk-all-checked-in.png` });
    }
  }
} finally {
  await browser.close();
}
console.log(`\ncamera checks: ${results.length}  passed: ${results.filter((r) => r.ok).length}  failed: ${failures}`);
process.exit(failures > 0 ? 1 : 0);
