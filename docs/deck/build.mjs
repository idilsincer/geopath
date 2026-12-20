import { chromium } from 'playwright-core';
import path from 'node:path';

const deck = 'file://' + path.resolve('docs/deck/deck.html');
const browser = await chromium.launch({
  executablePath: '/usr/bin/brave',
  headless: true,
  args: ['--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
const errors = [];
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});

await page.goto(deck, { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(1200);

const check = await page.evaluate(() => {
  const bad = [];
  document.querySelectorAll('.slide').forEach((el, i) => {
    const t = el.innerText || '';
    if (/(class=|<\/?span|<\/?div|style=")/.test(t)) bad.push(i + 1);
  });
  return { bad, slides: document.querySelectorAll('.slide').length };
});
if (check.bad.length) console.error('Leaked markup on slides:', check.bad);
console.log(`${check.slides} slides · ${errors.length} browser errors`);

await page.pdf({
  path: 'docs/GEOPATH-ilerleme-sunumu.pdf',
  width: '1280px',
  height: '720px',
  printBackground: true,
  margin: { top: '0', bottom: '0', left: '0', right: '0' },
  preferCSSPageSize: true,
});
console.log('wrote docs/GEOPATH-ilerleme-sunumu.pdf');
await browser.close();
if (errors.length || check.bad.length) process.exit(1);
