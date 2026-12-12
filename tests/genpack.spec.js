// GenPack (v3.1.7): the walk-through parser, the rules it runs, the package screen,
// and the hand-off that fills the hub forms. Fixtures come from Eric's kit (12/9/26).
const { test, expect } = require('@playwright/test');
const fs = require('fs'), path = require('path'), vm = require('vm');
const { ROOT, open, useLocalLibs } = require('./helpers');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

function rules() {
  const ctx = {}; vm.createContext(ctx);
  vm.runInContext(read('genpack/genpack-rules.js'), ctx);
  ctx.GenPack.useSheet(JSON.parse(read('genpack/genpack-sheet.json')));
  return ctx.GenPack;
}

// The example walk-through from Eric's script (03_Walk-Through_Script.md), as spoken.
const EXAMPLE = `Address 1234 Example Lane, Naples. Customer Smith. Jurisdiction City of Naples. HOA: yes.
Generator Generac 26 kW, air-cooled. Fuel: propane. Tank: new, one 500 gallon, underground, standard dome. Switches: one 200 amp ASE. Load management: two modules.
Service 200 amp. Panel Square D, inside the garage, same wall as the meter. Conduit from the meter to the panel goes up into the wall. Utility comes from the left side. Hose bib under the meter, about two feet to the right. Range electric, oven electric, dryer electric, water heater electric. Not on the schedule: hurricane shutters. Managed loads: both A/C units.
Switch space thirty-two inches wide, forty inches tall, right of the meter. LB access clear.
Generator spot: back of the house, exhaust facing along the wall. To the house wall eighteen inches. Nearest window six feet. Nearest door twelve feet. Soffit vent eight feet. AC units five feet. Gas meter none. Pool equipment fifteen feet. Property line twelve feet. Easement: none. Waterfront: no. Ground: grass. Flood zone: no.
Wire run: underground, forty-five feet, two nineties. Crosses sidewalk.
E-stop on the generator side of the garage wall, run ten feet.
Tank spot in the side yard. To the house twelve feet. Property line ten feet. Nearest window or door fifteen feet. AC unit twenty feet. Sixty feet underground poly, two nineties.
Note: side gate is locked, code with the homeowner. Sprinkler lines along the fence.
End of walk-through.`;

test.describe('rules (no browser)', () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== 'desktop', 'node checks run once'));

  test('the red (must-say) items: tank only for propane, E-stop only for the City of Naples', () => {
    const G = rules();
    const base = G.requiredFor({});
    ['address', 'hoa', 'lmModules', 'swWidth', 'swSide', 'lbAccess', 'genSpot', 'runType'].forEach(k => expect(base).toContain(k));
    expect(base).not.toContain('tankSpot'); expect(base).not.toContain('estopLoc');
    expect(G.requiredFor({ fuel: 'lp' })).toEqual(expect.arrayContaining(['tankNew', 'tankGal', 'tankPlace', 'tankSpot', 'tankToHouseFt', 'tankPropLineFt']));
    expect(base).not.toContain('swRunFt');   // the sheet's length stands unless a Switch run is said
    expect(G.parseScript('LB access clear. Switch run six feet from the meter.').v.swRunFt).toBe(6);
    expect(G.parseScript('Switch run: about twelve feet.').v.swRunFt).toBe(12);
    expect(G.requiredFor({ fuel: 'ng' })).not.toContain('tankSpot');
    expect(G.requiredFor({ jurisdiction: 'City of Naples' })).toContain('estopLoc');
    expect(G.requiredFor({ jurisdiction: 'Collier County (Naples)' })).not.toContain('estopLoc');
  });

  test('Kohler / EverX step: EverX is read as the Kohler family, with its separate control run and backed-up panel', () => {
    const G = rules();
    const v = G.parseScript('Generator EverX 20 kW, air-cooled. Control run: separate three quarter inch conduit, underground, forty-five feet. Backed-up panel for the charger: Panel A. End of walk-through.').v;
    expect([v.genBrand, v.genModel, v.genKw]).toEqual(['Kohler', 'EverX', 20]);
    expect(v.controlRun).toMatch(/separate 3 quarter inch conduit, underground, 45 feet/);
    expect(v.backedUpPanel).toBe('Panel A');
  });

  test('spoken numbers become digits', () => {
    const G = rules();
    expect(G.wordsToDigits('forty-five feet')).toBe('45 feet');
    expect(G.wordsToDigits('one 500 gallon')).toBe('1 500 gallon');
    expect(G.wordsToDigits('one five hundred gallon')).toBe('1 500 gallon');
    expect(G.wordsToDigits('two hundred amp service')).toBe('200 amp service');
    expect(G.wordsToDigits('three and a half feet')).toBe('3.5 feet');
    expect(G.wordsToDigits('one thousand gallon, 1,000 gallon')).toBe('1000 gallon, 1000 gallon');
  });

  test("Eric's example walk-through is read the way the script says", () => {
    const G = rules(); const { v } = G.parseScript(EXAMPLE);
    expect(v).toMatchObject({
      address: '1234 Example Lane, Naples', customer: 'Smith', jurisdiction: 'City of Naples', hoa: 'yes',
      genBrand: 'Generac', genKw: 26, cooling: 'air', fuel: 'lp',
      tankNew: 'new', tankCount: 1, tankGal: '500', tankPlace: 'UG', dome: 'standard',
      swCount: '1', swAmps: '200', swType: 'ASE', lmModules: 2, svcAmps: '200',
      panelBrand: 'Square D', panelLoc: 'inside', meterConduit: 'wall', utilitySide: 'left', workspace: 'hose bib',
      swWidth: 32, swHeight: 40, swSide: 'right', lbAccess: 'clear',
      toHouseIn: 18, windowFt: 6, doorFt: 12, propLineFt: 12, easement: 'none',
      runType: 'underground', runFt: 45, runNineties: 2, crosses: 'sidewalk', estopFt: 10,
      tankToHouseFt: 12, tankPropLineFt: 10, gasPolyFt: 60, managedLoads: 'both A/C units', notOnSchedule: 'hurricane shutters'
    });
    // Eric: "pick gas isometric LP-15 (500 gal underground, standard dome) with 60 ft of poly"
    expect(G.isoPick(v).name).toBe('AC LP-15 500g Underground Tank - Standard Dome - Underground Poly');
    // "flag the hose bib under the meter and the City of Naples screening rule"
    const checks = G.codeChecks(v);
    expect(checks.some(c => c.result === 'warn' && /Working space/.test(c.rule) && /hose bib/.test(c.found))).toBe(true);
    expect(checks.some(c => c.result === 'confirm' && c.area === 'City of Naples' && /^Screening$/.test(c.rule))).toBe(true);
    // "size the Gen-Pro cable and conduit for 26 kW": Generator wire sizing → 1/0 AL → Gen-Pro 1/0 AL in 2"
    const w = G.wireFor({ ...v, wireMethod: 'Gen-Pro', wireMat: 'AL' });
    expect([w.genpro, w.conduit]).toEqual(['1/0 AL', '2"']);
  });

  test('Hideaway / Barfield fixtures run through the sheet: 28 kW LP, 500 gal underground tank', () => {
    const G = rules();
    const v = { genBrand: 'Generac', genKw: 28, cooling: 'air', fuel: 'lp', tankNew: 'new', tankGal: '500', tankPlace: 'UG', dome: 'standard', tankCount: 1,
      runFt: 130, runType: 'underground', swCount: '2', swAmps: '200', svcAmps: '400', meterType: 'meter main',
      jurisdiction: 'City of Marco Island', bfe: 8, gradeElev: 5, standFt: 5, toHouseIn: 18, windowFt: 5, doorFt: 8, tankToHouseFt: 12, tankPropLineFt: 15, gasPolyFt: 120 };
    expect(G.fullLoadBtu(v)).toBe(363255);                                   // Product specs: 3.97 gal/hr × 91,500
    const gp = G.wireFor({ ...v, wireMethod: 'Gen-Pro', wireMat: 'AL' });
    expect([gp.genpro, gp.conduit, gp.breaker]).toEqual(['1/0 AL', '2"', '125 A']);   // Hideaway: Gen-Pro 1/0 AL in 2"
    const cu = G.wireFor({ ...v, wireMethod: 'THHN', wireMat: 'CU' });
    expect([cu.conductor, cu.egc, cu.conduit]).toEqual(['#1', '#6 CU', '1-1/2"']);    // Hideaway: 3-#1 CU + #6 CU ground
    const gas = G.gasPickList(v).map(l => [l.qty, l.size, l.part].join(' | '));
    expect(gas).toContain('2 | Nylon-coated stranded steel, 5/16" | Hold-down cable');
    expect(gas).toContain('4 | Helical anchor | Helical anchor');
    expect(gas).toContain('8 | 5/16" | U-bolt wire rope clamp');
    expect(gas).toContain('1 | Magnesium | Sacrificial anode bag');
    // 120 ft of poly is past the 10 psi PE table (the sheet keeps LP rows to 30-100 ft): flagged, not guessed
    const poly = G.gasLegs(v).legs.find(l => /poly/.test(l.leg));
    expect(poly.size).toBeNull();
    const checks = G.codeChecks(v);
    expect(checks.some(c => c.area === 'Marco Island' && /Yard encroachment/.test(c.rule))).toBe(true);
    expect(checks.find(c => /^Openings in walls$/.test(c.rule)).result).toBe('pass');
    expect(checks.find(c => /Building and property line/.test(c.rule) && /underground/.test(c.applies)).result).toBe('pass');
    expect(checks.some(c => c.area === 'Collier County')).toBe(false);       // Marco Island is its own city
  });

  test('sheet values: switch sizing, Kohler, parallel 60 kW, long-run voltage drop, 1,000 gal tank', () => {
    const G = rules();
    const sw = G.switchFor({ swAmps: '200', swCount: '1' });
    expect([sw.cu, sw.al, sw.meterConduit]).toEqual(['2/0', '4/0', '2"']);          // one 200 A switch: 2/0 CU or 4/0 AL
    const sw2 = G.switchFor({ swAmps: '200', swCount: '2' });
    expect([sw2.cu, sw2.al]).toEqual(['3/0', '4/0']);                                // more than one: 3/0 CU or 4/0 AL
    const k = G.wireFor({ genBrand: 'Kohler', genKw: 20, wireMat: 'CU', fuel: 'lp' });
    expect([k.breaker, k.conductor, k.conduit, k.control]).toEqual(['100 A', '#3', '1"', '3/4" PVC']);
    const p60 = G.wireFor({ genBrand: 'Generac', genKw: 60, cooling: 'liquid', fuel: 'lp', wireMat: 'CU', runFt: 80 });
    expect(p60.parallel).toBe(true);
    expect(p60.text).toMatch(/2 parallel sets/);
    const long = G.wireFor({ genBrand: 'Generac', genKw: 28, fuel: 'lp', wireMethod: 'THHN', wireMat: 'AL', runFt: 250, runType: 'underground' });
    expect(long.drop).toBeGreaterThan(3);
    expect(long.upsized && long.upsized.drop).toBeLessThan(3);
    const big = G.gasPickList({ fuel: 'lp', tankNew: 'new', tankGal: '1000', tankPlace: 'UG', dome: 'concrete', tankCount: 1, genKw: 28, gasPolyFt: 40 });
    const line = part => big.find(l => l.part === part);
    expect(line('Hold-down cable').qty).toBe(6);
    expect(line('Helical anchor').qty).toBe(12);
    expect(line('U-bolt wire rope clamp').qty).toBe(24);
  });

  test('flood: Collier needs BFE + 1 ft at grade + stand', () => {
    const G = rules();
    const f = v => G.codeChecks({ jurisdiction: 'Collier County', ...v }).find(c => c.area === 'Collier County' && /Flood elevation/.test(c.rule)).result;
    expect([f({ bfe: 8, gradeElev: 5, standFt: 5 }), f({ bfe: 10, gradeElev: 5, standFt: 3.5 }), f({ bfe: 10, floodZone: 'AE' })]).toEqual(['pass', 'warn', 'cant']);
  });

  test('pick list follows the layout\'s template, counts by the sheet\'s rules, and skips non-Current rows', () => {
    const G = rules(), S = JSON.parse(read('genpack/genpack-sheet.json'));
    const v = { genBrand: 'Generac', genKw: 26, cooling: 'air', fuel: 'lp', swCount: '2', swAmps: '200', svcAmps: '400', meterType: 'meter main', runType: 'underground', runFt: 45, runNineties: 4, estopFt: 10, wireMethod: 'Gen-Pro', wireMat: 'AL' };
    const pl = G.pickList(v, { layout: '400A MM - 2 ATS inside - UG' });
    expect(pl.template).toBe('ATS inside');
    const per = pl.electrical.find(l => l.section === 'Base: per ATS (panel to switch)' && l.part === 'Male adapter');
    expect(per.qty).toBe(8);                                                   // 4 per ATS × 2
    const coup = pl.electrical.find(l => l.section === 'Run: Underground' && l.part === 'Coupling');
    expect(coup.qty).toBe(8);                                                  // 4 + 2 per added 90 (4 heard − 2 in the template)
    const sticks = pl.electrical.find(l => /PVC sticks/.test(l.part));
    expect([sticks.qty, sticks.size]).toEqual([5, '2"']);
    expect(pl.electrical.some(l => /^Run: (Attic|Above)/.test(l.section))).toBe(false);
    expect(pl.electrical.find(l => l.section === 'Two-switch jobs: pass-through (G3)').size).toBe('1-1/4"');
    const rows = new Set(S.templates['ATS inside'].lines.filter(l => l.status === 'Current').map(l => l.row));
    for (const l of pl.electrical.filter(l => /^ATS inside · row /.test(l.src))) expect(rows.has(+l.src.split('row ')[1])).toBe(true);
    const single = G.pickList({ ...v, swCount: '1', svcAmps: '200', meterType: 'standard meter' }, { layout: '200A Meter + SE ATS - UG' });
    expect(single.template).toBe('ASE TS single');
    expect(single.flags.join(' ')).toMatch(/marked Current/);
  });

  test('gas appliances: the Loads answers and the Gas list feed each other (water heater, range, dryer)', () => {
    const G = rules();
    expect(G.gasApplianceList({ waterHeater: 'gas', range: 'gas', existingAppliances: 'dryer' })).toBe('dryer, range, water heater');
    expect(G.gasApplianceList({ waterHeater: 'electric', range: 'electric' })).toBe('');
    const names = G.applianceBtu(G.gasApplianceList({ waterHeater: 'gas', range: 'gas' }), false).map(a => a.name.toLowerCase());
    expect(names.some(n => n.startsWith('range'))).toBe(true);
    expect(names.some(n => n.startsWith('water heater'))).toBe(true);
    const v = G.syncAppliances({ existingAppliances: 'range, tankless water heater, dryer', dryer: 'electric' }, {});
    expect([v.range, v.waterHeater, v.dryer]).toEqual(['gas', 'gas', 'electric']);   // what was said on the walk-through stays
    // the load calc gets them as gas, so they aren't counted as 8,500 / 4,500 VA electric
    const ops = G.opsLoadCalc(v, []);
    expect(ops.find(o => o.id === 'gas_range_1').check).toBe(true);
    expect(ops.find(o => o.id === 'gas_wh').check).toBe(true);
  });

  test('panel warnings: Federal Pacific, Zinsco, Challenger, Pushmatic and problems seen in the panel', () => {
    const G = rules();
    expect(G.panelFlags({ panelBrand: 'Federal Pacific' })[0]).toMatch(/Stab-Lok/);
    expect(G.panelFlags({ panelBrand: 'FPE Stab-Lok' }).length).toBe(1);
    expect(G.panelFlags({ panelBrand: 'Zinsco' })[0]).toMatch(/Zinsco/);
    expect(G.panelFlags({ panelBrand: 'Challenger' })[0]).toMatch(/recalled/);
    expect(G.panelFlags({ panelBrand: 'Pushmatic' })[0]).toMatch(/obsolete/);
    expect(G.panelFlags({ panelBrand: 'Square D' })).toEqual([]);
    expect(G.panelFlags({ panelBrand: 'Siemens', panelIssues: 'double taps on 2 breakers, some scorching, panel full' }).length).toBe(3);
    const heard = G.parseScript('Panel Challenger, inside the garage. Panel issues: double tapped 20 amp.').v;
    expect(heard.panelBrand.toLowerCase()).toBe('challenger');
    expect(G.panelFlags(heard).length).toBe(2);
  });

  test('fuel said naturally, not just "Fuel: natural gas"', () => {
    const G = rules(), f = t => G.parseScript(t).v.fuel;
    expect(f('Fuel natural gas.')).toBe('ng');
    expect(f("It's natural gas, the gas meter is on the left side.")).toBe('ng');
    expect(f('We will tie into the gas line by the water heater.')).toBe('ng');
    expect(f('They have a propane tank out back, the gas line runs under the patio.')).toBe('lp');
    expect(f('New 500 gallon tank underground.')).toBe('lp');
    expect(f('Panel is in the garage.')).toBeUndefined();
    expect(f('Gas meter is on the side, the water heater tank is in the garage.')).toBe('ng');
  });

  test('grounding heard however speech-to-text spells Ufer', () => {
    const G = rules(), gr = t => G.parseScript(t).v.grounding;
    expect(gr('Grounding ufer.')).toBe('Ufer');
    expect(gr('Grounding is Uber, right here at the meter.')).toBe('Ufer');
    expect(gr('It has a hoofer ground.')).toBe('Ufer');
    expect(gr('Concrete-encased electrode at the slab.')).toBe('Ufer');
    expect(gr('Two ground rods by the meter.')).toBe('Rods');
    expect(gr('We will take an Uber to the job.')).toBeUndefined();
  });

  test('where the transfer switch goes, said naturally, picks the matching riser', () => {
    const G = rules(), loc = t => G.parseScript(t).v.swLoc;
    expect(loc("Here's the meter main. We're putting the transfer switch right here.")).toBe('at the meter');
    expect(loc('Transfer switch goes next to the meter.')).toBe('at the meter');
    expect(loc('The ATS will go back to back with the panel.')).toBe('back-to-back with panel');
    expect(loc('Panel is in the garage. We are installing the switch inside next to the panel.')).toBe('inside');
    expect(loc('Panel Square D, inside the garage.')).toBeUndefined();
    const idx = JSON.parse(read('risers/index.json'));
    const v = { svcAmps: '200', meterType: 'meter main', swCount: '1', meterConduit: 'wall', hasPool: 'yes', panelLoc: 'inside', runType: 'underground' };
    expect(G.riserRank(idx.layouts, { ...v, swLoc: 'at the meter' })[0].layout).toMatch(/ATS beside MM/);
    expect(G.riserRank(idx.layouts, { ...v, swLoc: 'back-to-back with panel' })[0].layout).toMatch(/B2B side by side|true B2B/);
    expect(G.riserRank(idx.layouts, { ...v, swLoc: 'inside' })[0].layout).toMatch(/ATS inside/);
  });

  test('a plain-talk walk-through (Genova Dr, 12/10/26) is heard and picks the switch-beside-the-meter riser', () => {
    const G = rules();
    const t = "All right, this is a walkthrough for a 22 kW air cooled next gen generator. This is a 200 amp ABB panel. And then on the exterior wall, back to back with the panel, there's a 200 amp meter. Transfer switch will be located on the right side of the meter main. The existing pull conduit, which is in a corner, will be fed on the right side of the meter main. The existing pool conduit, which is in a corner, will be fed through the transfer switch and back into the meter main. We will not be backing up the pool. The electrical run will be 35 feet along the wall going down to this location here. We're over 5 foot away from the window.";
    const v = G.parseScript(t).v;
    expect(v).toMatchObject({ genKw: 22, cooling: 'air', svcAmps: '200', panelBrand: 'ABB', meterType: 'meter main', swLoc: 'at the meter', panelSameWall: 'yes',
      hasPool: 'yes', poolFeed: 'meter main', runFt: 35, runType: 'above ground', windowFt: 5, managedLoads: 'pool not backed up' });
    const top = G.riserRank(JSON.parse(read('risers/index.json')).layouts, v)[0].layout;
    expect(top).toMatch(/^200A MM - ATS beside MM - B2B panel behind - Pool on MM/);
    expect(G.opsLoadCalc(v, []).some(o => o.id === 'mgd_pool')).toBe(true);   // the pool comes off the generator load
  });

  test('natural gas with no route said is a house-line tie-in, not a new dedicated meter', () => {
    const G = rules();
    const p = G.isoPick({ fuel: 'ng' });
    expect(p.name).toBe('AC NG-01 Tie-In Existing 2psi House Line - Above-Ground Rigid');
    expect(p.notes.join(' ')).toMatch(/Gas route not heard/);
    expect(G.isoPick({ fuel: 'ng', gasRigidFt: 25 }).name).toMatch(/^AC NG-01 /);
    const said = G.parseScript('Fuel natural gas. The gas company is setting a new dedicated meter at the generator.').v;
    expect(said.newGasMeter).toBe('yes');
    expect(G.isoPick(said).name).toMatch(/^AC NG-03 New Dedicated Meter/);
    expect(G.parseScript('Fuel natural gas, gas meter is on the left side.').v.newGasMeter).toBeUndefined();
  });

  test('a plain-talk walk-through with propane, attic run and a switch inside by the panel (12/10/26 video 2)', () => {
    const G = rules();
    const t = "So we will need a 200 amp service rated transfer switch that we are going to catch that load pipe that goes over through the attic, over to the panel. Our load is going to be inside the panel and the garage. And this electrical panel, it is a Siemens panel. main lug, we will be placing the generator to the right side of that electrical panel. cutting out the sheet rock. We'll do a pass-through between the panel and the new transfer switch right there and then we'll come out, cut the sheet rock, get the generator run up into the attic, and we'll go across the attic and out back behind this garage. It's going to be about a 60 foot generator wire run through the attic. We'll place it over here, probably out in front of this palm tree. Standard concrete pad. We're not in a flood zone. The existing tank is right here in the front yard. The existing 500 gallon. So we're looking at about 50 feet and underground gas poly run. I don't see pool heat or anything on this side, so it'll be a 50 foot Holly line off of the existing tank to the generator. Generator size will probably be 26 kW. Generac generator.";
    const v = G.parseScript(t).v;
    expect(v).toMatchObject({ genKw: 26, genBrand: 'Generac', fuel: 'lp', swAmps: '200', swCount: '1', swType: 'ASE', swLoc: 'inside', panelBrand: 'Siemens', panelMain: 'main lug',
      panelLoc: 'inside', runFt: 60, runType: 'attic', floodZone: 'no', genOnStand: 'no', tankNew: 'existing', tankGal: '500', gasPolyFt: 50, hasPool: 'no' });
    expect(v.genModel).toBeUndefined();          // "size will probably be" is not a model
    expect(v.workspace).toBeUndefined();         // "service rated" is not the Service stop
    expect(v.svcAmps).toBeUndefined();           // 200 amp is the switch here, not the service
    expect(G.riserRank(JSON.parse(read('risers/index.json')).layouts, v)[0].layout).toMatch(/ATS inside - Attic/);
  });

  test('existing tank with a new poly run gets a tank drawing (not "existing riser stub"), and an unsaid tank place is flagged', () => {
    const G = rules();
    const base = { fuel: 'lp', tankNew: 'existing', tankGal: '500', gasPolyFt: 50 };
    const ag = G.isoPick(base);
    expect(ag.name).not.toMatch(/Existing LP System/);
    expect(ag.notes.join(' ')).toMatch(/above ground or underground not heard/);
    expect(ag.notes.join(' ')).toMatch(/mark it EXISTING/);
    expect(G.isoPick({ ...base, tankPlace: 'UG' }).name).toBe('AC LP-15 500g Underground Tank - Standard Dome - Underground Poly');
    expect(G.isoPick({ ...base, tankPlace: 'UG', tieIn: 'existing riser stub' }).name).toMatch(/^AC LP-17 /);   // a riser stub still gets the existing-system drawing
    expect(G.parseScript('The existing 500 gallon tank is buried in the front yard, the dome is by the driveway.').v.tankPlace).toBe('UG');
  });

  test('pool: "no pool" / "I don\'t see pool heat" is no, pool equipment named is yes', () => {
    const G = rules(), pool = t => G.parseScript(t).v.hasPool;
    expect(pool("I don't see pool heat or anything on this side.")).toBe('no');
    expect(pool('There is no pool.')).toBe('no');
    expect(pool('The pool pump is on the left side.')).toBe('yes');
    expect(pool('Panel is in the garage.')).toBeUndefined();
  });

  test('page 2: the panel-to-switch feeder, its EGC and Polaris taps land in the CU / AL wire tables', () => {
    const G = rules(), L = '200A MM - ATS inside - Attic';
    const pick = (v) => G.opsSiteVisit(v, { layout: L }).filter(o => o.table).map(o => o.table + '|' + o.col + (o.table === '#polaris-table' ? '|' + o.row : '') + '=' + o.val);
    const base = { genKw: 26, genBrand: 'Generac', wireMethod: 'THHN', swType: 'ASE', runFt: 50, runType: 'attic', fuel: 'ng' };
    const al = pick(Object.assign({}, base, { swAmps: 200, swCount: 1, svcAmps: 200, wireMat: 'AL' }));
    expect(al).toContain('AL Wire|4/0 AL=48');              // 3 x 8 ft line side + 3 x 8 ft load side
    expect(al).toContain('CU Wire|#6 CU GRN=8');
    expect(al).toContain('#polaris-table|Straights|250 MCM=3');   // a 3/0 tap won't take 4/0
    const cu = pick(Object.assign({}, base, { swAmps: 200, swCount: 2, svcAmps: 200, feederMat: 'CU' }));
    expect(pick(Object.assign({}, base, { swAmps: 200, swCount: 1, svcAmps: 200, wireMat: 'CU' }))).toContain('AL Wire|4/0 AL=48');   // copper generator wire doesn't make the switch wire copper
    expect(cu).toContain('CU Wire|3/0 CU=96');
    expect(cu).toContain('#polaris-table|Straights|3/0=6');
    const par = pick(Object.assign({}, base, { swAmps: 400, swCount: 1, svcAmps: 400, wireMat: 'AL' }));
    expect(par).toContain('AL Wire|250 AL=96');              // 2 sets
  });

  test('the meter / panel → switch wire is AL unless copper is said for it', () => {
    const G = rules();
    expect(G.parseScript('Copper wire for the generator, 50 feet.').v.feederMat).toBeUndefined();
    expect(G.parseScript('The feeder will be copper.').v.feederMat).toBe('CU');
    expect(G.parseScript('Run copper from the meter to the switch.').v.feederMat).toBe('CU');
    expect(G.parseScript('meter main to switch in aluminum').v.feederMat).toBe('AL');
  });

  test('riser and iso pickers: plain-word labels under group headings', () => {
    const G = rules();
    expect(G.riserGroup('200A MM - ATS beside MM - B2B panel behind - Pool on MM UG')).toBe('200A Meter Main');
    expect(G.riserLabel('200A MM - ATS beside MM - B2B panel behind - Pool on MM UG')).toBe('Switch beside meter main · panel behind the wall · pool on meter main (underground)');
    expect(G.riserGroup('200A Meter + Disc - ATS inside - UG')).toBe('200A Meter + Disconnect');
    expect(G.riserLabel('400A Meter - J-box under meter - 2 SE ATS - 2 panels')).toBe('2 SE switches · 2 panels');
    expect(G.isoGroup('LP-12 500g Underground Tank - Concrete Dome - Underground Poly')).toBe('LP · buried tank');
    expect(G.isoLabel('LP-12 500g Underground Tank - Concrete Dome - Underground Poly')).toBe('LP-12 · 500 gal buried tank · concrete dome · poly');
    expect(G.isoLabel('AC CSST-02A LP Underground Tank - Concrete Dome - 2psi - Attic CSST - Underground Poly to Gen')).toBe('CSST-02A · LP buried tank · concrete dome · 2psi · attic CSST · poly to gen');
    expect(G.isoGroup('NG-09 Existing Meter - Tee at Existing Riser w Existing Appliances - New Above-Ground Rigid')).toBe('Natural gas · existing meter / riser');
    // every layout and iso gets a label and a group
    const L = JSON.parse(read('risers/index.json')).layouts;
    for (const l of L) { expect(G.riserLabel(l.layout).length).toBeGreaterThan(3); expect(G.riserGroup(l.layout)).toMatch(/^\d+A /); }
  });

  test('meter main heard however speech-to-text writes it', () => {
    const G = rules();
    for (const t of ['It is a metermain.', 'Meter-Main 200 amp', 'the meter mains on the left', 'Meter/main on the garage wall', 'the Meter Maine', 'a meter can with a main breaker'])
      expect(G.parseScript(t).v.meterType, t).toBe('meter main');
    expect(G.parseScript('a meter and a disconnect').v.meterType).toBe('meter + disconnect');
  });

  test('riser layouts rank against what was heard; file names match the packs', () => {
    const G = rules(); const idx = JSON.parse(read('risers/index.json'));
    expect(idx.count).toBe(1326);
    const top = G.riserRank(idx.layouts, { svcAmps: '400', meterType: 'meter main', swCount: '2', meterConduit: 'wall', hasPool: 'no', panelLoc: 'inside' })[0];
    expect(top.layout).toMatch(/^400A MM - 2 ATS/);
    const jbox = G.riserRank(idx.layouts, { svcAmps: '200', meterType: 'standard meter', swCount: '1', meterConduit: 'underground' })[0];
    expect(jbox.layout).toBe('200A Meter - J-box under meter - SE ATS - 1 panel');
    const file = G.riserFile('200A MM - ATS inside - UG', 28, 'Rods');
    expect(idx.layouts.some(l => l.files.includes(file))).toBe(true);
  });

  test('every gas iso GenPack can name is in Eric\'s 92-file list', () => {
    const G = rules();
    expect(G.isoList('AC').length).toBe(51);
    expect(G.isoList('LC').length).toBe(41);
    const cases = [
      { fuel: 'ng', tieIn: '2 psi house line', genOnStand: 'yes' }, { fuel: 'ng', gasPolyFt: 40 }, { fuel: 'ng', gasRigidFt: 10, gasPolyFt: 30, gasOrder: 'rigid → poly' },
      { fuel: 'ng', tieIn: 'attic CSST', gasCsstFt: 30, gasPolyFt: 20 }, { fuel: 'lp', tankNew: 'new', tankGal: '120', tankCount: 3, tankPlace: 'AG', gasPolyFt: 20 },
      { fuel: 'lp', tankNew: 'new', tankGal: '1000', tankPlace: 'UG', dome: 'concrete' }, { fuel: 'lp', tankNew: 'existing', tankPlace: 'UG', tieIn: 'tee at existing riser' },
      { fuel: 'lp', cooling: 'liquid', tankNew: 'new', tankGal: '500', tankPlace: 'AG', teeHouse: 'yes' },
      // 12/10/26: underground tank feeding attic CSST
      { fuel: 'lp', tankNew: 'new', tankGal: '500', tankPlace: 'UG', dome: 'concrete', gasCsstFt: 40, gasPolyFt: 40 },
      { fuel: 'lp', cooling: 'liquid', tankNew: 'new', tankGal: '500', tankPlace: 'UG', gasCsstFt: 40, gasPolyFt: 20, gasRigidFt: 10 }
    ];
    const names = cases.map(c => G.isoPick(c).name);
    expect(names).toEqual([
      'AC NG-02 Tie-In Existing 2psi House Line - Above-Ground Rigid - Gen on Stand',
      'AC NG-06A Meter to Gen - All Underground Poly',
      'AC NG-04 Above-Ground Rigid Wall Run to Underground Poly',
      'AC CSST-03 NG Tee Into Existing 2psi CSST - Attic - Underground Poly to Gen',
      'AC LP-01C 3x120g Above-Ground Tanks - Underground Poly',
      'AC LP-13 1000g Underground Tank - Concrete Dome - Underground Poly',
      'AC LP-18 Existing LP System - Underground Tank - Tee at Existing Riser w Existing Appliances - New Above-Ground Rigid',
      'LC LP-05 500g Above-Ground Tank - Tee House + Gen - Underground Poly',
      'AC CSST-02A LP Underground Tank - Concrete Dome - 2psi - Attic CSST - Underground Poly to Gen',
      'LC CSST-02B LP Underground Tank - Standard Dome - 2psi - Attic CSST - Above-Ground Rigid to Gen'
    ]);
    // 12/12/26: a new tee in the existing underground poly (existing meter or existing tank)
    const said = G.parseScript('Fuel natural gas. Gas tie-in: new tee in the existing underground poly.').v;
    expect(said.tieIn).toBe('tee in existing poly');
    expect(G.isoPick({ ...said, fuel: 'ng' }).name).toBe('AC NG-09B Existing Meter - New Tee in Existing Underground Poly - Underground Poly to Gen');
    expect(G.isoPick({ fuel: 'lp', cooling: 'liquid', tankPlace: 'UG', tieIn: 'tee in existing poly' }).name).toBe('LC LP-18A Existing LP System - Underground Tank - New Tee in Existing Underground Poly - Underground Poly to Gen');
    const ag = G.isoPick({ fuel: 'lp', tankNew: 'existing', tankPlace: 'AG', tieIn: 'tee in existing poly' });
    expect(ag.code).toBe('LP-18A'); expect(ag.notes.join(' ')).toMatch(/drawn with an underground tank/);
    const list = read('genpack/genpack-rules.js');
    expect(list).not.toMatch(/sk-ant-|x-api-key':\s*'/);
  });

  test('wiring: hub card, offline cache, form scripts, old Walkthrough gone', () => {
    const hub = read('index.html'), sw = read('sw.js');
    expect(hub).toContain('data-form="genpack"');
    expect(hub).toContain("'genpack':'./genpack/'");
    expect(hub.includes('walkthrough')).toBe(false);
    expect(fs.existsSync(path.join(ROOT, 'walkthrough'))).toBe(false);
    for (const u of ['./genpack/', './genpack/genpack-rules.js', './genpack/riser-pack.js', './genpack/iso-pack.js', './isos/slots.json', './risers/slots.json', './genpack/genpack-sheet.json', './genpack-fill.js', './risers/index.json']) expect(sw).toContain(`'${u}'`);
    for (const f of ['site-visit', 'pre-checklist', 'gas-install', 'elect-install', 'load-calcs'])
      expect((read(f + '/index.html').match(/<script src="\.\.\/genpack-fill\.js"><\/script>/g) || []).length, f).toBe(1);
    new vm.Script(read('genpack-fill.js')); new vm.Script(read('genpack/riser-pack.js')); new vm.Script(read('genpack/iso-pack.js'));
  });
});

