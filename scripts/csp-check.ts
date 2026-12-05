// Loads the built page (dist/, from `vite build`) in Playwright's WebKit
// under the app's own Content-Security-Policy (src-tauri/tauri.conf.json),
// and checks that it draws with nothing blocked. A policy that blocks a
// script, style or font would leave the app's window blank.
//
//   npx vite build && node scripts/csp-check.ts

import { readFileSync } from 'node:fs';
import { preview } from 'vite';
import { webkit } from 'playwright';

const conf = JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
const csp: string = conf.app.security.csp;
const server = await preview({
  logLevel: 'error',
  preview: { port: 1424, strictPort: true, headers: { 'Content-Security-Policy': csp } },
});
const browser = await webkit.launch();
const problems: string[] = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 780 } });
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(m.text());
  });
  page.on('pageerror', (e) => problems.push(e.message));
  await page.addInitScript(() =>
    document.addEventListener('securitypolicyviolation', (e) =>
      console.error(`blocked by the policy: ${e.blockedURI} (${e.violatedDirective})`),
    ),
  );
  await page.goto('http://localhost:1424/');
  await page.waitForSelector('.blocks', { timeout: 10000 });
  await page.evaluate(() => document.fonts.ready);
  const drawn = await page.evaluate(() => ({
    blocks: document.querySelectorAll('.block').length,
    formulas: document.querySelectorAll('.katex').length,
    codeBoxes: document.querySelectorAll('.cm-editor').length,
    katexFontsLoaded: [...document.fonts].filter((f) => f.family.includes('KaTeX') && f.status === 'loaded').length,
  }));
  console.log(`policy: ${csp}`);
  console.log(`drawn: ${JSON.stringify(drawn)}`);
  if (!drawn.blocks || !drawn.formulas || !drawn.katexFontsLoaded) problems.push('the page did not draw');

  // MathLive's field, opened on an equation and on inline math: it must draw
  // the math (its styles are its own) and take the keyboard.
  const field = async (what: string, open: () => Promise<void>) => {
    await open();
    await page.waitForSelector('math-field', { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(300);
    const f = await page.evaluate(() => {
      const mf = document.querySelector('math-field');
      const box = mf?.shadowRoot?.querySelector('.ML__latex')?.getBoundingClientRect();
      return { there: !!mf, focused: document.activeElement === mf, width: box?.width ?? 0, height: box?.height ?? 0 };
    });
    console.log(`MathLive on ${what}: ${JSON.stringify(f)}`);
    if (!f.there || !f.focused || f.width < 10 || f.height < 10) problems.push(`MathLive did not draw on ${what}`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
  };
  await field('an equation', () => page.locator('.b-eq-view').first().click());
  await field('inline math', () => page.locator('.m-inline').first().click());
  console.log(problems.length ? `problems:\n  ${problems.join('\n  ')}` : 'problems: none');
} finally {
  await browser.close();
  server.httpServer.close();
}
process.exitCode = problems.length ? 1 : 0;
