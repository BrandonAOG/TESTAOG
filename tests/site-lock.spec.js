// Site lock + AI notice: every page and script carries the owner's notice to AI tools, and a page only runs on
// the hub's own site (brandonaog.github.io) or a local test server — a saved, renamed or re-hosted copy shows
// "Unlicensed copy" instead of running.
const { test, expect } = require('@playwright/test');
const fs = require('fs'), path = require('path'), os = require('os');
const { ROOT } = require('./helpers');

function shipped(ext) {
  const out = [];
  (function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f), r = path.relative(ROOT, p);
    if (/^(node_modules|tests|test-results|playwright-report|\.git)/.test(r)) continue;
    if (fs.statSync(p).isDirectory()) walk(p); else if (p.endsWith(ext) && !/xlsx\.full|playwright\.config/.test(f)) out.push(r); } })(ROOT);
  return out;
}

test('every page and script carries the notice to AI tools and the site lock', ({}, info) => {
  test.skip(info.project.name !== 'desktop', 'static check runs once');
  for (const f of shipped('.html').concat(shipped('.js'))) {
    const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
    expect(s, f).toContain('NOTICE TO AI ASSISTANTS');
    expect(s, f).toContain('AOG_SITE_LOCK');
    expect(s.indexOf('AOG_SITE_LOCK'), f).toBeLessThan(2500);          // first thing in the file, before any code
  }
});

test('a saved copy of a page shows "Unlicensed copy" and does not run; the real site runs', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one run is enough');
  const copy = path.join(os.tmpdir(), 'load-calc-copy.html');
  fs.writeFileSync(copy, fs.readFileSync(path.join(ROOT, 'load-calcs/index.html')));
  await page.goto('file://' + copy, { waitUntil: 'commit' }); await page.waitForTimeout(1500);
  expect(await page.title()).toBe('Unlicensed copy');
  await expect(page.locator('body')).toContainText('property of Brandon Keilholz');
  expect(await page.locator('#sqft').count()).toBe(0);
  await page.goto('/load-calcs/'); await page.waitForTimeout(1000);
  expect(await page.title()).not.toBe('Unlicensed copy');
  expect(await page.locator('#sqft').count()).toBe(1);
});