/* ---------------------------------------------------------- in the browser */
// The typed transcript sits under "More ways in" on the record screen
async function typeIn(page, text) {
  await page.evaluate(() => { const d = document.getElementById('moreIn'); if (d) d.open = true; });
  await page.fill('#transcript', text);
}
async function readExample(page) {
  await page.evaluate(() => { try { localStorage.removeItem('aog_genpack_job_v1'); } catch (e) {} });
  await page.reload(); await page.waitForTimeout(400);
  await typeIn(page, EXAMPLE);
  await page.click('#readBtn');
  await expect(page.locator('#summaryCard')).toBeVisible();
}
// the red (must-say) items the test's words didn't cover get a stand-in answer, the way an estimator would type them
async function fillRequired(page) {
  await page.evaluate(() => { document.querySelectorAll('#summaryCard details').forEach(d => { d.open = true; }); });
  const blank = await page.evaluate(() => G.requiredFor(job.v).filter(k => job.v[k] == null || String(job.v[k]).trim() === ''));
  for (const k of blank) {
    const el = page.locator(`[data-k="${k}"]`).first();
    if (!(await el.count())) continue;
    if (await el.evaluate(e => e.tagName === 'SELECT')) {
      const v = await el.evaluate(e => [...e.options].map(o => o.value).filter(Boolean)[0]); await el.selectOption(v);
    } else await el.fill(await el.evaluate(e => e.type === 'number' ? '30' : 'test'));
  }
}
async function confirmJob(page) {
  await page.selectOption('[data-k="meterType"]', 'meter main');
  await fillRequired(page);
  await page.click('#confirmBtn');
  await expect(page.locator('#packageCard')).toBeVisible();
  await expect(page.locator('#lcOut')).toContainText('Min. generator', { timeout: 15000 });
}

test('missing red items only warn: Cancel stays on the summary, Build anyway builds and flags them MISSING', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  expect(await open(page, '/genpack/')).toEqual([]);
  await readExample(page);
  await page.selectOption('[data-k="meterType"]', 'meter main');
  await page.evaluate(() => { job.v.hoa = ''; job.v.lbAccess = ''; window.__asked = ''; window.AOGConfirm = m => { window.__asked = m; return Promise.resolve(false); }; });
  await page.click('#confirmBtn');
  await expect(page.locator('#confirmStatus')).toContainText('Missing:');
  expect(await page.evaluate(() => window.__asked)).toContain('HOA');
  await expect(page.locator('#packageCard')).toBeHidden();
  await page.evaluate(() => { window.AOGConfirm = () => Promise.resolve(true); });
  await page.click('#confirmBtn');
  await expect(page.locator('#packageCard')).toBeVisible();
  await expect(page.locator('#checksOut .missing-gate')).toContainText('HOA');
});

test('the E-stop parts are on the pick list only for City of Naples jobs', () => {
  test.skip(test.info().project.name !== 'desktop', 'node checks run once');
  const G = rules(); const base = G.parseScript(EXAMPLE).v;
  const estop = v => { const p = G.pickList(v, { layout: '400A MM - 2 ATS beside MM - UG' }); return [...p.electrical.filter(l => l.section === 'E-stop' || /\be-?stop\b/i.test(l.note || '') || /^E-stop$/.test(l.part)), ...p.info.filter(t => /^E-stop\b/.test(t))].length; };
  expect(estop({ ...base, jurisdiction: 'City of Naples', estopFt: 10 })).toBeGreaterThan(0);
  expect(estop({ ...base, jurisdiction: 'Collier County' })).toBe(0);
});

test('the meter → switch wire uses the sheet\'s length unless a Switch run is said', () => {
  test.skip(test.info().project.name !== 'desktop', 'node checks run once');
  const G = rules(); const base = G.parseScript(EXAMPLE).v;
  const feed = v => G.pickList(v, { layout: '400A MM - 2 ATS inside - UG' }).electrical.filter(l => /^Base: per ATS/.test(l.section) && /^(THHN|EGC)/.test(l.part)).map(l => l.part + ': ' + l.qty);
  expect(feed({ ...base, swRunFt: '' })).toEqual(['THHN, line-side extension: 3 x 8 ft (× 2 ATS)', 'THHN, load side to panel main: 3 x 8 ft (× 2 ATS)', 'EGC, switch to panel: 16 ft']);
  expect(feed({ ...base, swRunFt: 20 })).toEqual(['THHN, line-side extension: 3 x 20 ft (× 2 ATS)', 'THHN, load side to panel main: 3 x 20 ft (× 2 ATS)', 'EGC, switch to panel: 40 ft']);
});

test('camera blocked: Record says how to turn it back on for this device, and Try again starts recording once it is allowed', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  await page.addInitScript(() => { window.__allow = false;
    navigator.mediaDevices.getUserMedia = async () => { if (!window.__allow) throw new DOMException('Permission denied', 'NotAllowedError');
      const cv = document.createElement('canvas'); cv.width = 64; cv.height = 48; return cv.captureStream(5); }; });
  expect(await open(page, '/genpack/')).toEqual([]);
  await page.click('#liveBtn');
  await expect(page.locator('#camHelp')).toBeVisible();
  await expect(page.locator('#camHelp')).toContainText('Camera or microphone is blocked');
  await expect(page.locator('#camHelp')).toContainText('Allow');
  await expect(page.locator('#camHelp label[for="cameraInput"]')).toBeVisible();       // the phone camera still works
  await page.evaluate(() => { window.__allow = true; });
  await page.click('#camHelp button:has-text("Try again")');
  await expect(page.locator('#liveOv')).toBeVisible();
  await expect(page.locator('#camHelp')).toBeHidden();
  await page.click('.lv-btn.stop');
});

test('iPhone: the hub sounds\' "ambient" audio mode no longer stops Record (switches to play-and-record, then back)', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'audioSession', { value: { type: 'ambient' }, configurable: true });
    navigator.mediaDevices.getUserMedia = async () => { if (navigator.audioSession.type !== 'play-and-record') throw new DOMException('AudioSession category is not compatible with audio capture.', 'InvalidStateError');
      const cv = document.createElement('canvas'); cv.width = 64; cv.height = 48; const g = cv.getContext('2d'); setInterval(() => g.fillRect(0, 0, 9, 9), 100); return cv.captureStream(5); };
  });
  expect(await open(page, '/genpack/')).toEqual([]);
  await page.click('#liveBtn');
  await expect(page.locator('#liveOv')).toBeVisible();
  await expect(page.locator('#camHelp')).toBeHidden();
  expect(await page.evaluate(() => navigator.audioSession.type)).toBe('play-and-record');
  await page.click('.lv-btn.stop');
  await expect.poll(() => page.evaluate(() => navigator.audioSession.type)).toBe('auto');
});

test('setup sheet: the key goes on a printed QR locked with a passphrase; scanning it on the phone saves the key', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  expect(await open(page, '/genpack/')).toEqual([]);
  // the computer: make the sheet
  await page.evaluate(() => { document.getElementById('setBlock').open = true; });
  await page.click('#ksMakeBtn');
  await page.fill('#ksName', 'Mike R.');
  await page.fill('#ksKey', 'sk-ant-test-0123456789abcdef');
  await page.fill('#ksPass', 'Copper River maple 47');
  await page.click('#ksMake');
  await expect(page.locator('#ksSheet')).toContainText('AI setup sheet — Mike R.');
  await expect(page.locator('#ksSheet .qr svg')).toBeVisible();
  await expect(page.locator('#ksSheet')).not.toContainText('copper-river-maple-47');    // the passphrase is never printed
  await expect(page.locator('#ksOv')).toContainText('copper-river-maple-47');           // it's shown to Brandon on screen only
  const code = await page.evaluate(() => window._ksLastCode);
  expect(code).toMatch(/^AOGKEY1\./); expect(code).not.toContain('sk-ant');
  await page.click('#ksDone');
  // the phone: the camera sees the printed code
  await page.evaluate(async c => {
    const qr = qrcode(0, 'M'); qr.addData(c); qr.make();
    const img = new Image(); img.src = qr.createDataURL(6, 24); await img.decode();
    const cv = document.createElement('canvas'); cv.width = 640; cv.height = 640; const g = cv.getContext('2d');
    setInterval(() => { g.fillStyle = '#fff'; g.fillRect(0, 0, 640, 640); g.drawImage(img, 40, 40, 560, 560); }, 60);
    navigator.mediaDevices.getUserMedia = async () => cv.captureStream(10);
    localStorage.removeItem('aog_anthropic_key');
  }, code);
  await page.click('#ksScanBtn');
  await expect(page.locator('#ksScanPass')).toBeVisible({ timeout: 15000 });
  await page.fill('#ksScanPass', 'copper river maple 46');
  await page.click('#ksUnlock');
  await expect(page.locator('#ksMsg')).toContainText('Wrong passphrase');
  await page.fill('#ksScanPass', '  Copper River Maple 47 ');
  await page.click('#ksUnlock');
  await expect(page.locator('#ksOv')).toContainText('KEY SAVED');
  expect(await page.evaluate(() => localStorage.getItem('aog_anthropic_key'))).toBe('sk-ant-test-0123456789abcdef');
  await expect(page.locator('#keyState')).toContainText('saved');
});

test('layout: step bar, heard-so-far, stop cards, pinned confirm, package tabs and Send to office', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  expect(await open(page, '/genpack/')).toEqual([]);
  await expect(page.locator('#steps button.on')).toContainText('RECORD');
  await typeIn(page, 'Address 1 Test Lane, Naples. Customer Smith.');
  await expect(page.locator('#heard .y')).toContainText(['Address', 'Customer']);   // ticks off as it's said
  await expect(page.locator('#heard .n').first()).toBeVisible();
  await readExample(page);
  await expect(page.locator('#steps button.on')).toContainText('CHECK');
  await expect(page.locator('details.stop').first()).toContainText('1234 Example Lane');
  await expect(page.locator('details.stop.bad')).toContainText('METER AND PANEL');          // meter type wasn't said
  await expect(page.locator('#confirmBtn')).toHaveText('✓ Confirm (1 missing)');
  await page.selectOption('[data-k="meterType"]', 'meter main');
  await expect(page.locator('#confirmBtn')).toHaveText('✓ Confirm & build the package');
  await expect(page.locator('#steps button.on')).toContainText('CONFIRM');
  await page.click('#confirmBtn');
  await expect(page.locator('#steps button.on')).toContainText('PACKAGE');
  await expect(page.locator('#tsum-lc')).toContainText('Min.', { timeout: 15000 });
  await expect(page.locator('#tsum-gas')).toContainText('LP-15');
  await page.click('#pkgTabs [data-tab="riser"]');
  await expect(page.locator('#riserLayout')).toBeVisible();
  await expect(page.locator('#lcOut')).toBeHidden();
  await expect(page.locator('#officeList')).toContainText('Load calc');
  // no share menu on a desktop: Send to office saves the PDF instead
  await page.evaluate(() => { window.AOGConfirm = () => Promise.resolve(true); fillAll = async () => true; });
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('#sendOfficeBtn')]);
  expect(dl.suggestedFilename()).toMatch(/^Walkthrough AI - Smith\.pdf$/);
  await expect(page.locator('#pkgStatus')).toContainText('attach it to an email');
});

