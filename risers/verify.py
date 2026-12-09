import gzip, json, base64, hashlib, glob, sys
ok = bad = 0
for p in glob.glob(sys.argv[1] + '/*.json.gz'):
    d = json.load(gzip.open(p, 'rt'))
    for name, e in d['files'].items():
        b = b''.join(base64.b64decode(d['streams'][x[0]]) if isinstance(x, list) else base64.b64decode(x) for x in e['parts'])
        if hashlib.sha1(b).hexdigest() == e['sha1'] and len(b) == e['bytes']: ok += 1
        else: bad += 1
print('identical', ok, 'mismatch', bad)
