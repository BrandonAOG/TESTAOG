// Property Lookup — Sarasota County's zoning layer still labels land OUE-1 / OUE-2, districts the current UDC
// replaced (OUE-1 → OUE, OUE-2 → RE-1). Brandon (30 Nov 2026), 8101 Coash Rd: "OUE-1 is not one of Sarasota
// County's districts". The card now names the old code, the district that replaced it, and shows its setbacks.
const { test, expect } = require('@playwright/test');
const { open } = require('./helpers');

test('old Sarasota estate codes get today\'s district and setbacks', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'once');
  expect(await open(page, '/property-lookup/', { settle: 1200 })).toEqual([]);
  const r = await page.evaluate(async () => { await _sbLoad(); const o = {};
    for (const c of ['OUE-1', 'OUE-1/PUD', 'OUE-2']) { const d = document.createElement('div'); d.innerHTML = renderSetbacks('', 'Sarasota', c); o[c] = d.textContent.replace(/\s+/g, ' '); }
    return o; });
  expect(r['OUE-1']).toContain('reported the old code OUE-1'); expect(r['OUE-1']).toContain('replaced it with OUE');
  expect(r['OUE-1']).toContain('OUE (residential, conventional)'); expect(r['OUE-1']).not.toContain('not one of');
  expect(r['OUE-1/PUD']).toContain('replaced it with OUE');
  expect(r['OUE-2']).toContain('replaced it with RE-1'); expect(r['OUE-2']).toContain('RE-1 (residential)');
});

test('a district the code prints in two rows is called that, not a "category"', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'once');
  expect(await open(page, '/property-lookup/', { settle: 1200 })).toEqual([]);
  const r = await page.evaluate(async () => { await _sbLoad(); const o = {};
    for (const c of ['OUE', 'RE-1', 'RSF-2']) { const d = document.createElement('div'); d.innerHTML = renderSetbacks('', 'Sarasota', c); o[c] = d.textContent.replace(/\s+/g, ' '); }
    return o; });
  for (const c of ['OUE', 'RE-1', 'RSF-2']) { expect(r[c]).toContain(c + ' has more than one set of standards'); expect(r[c]).not.toContain('category'); }
  expect(r.OUE).toContain('a house uses the residential row');
  expect(r['RSF-2']).not.toContain('residential row');
});