test('GenPack: read → summary → confirm → package', async ({ page }) => {
  const errs = await open(page, '/genpack/');
  expect(errs).toEqual([]);
  await readExample(page);
  // meter type isn't in the script: it's flagged missing, and Cancel on the warning keeps the build from running
  await expect(page.locator('#flagList')).toContainText('Missing: Meter type');
  await page.evaluate(() => { window.AOGConfirm = () => Promise.resolve(false); });
  await page.click('#confirmBtn');
  await expect(page.locator('#confirmStatus')).toContainText('Meter type');
  await expect(page.locator('#packageCard')).toBeHidden();
  await confirmJob(page);
  await expect(page.locator('#checksOut')).toContainText('City of Naples · Screening');
  await expect(page.locator('#gasOut')).toContainText('AC LP-15 500g Underground Tank');
  await expect(page.locator('#riserLayout option').first()).toHaveAttribute('value', /^200A MM - ATS inside - UG/);   // the value is still Eric's layout name
  await expect(page.locator('#riserLayout option').first()).toContainText('★ 200A Meter Main · Switch inside · underground');   // shown in plain words
  await expect(page.locator('#riserLayout optgroup').first()).toHaveAttribute('label', '★ Best for this job');
  await expect(page.locator('#lcOut')).toContainText('calculator\'s defaults');
  await expect(page.locator('#riserOut')).toContainText('26kW - 200A MM - ATS inside - UG');
  await expect(page.locator('#pickOut')).toContainText('ATS inside');
  await expect(page.locator('#genOut')).toContainText('Gen-Pro 1/0 AL');
  await expect(page.locator('#sheetGate')).toContainText('converted');
  // the hidden load-calc run never touched the real load-calc draft
  expect(await page.evaluate(() => localStorage.getItem('aog_loadcalc_autosave_v1'))).toBeNull();
  // the job survives a reload
  await page.reload(); await page.waitForTimeout(600);
  await expect(page.locator('#packageCard')).toBeVisible();
  await expect(page.locator('[data-k="customer"]')).toHaveValue('Smith');
});

for (const [target, check] of [
  ['site-visit', async page => {
    await expect(page.locator('[data-field="customer-name"]')).toHaveValue('Smith');
    await expect(page.locator('[data-field="job-address"]')).toHaveValue('1234 Example Lane, Naples');
    expect(await page.evaluate(() => {
      const row = [...document.querySelectorAll('.permit-row')].find(r => /Electric meter type/.test(r.textContent));
      return [...row.querySelectorAll('input[type=checkbox]')].map(c => c.checked);
    })).toEqual([false, true]);
    expect(await page.evaluate(() => [...document.querySelectorAll('.permit-row')].find(r => /Gas piping length/.test(r.textContent)).querySelector('input[type=text]').value)).toBe('60');
  }],
  ['pre-checklist', async page => {
    expect(await page.evaluate(() => [...document.querySelectorAll('.ts-options .check-item')].filter(c => c.querySelector('input').checked).map(c => c.textContent.trim()))).toEqual(['200A']);
    expect(await page.evaluate(() => document.querySelector('.top-fields input').value)).toBe('Smith');
  }],
  ['gas-install', async page => {
    expect(await page.evaluate(() => {
      const r = [...document.querySelectorAll('tr')].find(tr => tr.firstElementChild && tr.firstElementChild.textContent.trim() === 'Nylon-Coated Cable 5/16" (Per FT)');
      return r.querySelector('input').value;
    })).toBe('22');
  }],
  ['elect-install', async page => {
    expect(await page.evaluate(() => document.querySelector('.top-fields input[type=text]').value)).toBe('Smith');
  }],
  ['load-calcs', async page => {
    await expect(page.locator('#j_co')).toHaveValue('Smith');
    await expect(page.locator('#qty_shut')).toHaveValue('1');
    // the filled job is saved as the load calc's own draft
    await page.waitForTimeout(1500);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('aog_loadcalc_autosave_v1')).fields.j_co.v)).toBe('Smith');
  }],
]) test(`GenPack fills ${target}, places every item, and leaves a banner`, async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  expect(await open(page, '/genpack/')).toEqual([]);
  await page.addInitScript(() => { window.AOGConfirm = () => Promise.resolve(true); });
  await readExample(page);
  await confirmJob(page);
  await page.evaluate(() => { window.AOGConfirm = () => Promise.resolve(true); });
  await Promise.all([page.waitForURL(new RegExp('/' + target + '/')), page.evaluate(t => sendTo(t), target)]);
  await page.waitForTimeout(1600);
  await expect(page.locator('#genpack-fill-banner')).toContainText('Filled by Walkthrough AI');
  const filled = await page.evaluate(() => window.__genpackFilled);
  expect(filled.missed, await page.locator('#genpack-fill-banner').innerText()).toBe(0);
  expect(filled.ops).toBeGreaterThan(2);
  expect(await page.evaluate(() => localStorage.getItem('aog_genpack_fill'))).toBeNull();   // one-shot
  await check(page);
});

test('Gas Install: a draft saved before the cable-row change lands on the right rows', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  await open(page, '/gas-install/');
  // Build an old-layout draft: find the index of the first nylon row in today's layout (K)
  const K = await page.evaluate(() => {
    const all = [...document.querySelectorAll('input[type=number]')];
    const tr = [...document.querySelectorAll('tr')].find(t => t.firstElementChild && t.firstElementChild.textContent.trim() === 'Nylon-Coated Cable 1/4" (Per FT)');
    return all.indexOf(tr.querySelector('input'));
  });
  const old = { inputs: {}, numbers: { ['n' + K]: '30', ['n' + (K + 5)]: '6', ['n' + (K + 10)]: '9', n0: '12' }, checks: {}, dates: {}, __saved_at: Date.now() };
  await page.evaluate(d => localStorage.setItem('aog_gas_install_v1', JSON.stringify(d)), old);
  await page.reload(); await page.waitForTimeout(900);
  const val = label => page.evaluate(l => [...document.querySelectorAll('tr')].find(t => t.firstElementChild && t.firstElementChild.textContent.trim() === l).querySelector('input').value, label);
  expect(await val('Nylon-Coated Cable 1/4" (Per FT)')).toBe('30');   // old 3/16 cable
  expect(await val('U-Bolt Clamp 1/4"')).toBe('6');                   // old C-bolt clamp
  expect(await val('¾" Galv. 2-Hole Straps')).toBe('9');              // the row after stays put
  expect(await val('Rigid Pipe (Footage)')).toBe('12');
  expect(await val('Nylon-Coated Cable 5/16" (Per FT)')).toBe('');
  expect(await page.locator('text=3/16 Galv. Cable').count()).toBe(0);
});

test('Hub: GenPack card is in the Estimate group and opens the tool', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  await open(page, '/');
  const card = page.locator('.card-group[data-group="estimate"] [data-form="genpack"]');
  await expect(card).toHaveCount(1);
  expect(await card.getAttribute('style')).toBeNull();
  expect(await page.evaluate(() => FORM_URLS.genpack)).toBe('./genpack/');
});

/* ---------------------------------------------------------- gas isos (isos/) */
test('isos: the 92 packed isos, their fill-in spots and the sheet\'s iso list all name the same files', () => {
  test.skip(test.info().project.name !== 'desktop', 'file check');
  const G = rules(), idx = JSON.parse(read('isos/index.json')), slots = JSON.parse(read('isos/slots.json'));
  const packed = idx.groups.flatMap(g => g.files).sort();
  expect(packed.length).toBe(92);
  expect(Object.keys(slots).sort()).toEqual(packed);
  const named = [...G.isoList('AC').map(n => 'AC ' + n), ...G.isoList('LC').map(n => 'LC ' + n)].sort();
  expect(named).toEqual(packed);
  for (const g of idx.groups) { expect(g.v, g.pack).toMatch(/^[0-9a-f]{12}$/); expect(fs.existsSync(path.join(ROOT, 'isos', g.pack))).toBe(true); }
  for (const [n, e] of Object.entries(slots)) {
    expect(e.slots.filter(s => s.kind === 'address').length, n).toBe(1);
    expect(e.slots.filter(s => s.kind === 'btu').length, n).toBe(1);
  }
  // Eric's example: LP-15 gets the address, the 26 kW full-load Btu and 60 ft of poly at the sized 3/4"
  const v = { ...G.parseScript(EXAMPLE).v };
  const plan = G.isoFill(v, slots['AC LP-15 500g Underground Tank - Standard Dome - Underground Poly']);
  expect(plan.edits.map(e => e.text)).toEqual(['1234 Example Lane, Naples', '361,425', '60\' of 3/4" Poly']);
  expect(plan.flags).toEqual([]);
  // a template with two poly runs is left for a person to split
  const two = G.isoFill({ ...v, fuel: 'lp', gasPolyFt: 50, gasCsstFt: 30 }, slots['AC CSST-02 LP Above-Ground Tank - 2psi - Attic CSST - Underground Poly to Gen']);
  expect(two.flags.join(' ')).toMatch(/2 Poly runs/);
});

test('isos: GenPack opens the picked iso with the job written on it', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  expect(await open(page, '/genpack/')).toEqual([]);
  await readExample(page);
  await confirmJob(page);
  await expect(page.locator('#isoFlags')).toContainText('60\' of 3/4" Poly');
  const r = await page.evaluate(async () => { const b = await isoBytes(); const d = await PDFLib.PDFDocument.load(b); return { pages: d.getPageCount(), bytes: b.length }; });
  expect(r.pages).toBe(1);
  expect(r.bytes).toBeGreaterThan(100000);
});

/* ---------------------------------------------------------- risers (risers/) */
test('risers: all 65 packs are on the hub, versioned, and every riser has its fill-in spots', () => {
  test.skip(test.info().project.name !== 'desktop', 'file check');
  const G = rules(), idx = JSON.parse(read('risers/index.json')), slots = JSON.parse(read('risers/slots.json'));
  expect(idx.layouts.length).toBe(65);
  for (const l of idx.layouts) { expect(l.v, l.pack).toMatch(/^[0-9a-f]{12}$/); expect(fs.existsSync(path.join(ROOT, 'risers', l.pack)), l.pack).toBe(true); }
  const files = idx.layouts.flatMap(l => l.files);
  expect(Object.keys(slots).sort()).toEqual(files.slice().sort());
  expect(files.every(f => slots[f].slots.filter(s => s.kind === 'address').length === 1)).toBe(true);
  // the Riser library tab and the packs list the same 65 layouts
  const S = JSON.parse(read('genpack/genpack-sheet.json'));
  expect(S.riserLibrary.map(r => r['Layout (file name middle)']).sort()).toEqual(idx.layouts.map(l => l.layout).sort());
  // decisions 12/8/26: ASE wording, address, sheet sizes on G1
  const v = { address: '1234 Example Lane', genBrand: 'Generac', genKw: 28, fuel: 'lp', runFt: 60, wireMethod: 'THHN', wireMat: 'CU' };
  const r = G.riserFill(v, slots['28kW - 200A MM - ATS inside - UG - Rods']);
  const t = r.edits.map(e => e.slot.kind + ': ' + e.text);
  expect(t.find(x => x.startsWith('nsr:'))).toMatch(/^nsr: ASE switch installed as non-service-entrance \(bond removed\)/);
  expect(t).toContain('address: 1234 Example Lane');
  expect(t.find(x => x.startsWith('g1:'))).toMatch(/G1 - 1-1\/2" PVC to generator: 3-#1 CU or 1\/0 AL.*9-#14 CU, 1-#6 AWG CU/);
  expect(r.flags).toEqual([]);
  // Gen-Pro jobs name the cable and its conduit
  const gp = G.riserFill({ ...v, wireMethod: 'Gen-Pro', wireMat: 'AL' }, slots['28kW - 200A MM - ATS inside - UG - Rods']).edits.find(e => e.slot.kind === 'g1').text;
  expect(gp).toMatch(/G1 - 2" PVC to generator: Gen-Pro 1\/0 AL cable/);
});

test('risers: the E-stop and its placard come off the riser unless the job is in the City of Naples', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  expect(await open(page, '/genpack/')).toEqual([]);
  await readExample(page);
  await confirmJob(page);
  const look = jur => page.evaluate(async jur => {
    job.v.jurisdiction = jur; job.layout = '400A MM - 2 ATS beside MM - UG'; job.kwDrawing = 22; job.grounding = 'Rods';
    const d = await PDFLib.PDFDocument.load(await riserBytes()), P = PDFLib, hashes = await estopHashes();
    const xo = d.getPages()[0].node.Resources().lookup(P.PDFName.of('XObject')); let estop = 0, clear = 0;
    for (const [, ref] of xo.entries()) { const o = d.context.lookup(ref); if (!o || !o.dict || String(o.dict.get(P.PDFName.of('Subtype'))) !== '/Image') continue;
      if (o.dict.get(P.PDFName.of('Width')).asNumber() === 1) { clear++; continue; }
      const h = [...new Uint8Array(await crypto.subtle.digest('SHA-1', o.contents))].map(b => b.toString(16).padStart(2, '0')).join('');
      if (hashes.includes(h)) estop++; }
    return { estop, clear };
  }, jur);
  expect(await look('City of Naples')).toEqual({ estop: 2, clear: 0 });    // button + placard stay
  expect(await look('Collier County')).toEqual({ estop: 0, clear: 2 });    // both drop out
});

test('risers: GenPack opens the picked riser with the job written on it', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  expect(await open(page, '/genpack/')).toEqual([]);
  await readExample(page);
  await confirmJob(page);
  await expect(page.locator('#riserFill')).toContainText('ASE switch installed as non-service-entrance');
  const r = await page.evaluate(async () => { const b = await riserBytes(); const d = await PDFLib.PDFDocument.load(b); return { pages: d.getPageCount(), bytes: b.length }; });
  expect(r.pages).toBe(1);
  expect(r.bytes).toBeGreaterThan(100000);
});

/* ---------------------------------------------------------- live walk-through (camera + narration) */
test('live record: narration becomes the transcript and each named stop keeps a labeled picture', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  await page.addInitScript(() => {
    // a fake camera (a moving canvas) and a fake dictation engine the test can speak into
    navigator.mediaDevices.getUserMedia = async (c) => {
      if (c.audio) throw new Error('the live mode must leave the mic to dictation');
      const cv = document.createElement('canvas'); cv.width = 640; cv.height = 360; const g = cv.getContext('2d'); let n = 0;
      setInterval(() => { g.fillStyle = `hsl(${n++ * 7 % 360},60%,50%)`; g.fillRect(0, 0, 640, 360); }, 50);
      return cv.captureStream(15);
    };
    window.__said = [];
    window.SpeechRecognition = class { start() { window.__rec = this; } stop() { this.onend && this.onend(); } };
    window.__say = t => window.__rec.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: t }], { isFinal: true })] });
  });
  expect(await open(page, '/genpack/')).toEqual([]);
  await page.evaluate(() => { try { localStorage.removeItem('aog_genpack_job_v1'); } catch (e) {} });
  await page.click('#liveBtn');
  await expect(page.locator('#liveOv')).toBeVisible();
  await page.waitForTimeout(600);
  await page.evaluate(() => __say('Address 1234 Example Lane, Naples'));
  await page.evaluate(() => __say('Service two hundred amp. Panel Square D, inside the garage'));
  await page.evaluate(() => __say('Switch space thirty-two inches wide, forty inches tall, right of the meter'));
  await page.click('.lv-btn.stop');
  await expect(page.locator('#liveOv')).toBeHidden();
  const labels = await page.evaluate(() => photos.map(p => p.label));
  expect(labels).toEqual(['Front of house', 'Meter / service', 'Switch wall']);
  await expect(page.locator('#transcript')).toHaveValue(/Address 1234 Example Lane, Naples\. Service two hundred amp/);
  await expect(page.locator('#photoRow .thumb')).toHaveCount(3);
  await page.click('#readBtn');
  await expect(page.locator('[data-k="address"]')).toHaveValue('1234 Example Lane, Naples');
  await expect(page.locator('[data-k="svcAmps"]')).toHaveValue('200');
});

test('live record: words show while you talk and the picture is taken when the stop is said, not when the sentence ends', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => { const cv = document.createElement('canvas'); cv.width = 640; cv.height = 360; const g = cv.getContext('2d'); let n = 0;
      setInterval(() => { g.fillStyle = `hsl(${n++ * 7 % 360},60%,50%)`; g.fillRect(0, 0, 640, 360); }, 50); return cv.captureStream(15); };
    window.SpeechRecognition = class { start() { window.__rec = this; } stop() { this.onend && this.onend(); } };
    window.__part = (t, i, fin) => window.__rec.onresult({ resultIndex: i, results: Object.assign([], { [i]: Object.assign([{ transcript: t }], { isFinal: !!fin }), length: i + 1 }) });
  });
  expect(await open(page, '/genpack/')).toEqual([]);
  await page.evaluate(() => { try { localStorage.removeItem('aog_genpack_job_v1'); } catch (e) {} });
  await page.click('#liveBtn');
  await page.waitForTimeout(600);
  await page.evaluate(() => __part('generator spot is', 0, false));
  await expect(page.locator('#liveSaid')).toContainText('generator spot is');            // shows before the sentence is final
  expect(await page.evaluate(() => photos.map(p => p.label))).toEqual(['Generator spot']);  // picture taken on the spot
  await page.evaluate(() => __part('generator spot is in the back yard by the AC panel', 0, false));
  await page.evaluate(() => __part('Generator spot is in the back yard by the AC panel', 0, true));
  expect(await page.evaluate(() => photos.map(p => p.label))).toEqual(['Generator spot']);  // no second picture when it finalizes
  await expect(page.locator('#transcript')).toHaveValue('Generator spot is in the back yard by the AC panel.');
  await page.evaluate(() => __part('gas meter on the north side', 1, false));
  expect(await page.evaluate(() => photos.map(p => p.label))).toEqual(['Generator spot', 'Gas meter']);
  await page.click('.lv-btn.stop');
});

/* ---------------------------------------------------------- the hub's Estimate form → GenPack */
const ESTIMATE = { name: 'Brian Barrett', address: '671 S Barfield Dr', address2: 'Marco Island, FL 34145', hoa: '', sqft: '3,200', flood_zone: 'AE 10',
  parcel: '57900760005 / Marco Island', gen_brand: 'Generac', gen_size: '28kW', placement: ['Back'], elec_run_ft: '65', run: ['attic'], wiring: ['aluminum'],
  num_ts: '2', ts_type_desc: '200A 20 Space', ts_placement: 'Meter', grnd_y: 'Y', ls_y: 'Y', circuits_60a: '2', circuits_100a: '0', coverage: ['whole', 'pool'],
  pad: ['elevated', 'bolted'], stand_height: '3.5 ft', fuel_type: ['needs_tank'], new_tank_size: '500 UG', existing_tank_size: '', gas_appliances: [],
  fuel_underground: '25', fuel_aboveground: '8', fuel_attic: '', gen_notes: 'FPL shutdown needed', pad_notes: '', gas_notes: '', ready_notes: '' };

test('estimate: the Estimate form maps onto the summary (Barfield)', () => {
  test.skip(test.info().project.name !== 'desktop', 'node check');
  const G = rules(), { v } = G.estimateToFields(ESTIMATE);
  expect(v).toMatchObject({ customer: 'Brian Barrett', address: '671 S Barfield Dr, Marco Island, FL 34145', sqft: 3200, floodZone: 'AE', bfe: 10,
    jurisdiction: 'Marco Island', genBrand: 'Generac', genKw: 28, genSpot: 'back of the house', runFt: 65, runType: 'attic', wireMat: 'AL', swCount: '2',
    swAmps: '200', groundingUpdate: 'yes', lmModules: 2, hasPool: 'yes', genOnStand: 'yes', standFt: 3.5, fuel: 'lp', tankNew: 'new', tankGal: '500',
    tankPlace: 'UG', gasPolyFt: 25, gasRigidFt: 8, notes: 'FPL shutdown needed' });
});

test('estimate: pulled from this device or its PDF✎, it fills the summary with no AI key; pictures say they need the key', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  await page.addInitScript(e => { try { localStorage.setItem('aog_estimate_draft', JSON.stringify(Object.assign({ __saved_at: Date.now() }, e))); localStorage.removeItem('aog_anthropic_key'); localStorage.removeItem('aog_genpack_job_v1'); } catch (x) {} }, ESTIMATE);
  expect(await open(page, '/genpack/')).toEqual([]);
  await page.click('#estBtn');
  await expect(page.locator('#estName')).toContainText('Brian Barrett');
  await page.setInputFiles('#photoInput', { name: 'estimate-photo.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') });
  await expect(page.locator('#photoRow .thumb')).toHaveCount(1);
  await page.click('#readBtn');
  await expect(page.locator('[data-k="customer"]')).toHaveValue('Brian Barrett');
  await expect(page.locator('[data-k="genKw"]')).toHaveValue('28');
  await expect(page.locator('[data-k="tankGal"]')).toHaveValue('500');
  await expect(page.locator('#status')).toContainText('needs the AI key');
  await expect(page.locator('#flagList')).toContainText('aren’t read without an AI key');
  // the same data inside an Estimate PDF✎ (AOGDATA keyword)
  const got = await page.evaluate(async e => {
    const d = await PDFLib.PDFDocument.create(); d.addPage(); d.setKeywords(['AOGDATA:' + btoa(unescape(encodeURIComponent(JSON.stringify(e))))]);
    const f = new File([await d.save()], 'Estimate.pdf', { type: 'application/pdf' });
    return (await estimateFromPdf(f)).name;
  }, ESTIMATE);
  expect(got).toBe('Brian Barrett');
});

