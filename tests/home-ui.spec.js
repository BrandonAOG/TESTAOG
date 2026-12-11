// Home screen: density pass, calmer background, no footer overlap, and hold-and-drag
// favorites reordering. Static source checks — no browser needed.
const { test, expect } = require('@playwright/test');
const fs = require('fs'), path = require('path');
const { ROOT } = require('./helpers');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

test.beforeEach(({}, info) => test.skip(info.project.name !== 'desktop', 'static checks run once'));

test('background animation is dialed back so it stops competing with content', () => {
  const s = read('index.html');
  expect(s).toMatch(/#bg-canvas\s*\{[^}]*opacity:\s*0\.\d+/);
});

test('caching toast reserves footer clearance only while it is showing', () => {
  const s = read('index.html');
  expect(s).toContain("classList.add('caching-active')");
  expect(s).toContain("classList.remove('caching-active')");
  expect(s).toMatch(/body\.caching-active \.footer\s*\{[^}]*margin-bottom/);
});

test('favorites hold-and-drag reorder is wired and persists order', () => {
  const s = read('index.html');
  expect(s).toContain('FAVORITES HOLD-AND-DRAG REORDER');
  // long-press pickup + scroll lock while dragging
  expect(s).toMatch(/setTimeout\(function\(\)\{\s*pickUp\(card\)/);
  expect(s).toContain('fav-dragging');
  // new order is read from the DOM and saved
  expect(s).toMatch(/saveFavs\(order\)/);
  // the hint appears when there are 2+ favorites
  expect(s).toContain('hold & drag');
  // iOS long-press link preview must be suppressed, or the hold can't start a drag
  expect(s).toMatch(/\.card-group\[data-group="favorites"\] \.form-card \{[^}]*-webkit-touch-callout:\s*none/);
  // the browser's native link-drag must be disabled (it was hijacking the reorder)
  expect(s).toMatch(/-webkit-user-drag:\s*none/);
  expect(s).toContain("setAttribute('draggable', 'false')");
  expect(s).toMatch(/addEventListener\('dragstart'/);
});

test('favorites have up/down reorder arrows that persist the new order', () => {
  const s = read('index.html');
  expect(s).toContain('function moveFav(');
  expect(s).toContain('function addMoveControls(');
  expect(s).toMatch(/\.fav-move-btn\s*\{/);        // the arrow buttons are styled
  expect(s).toContain("'Move up'");
  expect(s).toContain("'Move down'");
});

test("the 'Select a Category' label is hidden (density pass)", () => {
  const s = read('index.html');
  expect(s).toMatch(/\.forms-section-label\s*\{\s*display:\s*none/);
});

test('the update window fits the screen with a long list of changes, and the list scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });   // an iPhone with Safari's bars showing
  await page.goto('/'); await page.waitForTimeout(500);
  await page.evaluate(() => {
    const list = document.getElementById('update-toast-changelog'); list.innerHTML = '';
    for (let i = 0; i < 12; i++) { const li = document.createElement('li'); li.textContent = 'A long change line number ' + i + ' — ' + 'words '.repeat(40); list.appendChild(li); }
    document.getElementById('update-toast').classList.add('visible');
  });
  await page.waitForTimeout(700);   // after the slide-in
  const r = await page.evaluate(() => {
    const t = document.getElementById('update-toast'), list = document.getElementById('update-toast-changelog');
    const box = t.getBoundingClientRect(), btn = document.getElementById('update-reload-btn').getBoundingClientRect();
    list.scrollTop = 400;
    return { top: box.top, bottom: box.bottom, h: innerHeight, btnBottom: btn.bottom, scrolls: list.scrollHeight > list.clientHeight + 20, moved: list.scrollTop > 0 };
  });
  expect(r.top).toBeGreaterThanOrEqual(0);           // the title is on the screen
  expect(r.bottom).toBeLessThanOrEqual(r.h);
  expect(r.btnBottom).toBeLessThanOrEqual(r.h);      // Update Now stays reachable
  expect(r.scrolls).toBe(true);
  expect(r.moved).toBe(true);                        // the list itself scrolls
});
