// Site Plan Annotator — reading the scale off a drawing whose text is pen strokes, not letters (v3.1.6).
// Brandon (30 Nov 2026): a Banks Engineering survey (1" = 30') didn't auto-detect — AutoCAD drew all its lettering
// as lines, so the PDF has no text to read. OCR now reads the drawing; these checks cover the part that turns OCR's
// word boxes into a scale (the OCR itself downloads from a CDN, so it isn't run here).
const { test, expect } = require('@playwright/test');
const { open } = require('./helpers');
const W = (text, x0, y0, x1, y1) => ({ text, bbox: { x0, y0, x1, y1 } });

test('a written scale and a bar scale are both read from OCR word boxes', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'once');
  expect(await open(page, '/site-annotator/', { settle: 1200 })).toEqual([]);
  const r = await page.evaluate((W) => {
    const w = (t, a, b, c, d) => ({ text: t, bbox: { x0: a, y0: b, x1: c, y1: d } });
    // the survey, as OCR read it at 300 DPI: bar labels 15' 0 15' 30' (10 px/ft) and the title block's 1"=30'
    const bar = [w("15'", 285, 541, 330, 576), w('0', 439, 547, 458, 577), w("15'", 584, 544, 630, 578), w("30'", 727, 541, 780, 576)];
    const title = [w('1"=30\'', 4475, 3186, 4541, 3203)];
    const noise = [w('LOT', 1000, 900, 1050, 930), w('50', 1060, 900, 1090, 930), w('15.38\'', 3451, 808, 3522, 833)];
    return { both: _ocrScaleFromWords(bar.concat(title, noise)), barOnly: _ocrScaleFromWords(bar.concat(noise)), none: _ocrScaleFromWords(noise) };
  });
  expect(r.both.note).toMatchObject({ fpi: 30, unit: 'ft' });
  expect(r.barOnly.note).toBeNull();
  expect(Math.abs(r.barOnly.bar.pxPerUnit - 10) / 10).toBeLessThan(0.03);   // 300 DPI ÷ 10 px/ft = 30 ft per inch
  expect(r.none).toEqual({ note: null, bar: null });
});