test('AI read: a retired saved model is swapped for the current default and the read still works', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  await page.addInitScript(() => { if (window.top !== window) return; try { localStorage.setItem('aog_anthropic_key', 'sk-ant-test'); localStorage.setItem('aog_anthropic_model', 'claude-sonnet-4-5'); localStorage.removeItem('aog_genpack_job_v1'); } catch (e) {} });   // top page only: the hidden Property Lookup frame loads too
  const models = [];
  await page.route(/api\.anthropic\.com\/v1\/messages/, async r => {
    const body = JSON.parse(r.request().postData()); models.push(body.model);
    if (body.model === 'claude-sonnet-4-5') return r.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ type: 'error', error: { type: 'not_found_error', message: 'model: claude-sonnet-4-5 was retired' } }) });
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ fields: { sqft: 3700, floodZone: 'AE' }, flags: [] }) }] }) });
  });
  expect(await open(page, '/genpack/')).toEqual([]);
  await typeIn(page, EXAMPLE);
  await page.click('#readBtn');
  await expect(page.locator('[data-k="sqft"]')).toHaveValue('3700');
  expect(models.slice(0, 2)).toEqual(['claude-sonnet-4-5', 'claude-sonnet-5-5']);   // (then the double check, on the new model)
  expect(models.slice(2).every(m => m === 'claude-sonnet-5-5')).toBe(true);
  expect(await page.evaluate(() => localStorage.getItem('aog_anthropic_model'))).toBe('claude-sonnet-5-5');
  await expect(page.locator('#flagList')).toContainText('switched to claude-sonnet-5-5');
});

test('load calc: loads read off panel schedules and nameplates land in the Load Calc rows', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  await page.addInitScript(() => { try { localStorage.setItem('aog_anthropic_key', 'sk-ant-test'); localStorage.setItem('aog_anthropic_model', 'claude-sonnet-5-5'); } catch (e) {} window.AOGConfirm = () => Promise.resolve(true); });
  const loads = [
    { type: 'well', name: 'Well pump', va: 2400, volts: 240, qty: 1 },
    { type: 'wh', name: 'Water heater', va: 4500, volts: 240, qty: 1 },
    { type: 'cooktop', name: 'Gas cooktop', gas: true, qty: 1 },
    { type: 'oven', name: 'Wall oven', va: 5000, qty: 2 },
    { type: 'dryer', name: 'Dryer', gas: true },
    { type: 'pool_pump', name: 'Pool pump', hp: '1.5' },
    { type: 'other', name: 'Sauna heater', va: 6000, volts: 240, qty: 1, managed: true },
    { type: 'bogus', name: 'ignored' },
  ];
  await page.route(/api\.anthropic\.com\/v1\/messages/, r => r.fulfill({ status: 200, contentType: 'application/json',
    body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ fields: {}, loads, flags: [] }) }] }) }));
  expect(await open(page, '/genpack/')).toEqual([]);
  await readExample(page);
  expect(await page.evaluate(() => job.loads.length)).toBe(7);
  expect(await page.evaluate(() => job.v.hasPool)).toBe('yes');   // pool pump on the schedule → there's a pool
  await confirmJob(page);
  await expect(page.locator('#lcOut table.lct')).toContainText('Well pump');
  await expect(page.locator('#lcOut')).toContainText('Standard house loads in the calc: Water heater 4,500 VA');
  await expect(page.locator('#lcOut table.lct tr', { hasText: 'Sauna heater' })).toContainText('6,000');
  await expect(page.locator('#lcOut table.lct tr', { hasText: 'Sauna heater' })).toContainText('shed (load management)');   // it was on the load-shed module
  expect(await page.locator('#lcOut table.lct tr', { hasText: 'Water heater' }).count()).toBe(1);                           // not listed twice
  await page.evaluate(() => { window.AOGConfirm = () => Promise.resolve(true); });
  await Promise.all([page.waitForURL(/\/load-calcs\//), page.evaluate(() => sendTo('load-calcs'))]);
  await page.waitForTimeout(1600);
  const filled = await page.evaluate(() => window.__genpackFilled);
  expect(filled.missed, await page.locator('#genpack-fill-banner').innerText()).toBe(0);
  await expect(page.locator('#va_well')).toHaveValue('2400');
  await expect(page.locator('#va_wh')).toHaveValue('4500');
  expect(await page.evaluate(() => +document.getElementById('qty_range_1').value || 0)).toBe(0);   // the calc shows a zero qty blank
  await expect(page.locator('#gas_cooktop_1')).toBeChecked();
  await expect(page.locator('#qty_oven_1')).toHaveValue('2');
  await expect(page.locator('#gas_dry1')).toBeChecked();
  await expect(page.locator('#has_pool')).toBeChecked();
  expect(await page.evaluate(() => document.getElementById('ppva_1').selectedOptions[0].text)).toMatch(/^1\.5 HP/);
  const n = await page.evaluate(() => extraApplCount);
  await expect(page.locator('#xname_' + n)).toHaveValue('Sauna heater');
  await expect(page.locator('#xva_' + n)).toHaveValue('6000');
  await expect(page.locator('#xmgd_' + n)).toBeChecked();
});

test('load calc: GenPack makes the managed and the unmanaged load calc PDFs and puts both in the package', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  await page.addInitScript(() => { try { localStorage.setItem('aog_anthropic_key', 'sk-ant-test'); } catch (e) {} });
  const loads = [{ type: 'other', name: 'Sauna heater', va: 6000, volts: 240, qty: 1, managed: true }, { type: 'pool_pump', name: 'Pool pump', hp: '1.5', managed: true }];
  await page.route(/api\.anthropic\.com\/v1\/messages/, r => r.fulfill({ status: 200, contentType: 'application/json',
    body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ fields: { sqft: 3200, ahu1: '4 ton / 10 kW' }, loads, flags: [] }) }] }) }));
  expect(await open(page, '/genpack/')).toEqual([]);
  await readExample(page);
  await confirmJob(page);
  await expect(page.locator('#lcPdfOut button')).toHaveCount(2, { timeout: 30000 });
  await expect(page.locator('#lcPdfOut')).toContainText('Managed load calc PDF');
  await expect(page.locator('#lcPdfOut')).toContainText('Unmanaged load calc PDF');
  await expect(page.locator('#lcOut')).toContainText('Unmanaged (everything on)');
  const info = await page.evaluate(async () => {
    const out = [];
    for (const f of pkg.lcPdf) { const d = await PDFLib.PDFDocument.load(f.bytes.slice(0)); out.push({ name: f.name, managed: f.managed, pages: d.getPageCount() }); }
    const u = +(/(\d+)/.exec(pkg.lcU.dem.replace(/,/g, '')) || [])[1], m = +(/(\d+)/.exec(pkg.lc.dem.replace(/,/g, '')) || [])[1];
    return { out, more: u > m };
  });
  expect(info.out.map(x => x.managed)).toEqual([true, false]);
  expect(info.out[0].name).toMatch(/^Managed-/); expect(info.out[1].name).toMatch(/^Unmanaged-/);
  expect(info.out.every(x => x.pages >= 1)).toBe(true);
  expect(info.more).toBe(true);   // turning the managed loads back on raises the demand
  const [dl] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => { window.AOGConfirm = () => Promise.resolve(false); return downloadPackage(); })]);
  const fs = require('fs'); const buf = fs.readFileSync(await dl.path());
  const pages = await page.evaluate(async b => (await PDFLib.PDFDocument.load(new Uint8Array(b))).getPageCount(), [...buf]);
  expect(pages).toBeGreaterThanOrEqual(1 + info.out[0].pages + info.out[1].pages);
});

test('GPS address: lists the nearest houses, fills only the one the estimator picks, and flags a different address', async ({ page, context }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 26.14200, longitude: -81.79500, accuracy: 9 });
  const feat = (num, street, lat, lng) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] },
    properties: { name: num + ' ' + street, full_address: num + ' ' + street + ', Naples, Florida 34102', context: { address: { address_number: num, street_name: street }, place: { name: 'Naples' } } } });
  expect(await open(page, '/genpack/')).toEqual([]);
  await page.route(/api\.mapbox\.com\/search\/geocode\/v6\/reverse/, r => r.fulfill({ status: 200, contentType: 'application/json',
    body: JSON.stringify({ features: [feat('1238', 'Example Lane', 26.14211, -81.79500), feat('1234', 'Example Lane', 26.14203, -81.79501), feat('1230', 'Example Lane', 26.14260, -81.79500)] }) }));   // after open(): it blocks address lookups
  await page.evaluate(() => { try { localStorage.removeItem('aog_genpack_job_v1'); } catch (e) {} });
  await page.reload(); await page.waitForTimeout(400);
  await page.evaluate(() => { document.getElementById('moreIn').open = true; }); await page.click('#gpsBtn');
  const opts = page.locator('#gpsBox .opt');
  await expect(opts).toHaveCount(3);
  await expect(opts.nth(0)).toContainText('1234 Example Lane, Naples');      // nearest first, not the first one Mapbox sent
  await expect(opts.nth(0)).toContainText('3 m away');
  await expect(page.locator('#gpsBox')).toContainText('Two houses are about the same distance');   // 3 m vs 17 m
  expect(await page.evaluate(() => job.gps)).toBeNull();                       // nothing filled until a tap
  await opts.nth(0).click();
  await expect(page.locator('#gpsName')).toContainText('1234 Example Lane, Naples · verified on site');
  // narration with no address → the verified one fills it
  await typeIn(page, 'Customer is Smith. Generator 26 kW natural gas.');
  await page.click('#readBtn');
  await expect(page.locator('[data-k="address"]')).toHaveValue('1234 Example Lane, Naples');
  // a different address said on the walk-through is flagged, not silently replaced
  await typeIn(page, 'Customer is Smith. Address 1238 Example Lane, Naples. Generator 26 kW natural gas.');
  await page.click('#readBtn');
  await expect(page.locator('#flagList')).toContainText('you verified “1234 Example Lane, Naples”');
});

test('automatic: today\'s Estimate comes in on its own, stopping the recording reads it, and one tap fills every form', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  await page.addInitScript(e => {
    navigator.mediaDevices.getUserMedia = async () => { const cv = document.createElement('canvas'); cv.width = 320; cv.height = 180; const g = cv.getContext('2d'); let n = 0;
      setInterval(() => { g.fillStyle = `hsl(${n++ * 7 % 360},60%,50%)`; g.fillRect(0, 0, 320, 180); }, 50); return cv.captureStream(10); };
    window.SpeechRecognition = class { start() { window.__rec = this; } stop() { this.onend && this.onend(); } };
    window.__say = t => window.__rec.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: t }], { isFinal: true })] });
    if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1');
      localStorage.removeItem('aog_genpack_job_v1'); localStorage.setItem('aog_estimate_draft', JSON.stringify(Object.assign({}, e, { __saved_at: Date.now() - 3600e3 }))); }
    window.AOGConfirm = () => Promise.resolve(true);
  }, ESTIMATE);
  expect(await open(page, '/genpack/')).toEqual([]);
  await expect(page.locator('#estName')).toContainText('Brian Barrett');                 // no tap needed
  await expect(page.locator('#status')).toContainText('automatically');
  await page.click('#liveBtn'); await page.waitForTimeout(500);
  await page.evaluate(() => __say('Service two hundred amp. Meter main.'));
  await page.click('.lv-btn.stop');
  await expect(page.locator('#summaryCard')).toBeVisible();                              // read on its own
  await expect(page.locator('[data-k="customer"]')).toHaveValue('Brian Barrett');
  await page.evaluate(() => { window.AOGConfirm = () => Promise.resolve(true); document.querySelectorAll('#summaryCard details').forEach(d => { d.open = true; }); });
  await confirmJob(page);
  await page.evaluate(() => fillAll());
  await expect(page.locator('#fillAllOut')).toContainText('forms are filled');
  // the paperwork prints itself: this device's Estimate, Site Visit, Pre-Checklist, Gas Install (propane job)
  await expect(page.locator('#formPdfOut button')).toHaveCount(4, { timeout: 120000 });
  const printed = await page.evaluate(async () => { const out = []; for (const f of pkg.formPdfs) { const d = await PDFLib.PDFDocument.load(f.bytes.slice(0), { ignoreEncryption: true }); out.push([f.target, d.getPageCount() > 0, f.name]); } return out; });
  expect(printed.map(x => x[0])).toEqual(['estimate', 'site-visit', 'pre-checklist', 'gas-install']);
  expect(printed.every(x => x[1])).toBe(true);
  // each form fills itself when opened; the Load Calc's hidden preview copy didn't take its fill
  await page.goto('/site-visit/'); await page.waitForTimeout(1500);
  await expect(page.locator('[data-field="customer-name"]')).toHaveValue('Brian Barrett');   // printing it saved it filled
  await page.goto('/load-calcs/'); await page.waitForTimeout(1500);
  await expect(page.locator('#j_co')).toHaveValue('Brian Barrett');
  const left = await page.evaluate(() => Object.keys((JSON.parse(localStorage.getItem('aog_genpack_fill_all') || 'null') || { forms: {} }).forms));
  expect(left).toEqual(['elect-install']);   // printing already opened (and so filled) the others
});

test('Property Lookup: after the GPS pick it runs on its own and fills jurisdiction, flood, BFE and sq ft, with setbacks and the generator rule', async ({ page, context }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 25.9215, longitude: -81.6992, accuracy: 6 });
  expect(await open(page, '/genpack/')).toEqual([]);
  await page.route(/api\.mapbox\.com\/search\/geocode\/v6\/reverse/, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ features: [
    { geometry: { coordinates: [-81.6992, 25.9215] }, properties: { full_address: '671 S Barfield Dr, Marco Island, Florida 34145', context: { address: { address_number: '671', street_name: 'S Barfield Dr' }, place: { name: 'Marco Island' } } } }] }) }));
  // a stand-in Property Lookup with the same hooks the real one has (the real one needs county GIS servers)
  await page.route(/\/property-lookup\/\?walkthrough=1/, r => r.fulfill({ contentType: 'text/html', body: `<!doctype html><input id="addr"><script>
    var _lookupActive = 0; window.__exportData = null; window.__lastCity = 'MARCO ISLAND'; window.__lastCounty = 'COLLIER'; window.__cityIsPostal = false;
    window.searched = null;
    async function doSearch(){ window.parent.__plSearched = document.getElementById('addr').value; _lookupActive++; await new Promise(r => setTimeout(r, 600));
      window.__exportData = { address: '671 S BARFIELD DR', county: 'Collier', municipality: 'Marco Island', municipalityLegal: 'City of Marco Island', zoning: 'RSF-3',
        floodZone: 'AE', bfe: 10, sqft: '2671', windVult: 170, parcelId: '57802200006', owner: 'BARRETT', groundElevMed: 7.8 }; _lookupActive--; }
    function _sbLoad(){ return Promise.resolve(); }
    function setbacksFor(c, n, z){ return { jur: { name: 'Marco Island', reach: 'gen', gen: [{ cite: 'Sec. 30-1004(a)(4)', text: 'Generators may project into a required side or rear yard…' }] }, row: { front: 25, side: 7.5, rear: 25 } }; }
  </script>` }));
  await page.evaluate(() => { try { localStorage.removeItem('aog_genpack_job_v1'); } catch (e) {} });
  await page.reload(); await page.waitForTimeout(400);
  await page.evaluate(() => { document.getElementById('moreIn').open = true; }); await page.click('#gpsBtn');
  await page.locator('#gpsBox .opt').first().click();
  await expect(page.locator('#propBox')).toContainText('City of Marco Island', { timeout: 15000 });
  expect(await page.evaluate(() => window.__plSearched)).toBe('671 S Barfield Dr, Marco Island, Florida 34145');
  await expect(page.locator('#propBox')).toContainText('Zoning RSF-3');
  await expect(page.locator('#propBox')).toContainText('front 25 ft · side 7.5 ft · rear 25 ft');
  await expect(page.locator('#propBox')).toContainText('Generator rules');
  await typeIn(page, 'Customer is Barrett.');
  await page.click('#readBtn');
  await expect(page.locator('[data-k="jurisdiction"]')).toHaveValue('City of Marco Island');
  await expect(page.locator('[data-k="bfe"]')).toHaveValue('10');
  await expect(page.locator('[data-k="sqft"]')).toHaveValue('2671');
  await page.evaluate(() => { job.v.floodZone = 'X'; job.src.floodZone = 'typed'; renderSummary(); });
  await expect(page.locator('#flagList')).toContainText('Flood zone is X but Property Lookup says AE');   // what was typed stays, flagged
});

test('managed load calc: with no managed loads named, it sheds the ACs first, then the biggest loads, until it fits the contract generator', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  await page.addInitScript(() => { if (window.top !== window) return; try { localStorage.setItem('aog_anthropic_key', 'sk-ant-test'); } catch (e) {} });
  const loads = [{ type: 'car', name: 'EV charger', va: 9600, volts: 240, qty: 1 }, { type: 'htub', name: 'Hot tub', va: 6000, volts: 240, qty: 1 }];
  await page.route(/api\.anthropic\.com\/v1\/messages/, r => r.fulfill({ status: 200, contentType: 'application/json',
    body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ fields: { sqft: 3600, ahu1: '5 ton / 10 kW', ahu2: '4 ton / 10 kW' }, loads, flags: [] }) }] }) }));
  expect(await open(page, '/genpack/')).toEqual([]);
  await readExample(page);
  await page.evaluate(() => { job.v.managedLoads = ''; job.v.genKw = 26; job.src.genKw = 'typed'; renderSummary(); });
  await confirmJob(page);
  await expect(page.locator('#lcPdfOut button')).toHaveCount(2, { timeout: 40000 });
  const lc = await page.evaluate(() => ({ shed: pkg.lc.autoShed && pkg.lc.autoShed.shed, fits: pkg.lc.autoShed && pkg.lc.autoShed.fits, m: pkg.lc.gen, u: pkg.lcU && pkg.lcU.gen }));
  expect(lc.shed[0]).toMatch(/^AC /);                      // the AC goes first
  expect(lc.fits).toBe(true);
  expect(+/(\d+)/.exec(lc.m)[1]).toBeLessThanOrEqual(26);
  expect(+/(\d+)/.exec(lc.u)[1]).toBeGreaterThan(26);
  await expect(page.locator('#lcOut')).toContainText('Load management picked for you');
  expect(await page.evaluate(() => pkg.lcPdf.map(f => f.managed))).toEqual([true, false]);
});

test('speech from video: recording with sound is written out on the phone when you stop, then read; a failure says what else to do', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  await page.addInitScript(() => {
    window.__asked = [];
    navigator.mediaDevices.getUserMedia = async (c) => { window.__asked.push(c);
      const cv = document.createElement('canvas'); cv.width = 320; cv.height = 180; const g = cv.getContext('2d'); let n = 0;
      setInterval(() => { g.fillStyle = `hsl(${n++ * 7 % 360},60%,50%)`; g.fillRect(0, 0, 320, 180); }, 50);
      const s = cv.captureStream(10);
      if (c.audio) { const ac = new AudioContext(), o = ac.createOscillator(), d = ac.createMediaStreamDestination(); o.connect(d); o.start(); d.stream.getAudioTracks().forEach(t => s.addTrack(t)); }
      return s; };
    window.SpeechRecognition = class { start() { window.__liveDictation = true; } stop() {} };
    try { localStorage.removeItem('aog_genpack_job_v1'); localStorage.setItem('aog_live_sound', '1'); } catch (e) {}
  });
  expect(await open(page, '/genpack/')).toEqual([]);
  await expect(page.locator('#liveSound')).toBeChecked();                  // the choice is remembered
  // Whisper itself needs the model download (Hugging Face), so the test stands in for it
  await page.evaluate(() => { AOGSpeech.transcribe = async (blob, o) => { window.__heardBlob = blob.size;
    o.onProgress({ phase: 'download', model: 'Base', loaded: 40e6, total: 77e6 }); o.onProgress({ phase: 'transcribe', model: 'Base', done: 0, total: 9 });
    return { text: 'Address 1234 Example Lane, Naples. Service two hundred amp. Meter main.', model: 'Base', seconds: 9,
      segments: [{ text: 'Address 1234 Example Lane, Naples.', start: 0.2, end: 2.5 }, { text: 'Service two hundred amp. Meter main.', start: 2.6, end: 5 }] }; }; });
  await page.click('#liveBtn'); await page.waitForTimeout(2500);
  expect(await page.evaluate(() => window.__asked[0].audio)).toBe(true);   // the video keeps its sound
  expect(await page.evaluate(() => !!window.__liveDictation)).toBe(false);                  // no live dictation fighting for the mic
  await page.click('.lv-btn.stop');
  await expect(page.locator('#speechBox')).toContainText('Wrote out 0:09 of speech with Whisper Base', { timeout: 15000 });
  expect(await page.evaluate(() => window.__heardBlob)).toBeGreaterThan(0);
  await expect(page.locator('#transcript')).toHaveValue(/Address 1234 Example Lane, Naples\. Service two hundred amp/);
  await expect(page.locator('#summaryCard')).toBeVisible();                                  // read on its own
  await expect(page.locator('[data-k="svcAmps"]')).toHaveValue('200');
  // when it can't run (old phone, no signal for the first download…) it says what else works
  await page.evaluate(() => { AOGSpeech.transcribe = async () => { throw new Error('out of memory'); }; });
  expect(await page.evaluate(() => speechFromMedia(new Blob(['x'], { type: 'video/mp4' }), { name: 'yard.mov' }))).toBe(false);
  await expect(page.locator('#speechBox')).toContainText('Couldn’t write out the speech on this phone (out of memory)');
  await expect(page.locator('#speechBox')).toContainText('Voice Memos');
});

