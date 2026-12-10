"""Find the fill-in spots on Eric's riser PDFs and write risers/slots.json.

    python3 genpack/tools/riser_slots.py <risers folder with index.json + packs> risers/slots.json

Per riser: the "(Insert address here)" line, each line that says "non-service-rated"
(Riser library decision 1: write "ASE switch installed as non-service-entrance (bond
removed)" instead), and the G1 generator-run callout (decision: the sheet's wire and
conduit sizes win over the printed ones). Walkthrough AI covers each with the colour of the
drawing behind it and prints the job's text there in the riser's own format: same font and size,
the "G1 -" label in its own colour, the body in the drawing's text colour, widened up to the
callout box's border before it ever shrinks. Re-run when Eric sends a new riser set.
Needs: pip install pdfplumber (it renders with pypdfium2)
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

def rgb(c):
    c = c if isinstance(c, (list, tuple)) else (c,)
    if len(c) == 1: return [round(float(c[0]), 3)] * 3
    if len(c) == 4:   # CMYK
        k = float(c[3]); return [round((1 - float(c[i])) * (1 - k), 3) for i in range(3)]
    return [round(float(x), 3) for x in c[:3]]

def look(img, x0, top, x1, bot, W):
    """Background colour behind a text block, and how far right the line can run before the box border."""
    px = img.load(); w, h = img.size
    from collections import Counter
    cnt = Counter(); sums = {}
    for y in range(max(0, int(top) - 2), min(h, int(bot) + 2)):
        for x in range(max(0, int(x0) - 2), min(w, int(x1) + 2)):
            r, g, b = px[x, y][:3]
            if r + g + b > 450:                                           # light pixels only (not the letters)
                k = (r // 4, g // 4, b // 4); cnt[k] += 1; t = sums.setdefault(k, [0, 0, 0]); t[0] += r; t[1] += g; t[2] += b
    if cnt:
        k, n = cnt.most_common(1)[0]; bg = [round(v / n / 255, 3) for v in sums[k]]   # the real colour, not the bucket's corner
    else: bg = [1, 1, 1]
    # run right from the end of the text along the middle of the line until a dark border
    right = w - 18
    ys = [int(top + (bot - top) * f) for f in (0.3, 0.5, 0.7)]
    for x in range(int(x1) + 2, w - 1):
        if all(0 <= y < h and sum(px[x, y][:3]) < 330 for y in ys): right = x; break
    return bg, round(right - 4, 1)

def runs(row):
    """A text row as same-colour runs: [{t, x, c, b}] (text, left x, colour, bold)."""
    out = []
    for i, c in enumerate(row['chars']):
        col = rgb(c['non_stroking_color'] or 0); gap = i and c['x0'] - row['chars'][i - 1]['x1'] > c['size'] * 0.22
        if out and out[-1]['c'] == col:
            out[-1]['t'] += (' ' if gap else '') + c['text']
        else:
            if out and gap: out[-1]['t'] += ' '
            out.append({'t': c['text'], 'x': round(c['x0'], 2), 'c': col, 'b': 'Bold' in c['fontname']})
    return out

def callout_box(img, S, H, grp, rows, bg):
    """The bordered callout box around a G1 line (drawn as part of the artwork): its edges, border, every
    text row inside it, and how much free room there is under it. None when there's no box."""
    px = img.load(); w, h = img.size
    dark = lambda x, y: 0 <= x < w and 0 <= y < h and sum(px[x, y][:3]) < 400
    r0 = grp[0]; ym = int((r0['top'] + r0['bottom']) / 2 * S)
    L = next((x for x in range(int(r0['x0'] * S) - 1, int((r0['x0'] - 30) * S), -1) if dark(x, ym)), None)
    x1 = max(r['x1'] for r in grp)
    R = next((x for x in range(int(x1 * S) + 1, int((x1 + 60) * S)) if dark(x, ym)), None)
    if L is None or R is None: return None
    lw = 0
    while dark(L - lw, ym) and lw < 8: lw += 1                     # border thickness (px), measured outward
    cx = L + 2
    T = next((y for y in range(int(r0['top'] * S), int((r0['top'] - 90) * S), -1) if dark(cx, y) and dark(cx + 6, y)), None)
    B = next((y for y in range(int(grp[-1]['bottom'] * S), int((grp[-1]['bottom'] + 120) * S)) if dark(cx, y) and dark(cx + 6, y)), None)
    if T is None or B is None: return None
    stroke = [round(sum(px[L - i, ym][k] for i in range(lw)) / lw / 255, 3) for k in range(3)] if lw else [0.2, 0.2, 0.2]
    Lp, Rp, Tp, Bp, lwp = (L - lw + 1) / S, R / S, T / S, B / S, max(0.5, lw / S)
    inside = [r for r in rows if r['x0'] > Lp and r['x1'] < Rp + 2 and r['top'] > Tp and r['bottom'] < Bp + 1]
    inside.sort(key=lambda r: r['top'])
    g1 = [i for i, r in enumerate(inside) if any(r is q for q in grp)]
    if not g1: return None
    # free room under the box: rows of pixels that are still the background colour
    # (row by row across the box's width; the dirt/stucco textures have specks, so 92% plain counts as free)
    bgp = [int(v * 255) for v in bg]; y = B + lw + 2; n = 0
    while y < h and n < 200 * S:
        xs = range(L, R + 1, 2)
        plain = sum(1 for xx in xs if sum(abs(px[xx, y][k] - bgp[k]) for k in range(3)) < 120)
        if plain < 0.92 * len(xs): break
        y += 1; n += 1
    room = n / S
    y = T - lw - 2; n = 0                                           # and over it
    while y > 0 and n < 200 * S:
        xs = range(L, R + 1, 2)
        plain = sum(1 for xx in xs if sum(abs(px[xx, y][k] - bgp[k]) for k in range(3)) < 120)
        if plain < 0.92 * len(xs): break
        y -= 1; n += 1
    above = n / S
    return {'above': round(max(0, above - 3), 1),'x': round(Lp, 2), 'top': round(Tp, 2), 'right': round(Rp + lwp, 2), 'bottom': round(Bp + lwp, 2), 'lw': round(lwp, 2), 'stroke': stroke,
            'y': round(H - Bp - lwp, 2), 'w': round(Rp + lwp - Lp, 2), 'h': round(Bp + lwp - Tp, 2), 'room': round(max(0, room - 3), 1),
            'g1': g1, 'rows': [{'base': round(H - r['chars'][0]['matrix'][5] if False else r['chars'][0]['matrix'][5], 2), 'size': round(r['size'], 2), 'runs': runs(r)} for r in inside]}

