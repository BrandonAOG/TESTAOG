// Load Calcs — on a computer, after ⤒ LOAD opens a job PDF, the next save opens Save As in the SAME folder (v3.1.6).
// Brandon (Nov 2026): "when loading a PDF that was exported, can the save PDF open to the same page [folder] it was loaded from?"
const { test, expect } = require('@playwright/test');
const { open } = require('./helpers');

test('a loaded job saves back to its own folder; a new job uses the remembered one', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'computer only');
  await page.addInitScript(() => {
    window.__saves = [];
    window.showSaveFilePicker = async (o) => { window.__saves.push(o); return { createWritable: async () => ({ write: async () => {}, close: async () => {} }) }; };
  });
  expect(await open(page, '/load-calcs/', { settle: 1200 })).toEqual([]);
  const r = await page.evaluate(async () => {
    document.getElementById('j_co').value = 'Test Co';
    const job = new File([ '%PDF-1.4\n' + aogPdfPayload() + '\n%%EOF' ], 'Smith job.pdf', { type: 'application/pdf' });
    const fakeHandle = { kind: 'file', name: 'Smith job.pdf', getFile: async () => job };
    window.showOpenFilePicker = async (o) => { window.__openOpts = o; return [fakeHandle]; };
    window.AOGConfirm = () => Promise.resolve(true);
    aogLoadPick(); await new Promise(res => setTimeout(res, 600));
    downloadBlob(new Blob(['x'], { type: 'application/pdf' }), 'Load Calc.pdf'); await new Promise(res => setTimeout(res, 50));
    const afterLoad = window.__saves[0];
    aogResetJob(); downloadBlob(new Blob(['x'], { type: 'application/pdf' }), 'Load Calc.pdf'); await new Promise(res => setTimeout(res, 50));
    const afterNew = window.__saves[1];
    return { openId: window.__openOpts && window.__openOpts.id, sameFolder: afterLoad.startIn === fakeHandle, loadHasId: 'id' in afterLoad,
             newId: afterNew.id, newStartIn: 'startIn' in afterNew, name: afterLoad.suggestedName };
  });
  expect(r).toEqual({ openId: 'aog-loadcalc-jobs', sameFolder: true, loadHasId: false, newId: 'aog-loadcalc-jobs', newStartIn: false, name: 'Load Calc.pdf' });
});

test('phones keep the plain file box', async ({ page }) => {
  test.skip(test.info().project.name === 'desktop', 'phones');
  expect(await open(page, '/load-calcs/', { settle: 1000 })).toEqual([]);
  expect(await page.evaluate(() => aogCanPickFiles())).toBe(false);
});