test('Property Lookup: typing the address on the summary looks it up too, and a mistyped jurisdiction is flagged', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  expect(await open(page, '/genpack/')).toEqual([]);
  await page.route(/\/property-lookup\/\?walkthrough=1/, r => r.fulfill({ contentType: 'text/html', body: `<!doctype html><input id="addr"><script>
    var _lookupActive = 0; window.__exportData = null; window.__lastCity = ''; window.__lastCounty = 'COLLIER'; window.__cityIsPostal = false;
    async function doSearch(){ window.parent.__plSearched = document.getElementById('addr').value; _lookupActive++; await new Promise(r => setTimeout(r, 500));
      window.__exportData = { address: '15697 GENOVA DR', county: 'Collier', municipality: '', municipalityLegal: '', zoning: 'PUD', floodZone: 'X', sqft: '2200' }; _lookupActive--; }
    function _sbLoad(){ return Promise.resolve(); } function setbacksFor(){ return null; }
  </script>` }));
  await page.evaluate(() => { try { localStorage.removeItem('aog_genpack_job_v1'); } catch (e) {} });
  await page.reload(); await page.waitForTimeout(400);
  await typeIn(page, 'Customer is Harcum.');
  await page.click('#readBtn');
  await page.evaluate(() => document.querySelectorAll('#summaryCard details').forEach(d => { d.open = true; }));
  await page.fill('[data-k="jurisdiction"]', 'Collier couty'); await page.locator('[data-k="jurisdiction"]').dispatchEvent('change');
  await page.fill('[data-k="address"]', '15697 Genova Dr'); await page.locator('[data-k="address"]').dispatchEvent('change');
  await expect(page.locator('#propBox')).toContainText('Collier County', { timeout: 15000 });
  expect(await page.evaluate(() => window.__plSearched)).toBe('15697 Genova Dr');
  await expect(page.locator('#flagList')).toContainText('Jurisdiction is “Collier couty” but Property Lookup says “Collier County”');
  await expect(page.locator('[data-k="sqft"]')).toHaveValue('2200');            // blanks filled from the lookup
});

test('gas iso: the automatic pick can be changed by hand from the package', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  expect(await open(page, '/genpack/')).toEqual([]);
  await readExample(page);
  await confirmJob(page);
  const auto = await page.evaluate(() => pkg.iso.name);
  await expect(page.locator('#isoChoose option:checked')).toContainText('★');
  const other = await page.evaluate(a => [...document.querySelectorAll('#isoChoose option')].map(o => o.value).find(v => v !== a), auto);
  await page.evaluate(() => pkgTab('gas'));
  await page.selectOption('#isoChoose', other);
  await expect(page.locator('#gasOut')).toContainText('Picked by hand');
  expect(await page.evaluate(() => pkg.iso.name)).toBe(other);
  await page.click('text=Go back to the automatic pick');
  expect(await page.evaluate(() => pkg.iso.name)).toBe(auto);
});

test('pick sheet: a printable PDF and an Excel of the pick list, and it goes in the package', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  expect(await open(page, '/genpack/')).toEqual([]);
  await readExample(page);
  await confirmJob(page);
  const info = await page.evaluate(async () => { const b = await pickSheetBytes(); const d = await PDFLib.PDFDocument.load(b);
    return { pages: d.getPageCount(), title: d.getTitle(), rows: pickRows().rows.filter(r => !r.head).length, n: pkg.picks.electrical.length + pkg.picks.gas.length, bytes: Array.from(b) }; });
  expect(info.pages).toBeGreaterThanOrEqual(1);
  expect(info.title).toMatch(/^Pick Sheet - /);
  expect(info.rows).toBe(info.n);                              // every pick-list line is on the sheet
  if (process.env.SP) require('fs').writeFileSync(process.env.SP + '/picksheet.pdf', Buffer.from(info.bytes));
  await page.evaluate(() => pkgTab('picks'));
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('text=📊 Pick sheet Excel')]);
  expect(dl.suggestedFilename()).toMatch(/^Pick Sheet - .*\.xlsx$/);
});

test('package PDF: the summary is laid out (job, property, generator, details, code checks, flags), not a wall of text', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  expect(await open(page, '/genpack/')).toEqual([]);
  await readExample(page);
  await confirmJob(page);
  await page.waitForTimeout(1500);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => { window.AOGConfirm = () => Promise.resolve(false); return downloadPackage(); })]);
  const buf = require('fs').readFileSync(await dl.path());
  if (process.env.SP) require('fs').writeFileSync(process.env.SP + '/package.pdf', buf);
  const first = await page.evaluate(async b => { const d = await PDFLib.PDFDocument.load(new Uint8Array(b)); return d.getPageCount(); }, [...buf]);
  expect(first).toBeGreaterThan(2);
  // the summary comes out as its own laid-out pages ahead of the pick sheet and the rest
  const sum = await page.evaluate(async () => { const d = await PDFLib.PDFDocument.create(); await summaryPages(d, await d.embedFont(PDFLib.StandardFonts.Helvetica), await d.embedFont(PDFLib.StandardFonts.HelveticaBold)); return d.getPageCount(); });
  expect(sum).toBeGreaterThanOrEqual(1);
  expect(first).toBeGreaterThan(sum);
});

test('homeowner welcome package: five reference sheets filled in with the job', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  expect(await open(page, '/genpack/')).toEqual([]);
  await readExample(page);
  await confirmJob(page);
  await page.waitForTimeout(1500);
  const r = await page.evaluate(async () => { const b = await welcomePackBytes(); const d = await PDFLib.PDFDocument.load(b); return { pages: d.getPageCount(), title: d.getTitle(), b: Array.from(b) }; });
  expect(r.pages).toBe(5);
  expect(r.title).toBe('Welcome package - Smith');
  expect(await page.evaluate(() => String(welcomePackBytes).includes('911'))).toBe(false);   // no 911 on the customer sheets
  if (process.env.SP) require('fs').writeFileSync(process.env.SP + '/welcome.pdf', Buffer.from(r.b));
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('text=🏠 Homeowner welcome package')]);
  expect(dl.suggestedFilename()).toBe('Welcome package - Smith.pdf');
});

test('Package PDF fills every form and prints the paperwork first (once per job), then builds', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  expect(await open(page, '/genpack/')).toEqual([]);
  await readExample(page);
  await confirmJob(page);
  await page.waitForTimeout(1500);
  await page.evaluate(() => { window.__asks = 0; window.AOGConfirm = () => { window.__asks++; return Promise.resolve(true); }; });
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 150000 }), page.evaluate(() => downloadPackage())]);
  expect(await page.evaluate(() => window.__asks)).toBe(1);
  await expect(page.locator('#fillAllOut')).toContainText('forms are filled');
  expect(await page.evaluate(() => pkg.formPdfs.map(f => f.target))).toEqual(['site-visit', 'pre-checklist', 'gas-install']);
  expect(dl.suggestedFilename()).toMatch(/^Walkthrough AI - /);
  // a second package for the same job doesn't ask or re-print
  const [dl2] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => downloadPackage())]);
  expect(await page.evaluate(() => window.__asks)).toBe(1);
  expect(dl2).toBeTruthy();
});

test('Package PDF still builds when the riser or iso can\'t be attached (says so on a page instead)', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  expect(await open(page, '/genpack/')).toEqual([]);
  await readExample(page);
  await confirmJob(page);
  await page.waitForTimeout(1500);
  await page.evaluate(() => { window.AOGConfirm = () => Promise.resolve(false); riserBytes = async () => { throw new Error('pack not on the hub'); }; isoBytes = async () => { throw new Error('iso pack missing'); }; });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => downloadPackage())]);
  expect(dl.suggestedFilename()).toMatch(/^Walkthrough AI - /);
  await expect(page.locator('#pkgStatus')).toContainText('Package PDF saved');
});

test('draft site plan: the labels and boxes follow the job (house format)', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  expect(await open(page, '/genpack/')).toEqual([]);
  const r = await page.evaluate(() => {
    const ng = sitePlanLabels({ genKw: 22, meterType: 'meter main', swLoc: 'at the meter', fuel: 'ng', gasPolyFt: 55, propLineFt: 5.5 }, '');
    const lp = sitePlanLabels({ genKw: 26, meterType: 'meter main', swLoc: 'inside', fuel: 'lp', tankNew: 'new', tankGal: '500', tankPlace: 'UG', gasPolyFt: 20 }, 'and the bathroom window will need to be sealed');
    const P = sitePlanBuild({ address: '1 Test Ln', genBrand: 'Kohler' }, lp, { genBox: [0.05, 0.7] });
    return { ng, lp, P };
  });
  expect(r.ng.genLabel).toBe('22KW'); expect(r.ng.swLabel).toBe('Metermain/ATS'); expect(r.ng.meterLabel).toBeNull();
  expect(r.ng.ngMeter).toBe(true); expect(r.ng.polyLabel).toBe("55' Poly"); expect(r.ng.tankLines).toBeNull();
  expect(r.ng.genLines).toContain("-Generator will be 5.5' from the lot line");
  expect(r.ng.genLines).toContain('-Generator will be 48" x 26"');
  expect(r.lp.swLabel).toBe('Panel/ATS'); expect(r.lp.meterLabel).toBe('Metermain');
  expect(r.lp.tankLabel).toBe('500 Gallon'); expect(r.lp.tankLines[0]).toBe('Proposed location of 500-gallon LPG tank');
  expect(r.lp.tankLines).toContain('-Tank will have a magnesium anti-corrosion anode');
  expect(r.lp.seal).toBe('Bathrm window to be sealed');
  expect(r.P.genBox.lines).toContain("-Generator will be __' from the lot line");   // not said: left for the tech
  expect(r.P.genBox.at).toEqual([0.05, 0.7]);
  expect(r.P.genPic).toBe('kohler');
  expect(r.P.tankBox.lines.length).toBe(8);
});

test('draft site plan opens in the Site Annotator on the survey with the markups placed', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  test.setTimeout(90000);
  await useLocalLibs(page.context());
  expect(await open(page, '/genpack/')).toEqual([]);
  await readExample(page);
  await confirmJob(page);
  // a plain one-page survey, and the AI's rough spots
  await page.evaluate(async () => {
    const d = await PDFLib.PDFDocument.create(); const pg = d.addPage([792, 612]);
    pg.drawRectangle({ x: 150, y: 120, width: 470, height: 350, borderWidth: 1.2 }); pg.drawRectangle({ x: 260, y: 200, width: 230, height: 180, borderWidth: 2 });
    const b = await d.save(); let s = ''; b.forEach(c => s += String.fromCharCode(c));
    survey = { kind: 'pdf', name: 'survey.pdf', b64: btoa(s) };
    localStorage.setItem('aog_anthropic_key', 'sk-ant-test');
  });
  let asked = '';
  await page.route(/api\.anthropic\.com\/v1\/messages/, r => { asked = r.request().postData(); return r.fulfill({ status: 200, contentType: 'application/json',
    body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ genBox: [0.03, 0.75], tankBox: [0.55, 0.05] }) }] }) }); });
  const [plan] = await Promise.all([page.context().waitForEvent('page'), page.click('text=🗺️ Draft site plan')]);
  await expect(page.locator('#sitePlanOut')).toContainText('Opened in the Site Annotator');
  expect(asked).toContain('blank areas for text boxes');
  await plan.waitForURL(/site-annotator\/\?walkthrough=plan/);
  // it asks for one tap per item: generator, meter / switch, tank
  const bar = plan.locator('#aog-plan-ask');
  await expect(bar).toContainText('Tap the generator', { timeout: 30000 });
  const box = await plan.locator('#viewport').boundingBox();
  const tap = (fx, fy) => plan.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
  await tap(0.4, 0.45); await expect(bar).toContainText('meter / transfer switch');
  await tap(0.55, 0.6); await expect(bar).toContainText('LP tank');
  await tap(0.3, 0.3); await expect(bar).toContainText('bend in the gas line');
  await expect(plan.locator('#aog-plan-skip')).toBeHidden();
  await tap(0.3, 0.45); await expect(bar).toContainText('1 bend');           // the poly run goes around the house
  await plan.click('#aog-plan-done');
  await expect(plan.locator('#aog-plan-bar')).toHaveCount(0);
  await expect(plan.locator('#toast')).toContainText('Draft site plan placed', { timeout: 10000 });
  await expect(plan.locator('#cust-addr')).toHaveValue(/1234 Example Lane/);
  await expect(plan.locator('#aog-wt-back')).toBeVisible();                    // ✕ Walkthrough AI closes this tab
  // the notes have a box (gray border) wide enough for the PDF's Helvetica, and the export stays vector
  const st = await plan.evaluate(() => window._aogExportState());
  expect(st.vec).toBe(true); expect(st.moved).toBe(false);
  const fits = await plan.evaluate(notes => notes.map(n => { const c = document.createElement('canvas').getContext('2d'); c.font = n.fs + 'px Helvetica, Arial, sans-serif';
    const lw = Math.max(...String(n.text).split('\n').map(l => c.measureText(l).width)); return { fit: n.w > lw, border: n.border, bw: n.bw }; }), st.notes);
  expect(fits.length).toBeGreaterThan(0);
  for (const f of fits) { expect(f.fit).toBe(true); expect(f.bw).toBeGreaterThanOrEqual(1); expect(f.border).not.toMatch(/^#?(ff0000|d32f2f|e53935)$/i); }
  if (process.env.SP) await plan.screenshot({ path: process.env.SP + '/siteplan.png' });
  // the hand-off is used once
  const left = await plan.evaluate(() => new Promise(res => { const rq = indexedDB.open('aog_siteplan_handoff', 1); rq.onsuccess = e => { const g = e.target.result.transaction('h').objectStore('h').get('plan'); g.onsuccess = () => res(!!g.result); }; }));
  expect(left).toBe(false);
});

test('speech on iPhone: when the background worker can\'t import Whisper ("Importing a module script failed"), it runs on the page instead', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  // a stand-in for transformers.js that, like iPhone Safari, won't import inside the worker
  await page.route('**/fake-transformers-ios.js', r => r.fulfill({ contentType: 'text/javascript', body:
    'if(typeof window==="undefined") throw new TypeError("Importing a module script failed.");' +
    'export const env={};export async function pipeline(){return async function(a){return {text:"heard on the page"};};}' }));
  expect(await open(page, '/genpack/')).toEqual([]);
  const r = await page.evaluate(async () => {
    AOGSpeech.LIB = AOGSpeech.LIB2 = location.origin + '/fake-transformers-ios.js';
    const sr = 16000, n = sr * 6, ac = new OfflineAudioContext(1, n, sr), o = ac.createOscillator(), g = ac.createGain();
    o.connect(g); g.connect(ac.destination); g.gain.setValueAtTime(0.3, 0); o.start();
    const d = (await ac.startRendering()).getChannelData(0);
    const wav = new DataView(new ArrayBuffer(44 + n * 2)), w = (o2, s) => { for (let i = 0; i < s.length; i++) wav.setUint8(o2 + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); wav.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true);
    wav.setUint32(24, sr, true); wav.setUint32(28, sr * 2, true); wav.setUint16(32, 2, true); wav.setUint16(34, 16, true); w(36, 'data'); wav.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) wav.setInt16(44 + i * 2, Math.max(-1, Math.min(1, d[i])) * 32767, true);
    try { return (await AOGSpeech.transcribe(new Blob([wav.buffer], { type: 'audio/wav' }), { pref: 'tiny' })).text; } catch (e) { return 'ERR ' + e.message; }
  });
  expect(r).toBe('heard on the page');
});

test('speech runs in a background worker: the page keeps responding while Whisper works, and Stop ends it at once', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  // a stand-in for transformers.js (the real one downloads from Hugging Face): each piece takes 1.5 s of solid work
  await page.route('**/fake-transformers.js', r => r.fulfill({ contentType: 'text/javascript', body:
    'export const env={};export async function pipeline(task,id,o){o.progress_callback({file:"m.onnx",loaded:5,total:10});' +
    'return async function(a){const t=Date.now();while(Date.now()-t<1500){}return {text:"piece of "+a.length};};}' }));
  expect(await open(page, '/genpack/')).toEqual([]);
  const r = await page.evaluate(async () => {
    AOGSpeech.LIB = location.origin + '/fake-transformers.js';
    // 40 s of a tone with a pause in the middle → two pieces
    const sr = 16000, n = sr * 40, ac = new OfflineAudioContext(1, n, sr), o = ac.createOscillator(), g = ac.createGain();
    o.connect(g); g.connect(ac.destination); g.gain.setValueAtTime(0.3, 0); g.gain.setValueAtTime(0, 18); g.gain.setValueAtTime(0.3, 20); o.start();
    const buf = await ac.startRendering(), d = buf.getChannelData(0);
    // as a WAV file
    const wav = new DataView(new ArrayBuffer(44 + n * 2)), w = (o2, s) => { for (let i = 0; i < s.length; i++) wav.setUint8(o2 + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); wav.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true);
    wav.setUint32(24, sr, true); wav.setUint32(28, sr * 2, true); wav.setUint16(32, 2, true); wav.setUint16(34, 16, true); w(36, 'data'); wav.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) wav.setInt16(44 + i * 2, Math.max(-1, Math.min(1, d[i])) * 32767, true);
    const blob = new Blob([wav.buffer], { type: 'audio/wav' });
    let ticks = 0, maxGap = 0, last = performance.now();
    const iv = setInterval(() => { const t = performance.now(); maxGap = Math.max(maxGap, t - last); last = t; ticks++; }, 50);
    const phases = [];
    const out = await AOGSpeech.transcribe(blob, { pref: 'base', onProgress: p => phases.push(p.phase) });
    clearInterval(iv);
    // Stop in the middle of a piece ends it right away
    const ctl = new AbortController(), t0 = performance.now();
    const p2 = AOGSpeech.transcribe(blob, { pref: 'base', signal: ctl.signal });
    setTimeout(() => ctl.abort(), 2200);
    const out2 = await p2;
    return { text: out.text, n: out.segments.length, ticks, maxGap, phases: [...new Set(phases)], stopped: out2.stopped, stopMs: performance.now() - t0 };
  });
  expect(r.n).toBe(2);
  expect(r.text).toContain('piece of');
  expect(r.phases).toEqual(expect.arrayContaining(['audio', 'download', 'transcribe']));
  expect(r.maxGap).toBeLessThan(500);          // the page never froze (each piece blocked 1.5 s — in the worker)
  expect(r.stopped).toBe(true);
  expect(r.stopMs).toBeLessThan(3200);         // stopped mid-piece, not after it
});

test('a tool opened from Walkthrough AI has a ✕ Walkthrough AI button that goes straight back', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  expect(await open(page, '/genpack/')).toEqual([]);
  await readExample(page);
  await confirmJob(page);
  await page.evaluate(() => { window.AOGConfirm = () => Promise.resolve(true); sendTo('site-visit'); });
  await page.waitForURL(/\/site-visit\/$/);
  const back = page.locator('#aog-wt-back');
  await expect(back).toBeVisible();
  await expect(back).toHaveAttribute('data-html2canvas-ignore', 'true');      // never in the form's PDF
  await back.click();
  await page.waitForURL(/\/genpack\/$/);
  await expect(page.locator('#packageCard')).toBeVisible();                   // the job is still there
  // the same form opened from the hub has no button
  await page.goto('/site-visit/'); await page.waitForTimeout(500);
  await expect(page.locator('#aog-wt-back')).toHaveCount(0);
});

test('AI double check: a required field still blank after the read gets a focused second look — only with a real quote', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  await page.addInitScript(() => { if (window.top !== window) return; try { localStorage.setItem('aog_anthropic_key', 'sk-ant-test'); localStorage.removeItem('aog_genpack_job_v1'); } catch (e) {} });
  const asks = [];
  await page.route(/api\.anthropic\.com\/v1\/messages/, async r => {
    const body = JSON.parse(r.request().postData()), txt = JSON.stringify(body.messages);
    asks.push(/still blank/.test(txt) ? 'check' : 'read');
    const out = /still blank/.test(txt)
      ? { fields: { meterType: { value: 'Metermain', quote: 'the meter has the main breaker built right in' }, runFt: { value: 80, quote: 'eighty feet of wire' } } }
      : { fields: {}, flags: [] };
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(out) }] }) });
  });
  expect(await open(page, '/genpack/')).toEqual([]);
  await typeIn(page, 'Address 1234 Example Lane, Naples. Customer Smith. Generac 22 kW. The meter has the main breaker built right in.');
  await page.click('#readBtn');
  await expect(page.locator('[data-k="meterType"]')).toHaveValue('meter main');      // "Metermain" from the second look, with its quote
  expect(asks).toEqual(['read', 'check']);
  await expect(page.locator('[data-k="runFt"]')).toHaveValue('');                   // its "quote" isn't in the transcript → not used
  await expect(page.locator('#flagList')).toContainText('Double-checked: Meter type');
});

test('misses log: a field the tech fixes is saved with what the transcript said, and 📤 Send AI misses shares it as a text file', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  await page.addInitScript(() => { if (window.top !== window) return; try { localStorage.removeItem('aog_genpack_misses'); } catch (e) {} });
  expect(await open(page, '/genpack/')).toEqual([]);
  await readExample(page);
  await expect(page.locator('#missBox')).toBeHidden();
  await typeIn(page, (await page.inputValue('#transcript')) + ' The meter is the all in one kind on the left wall.');
  await page.selectOption('[data-k="meterType"]', 'meter main');                // blank → fixed by the tech: a miss
  await page.selectOption('[data-k="meterType"]', 'standard meter');            // the tech's own second edit: not another miss
  const m = await page.evaluate(() => JSON.parse(localStorage.getItem('aog_genpack_misses')));
  expect(m.length).toBe(1);
  expect(m[0]).toMatchObject({ key: 'meterType', was: '', from: 'blank', now: 'meter main' });
  expect(m[0].said).toContain('The meter is the all in one kind on the left wall.');
  await expect(page.locator('#missBox')).toContainText('📤 Send AI misses (1)');
  // the share menu gets a text file; once shared they're marked sent and the button goes away
  await page.evaluate(() => { window.__shared = null; navigator.canShare = () => true; navigator.share = async (d) => { window.__shared = { name: d.files[0].name, text: await d.files[0].text() }; }; });
  await page.click('text=📤 Send AI misses');
  await expect(page.locator('#missBox')).toBeHidden();
  const sh = await page.evaluate(() => window.__shared);
  expect(sh.name).toMatch(/^Walkthrough AI misses \d{4}-\d\d-\d\d\.txt$/);
  expect(sh.text).toContain('Meter type [meterType] — had: (blank) → set to: “meter main”');
  expect(sh.text).toContain('The meter is the all in one kind on the left wall.');
  expect(sh.text).toContain('---------- Full walk-through:');   // the whole transcript, once per job
});

