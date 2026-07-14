import json
import urllib.request

base = 'http://localhost:3001/api/projects/policysample2/knowledge-graph'

for i in range(1, 4):
    with urllib.request.urlopen(base, timeout=120) as response:
        payload = json.loads(response.read().decode('utf-8'))
        data = payload.get('data', {})
        graph = data.get('graph') or {}
        print(f"GET#{i} status={response.status} found={data.get('found')} nodes={len(graph.get('nodes') or [])} edges={len(graph.get('edges') or [])} updatedAt={data.get('updatedAt')}")

with urllib.request.urlopen(base, timeout=120) as response:
    payload = json.loads(response.read().decode('utf-8'))

data = payload.get('data', {})
graph = data.get('graph') or {'nodes': [], 'edges': []}
request_payload = {
    'fingerprint': (data.get('fingerprint') or 'manual-fp') + '|stability-check',
    'source': 'stability-check',
    'schemaVersion': 'manual-stability-vimport json
import urllib.request

base = 'http://localhost:3001/api/projects/policysample2/knowledge-graph'

for i liimport urlRe
base =ase, data=raw, m
for i in range(1, 4):
    with urllib.request.urlopen(base, timeout=120ib.    with urllib.reques        payload = json.loads(response.read().decode('utf-8'))
on        data = payload.get('data', {})
        graph = data.,         graph = data.get('graph') or  o        print(f"GET#{i} status={respones
with urllib.request.urlopen(base, timeout=120) as response:
    payload = json.loads(response.read().decode('utf-8'))

data = payload.get('data', {})
graph = data.get('graph') or {'nod, t    payload = json.loads(response.read().decode('utf-8'))
.r
data = payload.get('data', {})
graph = data.get('graph')
 graph = data.get('graph') or orrequest_payload = {
    'fingerprint': (data.get('fingdata.get('found')} nod    'source': 'stability-check',
    'schemaVersion': 'manual-stability-vimport At={data.get('updatedAt')}")
