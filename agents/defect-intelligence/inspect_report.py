import base64, zipfile, io, json, re

with open('/Users/AG125765/Downloads/index.html', 'rb') as f:
    html = f.read()

# Find the ZIP base64 (UEsDB = PK zip header)
import re as _re
for m in _re.finditer(b'base64,', html):
    chunk = html[m.end():m.end()+6]
    if chunk.startswith(b'UEsDB'):
        start = m.end()
        break
end = html.find(b'<', start)
b64_clean = html[start:end].strip()
data = base64.b64decode(b64_clean)
zf = zipfile.ZipFile(io.BytesIO(data))
report = json.loads(zf.read('report.json'))
files = report.get('files', [])
print(f'Total files (suites): {len(files)}')
total = passed = failed = skipped = 0
for f in files:
    for t in f.get('tests', []):
        total += 1
        outcome = t.get('outcome', '')
        if outcome == 'expected': passed += 1
        elif outcome == 'unexpected': failed += 1
        elif outcome == 'skipped': skipped += 1
print(f'Total={total}, Passed={passed}, Failed={failed}, Skipped={skipped}')

# Show a sample failed test
for f in files:
    for t in f.get('tests', []):
        if t.get('outcome') == 'unexpected':
            print(json.dumps(t, indent=2)[:500])
            break
    else:
        continue
    break