test('misses log: anything it could not put on a form is logged too, once', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  expect(await open(page, '/genpack/')).toEqual([]);
  await page.evaluate(() => localStorage.removeItem('aog_genpack_misses'));
  const fill = () => page.evaluate(() => localStorage.setItem('aog_genpack_fill', JSON.stringify({ target: 'site-visit', ts: Date.now(), job: 'Smith · 1 Test Ln',
    ops: [{ scope: 'Homeowner', nth: 0, val: 'Smith', label: 'Homeowner name' }, { scope: 'A box that is not on this form', nth: 0, val: '42', label: 'Made-up box' }] })));
  await fill(); await page.goto('/site-visit/'); await page.waitForTimeout(1500);
  await fill(); await page.goto('/site-visit/'); await page.waitForTimeout(1500);       // the same fill again: not logged twice
  const m = await page.evaluate(() => JSON.parse(localStorage.getItem('aog_genpack_misses') || '[]'));
  expect(m.length).toBe(1);
  expect(m[0]).toMatchObject({ kind: 'form', form: 'Site Visit', field: 'Made-up box', now: '42', job: 'Smith · 1 Test Ln' });
  await page.goto('/genpack/'); await page.waitForTimeout(800);
  await expect(page.locator('#missBox')).toContainText('📤 Send AI misses (1)');
  const txt = await page.evaluate(() => missesText(missesLoad()));
  expect(txt).toContain('Site Visit form — couldn’t find the box for: Made-up box (wanted to put “42”)');
  expect(txt).toContain('1 thing it couldn’t put on a form');
});

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACgAAAAeCAIAAADRv8uKAAAAO0lEQVR4Xu3QUQ0AMAyE0K6SqmliJ2upCe6HZ4CE8+5UQieiyzDG1RhXY1yNcTXG1RhXY1yNcTUmtvoDGYsBmuB5WFEAAAAASUVORK5CYII=', 'base64');
test('📷 Take a photo: one tap says what it is, and the photo checklist shows what the permit still needs', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  expect(await open(page, '/genpack/')).toEqual([]);
  await readExample(page);
  await expect(page.locator('#flagList')).toContainText('📷 No pictures yet — you need: a panel with the cover off, the panel schedule');
  await expect(page.locator('#cameraInput')).toHaveAttribute('capture', 'environment');      // opens the camera straight away
  await page.setInputFiles('#cameraInput', { name: 'IMG_1.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.locator('#shotTag')).toContainText('What is this picture?');
  await page.click('#shotTag button:has-text("Panel schedule")');
  await expect(page.locator('#shotList .ok')).toContainText('✓ the panel schedule');
  await expect(page.locator('#shotList')).toContainText('✗ the meter / service');
  await expect(page.locator('#photoRow .thumb .tl')).toHaveText('Panel schedule');
});

test('📁 Jobs: every walk-through is kept with its pictures; open an old one again or delete it', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  expect(await open(page, '/genpack/')).toEqual([]);
  await page.evaluate(() => new Promise(r => { const q = indexedDB.deleteDatabase('aog_walkthrough_jobs'); q.onsuccess = q.onerror = q.onblocked = () => r(); }));
  await page.reload(); await page.waitForTimeout(400);
  await readExample(page);
  await page.setInputFiles('#cameraInput', { name: 'IMG_1.png', mimeType: 'image/png', buffer: PNG });
  await page.click('#shotTag button:has-text("Meter / service")');
  await page.waitForTimeout(1200);                                                         // saved in the background
  await page.evaluate(() => { window.AOGConfirm = () => Promise.resolve(true); });
  await page.click('text=↺ NEW JOB');
  await expect(page.locator('#transcript')).toHaveValue('');
  await expect(page.locator('#photoRow .thumb')).toHaveCount(0);
  await page.click('text=📁 JOBS');
  const row = page.locator('#jobsList .jrow');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('Smith · 1234 Example Lane, Naples');
  await expect(row).toContainText('📷 1');
  await row.locator('[data-open]').click();
  await page.waitForLoadState('load'); await page.waitForTimeout(1200);
  await expect(page.locator('#transcript')).toHaveValue(/1234 Example Lane/);               // the old job is back…
  await expect(page.locator('#photoRow .thumb')).toHaveCount(1);                           // …with its picture
  await expect(page.locator('#photoRow .thumb .tl')).toHaveText('Meter / service');
  await page.evaluate(() => { window.AOGConfirm = () => Promise.resolve(true); });
  await page.click('text=📁 JOBS');
  await page.locator('#jobsList .jrow [data-del]').first().click();
  await page.waitForLoadState('load'); await page.waitForTimeout(800);
  await page.click('text=📁 JOBS');
  await expect(page.locator('#jobsList')).toContainText('No jobs saved yet');
});

test('photo checklist: with the AI key, the AI read says what each picture shows', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  await page.addInitScript(() => { if (window.top !== window) return; try { localStorage.setItem('aog_anthropic_key', 'sk-ant-test'); localStorage.removeItem('aog_genpack_job_v1'); } catch (e) {} });
  await page.route(/api\.anthropic\.com\/v1\/messages/, r => r.fulfill({ status: 200, contentType: 'application/json',
    body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ fields: {}, shots: [{ picture: 1, kind: 'meter' }, { picture: 2, kind: 'genspot' }], flags: [] }) }] }) }));
  expect(await open(page, '/genpack/')).toEqual([]);
  await page.setInputFiles('#photoInput', [{ name: 'a.png', mimeType: 'image/png', buffer: PNG }, { name: 'b.png', mimeType: 'image/png', buffer: PNG }]);
  await typeIn(page, EXAMPLE);
  await page.click('#readBtn');
  await expect(page.locator('#shotList .ok')).toHaveCount(2);
  await expect(page.locator('#shotList')).toContainText('✓ the meter / service');
  await expect(page.locator('#shotList')).toContainText('✓ the generator spot');
  await expect(page.locator('#flagList')).toContainText('📷 No picture of: a panel with the cover off, the panel schedule');
});

test('📁 Jobs tidy themselves: pictures go after 20 days untouched (the summary stays), the job after a year, the open job never', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  expect(await open(page, '/genpack/')).toEqual([]);
  const day = 864e5, now = Date.now(), pic = [{ b64: 'AAAA', media: 'image/jpeg', label: 'Panel' }];
  await page.evaluate(async ([day, now, pic]) => {
    const recs = [
      { id: 'recent', title: 'Recent', updated: now - 6 * day, photos: pic, nPhotos: 1, job: { v: { customer: 'Recent' } } },
      { id: 'old', title: 'Old', updated: now - 25 * day, photos: pic, nPhotos: 1, survey: { kind: 'pdf', b64: 'AA' }, hasSurvey: true, confirmed: true, job: { v: { customer: 'Old' } } },
      { id: 'ancient', title: 'Ancient', updated: now - 400 * day, photos: [], nPhotos: 0, job: { v: { customer: 'Ancient' } } } ];
    await new Promise(r => { const q = indexedDB.deleteDatabase('aog_walkthrough_jobs'); q.onsuccess = q.onerror = q.onblocked = () => r(); });
    await new Promise((res, rej) => { const rq = indexedDB.open('aog_walkthrough_jobs', 1); rq.onupgradeneeded = e => e.target.result.createObjectStore('jobs', { keyPath: 'id' });
      rq.onsuccess = e => { const db = e.target.result, tx = db.transaction('jobs', 'readwrite'); recs.forEach(r => tx.objectStore('jobs').put(r)); tx.oncomplete = () => { db.close(); res(); }; tx.onerror = rej; }; });
  }, [day, now, pic]);
  await page.reload(); await page.waitForTimeout(800);
  await page.evaluate(() => pruneJobs());
  const all = await page.evaluate(() => jobsTx('readonly', st => st.getAll()));
  const by = Object.fromEntries(all.map(r => [r.id, r]));
  expect(by.ancient).toBeUndefined();                       // a year old: gone
  expect(by.recent.photos.length).toBe(1);                  // last week: untouched
  expect(by.old.photos.length).toBe(0);                     // 25 days: pictures and survey cleared…
  expect(by.old.survey).toBeNull();
  expect(by.old.job.v.customer).toBe('Old');                // …the job itself stays
  await page.click('text=📁 JOBS');
  await expect(page.locator('#jobsList')).toContainText('pictures cleared after 20 days');
});

test('tap a picture to see it big; ‹ › moves between them; ✕ closes', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  expect(await open(page, '/genpack/')).toEqual([]);
  await page.setInputFiles('#photoInput', [{ name: 'a.png', mimeType: 'image/png', buffer: PNG }, { name: 'b.png', mimeType: 'image/png', buffer: PNG }]);
  await page.locator('#photoRow .thumb img').first().click();
  await expect(page.locator('#photoView')).toBeVisible();
  await expect(page.locator('#pvCap')).toContainText('1 of 2');
  await page.click('#pvNext'); await expect(page.locator('#pvCap')).toContainText('2 of 2');
  await expect(page.locator('#pvNext')).toBeHidden();
  await page.keyboard.press('ArrowLeft'); await expect(page.locator('#pvCap')).toContainText('1 of 2');
  await page.click('#pvClose'); await expect(page.locator('#photoView')).toHaveCount(0);
});

test('filled riser and iso have no PDF notes left (boxes and badges baked into the page, same look)', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  expect(await open(page, '/genpack/')).toEqual([]);
  await readExample(page);
  await confirmJob(page);
  const r = await page.evaluate(async () => {
    const count = async b => { const d = await PDFLib.PDFDocument.load(b); const a = d.getPages()[0].node.Annots(); return a ? a.size() : 0; };
    const iso = await isoBytes(), riser = await riserBytes();
    const rawIso = await AOGIsos.get(pkg.iso.name);
    return { iso: await count(iso), riser: await count(riser), before: await count(rawIso) };
  });
  expect(r.before).toBeGreaterThan(0);       // Eric's drawings carry them…
  expect(r.iso).toBe(0);                     // …the filled copies don't
  expect(r.riser).toBe(0);
});

// a 6-second test video: 4 s of plain grey "yard", then 2 s of a white label covered in small black text (a schedule)
async function makeVideo(page) {
  return page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 640; c.height = 480; const g = c.getContext('2d');
    const rec = new MediaRecorder(c.captureStream(15), { mimeType: 'video/webm' }), parts = [];
    rec.ondataavailable = e => parts.push(e.data);
    const t0 = performance.now(); let raf;
    const draw = () => { const t = (performance.now() - t0) / 1000;
      if (t < 4) { g.fillStyle = '#6b8e5a'; g.fillRect(0, 0, 640, 480); g.fillStyle = '#556b2f'; g.fillRect(0, 300, 640, 180); }
      else { g.fillStyle = '#fafafa'; g.fillRect(0, 0, 640, 480); g.fillStyle = '#111'; g.font = '13px monospace';
        for (let y = 20; y < 470; y += 16) for (let x = 10; x < 630; x += 160) g.fillText((y * 7 % 40) + ' KITCHEN 20A 2P', x, y); }
      raf = requestAnimationFrame(draw); };
    draw(); rec.start(200);
    await new Promise(r => setTimeout(r, 6200)); rec.stop(); cancelAnimationFrame(raf);
    await new Promise(r => rec.onstop = r);
    const b = new Blob(parts, { type: 'video/webm' }); window.__vid = new File([b], 'walk.webm', { type: 'video/webm' }); return b.size;
  });
}
test('without the AI key a video is not guessed at (no made-up "schedule" pictures)', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  test.setTimeout(90000);
  expect(await open(page, '/genpack/')).toEqual([]);
  await makeVideo(page);
  await page.evaluate(() => findShots(window.__vid));
  expect(await page.evaluate(() => photos.length)).toBe(0);
});
test('with the AI key, the AI picks the best frame of each shot the permit still needs', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  test.setTimeout(90000);
  await page.addInitScript(() => { if (window.top !== window) return; try { localStorage.setItem('aog_anthropic_key', 'sk-ant-test'); localStorage.removeItem('aog_genpack_job_v1'); } catch (e) {} });
  let asked = null;
  await page.route(/api\.anthropic\.com\/v1\/messages/, r => { const b = JSON.parse(r.request().postData()); asked = b.messages[0].content.filter(c => c.type === 'image').length;
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: '{"panel":null,"schedule":3,"meter":1,"genspot":null,"nameplate":null}' }] }) }); });
  expect(await open(page, '/genpack/')).toEqual([]);
  await makeVideo(page);
  await page.evaluate(() => findShots(window.__vid));
  expect(asked).toBeGreaterThan(2);
  const got = await page.evaluate(() => photos.map(p => p.label).sort());
  expect(got).toEqual(['Meter / service', 'Panel schedule']);
});

test('panel schedule: AC systems are shed air handler + condenser together, the load calc says where each load came from, and a typed PDF is made', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  await page.addInitScript(() => { if (window.top !== window) return; try { localStorage.setItem('aog_anthropic_key', 'sk-ant-test'); } catch (e) {} });
  const loads = [{ type: 'car', name: 'EV charger', va: 9600, volts: 240, qty: 1, from: 'schedule', ckt: '22,24' }, { type: 'htub', name: 'Hot tub', va: 6000, volts: 240, qty: 1, from: 'nameplate' }];
  const panels = [{ name: 'Main panel', main: '200A main breaker', circuits: [
    { ckt: '1', label: 'Kitchen GFI', amps: 20, poles: 1 }, { ckt: '2,4', label: 'AC 1', amps: 40, poles: 2, sys: 1, role: 'condenser' },
    { ckt: '3', label: 'Bedrooms', amps: 15, poles: 1 }, { ckt: '6,8', label: 'AH 1', amps: 60, poles: 2, sys: 1, role: 'air handler' },
    { ckt: '10,12', label: 'AC upstairs', amps: 30, poles: 2, sys: 2, role: 'condenser' }, { ckt: '14,16', label: 'AH upstairs', amps: 40, poles: 2, sys: 2, role: 'air handler' },
    { ckt: '22,24', label: 'EV charger', amps: 50, poles: 2 }, { ckt: '5', label: 'SPARE', amps: 20 }] }];
  await page.route(/api\.anthropic\.com\/v1\/messages/, r => r.fulfill({ status: 200, contentType: 'application/json',
    body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ fields: { sqft: 3600, ahu1: '5 ton / 10 kW', ahu2: '4 ton / 10 kW' }, loads, panels, flags: [] }) }] }) }));
  expect(await open(page, '/genpack/')).toEqual([]);
  await readExample(page);
  await expect(page.locator('#schedBox')).toContainText('Panel schedule — Main panel');      // on the summary, before the calc runs
  await expect(page.locator('#schedBox')).toContainText('200A main breaker');
  await page.evaluate(() => { job.v.managedLoads = ''; job.v.genKw = 26; job.src.genKw = 'typed'; renderSummary(); });
  await confirmJob(page);
  await expect(page.locator('#lcPdfOut button')).toHaveCount(2, { timeout: 40000 });
  const keys = await page.evaluate(() => pkg.lc.mgdKeys);
  expect(keys).toContain('ac:1');
  const t = page.locator('#lcOut table.lct');
  await expect(t).toContainText('panel schedule · ckt 22,24');
  await expect(t).toContainText('nameplate');
  await expect(t).toContainText('9,600');
  await expect(t.locator('tr', { hasText: 'AC 1' })).toContainText('shed (load management)');
  await expect(t.locator('tr', { hasText: 'AC 1' })).toContainText('ckt 2,4 condenser, ckt 6,8 air handler');
  // shedding AC 1 cuts its air handler AND its condenser; AC 2 follows its own system
  const tags = await page.evaluate(() => job.panels[0].circuits.map(c => cktTag(c).t));
  expect(tags[1]).toBe('AC 1 · condenser · shed');
  expect(tags[3]).toBe('AC 1 · air handler · shed');
  const ac2 = keys.indexOf('ac:2') >= 0 ? 'shed' : 'on';
  expect(tags[4]).toBe('AC 2 · condenser · ' + ac2);
  expect(tags[5]).toBe('AC 2 · air handler · ' + ac2);
  const pdf = await page.evaluate(async () => { const b = await scheduleBytes(); const d = await PDFLib.PDFDocument.load(b); return { pages: d.getPageCount(), size: b.length }; });
  expect(pdf.pages).toBe(1);
  expect(pdf.size).toBeGreaterThan(1500);
});

test('panel schedule cross-check: a circuit missing from the load calc, an unnamed big breaker, a gas clash, a sub-panel counted twice, and a problem panel are flagged and fixed in place', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  await page.addInitScript(() => { if (window.top !== window) return; try { localStorage.setItem('aog_anthropic_key', 'sk-ant-test'); } catch (e) {} });
  const loads = [{ type: 'other', name: 'Sub panel', va: 12000, volts: 240, qty: 1, from: 'schedule', ckt: '30,32' }];
  const panels = [{ name: 'Main panel', main: '200A main breaker', brand: 'Federal Pacific Stab-Lok', spaces: 30, circuits: [
    { ckt: '1', label: 'Lights', amps: 15, poles: 1 }, { ckt: '2,4', label: 'Well pump', amps: 30, poles: 2 },
    { ckt: '6,8', label: 'Shop', amps: 40, poles: 2 }, { ckt: '10,12', label: 'Dryer', amps: 30, poles: 2 },
    { ckt: '30,32', label: 'Sub panel garage', amps: 100, poles: 2, feeds: true }, { ckt: '3', label: 'SPACE' }] }];
  await page.route(/api\.anthropic\.com\/v1\/messages/, r => r.fulfill({ status: 200, contentType: 'application/json',
    body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ fields: { sqft: 2400, ahu1: '3 ton / 8 kW', dryer: 'gas' }, loads, panels, flags: [] }) }] }) }));
  expect(await open(page, '/genpack/')).toEqual([]);
  await readExample(page);
  await page.evaluate(() => { job.v.dryer = 'gas'; job.v.notOnSchedule = ''; renderSummary(); });
  const box = page.locator('#schedBox');
  await expect(box).toContainText('Well pump” 30A 2P (Well pump) isn’t in the load calc');
  await expect(box).toContainText('“Shop” 40A 2P — a big circuit that isn’t in the load calc');
  await expect(box).toContainText('says gas dryer, but ckt 10,12');
  await expect(box).toContainText('“Sub panel” is a feed to another panel, but it was counted as a load too');
  await expect(box).toContainText('Feeds another panel (not counted as a load): Sub panel garage (ckt 30,32)');
  await expect(box).toContainText('open spaces of 30');
  await expect(page.locator('#flagList')).toContainText('Panel schedule: 4 things to check');
  await expect(page.locator('#flagList')).toContainText('Main panel:');                   // the Federal Pacific warning from the schedule's brand
  // one tap fixes: add the well pump, remove the double-counted sub-panel
  await box.locator('li', { hasText: 'Well pump' }).getByRole('button', { name: '＋ Add to load calc' }).click();
  expect(await page.evaluate(() => job.loads.filter(L => L.type === 'well').length)).toBe(1);
  await box.locator('li', { hasText: 'counted as a load too' }).getByRole('button', { name: 'Remove it' }).click();
  expect(await page.evaluate(() => job.loads.some(L => /sub panel/i.test(L.name)))).toBe(false);
  // say what "Shop" is: an other big load with its VA
  await box.locator('li', { hasText: 'Shop' }).getByRole('button', { name: '✎ Say what it is' }).click();
  const row = box.locator('table.sched tr', { has: page.locator('input[value="Shop"]') });
  await row.locator('select[data-sf="link"]').selectOption('x');
  await row.locator('input[data-sf="va"]').fill('7200'); await row.locator('input[data-sf="va"]').blur();
  expect(await page.evaluate(() => job.loads.filter(L => L.name === 'Shop').map(L => [L.type, L.va, L.ckt])[0])).toEqual(['other', 7200, '6,8']);
  // fix a misread breaker
  await row.locator('input[data-sf="amps"]').fill('50'); await row.locator('input[data-sf="amps"]').blur();
  expect(await page.evaluate(() => job.panels[0].circuits[2].amps)).toBe(50);
  await box.getByRole('button', { name: '✓ Done' }).click();
  await expect(box).not.toContainText('isn’t in the load calc');
  await expect(box).toContainText('says gas dryer');                  // the tech still has to settle that one
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('aog_genpack_job_v1')).panels[0].circuits[2].amps)).toBe(50);   // saved with the job
});

test('panel schedule can be typed in by hand when there is no AI read', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  expect(await open(page, '/genpack/')).toEqual([]);
  await page.evaluate(() => { job.v.customer = 'Test'; renderSummary(); });
  await page.locator('#schedBox').getByRole('button', { name: '＋ Type a panel schedule' }).click();
  const r = page.locator('#schedBox table.sched tr').nth(1);
  await r.locator('input[data-sf="label"]').fill('Water heater'); await r.locator('input[data-sf="label"]').blur();
  await r.locator('select[data-sf="poles"]').selectOption('2');
  await page.locator('#schedBox').getByRole('button', { name: '✓ Done' }).click();
  await expect(page.locator('#schedBox')).toContainText('Water heater');
  expect(await page.evaluate(() => cktLink(job.panels[0].circuits[0]).key)).toBe('type:wh');
});

