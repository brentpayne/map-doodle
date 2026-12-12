"""Convert Eurostat searoute's marnet GeoPackage (EUPL-1.2) into a compact routing graph for the app.

Usage: python3 -I tools/build_marnet.py <marnet.gpkg> <out.json>
Output: {"n": [lon,lat,...], "e": [[a, b, km_x10, pass_index, [lon,lat,...interior]], ...], "passes": [...]}
"""
import json, math, sqlite3, struct, sys
from collections import defaultdict

ENV = {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}
SKIP_PASSES = {'northwest', 'northeast'}  # Arctic passages: not a sensible sailing route


def parse_line(blob):
    flags = blob[3]
    off = 8 + ENV[(flags >> 1) & 7]
    bo = '<' if blob[off] == 1 else '>'
    gtype = struct.unpack(bo + 'I', blob[off + 1:off + 5])[0] % 1000
    off += 5
    out = []
    def line(o):
        n = struct.unpack(bo + 'I', blob[o:o + 4])[0]; o += 4
        pts = [struct.unpack(bo + 'dd', blob[o + 16 * i:o + 16 * i + 16]) for i in range(n)]
        return pts, o + 16 * n
    if gtype == 2:
        pts, _ = line(off); out.append(pts)
    elif gtype == 5:
        k = struct.unpack(bo + 'I', blob[off:off + 4])[0]; o = off + 4
        for _ in range(k):
            o += 5
            pts, o = line(o); out.append(pts)
    return out


def hav(a, b):
    R = 6371.0
    la1, la2 = math.radians(a[1]), math.radians(b[1])
    dla, dlo = la2 - la1, math.radians(b[0] - a[0])
    h = math.sin(dla / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin(dlo / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))


def key(p):
    lon = round(p[0], 4)
    if lon >= 180: lon = -180.0  # same meridian
    return (lon, round(p[1], 4))


def main(src, dst):
    con = sqlite3.connect(f'file:{src}?mode=ro', uri=True)
    nodes, idx = [], {}
    def node(p):
        k = key(p)
        if k not in idx:
            idx[k] = len(nodes); nodes.append(k)
        return idx[k]
    passes = []
    edges, skipped = [], 0
    for geom, pas in con.execute('select geometry, pass from "type"'):
        pas = (pas or '').strip().lower()
        if pas in SKIP_PASSES:
            skipped += 1; continue
        pi = -1
        if pas:
            if pas not in passes: passes.append(pas)
            pi = passes.index(pas)
        for pts in parse_line(geom):
            if len(pts) < 2: continue
            a, b = node(pts[0]), node(pts[-1])
            if a == b: continue
            km = sum(hav(pts[i], pts[i + 1]) for i in range(len(pts) - 1))
            interior = [round(c, 3) for p in pts[1:-1] for c in p]
            edges.append([a, b, max(1, round(km * 10)), pi, interior])
    # connectivity report
    adj = defaultdict(list)
    for a, b, *_ in edges: adj[a].append(b); adj[b].append(a)
    seen, comps = set(), []
    for s in range(len(nodes)):
        if s in seen: continue
        stack, size = [s], 0; seen.add(s)
        while stack:
            u = stack.pop(); size += 1
            for v in adj[u]:
                if v not in seen: seen.add(v); stack.append(v)
        comps.append(size)
    comps.sort(reverse=True)
    out = {'n': [c for k in nodes for c in k], 'e': edges, 'passes': passes,
           'source': 'Eurostat searoute marnet_plus_50km (EUPL-1.2), Arctic passages removed'}
    with open(dst, 'w') as f:
        json.dump(out, f, separators=(',', ':'))
    print(f'nodes={len(nodes)} edges={len(edges)} skipped={skipped} passes={passes} components(top5)={comps[:5]} total={len(comps)}')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
