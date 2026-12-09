"""Find the fill-in spots on Eric's gas isometric PDFs and write isos/slots.json.

    python3 genpack/tools/iso_slots.py <folder of iso PDFs> isos/slots.json

GenPack writes the job's numbers onto the iso by covering these spots with white
and printing the new text in the same place and size. Re-run when Eric sends a new
iso set. Needs: pip install pdfplumber

When Eric sends a new iso pack, also give each pack in isos/index.json a "v" so phones
replace their offline copy:
    python3 -c "import json,hashlib;p='isos/index.json';d=json.load(open(p));[g.update(v=hashlib.sha1(open('isos/'+g['pack'],'rb').read()).hexdigest()[:12]) for g in d['groups']];json.dump(d,open(p,'w'),separators=(',',':'))"
"""
import sys, os, re, json, pdfplumber

src, out = sys.argv[1], sys.argv[2]
PATS = [
    ('address', re.compile(r'\(Address\)')),
    ('btu', re.compile(r'\b\d{3},\d{3}(?= ?BTU)')),
    ('seg', re.compile(r"(\d+)' of (\d+-\d/\d|\d/\d|\d)\" (Poly|rigid|CSST)", re.I)),
]

def lines_of(chars):
    rows = []
    for c in sorted(chars, key=lambda c: (round(c['top']), c['x0'])):
        if not c.get('upright', True): continue
        for r in rows:
            if abs(r['top'] - c['top']) < 1.5 and abs(r['size'] - c['size']) < 0.6 and c['x0'] - r['chars'][-1]['x1'] < c['size'] * 1.2:
                r['chars'].append(c); break
        else:
            rows.append({'top': c['top'], 'size': c['size'], 'chars': [c]})
    for r in rows:
        r['chars'].sort(key=lambda c: c['x0'])
        text, idx = '', []
        for i, c in enumerate(r['chars']):
            if i and c['x0'] - r['chars'][i - 1]['x1'] > c['size'] * 0.22: text += ' '; idx.append(None)
            text += c['text']; idx.append(c)
        r['text'], r['idx'] = text, idx
    return rows

S = {}
for f in sorted(os.listdir(src)):
    if not f.lower().endswith('.pdf'): continue
    with pdfplumber.open(os.path.join(src, f)) as pdf:
        pg = pdf.pages[0]; H = float(pg.height); slots = []
        for r in lines_of(pg.chars):
            for kind, rx in PATS:
                for m in rx.finditer(r['text']):
                    cs = [c for c in r['idx'][m.start():m.end()] if c]
                    if not cs: continue
                    x0, x1 = min(c['x0'] for c in cs), max(c['x1'] for c in cs)
                    top, bot = min(c['top'] for c in cs), max(c['bottom'] for c in cs)
                    s = {'kind': kind, 'text': m.group(0), 'x': round(x0, 2), 'y': round(H - bot, 2), 'w': round(x1 - x0, 2), 'h': round(bot - top, 2),
                         'size': round(cs[0]['size'], 2), 'bold': 'Bold' in cs[0]['fontname'],
                         'serif': bool(re.search(r'Caladea|Cambria|Times|Serif', cs[0]['fontname']) and not re.search(r'Sans', cs[0]['fontname']))}
                    if kind == 'seg': s.update({'ft': m.group(1), 'pipe': m.group(2) + '"', 'mat': m.group(3).lower()})
                    slots.append(s)
        S[f[:-4]] = {'w': float(pg.width), 'h': H, 'slots': slots}
json.dump(S, open(out, 'w'), separators=(',', ':'))
print(len(S), 'isos', sum(len(v['slots']) for v in S.values()), 'slots')
