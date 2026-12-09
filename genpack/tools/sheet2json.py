"""Convert Eric's GenPack template sheet (.xlsx) into genpack/genpack-sheet.json.

    python3 genpack/tools/sheet2json.py GenPack_Template_Sheet.xlsx genpack/genpack-sheet.json

The hub never reads the .xlsx itself: this script turns the tabs GenPack runs on
into plain tables (by header name, not cell address, so Eric can add rows).
Re-run it whenever Eric updates the sheet, then upload the new JSON.
Needs: pip install openpyxl
"""
import sys, json, re, datetime, hashlib
import openpyxl

src, out = sys.argv[1], sys.argv[2]
wb = openpyxl.load_workbook(src, data_only=True)

def txt(v):
    if v is None: return ''
    if isinstance(v, float) and v.is_integer(): v = int(v)
    return str(v).strip()

def rows(ws):
    return [(r[0].row, [txt(c.value) for c in r]) for r in ws.iter_rows()]

def find_header(ws, first, start=1):
    for n, r in rows(ws):
        if n >= start and r and r[0].lower() == first.lower(): return n, r
    raise SystemExit('header "%s" not found in %s' % (first, ws.title))

def table(ws, first, start=1, stop_blank=True, keys=None):
    hn, hdr = find_header(ws, first, start)
    hdr = keys or [h for h in hdr]
    out = []
    for n, r in rows(ws):
        if n <= hn: continue
        if not any(r):
            if stop_blank: break
            continue
        if stop_blank and r[0] and not any(r[1:]) : break
        out.append({'_row': n, **{hdr[i]: r[i] for i in range(min(len(hdr), len(r))) if hdr[i]}})
    return out

S = {'meta': {'source': src.split('/')[-1], 'built': datetime.date.today().isoformat(), 'tabs': wb.sheetnames}}

# Pick-list templates: every tab with a Section | Size | Part | Qty | Count rule | Status | Notes header
S['templates'] = {}
for ws in wb:
    try: hn, hdr = find_header(ws, 'Section')
    except SystemExit: continue
    h = [x.lower() for x in hdr]
    if 'part' not in h: continue
    lines = []
    for n, r in rows(ws):
        if n <= hn or not any(r): continue
        d = {hdr[i]: r[i] for i in range(len(hdr)) if hdr[i]}
        if not d.get('Part') and not d.get('Section'): continue
        lines.append({'row': n, 'section': d.get('Section',''), 'size': d.get('Size',''), 'part': d.get('Part',''),
                      'material': d.get('Material',''), 'qty': d.get('Qty',''), 'rule': d.get('Count rule',''),
                      'status': d.get('Status',''), 'notes': d.get('Notes','')})
    intro = [r[0] for n, r in rows(ws) if n < hn and r[0]]
    S['templates'][ws.title] = {'intro': intro, 'lines': lines}

ws = wb['Switch sizing']
S['switchSizing'] = table(ws, 'Rating (A)')
S['switchSizing310_12'] = table(ws, 'Rating (A)', start=11)

ws = wb['Product specs']
S['productSpecs'] = table(ws, 'Brand')

ws = wb['Generator wire sizing']
S['genWire'] = table(ws, 'kW')
S['genConduit'] = table(ws, 'kW', start=24)
S['genPro'] = table(ws, 'Cable')
S['genWireNotes'] = [r[0] for n, r in rows(ws) if r[0] and not re.match(r'^\d', r[0]) and len(r[0]) > 60]

ws = wb['EGC sizing']
S['egc'] = table(ws, 'Breaker up to (A)')
S['cmil'] = table(ws, 'Size', start=27)

ws = wb['Wire ampacity 310.16']
S['ampacity'] = table(ws, 'Size')

ws = wb['Gas pipe sizing']
S['gasLow'] = table(ws, 'Fuel')
S['csstLP'] = table(ws, 'Size', start=26)
S['peLP'] = table(ws, 'Run (ft)', start=38)

ws = wb['Gas sizing (elevated)']
S['csst2psi'] = table(ws, 'Fuel', start=12)
S['pe10_2psi'] = table(ws, 'Fuel', start=26)
S['steel2psi'] = table(ws, 'Fuel', start=52)

ws = wb['Code checks']
S['codeChecks'] = table(ws, 'Area', stop_blank=False)

ws = wb['Kohler 14-26 kW']
S['kohler'] = table(ws, 'Item', start=41)
S['kohlerInstall'] = table(ws, 'Topic')

ws = wb['Gas isometrics']
S['isos'] = [x for x in table(ws, 'ID') if re.match(r'^(NG|LP|CSST)-', x.get('ID',''))]

ws = wb['Gas appliance Btu']
S['applianceBtu'] = table(ws, 'Appliance (as spoken)')

ws = wb['Riser library']
S['riserLibrary'] = [x for x in table(ws, 'Layout (file name middle)') if x.get('Service')]
S['riserKw'] = table(ws, 'kW', start=5)

ws = wb['Generator set']
S['generatorSet'] = table(ws, 'Generator')
S['generatorParts'] = table(ws, 'Part', start=11)
S['tankParts'] = table(ws, 'Part', start=18)

S['meta']['sha1'] = hashlib.sha1(json.dumps(S, sort_keys=True).encode()).hexdigest()[:12]
json.dump(S, open(out, 'w'), indent=0, separators=(',', ':'))
print('ok', out, {k: len(v) if isinstance(v, (list, dict)) else '' for k, v in S.items()})