test('Load Calc changes come back: edit in the Load Calc, tap ✕ Walkthrough AI, and the load calc, PDFs and next open use your changes', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  test.setTimeout(150000);
  await page.addInitScript(() => { if (window.top !== window) return; try { localStorage.setItem('aog_anthropic_key', 'sk-ant-test'); } catch (e) {} window.AOGConfirm = () => Promise.resolve(true); });
  const loads = [{ type: 'car', name: 'EV charger', va: 9600, volts: 240, qty: 1 }, { type: 'htub', name: 'Hot tub', va: 6000, volts: 240, qty: 1 }];
  await page.route(/api\.anthropic\.com\/v1\/messages/, r => r.fulfill({ status: 200, contentType: 'application/json',
    body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ fields: { sqft: 3600, ahu1: '5 ton / 10 kW', ahu2: '4 ton / 10 kW' }, loads, flags: [] }) }] }) }));
  expect(await open(page, '/genpack/')).toEqual([]);
  await readExample(page);
  await page.evaluate(() => { job.v.managedLoads = ''; job.v.genKw = 26; job.src.genKw = 'typed'; renderSummary(); });
  await confirmJob(page);
  await expect(page.locator('#lcPdfOut button')).toHaveCount(2, { timeout: 40000 });
  const auto = await page.evaluate(() => pkg.lc.autoShed.ids);
  expect(auto[0]).toMatch(/^mgd_ahu\d$/);
  // 1) opened and only looked at: nothing is taken
  await page.evaluate(() => { window.AOGConfirm = () => Promise.resolve(true); sendTo('load-calcs'); });
  await page.waitForURL(/\/load-calcs\/$/, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(2500);
  for (const id of auto) await expect(page.locator('#' + id)).toBeChecked();          // the load shed Walkthrough AI picked is in the opened Load Calc too
  await page.locator('#aog-wt-back').click();
  await page.waitForURL(/\/genpack\/$/, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#lcPdfOut button')).toHaveCount(2, { timeout: 40000 });
  expect(await page.evaluate(() => !!job.lcSnap)).toBe(false);
  await expect(page.locator('#lcOut')).not.toContainText('Using the changes you made');
  // 2) a real change: square feet up, AC 1 no longer shed
  await page.evaluate(() => { window.AOGConfirm = () => Promise.resolve(true); sendTo('load-calcs'); });
  await page.waitForURL(/\/load-calcs\/$/, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(2500);
  await page.evaluate(() => { const e = document.getElementById('sqft'); e.value = '5200'; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true }));
    const m = document.getElementById('mgd_ahu1'); if (m.checked) m.click(); });
  await page.waitForTimeout(900);                                                    // the Load Calc's own autosave
  await page.locator('#aog-wt-back').click();
  await page.waitForURL(/\/genpack\/$/, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#lcOut')).toContainText('Using the changes you made in the Load Calc', { timeout: 20000 });
  expect(await page.evaluate(() => job.lcSnap.fields.sqft.v)).toBe('5200');
  await expect(page.locator('#lcOut')).not.toContainText('Load management picked for you');   // your load shed, not a new pick
  await expect(page.locator('#lcPdfOut button').first()).toBeVisible({ timeout: 40000 });
  expect(await page.evaluate(() => (pkg.lc.mgdKeys || []).indexOf('ac:1'))).toBe(-1);
  // 3) opening it again opens your changes, not a fresh fill
  await page.evaluate(() => { window.AOGConfirm = () => Promise.resolve(true); sendTo('load-calcs'); });
  await page.waitForURL(/\/load-calcs\/$/, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(2500);
  await expect(page.locator('#sqft')).toHaveValue('5200');
  await page.locator('#aog-wt-back').click();
  await page.waitForURL(/\/genpack\/$/, { waitUntil: 'domcontentloaded' });
  // 4) the summary changes after: it says so; "Use the walk-through" drops them
  await expect(page.locator('#lcOut')).toContainText('Using the changes you made in the Load Calc', { timeout: 20000 });
  await page.evaluate(() => { job.v.sqft = 3000; saveJob(); buildPackage(); });
  await expect(page.locator('#lcOut')).toContainText('changed since then', { timeout: 20000 });
  await page.evaluate(() => { window.AOGConfirm = () => Promise.resolve(true); });
  await page.locator('#lcOut').getByRole('button', { name: '↺ Use the walk-through instead' }).click();
  await expect(page.locator('#lcOut')).not.toContainText('Using the changes you made', { timeout: 20000 });
  expect(await page.evaluate(() => !!job.lcSnap)).toBe(false);
});

test('uploaded pictures are sorted by the AI as soon as they are added, so the photo checklist turns green before the read', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  await page.addInitScript(() => { if (window.top !== window) return; try { localStorage.setItem('aog_anthropic_key', 'sk-ant-test'); localStorage.removeItem('aog_genpack_job_v1'); } catch (e) {} });
  let asked = 0, calls = 0;
  await page.route(/api\.anthropic\.com\/v1\/messages/, r => { const b = JSON.parse(r.request().postData());
    if (/writing that matters is readable/.test(JSON.stringify(b.messages[0].content))) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: '{}' }] }) });
    calls++; asked = b.messages[0].content.filter(c => c.type === 'image').length;
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ 1: ['genspot'], 2: ['schedule'], 3: ['schedule', 'panel'], 4: ['nameplate'] }) }] }) }); });
  expect(await open(page, '/genpack/')).toEqual([]);
  const png = await page.evaluate(async () => { const out = []; for (const c of ['#4a7', '#eee', '#ddd', '#888']) { const cv = document.createElement('canvas'); cv.width = 320; cv.height = 240; const g = cv.getContext('2d'); g.fillStyle = c; g.fillRect(0, 0, 320, 240); out.push(cv.toDataURL('image/jpeg').split(',')[1]); } return out; });
  await page.setInputFiles('#photoInput', png.map((b, i) => ({ name: 'pic' + i + '.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(b, 'base64') })));
  await expect(page.locator('#shotList')).toContainText('✓ the panel schedule', { timeout: 15000 });
  await expect(page.locator('#shotList')).toContainText('✓ a panel with the cover off');      // one picture can show two things
  await expect(page.locator('#shotList')).toContainText('✓ the generator spot');
  await expect(page.locator('#shotList')).toContainText('✓ AC and big-load nameplates');
  expect(asked).toBe(4);
  expect(await page.evaluate(() => photos.map(p => p.label))).toEqual(['Generator spot', 'Panel schedule', 'Panel schedule', 'Nameplate']);
  // each picture is looked at once: adding one more sends only the new one
  await page.setInputFiles('#photoInput', [{ name: 'more.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(png[0], 'base64') }]);
  await expect.poll(() => calls).toBe(2);
  expect(asked).toBe(1);
});

test('panel schedules get their own AI call; the real Panel A / Square D schedules are read right (air compressor = AC condenser, generator breaker, washer, hood)', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  await page.addInitScript(() => { if (window.top !== window) return; try { localStorage.setItem('aog_anthropic_key', 'sk-ant-test'); localStorage.removeItem('aog_genpack_job_v1'); } catch (e) {} });
  const C = (ckt, label, poles) => ({ ckt, label, poles: poles || (String(ckt).includes(',') ? 2 : 1) });
  const panels = [
    { name: 'Panel A', brand: 'Siemens', main: '200A main breaker', spaces: 40, circuits: [C('1,3', 'SURGE PROTECTOR'), C('2,4', 'GENERATOR'), C('5', 'SPARE'), C('6', 'SPARE'), C('22', 'GARAGE FRIDGE'), C('23', 'GARAGE RECEPT'), C('24', 'ATTIC'), C('25', 'OUTDOOR RECEPT'),
      C('26,28', 'AIR COMPRESSOR #1'), C('27,29', 'WATER HEATER'), C('30', 'LIVING ROOM'), C('31,33', 'AIR HANDLER #1'), C('32,34', 'AIR COMPRESSOR #2'), C('35', 'SPARE'), C('36', 'OFFICE'), C('37', 'GARAGE DOOR'), C('38', 'LANDSCAPE'), C('39', 'GARAGE LIGHTS'), C('40', 'BATHROOM')] },
    { name: 'Panel 2', brand: 'Square D', spaces: 40, circuits: [C('1,3', 'A/C Handler'), C('2,4', 'Cook Top'), C('5,7', 'Dryer'), C('6,8', 'Oven'), C('9', 'Disw'), C('10', 'Island Recepts'), C('11', 'DISP'), C('12', 'Disposal / Island'), C('13', 'Ice machine'), C('14', 'Washer'),
      C('15', 'Micro'), C('16', 'Kitchen GFCI'), C('17', 'Bedroom #2'), C('18', 'Kitchen GFI'), C('19', 'Bedroom #3'), C('20', 'Oven'), C('21', 'Smoke Detectors'), C('22', 'Landscape'), C('23', 'Master Bed'), C('24', 'Hood'), C('25', 'Kitchen Lights'),
      C('26', 'Wine cooler'), C('27', 'Dining Lights'), C('28', 'REF'), C('29', 'Dining Recepts'), C('30', 'Bath GFCI'), C('31', 'Attic')] }];
  const schedLoads = [{ type: 'wh', name: 'Water heater', panel: 'Panel A', ckt: '27,29' }, { type: 'ref', name: 'Garage fridge', panel: 'Panel A', ckt: '22' }, { type: 'ref', name: 'Refrigerator', panel: 'Panel 2', ckt: '28' }, { type: 'gdo', name: 'Garage door', panel: 'Panel A', ckt: '37' }, { type: 'cooktop', name: 'Cooktop', panel: 'Panel 2', ckt: '2,4' }];
  const seen = [];
  await page.route(/api\.anthropic\.com\/v1\/messages/, r => { const b = JSON.parse(r.request().postData()); const ct = b.messages[0].content; const txt = typeof ct === 'string' ? ct : ct.filter(c => c.type === 'text').map(c => c.text).join(' ');
    let out;
    if (typeof ct === 'string') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: '{"fields":{}}' }] }) });
    if (/For each picture, list/.test(txt)) { seen.push('sort'); out = { 1: ['genspot'], 2: ['schedule'], 3: ['schedule'], 4: ['meter'] }; }
    else if (/writing that matters is readable/.test(txt)) { seen.push('zoomcheck:' + b.messages[0].content.filter(c => c.type === 'image').length); out = { 1: null, 2: null, 3: null }; }
    else if (/Write out every panel schedule/.test(txt)) { seen.push('panels:' + b.messages[0].content.filter(c => c.type === 'image').length + ':' + b.max_tokens); out = { panels, loads: schedLoads }; }
    else { seen.push('read:' + (/panel schedules — they are written out separately/.test(txt) ? 'told' : 'not told') + ':' + b.max_tokens); out = { fields: { ahu1: '4 ton / 10 kW', ahu2: '3 ton / 8 kW' }, loads: [{ type: 'wh', name: 'Water heater', va: 4500, from: 'nameplate' }], panels: [], flags: [] }; }
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(out) }] }) }); });
  expect(await open(page, '/genpack/')).toEqual([]);
  const png = await page.evaluate(async () => { const out = []; for (const c of ['#4a7', '#eee', '#ddd', '#888']) { const cv = document.createElement('canvas'); cv.width = 320; cv.height = 240; const g = cv.getContext('2d'); g.fillStyle = c; g.fillRect(0, 0, 320, 240); out.push(cv.toDataURL('image/jpeg').split(',')[1]); } return out; });
  await page.setInputFiles('#photoInput', png.map((b, i) => ({ name: 'pic' + i + '.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(b, 'base64') })));
  await expect(page.locator('#shotList')).toContainText('✓ the panel schedule', { timeout: 15000 });
  await typeIn(page, 'Customer Smith. Address 1234 Example Lane, Naples.');
  await page.click('#readBtn');
  await expect(page.locator('#schedBox')).toContainText('Panel schedule — Panel A', { timeout: 15000 });
  await expect(page.locator('#schedBox')).toContainText('Panel schedule — Panel 2');
  expect(seen).toEqual(['sort', 'zoomcheck:9', 'read:told:6000', 'panels:6:8000']);   // only the two schedules go to the schedule call, each whole + zoomed halves
  const keys = await page.evaluate(() => Object.fromEntries(job.panels.flatMap(pn => pn.circuits.map(c => [pn.name + ' ' + c.ckt, cktLink(c).key + (cktLink(c).role ? ' ' + cktLink(c).role : '')]))));
  expect(keys['Panel A 26,28']).toBe('ac:1 condenser');
  expect(keys['Panel A 31,33']).toBe('ac:1 air handler');
  expect(keys['Panel A 32,34']).toBe('ac:2 condenser');
  expect(keys['Panel A 2,4']).toBe('gen');
  expect(keys['Panel A 1,3']).toBe('general');
  expect(keys['Panel A 27,29']).toBe('type:wh');
  expect(keys['Panel A 22']).toBe('type:ref');
  expect(keys['Panel A 37']).toBe('type:gdo');
  expect(keys['Panel 2 1,3']).toBe('ac:2 air handler');                 // "A/C Handler" with no number pairs with #2, the system missing its air handler
  expect(keys['Panel 2 2,4']).toBe('type:cooktop');
  expect(keys['Panel 2 9']).toBe('type:dw');
  expect(keys['Panel 2 14']).toBe('general');
  expect(keys['Panel 2 24']).toBe('type:rh');
  expect(keys['Panel 2 13']).toBe('type:ice');
  expect(keys['Panel 2 26']).toBe('type:wine');
  expect(keys['Panel 2 20']).toBe('x:warming drawer');                   // single-pole OVEN = warming drawer, not an 8 kW wall oven
  expect(keys['Panel 2 6,8']).toBe('type:oven');
  await expect(page.locator('#schedBox')).toContainText('Generator breaker already in this panel (ckt 2,4)');
  // the water heater from the nameplate and the schedule is one load (circuit kept); the two fridges add up
  const L = await page.evaluate(() => job.loads.map(l => [l.type, l.qty || 1, l.ckt || '', l.va || 0]));
  expect(L.filter(l => l[0] === 'wh')).toEqual([['wh', 1, '27,29 (Panel A)', 4500]]);
  expect(L.filter(l => l[0] === 'ref')).toEqual([['ref', 2, '22 (Panel A), 28 (Panel 2)', 0]]);
  // nothing big is left unnamed; what isn't in the calc is listed to add
  await expect(page.locator('#schedBox')).not.toContainText('a big circuit that isn’t in the load calc');
  await expect(page.locator('#schedBox')).toContainText('(Wine cooler) isn’t in the load calc');
});

test('nameplates: AC size is decoded from the model number into AHU 1/2, an unreadable plate asks for a retake', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  await page.addInitScript(() => { if (window.top !== window) return; try { localStorage.setItem('aog_anthropic_key', 'sk-ant-test'); localStorage.removeItem('aog_genpack_job_v1'); } catch (e) {} });
  const nameplates = [{ picture: 1, kind: 'condenser', brand: 'Trane', model: '4TTR4036L1000A', tons: 3, sys: 1 }, { picture: 2, kind: 'air handler', brand: 'Trane', model: 'TEM4A0C36', kw: 10, sys: 1 },
    { picture: 3, kind: 'condenser', brand: 'Goodman', model: 'GSX160481' }, { picture: 4, kind: 'condenser', readable: false, sys: 3 }];
  await page.route(/api\.anthropic\.com\/v1\/messages/, r => r.fulfill({ status: 200, contentType: 'application/json',
    body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ fields: {}, loads: [], nameplates, flags: [] }) }] }) }));
  expect(await open(page, '/genpack/')).toEqual([]);
  await readExample(page);
  const v = await page.evaluate(() => [job.v.ahu1, job.v.ahu2, job.src.ahu1]);
  expect(v[0]).toBe('3 ton / 10 kW');
  expect(v[1]).toBe('4 ton');                                                      // decoded here from GSX160481
  await expect(page.locator('#flagList')).toContainText('AC 2 size 4 ton decoded from model GSX160481');
  await expect(page.locator('#flagList')).toContainText('Retake the condenser nameplate (picture 4)');
});

test('retake: a picture whose writing can’t be read is marked RETAKE on site', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  await page.addInitScript(() => { if (window.top !== window) return; try { localStorage.setItem('aog_anthropic_key', 'sk-ant-test'); localStorage.removeItem('aog_genpack_job_v1'); } catch (e) {} });
  let zoomImgs = 0;
  await page.route(/api\.anthropic\.com\/v1\/messages/, r => { const b = JSON.parse(r.request().postData()); const txt = b.messages[0].content.filter(c => c.type === 'text').map(c => c.text).join(' ');
    const out = /writing that matters is readable/.test(txt) ? (zoomImgs = b.messages[0].content.filter(c => c.type === 'image').length, { 1: 'bottom half of the schedule cut off', 2: null })
      : { 1: { kinds: ['schedule'] }, 2: { kinds: ['meter'] } };
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(out) }] }) }); });
  expect(await open(page, '/genpack/')).toEqual([]);
  const png = await page.evaluate(() => { const cv = document.createElement('canvas'); cv.width = 200; cv.height = 150; cv.getContext('2d').fillRect(0, 0, 50, 50); return cv.toDataURL('image/jpeg').split(',')[1]; });
  await page.setInputFiles('#photoInput', [0, 1].map(i => ({ name: 'p' + i + '.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(png, 'base64') })));
  await expect(page.locator('#shotList')).toContainText('Retake picture 1 (Panel schedule): bottom half of the schedule cut off', { timeout: 15000 });
  await expect(page.locator('#photoRow .thumb .rt')).toHaveCount(1);
  expect(await page.evaluate(() => [photos[0].kind, photos[1].kind])).toEqual(['schedule', 'meter']);
  expect(zoomImgs).toBe(6);                                   // each picture whole + top half + bottom half, zoomed in
});

test('gas meter: natural gas load against the meter’s rating is flagged on the summary', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  expect(await open(page, '/genpack/')).toEqual([]);
  await page.waitForFunction(() => { try { return G.fullLoadBtu({ fuel: 'ng', genBrand: 'Generac', genKw: 26 }) > 0; } catch (e) { return false; } }, null, { timeout: 15000 });
  const r = await page.evaluate(() => { job.v = { fuel: 'ng', genBrand: 'Generac', genKw: 26, existingAppliances: 'tankless water heater, range' }; job.src = {};
    const none = gasMeterCheck();
    job.v.ngMeterCfh = 250; job.gasLoads = [{ name: 'water heater, tankless', btu: 199900 }];
    const over = gasMeterCheck(), need = gasMeterNeed();
    job.v.ngMeterCfh = 1000; const ok = gasMeterCheck();
    return { none: none && none.t, over: over && over.t, ok, read: need.apps.filter(a => a.read).length };
  });
  expect(r.none).toContain('Gas meter size not known');
  expect(r.over).toContain('Gas meter looks too small');
  expect(r.over).toContain('vs a 250 cfh meter');
  expect(r.read).toBe(1);                         // the tankless from its nameplate, not the estimate
  expect(r.ok).toBeNull();
});

test('no signal: a read tapped offline runs by itself when signal comes back', async ({ page, context }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  await page.addInitScript(() => { if (window.top !== window) return; try { localStorage.setItem('aog_anthropic_key', 'sk-ant-test'); localStorage.removeItem('aog_genpack_job_v1'); } catch (e) {} });
  let calls = 0;
  await page.route(/api\.anthropic\.com\/v1\/messages/, r => { calls++; return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ fields: { sqft: 2750 }, loads: [], flags: [] }) }] }) }); });
  expect(await open(page, '/genpack/')).toEqual([]);
  await typeIn(page, EXAMPLE);
  await context.setOffline(true);
  await page.click('#readBtn');
  await expect(page.locator('#summaryCard')).toBeVisible();
  expect(await page.evaluate(() => job.readPending)).toBe(true);
  expect(calls).toBe(0);
  await context.setOffline(false);
  await expect.poll(() => page.evaluate(() => job.v.sqft), { timeout: 15000 }).toBe(2750);
  expect(await page.evaluate(() => job.readPending)).toBe(false);
});

test('strip heat rule: with no kW given, 1.5 ton and under no heat, 2–2.5 ton 5 kW, 3–4 ton 9.6 kW, 5 ton 10 kW — a given kW wins', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  expect(await open(page, '/genpack/')).toEqual([]);
  const r = await page.evaluate(() => [1, 1.5, 2, 2.5, 3, 3.5, 4, 5].map(t => G.stripDefault(t)).concat([G.stripDefault(3, '3 ton gas heat')]));
  expect(r).toEqual([0, 0, 5, 5, 9.6, 9.6, 9.6, 10, 0]);
  const ops = await page.evaluate(() => G.opsLoadCalc({ ahu1: '3 ton', ahu2: '1.5 ton', ahu3: '5 ton / 8 kW', ahu4: '2 ton' }, []).filter(o => /^sh\d$/.test(o.id)).map(o => o.id + '=' + (o.opt || o.val)));
  expect(ops).toEqual(['sh1=9.6 kw', 'sh2=0', 'sh3=8 kw', 'sh4=5 kw']);
  // and they land on the Load Calc's own choices
  await page.goto('/load-calcs/?genpack=preview'); await page.waitForTimeout(800);
  const picked = await page.evaluate(() => { const L = G => G; const ops = [{ id: 'sh1', opt: '9.6 kw' }, { id: 'sh2', val: '0' }, { id: 'sh4', opt: '5 kw' }, { id: 'sh3', opt: '10 kw' }]; AOGFill.apply(document, ops);
    return ['sh1', 'sh2', 'sh3', 'sh4'].map(id => document.getElementById(id).selectedOptions[0].text); });
  expect(picked).toEqual(['9.6 kW strips', '— None / gas heat —', '10 kW strips', '5 kW strips']);
});

test('every AC system on the panel schedule goes in the load calc, even with no nameplate size (counted as 3 ton, flagged)', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  await page.addInitScript(() => { if (window.top !== window) return; try { localStorage.setItem('aog_anthropic_key', 'sk-ant-test'); } catch (e) {} });
  const C = (ckt, label) => ({ ckt, label, poles: String(ckt).includes(',') ? 2 : 1 });
  const panels = [{ name: 'Panel A', circuits: [C('26,28', 'AIR COMPRESSOR #1'), C('27,29', 'WATER HEATER'), C('31,33', 'AIR HANDLER #1'), C('32,34', 'AIR COMPRESSOR #2')] },
    { name: 'Panel 2', circuits: [C('1,3', 'A/C Handler'), C('5,7', 'Dryer')] }];
  await page.route(/api\.anthropic\.com\/v1\/messages/, r => r.fulfill({ status: 200, contentType: 'application/json',
    body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ fields: { sqft: 4000 }, loads: [], panels, flags: [] }) }] }) }));
  expect(await open(page, '/genpack/')).toEqual([]);
  await readExample(page);
  expect(await page.evaluate(() => [job.v.ahu1 || '', job.v.ahu2 || '', assumedAc()])).toEqual(['', '', [1, 2]]);
  await expect(page.locator('#schedBox')).toContainText('no size read, so the load calc counts it as 3 ton / 9.6 kW');
  await page.evaluate(() => { job.v.genKw = 48; job.src.genKw = 'typed'; renderSummary(); });
  await confirmJob(page);
  await expect(page.locator('#lcPdfOut button').first()).toBeVisible({ timeout: 40000 });
  // both systems are in the Load Calc: two condensers and two 9.6 kW strip heaters
  const fr = await page.evaluate(() => { const d = document.getElementById('lcFrame').contentDocument; return ['cu1', 'sh1', 'cu2', 'sh2'].map(id => d.getElementById(id).selectedOptions[0].text); });
  expect(fr[0]).toMatch(/^3 ton/); expect(fr[1]).toBe('9.6 kW strips'); expect(fr[2]).toMatch(/^3 ton/); expect(fr[3]).toBe('9.6 kW strips');
  await expect(page.locator('#lcOut table.lct')).toContainText('AC 2 — 3 ton (assumed — size not read)');
  await expect(page.locator('#lcOut')).toContainText('AC 1 and AC 2 size (on the panel schedule, no nameplate read');
  // a real size from the nameplate replaces the guess
  expect(await page.evaluate(() => { job.v.ahu2 = '4 ton / 10 kW'; return lcV().ahu2 + ' | ' + lcV().ahu1; })).toBe('4 ton / 10 kW | 3 ton');
});

