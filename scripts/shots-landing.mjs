import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5000';
const SHOTS = 'e2e-shots';
mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch({ executablePath: CHROME, headless: true });

async function scrollThrough(page, step = 420) {
  await page.evaluate(async (stepPx) => {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const height = document.documentElement.scrollHeight;
    for (let y = 0; y <= height; y += stepPx) {
      window.scrollTo(0, y);
      await sleep(160);
    }
    window.scrollTo(0, height);
    await sleep(400);
  }, step);
}

async function audit(page, label) {
  const info = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    scrollHeight: document.documentElement.scrollHeight,
    hiddenReveals: document.querySelectorAll('.reveal:not(.is-visible)').length,
    totalReveals: document.querySelectorAll('.reveal').length,
    brokenFonts: Array.from(document.fonts).filter((f) => f.status === 'error').map((f) => f.family),
  }));
  console.log(`${label}:`, JSON.stringify(info));
  return info;
}

/* ---------------- Desktop ---------------- */
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 940 } });
  const page = await ctx.newPage();
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.hero-title', { timeout: 20000 });
  await page.waitForTimeout(1300);
  await page.screenshot({ path: `${SHOTS}/landing-hero.png` });

  await scrollThrough(page);
  const sections = [
    ['how', '#how'],
    ['event', '#event'],
    ['venue', '#venue'],
    ['faq', '#faq'],
    ['final', '.final-cta'],
  ];
  for (const [name, selector] of sections) {
    await page.locator(selector).scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${SHOTS}/landing-${name}.png` });
  }
  await audit(page, 'desktop');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/landing-full.png`, fullPage: true });
  await ctx.close();
}

/* ---------------- Mobile ---------------- */
{
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.hero-title', { timeout: 20000 });
  await page.waitForTimeout(1300);
  await page.screenshot({ path: `${SHOTS}/landing-mobile-hero.png` });
  await scrollThrough(page, 360);
  await audit(page, 'mobile');
  await page.screenshot({ path: `${SHOTS}/landing-mobile-full.png`, fullPage: true });
  await ctx.close();
}

await browser.close();
