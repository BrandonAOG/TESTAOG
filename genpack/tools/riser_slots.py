"""Find the fill-in spots on Eric's riser PDFs and write risers/slots.json.

    python3 genpack/tools/riser_slots.py <risers folder with index.json + packs> risers/slots.json

Per riser: the "(Insert address here)" line, each line that says "non-service-rated"
(Riser library decision 1: write "ASE switch installed as non-service-entrance (bond
removed)" instead), and the G1 generator-run callout (decision: the sheet's wire and
conduit sizes win over the printed ones). GenPack covers each with white and prints the
job's text there. Re-run when Eric sends a new riser set. Needs: pip install pdfplumber
"""
import sys, os, re, json, gzip, base64, io
from multiprocessing import Pool
import pdfplumber

folder, out = sys.argv[1], sys.argv[2]

def lines_of(chars):
    rows = []
    for c in sorted(chars, key=lambda c: (round(c['top']), c['x0'])):
        if not c.get('upright', True): continue
        for r in rows:
            if abs(r['top'] - c['top']) < 1.5 and abs(r['size'] - c['size']) < 0.6 and -1 < c['x0'] - r['chars'][-1]['x1'] < c['size'] * 1.5:
                r['chars'].append(c); break
        else:
            rows.append({'top': c['top'], 'size': c['size'], 'chars': [c]})
    for r in rows:
        r['chars'].sort(key=lambda c: c['x0'])
        t = ''
        for i, c in enumerate(r['chars']):
            if i and c['x0'] - r['chars'][i - 1]['x1'] > c['size'] * 0.22: t += ' '
            t += c['text']
        r['text'] = t
        r['x0'] = min(c['x0'] for c in r['chars']); r['x1'] = max(c['x1'] for c in r['chars'])
        r['bottom'] = max(c['bottom'] for c in r['chars']); r['font'] = r['chars'][0]['fontname']
    return rows

def box(rows, H, kind, extra=None):
    x0 = min(r['x0'] for r in rows); x1 = max(r['x1'] for r in rows)
    top = min(r['top'] for r in rows); bot = max(r['bottom'] for r in rows)
    d = {'kind': kind, 'text': ' '.join(r['text'] for r in rows), 'x': round(x0, 2), 'y': round(H - bot, 2), 'w': round(x1 - x0, 2), 'h': round(bot - top, 2),
         'size': round(rows[0]['size'], 2), 'lines': len(rows), 'lead': round((rows[1]['top'] - rows[0]['top']) if len(rows) > 1 else rows[0]['size'] * 1.2, 2),
         'bold': 'Bold' in rows[0]['font'], 'serif': bool(re.search(r'Caladea|Cambria|Times|Serif', rows[0]['font']))}
    if extra: d.update(extra)
    return d

def one(job):
    pack, names = job
    d = json.load(gzip.open(os.path.join(folder, pack), 'rt'))
    res = {}
    for name in names:
        e = d['files'][name]
        b = b''.join(base64.b64decode(d['streams'][x[0]]) if isinstance(x, list) else base64.b64decode(x) for x in e['parts'])
        with pdfplumber.open(io.BytesIO(b)) as pdf:
            pg = pdf.pages[0]; H = float(pg.height); rows = lines_of(pg.chars); slots = []
            for r in rows:
                if '(Insert address here)' in r['text']: slots.append(box([r], H, 'address'))
                if re.search(r'non-service-rated', r['text'], re.I): slots.append(box([r], H, 'nsr'))
            # G1 callout: from the line starting "G1 -" down to the line before the next "G2 -" / "G3 -" in the same column
            starts = [i for i, r in enumerate(rows) if re.match(r'^G1\s*[-–]', r['text'])]
            if not starts:   # some sets list the generator run as a bullet under "G - GENERATOR:"
                starts = [i for i, r in enumerate(rows) if re.match(r'^•\s*[\d][\d\-/ ]*"\s*PVC conduit', r['text'])][:1]
            for i in starts:
                col = rows[i]; grp = [col]
                below = sorted([r for r in rows if r['top'] > col['top'] and abs(r['x0'] - col['x0']) < col['size'] * 3 and r['top'] - col['top'] < col['size'] * 6],
                               key=lambda r: r['top'])
                for r in below:
                    if re.match(r'^(G\d|F\d|S\d|[A-Z] -|•)\s*[-–]?', r['text']) and not r is col: break
                    if r['top'] - grp[-1]['top'] > col['size'] * 1.8: break
                    grp.append(r)
                slots.append(box(grp, H, 'g1'))
            res[name] = {'w': float(pg.width), 'h': H, 'slots': slots}
    return res

if __name__ == '__main__':
    idx = json.load(open(os.path.join(folder, 'index.json')))
    jobs = [(l['pack'], l['files']) for l in idx['layouts']]
    S = {}
    with Pool(min(8, os.cpu_count() or 2)) as p:
        for r in p.imap_unordered(one, jobs): S.update(r)
    json.dump(S, open(out, 'w'), separators=(',', ':'))
    print(len(S), 'risers', sum(len(v['slots']) for v in S.values()), 'slots')