test('a single-pole OVEN on the schedule is a 1,000 VA warming drawer, not an 8 kW wall oven', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  expect(await open(page, '/genpack/')).toEqual([]);
  const r = await page.evaluate(() => {
    job.panels = [{ name: 'Panel 2', circuits: [{ ckt: '6,8', label: 'OVEN', poles: 2 }, { ckt: '20', label: 'OVEN', poles: 1 }] }];
    const two = { type: 'oven', name: 'Oven', panel: 'Panel 2', ckt: '6,8' }, one = { type: 'oven', name: 'Oven', panel: 'Panel 2', ckt: '20' };
    warmingDrawer(two); warmingDrawer(one);
    return [two.type, one.type, one.name, one.va, one.volts];
  });
  expect(r).toEqual(['oven', 'other', 'Warming drawer', 1000, 120]);
});

test('cooking ratings and gas by the breaker: range 8,500 VA, oven 5,000 VA, cooktop 6,000 VA; a single-pole water heater, dryer, cooktop or range is gas', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  expect(await open(page, '/genpack/')).toEqual([]);
  const ops = await page.evaluate(() => G.opsLoadCalc({}, [{ type: 'range', name: 'Range' }, { type: 'range', name: 'Range 2' }, { type: 'oven', name: 'Oven' }, { type: 'oven', name: 'Oven 2' }, { type: 'cooktop', name: 'Cooktop' }])
    .filter(o => o.call === 'addCookItem' || o.id === 'va_range_1').map(o => o.call ? o.args[0] + '=' + o.args[2] : 'range=' + o.val));
  expect(ops).toEqual(['range=8500', 'range=8500', 'oven=5000', 'oven=5000', 'cooktop=6000']);
  const r = await page.evaluate(() => {
    job.v = { dryer: 'electric' }; job.src = { dryer: 'heard' };
    job.panels = [{ name: 'Panel A', circuits: [{ ckt: '9', label: 'WATER HEATER', poles: 1 }, { ckt: '11', label: 'DRYER', poles: 1 }, { ckt: '2,4', label: 'COOK TOP', poles: 2 }, { ckt: '13', label: 'RANGE', poles: 1 }, { ckt: '15', label: 'OVEN', poles: 1 }] }];
    job.loads = [];
    const wh = { type: 'wh', name: 'Water heater', panel: 'Panel A', ckt: '9' }, ct = { type: 'cooktop', name: 'Cooktop', panel: 'Panel A', ckt: '2,4' }, rg = { type: 'range', name: 'Range', panel: 'Panel A', ckt: '13' };
    [wh, ct, rg].forEach(L => gasByBreaker(L));
    const tags = job.panels[0].circuits.map(c => cktTag(c).t);
    return { wh: wh.gas, ct: !!ct.gas, rg: rg.gas, vwh: job.v.waterHeater, vrange: job.v.range, vdry: job.v.dryer, tags, iss: schedIssues().map(x => x.t).join(' | ') };
  });
  expect([r.wh, r.ct, r.rg]).toEqual([true, false, true]);          // the 2-pole cooktop stays electric
  expect([r.vwh, r.vrange, r.vdry]).toEqual(['gas', 'gas', 'electric']);   // what was said is kept…
  expect(r.iss).toContain('The summary says electric dryer, but ckt 11');   // …and flagged
  expect(r.tags[0]).toContain('gas'); expect(r.tags[4]).toContain('Warming drawer');
});


test('pool: "yes" with no pool on the read schedules is flagged with where it came from; "pull the wire" is not a pool', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  expect(await open(page, '/genpack/')).toEqual([]);
  const heard = await page.evaluate(() => [G.parseScript('We will pool the wire through the attic.').v.hasPool || '', G.parseScript('There is a pool out back with a pool pump.').v.hasPool || '',
    G.parseScript('Generator spot: back of the house. AC units five feet. Pool equipment none. Property line twelve feet.').v.hasPool || '',
    G.parseScript('Generator spot: back of the house. Pool equipment fifteen feet.').v.hasPool || '']);
  expect(heard).toEqual(['', 'yes', '', '']);          // step 5 (Generator spot) is clearances only: "pool equipment none / fifteen feet" isn't a pool either way
  const r = await page.evaluate(() => {
    job.v = { hasPool: 'yes' }; job.src = { hasPool: 'ai' }; job.loads = [];
    job.panels = [{ name: 'Panel A', circuits: [{ ckt: '1', label: 'LIGHTS', poles: 1 }] }];
    const a = poolNotOnSchedule();
    const lcOff = lcV().hasPool;                                   // the load calc leaves it out…
    job.v.managedLoads = 'pool not backed up, both A/C units'; const mgd = lcV().managedLoads;
    job.src.hasPool = 'typed'; const lcTyped = lcV().hasPool; job.src.hasPool = 'ai';   // …unless the tech set it by hand
    job.panels[0].circuits.push({ ckt: '2,4', label: 'POOL PANEL', poles: 2 }); const b = poolNotOnSchedule();
    job.panels = []; const c = poolNotOnSchedule();
    return [a, b, c, lcOff, mgd, lcTyped];
  });
  expect(r[3]).toBe('no'); expect(r[4]).toBe('both A/C units'); expect(r[5]).toBe('yes');
  expect(r[0]).toContain('from the AI reading the pictures / survey');
  expect(r[0]).toContain('leaves the pool panel out');
  expect(r[1]).toBe(''); expect(r[2]).toBe('');      // a pool breaker on the schedule, or no schedule read: no flag
});

test('erasing the survey’s own highlight (a PDF annotation) keeps the site plan export vector', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  test.setTimeout(150000);
  await useLocalLibs(page.context());
  expect(await open(page, '/genpack/')).toEqual([]);
  await readExample(page);
  await confirmJob(page);
  // a survey with an Ink highlight annotation on it, like a surveyor's marked-up fence line
  await page.evaluate(async () => {
    const d = await PDFLib.PDFDocument.create(); const pg = d.addPage([612, 792]);
    pg.drawRectangle({ x: 100, y: 120, width: 400, height: 500, borderWidth: 1.2, borderColor: PDFLib.rgb(0, 0, 0), color: PDFLib.rgb(1, 1, 1) });
    const ink = d.context.obj({ Type: 'Annot', Subtype: 'Ink', Rect: [140, 280, 320, 420], C: [1, 1, 0], IT: 'InkHighlight', BS: { W: 8 }, InkList: [[150, 300, 300, 300, 300, 410]] });
    pg.node.set(PDFLib.PDFName.of('Annots'), d.context.obj([d.context.register(ink)]));
    const b = await d.save(); let s = ''; b.forEach(c => s += String.fromCharCode(c));
    survey = { kind: 'pdf', name: 'survey.pdf', b64: btoa(s) }; localStorage.setItem('aog_anthropic_key', 'sk-ant-test');
  });
  await page.route(/api\.anthropic\.com\/v1\/messages/, r => r.fulfill({ status: 200, contentType: 'application/json',
    body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ genBox: [0.03, 0.75], tankBox: [0.55, 0.05] }) }] }) }));
  const [plan] = await Promise.all([page.context().waitForEvent('page'), page.click('text=🗺️ Draft site plan')]);
  await plan.waitForURL(/site-annotator\/\?walkthrough=plan/);
  await expect(plan.locator('#aog-plan-ask')).toContainText('Tap the generator', { timeout: 30000 });
  const before = await plan.evaluate(() => window._aogExportState());
  expect(before.pensAnnot).toBeGreaterThan(0);
  expect(await plan.evaluate(() => window._aogEraseAnnotStrokes())).toBeGreaterThan(0);
  const after = await plan.evaluate(() => window._aogExportState());
  expect(after.del).toBe(false);          // erasing an annotation isn't "deleted page content"…
  expect(after.moved).toBe(false);        // …so the PDF stays vector instead of a flattened picture
  // and the exported PDF doesn't carry the erased highlight
  plan.on('dialog', d => d.accept());
  await plan.evaluate(() => { window.showSaveFilePicker = undefined; window.__blobs = []; const oc = URL.createObjectURL; URL.createObjectURL = function (o) { if (o instanceof Blob) window.__blobs.push(o); return oc.apply(this, arguments); }; HTMLAnchorElement.prototype.click = function () {}; });
  await plan.evaluate(() => document.getElementById('btn-pdf').click());
  let got = null; for (let i = 0; i < 80 && !got; i++) { await plan.waitForTimeout(500); got = await plan.evaluate(async () => { const b = window.__blobs.filter(b => /pdf/.test(b.type)).pop(); return b ? Array.from(new Uint8Array(await b.arrayBuffer())) : null; }); }
  expect(got).not.toBeNull();
  const kinds = await page.evaluate(async bytes => { const d = await PDFLib.PDFDocument.load(new Uint8Array(bytes)); const a = d.getPages()[0].node.Annots(); const out = [];
    if (a) for (let i = 0; i < a.size(); i++) out.push(String(a.lookup(i).get(PDFLib.PDFName.of('Subtype')))); return out; }, got);
  expect(kinds).not.toContain('/Ink');
});


test('after the draft site plan, a refresh brings it back with ⚡ Restore (address, notes, labels) and the export stays vector', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  test.setTimeout(150000);
  await useLocalLibs(page.context());
  expect(await open(page, '/genpack/')).toEqual([]);
  await readExample(page);
  await confirmJob(page);
  await page.evaluate(async () => { const d = await PDFLib.PDFDocument.create(); const pg = d.addPage([612, 792]);
    pg.drawRectangle({ x: 100, y: 120, width: 400, height: 500, borderWidth: 1.2, borderColor: PDFLib.rgb(0, 0, 0), color: PDFLib.rgb(1, 1, 1) });
    const b = await d.save(); let s = ''; b.forEach(c => s += String.fromCharCode(c)); survey = { kind: 'pdf', name: 'survey.pdf', b64: btoa(s) }; localStorage.setItem('aog_anthropic_key', 'sk-ant-test'); });
  await page.route(/api\.anthropic\.com\/v1\/messages/, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ genBox: [0.03, 0.75], tankBox: [0.55, 0.05] }) }] }) }));
  const [plan] = await Promise.all([page.context().waitForEvent('page'), page.click('text=🗺️ Draft site plan')]);
  plan.on('dialog', d => d.accept());
  await plan.waitForURL(/site-annotator\/\?walkthrough=plan/);
  const bar = plan.locator('#aog-plan-ask');
  await expect(bar).toContainText('Tap the generator', { timeout: 30000 });
  expect(plan.url()).not.toContain('walkthrough=plan');                 // used once: a refresh is a normal refresh
  const box = await plan.locator('#viewport').boundingBox();
  const tap = (fx, fy) => plan.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
  await tap(0.45, 0.45); await tap(0.55, 0.6); await tap(0.5, 0.3); await tap(0.45, 0.35);
  await plan.click('#aog-plan-done');
  await expect(plan.locator('#toast')).toContainText('Draft site plan placed', { timeout: 10000 });
  const s0 = await plan.evaluate(() => { const s = window._aogExportState(); return [s.text, s.notes.length, document.getElementById('cust-addr').value]; });
  await plan.waitForTimeout(4000);                                         // the autosave (2.5 s after the last change)
  await plan.reload();
  await expect(plan.locator('#restore-dlg')).toBeVisible({ timeout: 15000 });
  await plan.click('#restore-yes');
  await expect.poll(() => plan.evaluate(() => { const s = window._aogExportState(); return [s.text, s.notes && s.notes.length, document.getElementById('cust-addr').value]; }), { timeout: 20000 }).toEqual(s0);
  expect(await plan.evaluate(() => window._aogExportState().vec)).toBe(true);
});

for (const mode of ['ai', 'text']) test('a sideways survey is turned upright before the draft is placed (' + mode + '), and the export keeps it that way', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  test.setTimeout(150000);
  await useLocalLibs(page.context());
  expect(await open(page, '/genpack/')).toEqual([]);
  await readExample(page);
  await confirmJob(page);
  // 'ai': a scanned survey (no text layer — just a picture of the page), so only the AI can tell which way is up
  if (mode === 'ai') await page.evaluate(async () => { const cv = document.createElement('canvas'); cv.width = 850; cv.height = 1100; const g = cv.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 850, 1100); g.strokeStyle = '#000'; g.lineWidth = 3; g.strokeRect(120, 100, 600, 900); g.strokeRect(300, 350, 250, 400);
    const d = await PDFLib.PDFDocument.create(); const pg = d.addPage([612, 792]); const img = await d.embedJpg(cv.toDataURL('image/jpeg', 0.8));
    pg.drawImage(img, { x: 0, y: 0, width: 612, height: 792 });
    const b = await d.save(); let s = ''; b.forEach(c => s += String.fromCharCode(c)); survey = { kind: 'pdf', name: 'survey.pdf', b64: btoa(s) }; localStorage.setItem('aog_anthropic_key', 'sk-ant-test'); });
  else await page.evaluate(async () => { const d = await PDFLib.PDFDocument.create(); const pg = d.addPage([612, 792]); const f = await d.embedFont(PDFLib.StandardFonts.Helvetica);
    pg.drawRectangle({ x: 80, y: 80, width: 450, height: 630, borderWidth: 1.2, borderColor: PDFLib.rgb(0, 0, 0), color: PDFLib.rgb(1, 1, 1) });
    for (let i = 0; i < 8; i++) pg.drawText('LOT 12 BLOCK A SURVEY NOTE LINE ' + i, { x: 120 + i * 40, y: 150, size: 12, font: f, rotate: PDFLib.degrees(90) });
    const b = await d.save(); let s = ''; b.forEach(c => s += String.fromCharCode(c)); survey = { kind: 'pdf', name: 'survey.pdf', b64: btoa(s) }; localStorage.removeItem('aog_anthropic_key'); });
  await page.route(/api\.anthropic\.com\/v1\/messages/, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ rotate: 90, genBox: [0.6, 0.05], tankBox: [0.6, 0.55] }) }] }) }));
  const [plan] = await Promise.all([page.context().waitForEvent('page'), page.click('text=🗺️ Draft site plan')]);
  plan.on('dialog', d => d.accept());
  await expect(plan.locator('#aog-plan-ask')).toContainText('Tap the generator', { timeout: 30000 });
  const st = await plan.evaluate(() => window._aogExportState());
  expect(st.rot).toBe(90);
  expect(st.w).toBeGreaterThan(st.h);                  // portrait page turned to read the sideways drawing
  if (process.env.SP) await plan.screenshot({ path: process.env.SP + '/upright-' + mode + '.png' });
});

test('a text box turned in Acrobat (/Rotate 90 typewriter note) opens turned, not as a tall narrow box with a letter per line', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  test.setTimeout(90000);
  await useLocalLibs(page.context());
  expect(await open(page, '/genpack/')).toEqual([]);
  const bytes = await page.evaluate(async () => {
    const d = await PDFLib.PDFDocument.create(); const pg = d.addPage([612, 792]);
    pg.drawRectangle({ x: 80, y: 80, width: 450, height: 630, borderWidth: 1, borderColor: PDFLib.rgb(0, 0, 0), color: PDFLib.rgb(1, 1, 1) });
    const font = await d.embedFont(PDFLib.StandardFonts.Helvetica);
    const ap = d.context.register(d.context.stream('q 0 1 -1 0 524 100 cm BT /Helv 10.5 Tf 2 8 Td (220 LF 4 ft Tall Aluminum Picket Pool / Property Fence) Tj ET Q',
      { Type: 'XObject', Subtype: 'Form', BBox: [500, 100, 524, 560], Matrix: [1, 0, 0, 1, -500, -100], Resources: { Font: { Helv: font.ref } } }));
    const ft = d.context.obj({ Type: 'Annot', Subtype: 'FreeText', Rect: [500, 100, 524, 560], Rotate: 90, IT: 'FreeTextTypewriter', DA: PDFLib.PDFString.of('/Helv 10.5 Tf 0 0 0 rg'), F: 4, BS: { W: 1 }, C: [0, 0, 0],
      Contents: PDFLib.PDFString.of('220 LF 4 ft Tall Aluminum Picket Pool / Property Fence With (2) Outswing Gates'), AP: { N: ap } });
    const ap2 = d.context.register(d.context.stream('q 0 1 -1 0 178 254 cm BT /Helv 10.5 Tf 2 14 Td (Outswing) Tj 0 -11.76 Td (Gate) Tj ET Q',
      { Type: 'XObject', Subtype: 'Form', BBox: [154, 254, 178, 298], Matrix: [1, 0, 0, 1, -154, -254], Resources: { Font: { Helv: font.ref } } }));
    const ft2 = d.context.obj({ Type: 'Annot', Subtype: 'FreeText', Rect: [154, 254, 178, 298], Rotate: 90, IT: 'FreeTextTypewriter', DA: PDFLib.PDFString.of('/Helv 10.5 Tf 0 0 0 rg'), F: 4, BS: { W: 1 }, C: [0, 0, 0],
      Contents: PDFLib.PDFString.of('Outswing\n    Gate'), AP: { N: ap2 } });
    pg.node.set(PDFLib.PDFName.of('Annots'), d.context.obj([d.context.register(ft), d.context.register(ft2)]));
    return Array.from(await d.save());
  });
  const f = require('path').join(require('os').tmpdir(), 'rot-freetext.pdf'); require('fs').writeFileSync(f, Buffer.from(bytes));
  await page.goto('/site-annotator/'); await page.waitForTimeout(2000);
  if (await page.locator('#restore-discard').isVisible().catch(() => false)) await page.click('#restore-discard');
  await page.setInputFiles('#file-in', f);
  await page.locator('#pdfopt-open').click({ timeout: 15000 });
  await expect.poll(() => page.evaluate(() => (window._aogExportState().notes || []).length), { timeout: 20000 }).toBeGreaterThan(0);
  const n = await page.evaluate(() => window._aogExportState().notes[0]);
  expect(n.angle).toBeCloseTo(-Math.PI / 2, 3);       // turned like the PDF says
  expect(n.w).toBeGreaterThan(n.h * 3);               // and long along its text, not a narrow column
  // a small box keeps its own two lines ("Outswing / Gate"), not "Outswin / g / Gate"
  await expect.poll(() => page.evaluate(() => (window._aogExportState().notes || []).length), { timeout: 10000 }).toBe(2);
  const g = await page.evaluate(() => window._aogExportState().notes.find(x => /Outswing/.test(x.text)));
  expect(g.h).toBeLessThan(g.w * 0.75);
});

test('a door-open picture of the breakers is "Breakers (sizes)", not "Panel (cover off)"', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  await page.addInitScript(() => { if (window.top !== window) return; try { localStorage.setItem('aog_anthropic_key', 'sk-ant-test'); localStorage.removeItem('aog_genpack_job_v1'); } catch (e) {} });
  let sortPrompt = '';
  await page.route(/api\.anthropic\.com\/v1\/messages/, r => { const b = JSON.parse(r.request().postData()); const txt = b.messages[0].content.filter(c => c.type === 'text').map(c => c.text).join(' ');
    const out = /For each picture, list/.test(txt) ? (sortPrompt = txt, { 1: { kinds: ['breakers'] }, 2: { kinds: ['breakers'] } }) : { 1: null, 2: null };
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(out) }] }) }); });
  expect(await open(page, '/genpack/')).toEqual([]);
  const png = await page.evaluate(() => { const cv = document.createElement('canvas'); cv.width = 200; cv.height = 260; cv.getContext('2d').fillRect(40, 20, 120, 220); return cv.toDataURL('image/jpeg').split(',')[1]; });
  await page.setInputFiles('#photoInput', [0, 1].map(i => ({ name: 'b' + i + '.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(png, 'base64') })));
  await expect.poll(() => page.evaluate(() => photos.map(p => p.label).join('|')), { timeout: 15000 }).toBe('Breakers (sizes)|Breakers (sizes)');
  expect(sortPrompt).toContain('dead front still ON');
  await expect(page.locator('#shotList')).toContainText('✗ a panel with the cover off');      // still needs a cover-off picture
  expect(await page.evaluate(() => photos.every(p => hasWriting(p)))).toBe(true);            // breaker sizes get the zoomed-in check
});

test('breaker sizes: a load above amps × volts × 0.80 is flagged, and an extra load with no nameplate is counted at that figure', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  expect(await open(page, '/genpack/')).toEqual([]);
  const r = await page.evaluate(() => {
    job.v = {}; job.src = {};
    job.panels = [{ name: 'Panel 2', circuits: [{ ckt: '2,4', label: 'COOK TOP', amps: 30, poles: 2 }, { ckt: '20', label: 'OVEN', amps: 20, poles: 1 }, { ckt: '14', label: 'Shop', amps: 20, poles: 2 },
      { ckt: '16', label: 'Kitchen GFCI', amps: 20, poles: 1 }, { ckt: '12', label: 'Island Recepts', amps: 20, poles: 1 }, { ckt: '10', label: 'Washer', amps: 20, poles: 1 }, { ckt: '17', label: 'Bedroom #2', amps: 15, poles: 1 }] }];
    job.loads = [{ type: 'cooktop', name: 'Cooktop', panel: 'Panel 2', ckt: '2,4' }, { type: 'other', name: 'Warming drawer', va: 1000, panel: 'Panel 2', ckt: '20' }];
    const iss = schedIssues().map(x => x.kind + ': ' + x.t);
    const caps = job.panels[0].circuits.map(c => bkrCap(c));
    const shop = job.panels[0].circuits[2]; shop.link = 'x'; addLoadFor(shop);
    const added = job.loads.find(L => L.name === 'Shop');
    const general = job.panels[0].circuits.slice(3).map(c => cktLink(c).key);
    return { iss, caps, general, added: added && [added.va, added.volts, added.note] };
  });
  expect(r.caps.slice(0, 3)).toEqual([5760, 1920, 3840]);   // 30 A × 240 × 0.8, 20 A × 120 × 0.8, 20 A × 240 × 0.8
  // lights and receptacles stay in the square footage (+ the 2 small-appliance and the laundry circuits): no breaker figure, no flag
  expect(r.general).toEqual(['general', 'general', 'general', 'general']);
  expect(r.iss.some(t => /ckt (16|12|10|17) /.test(t))).toBe(false);
  expect(r.iss.some(t => /^over: ckt 2,4 .*at most 5,760 VA .*Cooktop at 6,000 VA/.test(t))).toBe(true);
  expect(r.iss.some(t => /^over: ckt 20 /.test(t))).toBe(false);   // a 1,000 VA warming drawer fits a 20 A breaker
  expect(r.added).toEqual([3840, 240, 'breaker estimate: 20 A × 240 V × 0.80']);
  // and the schedule read is told to read the sizes off the breakers
  const src = await page.evaluate(() => aiReadPanels.toString());
  expect(src).toContain('BREAKER SIZES');
});
