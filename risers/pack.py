import re, hashlib, glob, gzip, os, json, base64, collections, sys
src, out = sys.argv[1], sys.argv[2]
files = sorted(glob.glob(os.path.join(src, '*', '*.pdf')))
pat = re.compile(rb'stream\r?\n')
groups = collections.defaultdict(list)
for f in files:
    n = os.path.basename(f)[:-4]
    lay = re.sub(r' - (Ufer|Rods)$', '', re.sub(r'^\d+ ?[kK][wW] ?- ', '', n))
    groups[lay].append(f)
index = []
b64 = lambda d: base64.b64encode(d).decode()
for lay, fs in sorted(groups.items()):
    streams = {}; entries = {}
    for f in fs:
        b = open(f, 'rb').read(); pos = 0; parts = []
        for m in pat.finditer(b):
            s = m.end(); e = b.find(b'endstream', s)
            if e < 0 or m.start() < pos: continue
            parts.append(b64(b[pos:s])); d = b[s:e]; h = hashlib.sha1(d).hexdigest()[:16]
            streams.setdefault(h, b64(d)); parts.append([h]); pos = e
        parts.append(b64(b[pos:]))
        name = os.path.basename(f)[:-4]
        entries[name] = {'sha1': hashlib.sha1(b).hexdigest(), 'bytes': len(b), 'parts': parts}
    fn = re.sub(r'[^A-Za-z0-9]+', '_', lay).strip('_') + '.json.gz'
    payload = {'format': 'aog-riser-pack-1', 'layout': lay, 'streams': streams, 'files': entries}
    with gzip.open(os.path.join(out, fn), 'wt', compresslevel=9) as g: json.dump(payload, g, separators=(',', ':'))
    # v = fingerprint of this pack's contents. The hub fetches <pack>?v=<v>, so a re-packed
    # drawing replaces the copy phones already keep offline (added for the hub, v3.1.7).
    v = hashlib.sha1(json.dumps(payload, separators=(',', ':'), sort_keys=True).encode()).hexdigest()[:12]
    index.append({'layout': lay, 'pack': fn, 'v': v, 'files': sorted(entries)})
json.dump({'format': 'aog-riser-index-1', 'count': sum(len(i['files']) for i in index), 'layouts': index}, open(os.path.join(out, 'index.json'), 'w'), separators=(',', ':'))
print(len(index), 'packs')