def box(rows, H, kind, extra=None, img=None):
    x0 = min(r['x0'] for r in rows); x1 = max(r['x1'] for r in rows)
    top = min(r['top'] for r in rows); bot = max(r['bottom'] for r in rows)
    d = {'kind': kind, 'text': ' '.join(r['text'] for r in rows), 'x': round(x0, 2), 'y': round(H - bot, 2), 'w': round(x1 - x0, 2), 'h': round(bot - top, 2),
         'size': round(rows[0]['size'], 2), 'lines': len(rows), 'lead': round((rows[1]['top'] - rows[0]['top']) if len(rows) > 1 else rows[0]['size'] * 1.2, 2),
         'bold': 'Bold' in rows[0]['font'], 'serif': bool(re.search(r'Caladea|Cambria|Times|Serif', rows[0]['font']))}
    body = [c for r in rows for c in r['chars'] if c['text'].strip()]
    m = re.match(r'^(G\d\s*[-–]\s*)', d['text'])
    if m:
        d['label'] = m.group(1); n = len(m.group(1).replace(' ', ''))
        d['labelColor'] = rgb(body[0]['non_stroking_color'] or 0); body = body[n:]
    if body:
        from collections import Counter
        d['color'] = list(Counter(tuple(rgb(c['non_stroking_color'] or 0)) for c in body).most_common(1)[0][0])
    if img is not None:
        d['bg'], right = look(img, x0, top, x1, bot, W=None)
        d['maxW'] = round(max(x1 - x0, right - x0), 1)
        d['base'] = round(rows[0]['chars'][0]['matrix'][5], 2)      # baseline of the first line (PDF units)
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
            img = pg.to_image(resolution=72).original.convert('RGB')     # 1 px = 1 pt
            img2 = None
            for r in rows:
                if '(Insert address here)' in r['text']: slots.append(box([r], H, 'address', img=img))
                if re.search(r'non-service-rated', r['text'], re.I):
                    sl = box([r], H, 'nsr', img=img)
                    # The sentence often runs onto the next line(s). Keep those with it so the longer ASE wording
                    # is re-flowed through the same lines at the same size instead of squeezed onto one.
                    col = [q for q in rows if abs(q['x0'] - r['x0']) < 2 and abs(q['size'] - r['size']) < 0.6]
                    col.sort(key=lambda q: q['top']); i = next(k for k, q in enumerate(col) if q is r); grp = [r]
                    while not grp[-1]['text'].rstrip().endswith('.') and i + 1 < len(col) and col[i + 1]['top'] - grp[-1]['top'] < r['size'] * 1.7:
                        i += 1; grp.append(col[i])
                    colR = max(q['x1'] for q in col)
                    sl['para'] = {'rest': ' '.join(q['text'] for q in grp[1:]), 'bases': [round(q['chars'][0]['matrix'][5], 2) for q in grp],
                                  'x': round(r['x0'], 2), 'y': round(H - max(q['bottom'] for q in grp), 2), 'h': round(max(q['bottom'] for q in grp) - r['top'], 2),
                                  'w': round(colR - r['x0'], 2)}
                    slots.append(sl)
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
                sl = box(grp, H, 'g1', img=img)
                if img2 is None: img2 = pg.to_image(resolution=144).original.convert('RGB')
                bx = callout_box(img2, 2, H, grp, rows, sl['bg'])
                if bx: sl['box'] = bx
                slots.append(sl)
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
