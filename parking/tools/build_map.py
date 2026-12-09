"""Build assets/map.json from OpenStreetMap extracts (c) OpenStreetMap contributors, ODbL.
Usage: python3 build_map.py map2.osm map3.osm > ../assets/map.json
Coordinates: metres, x = east, y = north, origin at LAT0/LON0.

Gameplay data (roads, road graph, road/pavement polygons) comes first and is unchanged by the town
pass. The 'town' key is render-only: procedurally laid-out Victorian terraces (houses with setback,
eaves height, material, layout, door colour, bay, outrigger, chimney flags), back-garden plots,
fences, frontage walls, sheds, bollards, telegraph poles and wires, decorative side streets and car
parks. 'buildings' then holds only the OSM buildings the terraces did not replace."""
import sys, json, math, xml.etree.ElementTree as ET
from shapely.geometry import LineString, Polygon, box, Point
from shapely.ops import unary_union

LAT0, LON0 = 51.7570, -0.3375
def xy(lat, lon):
    return ((lon - LON0) * 111320 * math.cos(math.radians(LAT0)), (lat - LAT0) * 110574)

nodes, ways = {}, {}
for f in sys.argv[1:]:
    r = ET.parse(f).getroot()
    for n in r.iter('node'):
        nodes[n.get('id')] = xy(float(n.get('lat')), float(n.get('lon')))
    for w in r.iter('way'):
        ways[w.get('id')] = ({t.get('k'): t.get('v') for t in w.iter('tag')}, [x.get('ref') for x in w.iter('nd')])

AREA = box(-215, -175, 215, 235)          # world extent we render
PLAY = {  # street -> (carriageway width incl. parked cars, clip region)
    'Catherine Street': 10.0, 'Dalton Street': 8.6, 'Bernard Street': 8.6,
    'Church Street': 8.6, 'Grange Street': 8.6,
}
CLIP = box(-188, -142, 184, 212)

def round_pts(pts):
    return [[round(x, 2), round(y, 2)] for x, y in pts]

# ---- roads: merge ways of each street into polylines and keep shared node ids for junctions
segs = []
for wid, (tg, refs) in ways.items():
    if tg.get('name') in PLAY and tg.get('highway') in ('primary', 'residential', 'secondary'):
        pts = [nodes[r] for r in refs if r in nodes]
        ls = LineString(pts).intersection(CLIP)
        parts = [ls] if ls.geom_type == 'LineString' else list(getattr(ls, 'geoms', []))
        for p in parts:
            if p.length > 3:
                segs.append({'name': tg['name'], 'w': PLAY[tg['name']], 'pts': list(p.coords)})

# merge contiguous pieces with same name
def merge(segs):
    changed = True
    while changed:
        changed = False
        for i in range(len(segs)):
            for j in range(len(segs)):
                if i == j or segs[i]['name'] != segs[j]['name']:
                    continue
                a, b = segs[i]['pts'], segs[j]['pts']
                if Point(a[-1]).distance(Point(b[0])) < 0.5:
                    segs[i]['pts'] = a + b[1:]
                elif Point(a[-1]).distance(Point(b[-1])) < 0.5:
                    segs[i]['pts'] = a + b[::-1][1:]
                else:
                    continue
                segs.pop(j); changed = True; break
            if changed: break
    return segs
segs = merge(segs)
roads = [{'name': s['name'], 'w': s['w'], 'pts': round_pts(LineString(s['pts']).simplify(0.4).coords)} for s in segs]

# drivable union (for clipping buildings away from road)
road_poly = unary_union([LineString(r['pts']).buffer(r['w'] / 2 + 2.2, cap_style=2) for r in roads])

# ---- buildings / green
buildings, greens, churches = [], [], []
for wid, (tg, refs) in ways.items():
    if len(refs) < 4 or refs[0] != refs[-1]:
        continue
    pts = [nodes[r] for r in refs if r in nodes]
    if len(pts) < 4: continue
    try:
        poly = Polygon(pts)
    except Exception:
        continue
    if not poly.is_valid or not poly.intersects(AREA):
        continue
    if 'building' in tg:
        poly = poly.difference(road_poly)
        if poly.is_empty: continue
        geoms = [poly] if poly.geom_type == 'Polygon' else list(poly.geoms)
        for g in geoms:
            if g.area < 6: continue
            lv = tg.get('building:levels')
            kind = tg.get('building')
            h = float(lv) * 3.0 + 1 if lv and lv.replace('.', '').isdigit() else (3.2 if kind in ('garage', 'shed', 'garages') else (8.5 if g.area > 25 else 4.5))
            g = g.simplify(0.15)
            if not g.is_valid or g.area < 6: continue
            b = {'p': round_pts(g.exterior.coords[:-1]), 'h': round(h, 1), 'k': kind if kind != 'yes' else ''}
            if wid == '34683179': b['k'] = 'church'; b['h'] = 13
            if kind in ('school', 'retail', 'commercial', 'office', 'apartments', 'hospital', 'warehouse'): b['h'] = max(b['h'], 9.5)
            obb = g.minimum_rotated_rectangle
            if b['k'] not in ('church',) and g.area / max(obb.area, 1e-6) > 0.78 and g.area < 420:
                b['r'] = round_pts(obb.exterior.coords[:-1])
            buildings.append(b)
    elif tg.get('leisure') in ('park', 'garden', 'playground', 'pitch') or tg.get('landuse') in ('grass', 'recreation_ground', 'cemetery') or tg.get('amenity') in ('place_of_worship', 'grave_yard'):
        greens.append({'p': round_pts(poly.simplify(0.5).exterior.coords[:-1]), 't': tg.get('leisure') or tg.get('landuse') or tg.get('amenity')})

trees = []
import random
random.seed(7)
blds = unary_union([Polygon(b['p']).buffer(2.5) for b in buildings])
pav_all = unary_union([LineString(r['pts']).buffer(r['w'] / 2 + 3.5, cap_style=2) for r in roads])
tries = 0
while len(trees) < 260 and tries < 20000:
    tries += 1
    p = Point(random.uniform(-205, 205), random.uniform(-165, 225))
    if blds.contains(p) or pav_all.contains(p): continue
    if any(math.dist(t, (p.x, p.y)) < 6 for t in trees): continue
    trees.append([round(p.x, 1), round(p.y, 1)])
for f in sys.argv[1:]:
    for n in ET.parse(f).getroot().iter('node'):
        tg = {t.get('k'): t.get('v') for t in n.iter('tag')}
        if tg.get('natural') == 'tree':
            x, y = nodes[n.get('id')]
            if AREA.contains(Point(x, y)) and road_poly.distance(Point(x, y)) > 1:
                trees.append([round(x, 1), round(y, 1)])

# ---- road graph: snap street ends onto the street they join, split into edges between junctions
lines = [LineString(r['pts']) for r in roads]
cuts = [set([0.0, l.length]) for l in lines]
for i, r in enumerate(roads):
    for end in (0, -1):
        p = Point(r['pts'][end])
        best = None
        for j, l in enumerate(lines):
            if j == i: continue
            d = l.distance(p)
            if d < 4 and (best is None or d < best[0]): best = (d, j)
        if best:
            j = best[1]; s_ = lines[j].project(p); q = lines[j].interpolate(s_)
            r['pts'][end] = [round(q.x, 2), round(q.y, 2)]
            cuts[j].add(s_)
lines = [LineString(r['pts']) for r in roads]
gnodes, edges = [], []
def node_id(pt):
    for k, q in enumerate(gnodes):
        if math.dist(q, pt) < 1.0: return k
    gnodes.append([round(pt[0], 2), round(pt[1], 2)]); return len(gnodes) - 1
from shapely.ops import substring
for i, l in enumerate(lines):
    cs = sorted(cuts[i])
    for a, b in zip(cs, cs[1:]):
        if b - a < 0.5: continue
        sub = substring(l, a, b)
        pts = list(sub.coords)
        edges.append({'a': node_id(pts[0]), 'b': node_id(pts[-1]), 'road': i, 'pts': round_pts(pts), 'len': round(sub.length, 2)})

def poly_out(g):
    gs = [g] if g.geom_type == 'Polygon' else list(g.geoms)
    return [{'o': round_pts(x.exterior.coords[:-1]), 'h': [round_pts(i.coords[:-1]) for i in x.interiors]} for x in gs if x.area > 1]
deg = {}
for e in edges:
    deg[e['a']] = deg.get(e['a'], 0) + 1; deg[e['b']] = deg.get(e['b'], 0) + 1
road_surf = unary_union([LineString(r['pts']).buffer(r['w'] / 2, cap_style=2, join_style=1) for r in roads]).simplify(0.05)
pave = unary_union([LineString(r['pts']).buffer(r['w'] / 2 + 2.2, cap_style=2, join_style=1) for r in roads]).simplify(0.05)

# =====================================================================================================
# Town: procedural Victorian terraces along every street (render only, no effect on gameplay).
# OSM footprints only decide where a frontage is built up and how far the houses sit back from the
# pavement. Every house gets a back garden; leftover frontage gets a garden wall, fence or hedge.
# =====================================================================================================
TOWN = box(-250, -215, 250, 275)
DECO = {'residential': (6.4, 1.8), 'tertiary': (7.0, 2.0), 'unclassified': (6.0, 1.6), 'living_street': (5.2, 1.5),
        'secondary': (8.0, 2.4), 'primary': (8.0, 2.4)}
SPECIAL = ('church', 'school', 'retail', 'commercial', 'office', 'apartments', 'hospital', 'warehouse', 'industrial', 'public', 'civic')
rng = random.Random(1887)
R2 = lambda v: round(v, 2)


def parts(g):
    if g is None or g.is_empty:
        return []
    if g.geom_type in ('LineString', 'Polygon'):
        return [g]
    out = []
    for x in getattr(g, 'geoms', []):
        out += parts(x) if x.geom_type.startswith(('Multi', 'Geometry')) else ([x] if x.geom_type in ('LineString', 'Polygon') else [])
    return out


class Grid:  # tiny spatial hash for collision tests
    def __init__(self, cell=20.0):
        self.c, self.d = cell, {}
    def keys(self, g):
        x0, y0, x1, y1 = g.bounds
        for i in range(int(math.floor(x0 / self.c)), int(math.floor(x1 / self.c)) + 1):
            for j in range(int(math.floor(y0 / self.c)), int(math.floor(y1 / self.c)) + 1):
                yield (i, j)
    def add(self, g):
        for k in self.keys(g):
            self.d.setdefault(k, []).append(g)
    def near(self, g):
        seen, out = set(), []
        for k in self.keys(g):
            for q in self.d.get(k, []):
                if id(q) not in seen:
                    seen.add(id(q)); out.append(q)
        return out


# ---- decorative streets around the play area (drawn, never driven)
dsegs = []
for wid, (tg, refs) in ways.items():
    hw = tg.get('highway')
    if hw not in DECO:
        continue
    pts = [nodes[r] for r in refs if r in nodes]
    if len(pts) < 2:
        continue
    ln = LineString(pts)
    if tg.get('name') in PLAY:
        ln = ln.difference(CLIP)
    for p in parts(ln.intersection(TOWN)):
        if p.length > 4:
            dsegs.append({'name': tg.get('name', 'w' + wid), 'w': DECO[hw][0], 'pw': DECO[hw][1], 'pts': list(p.coords)})
dsegs = merge(dsegs)

RD = [{'name': r['name'], 'line': LineString(r['pts']), 'w': r['w'], 'pw': 2.2, 'play': True} for r in roads]
RD += [{'name': s['name'], 'line': LineString(s['pts']), 'w': s['w'], 'pw': s['pw'], 'play': False} for s in dsegs]
for r in RD:
    r['surf'] = r['line'].buffer(r['w'] / 2, cap_style=2, join_style=1)
    r['pave'] = r['line'].buffer(r['w'] / 2 + r['pw'], cap_style=2, join_style=1)
pave_all = unary_union([r['pave'] for r in RD])
surf_all = unary_union([r['surf'] for r in RD])
deco_surf = unary_union([r['surf'] for r in RD if not r['play']]).difference(pave).simplify(0.05)
deco_pave = unary_union([r['pave'] for r in RD if not r['play']]).difference(pave).difference(deco_surf).simplify(0.05)
pave_prep = pave_all.buffer(-0.05)
from shapely import prepare
prepare(pave_prep)

# ---- OSM: built-up mask, special buildings (kept as they are), shops
osm_union = unary_union([Polygon(b['p']) for b in buildings if b['k'] not in ('garage', 'shed', 'garages')])
special = []
for b in buildings:
    P = Polygon(b['p'])
    obb = P.minimum_rotated_rectangle.exterior.coords
    short = min(math.dist(obb[0], obb[1]), math.dist(obb[1], obb[2]))
    solid = P.area / max(1e-6, P.minimum_rotated_rectangle.area)
    if b['k'] in SPECIAL or (P.area > 380 and short > 14 and solid > .72):  # deep solid blocks are flats/halls, not terraces
        special.append(b)
grid = Grid()
for b in special:
    grid.add(Polygon(b['p']).buffer(0.6))

shop_nodes = []
for f in sys.argv[1:]:
    for n in ET.parse(f).getroot().iter('node'):
        tg = {t.get('k'): t.get('v') for t in n.iter('tag')}
        if tg.get('name') and (tg.get('shop') or tg.get('office') or tg.get('amenity') in ('cafe', 'pub', 'restaurant', 'pharmacy')):
            x, y = nodes[n.get('id')]
            if pave.buffer(14).contains(Point(x, y)) and tg['name'] not in [s[0] for s in shop_nodes]:
                shop_nodes.append((tg['name'], x, y))
shop_nodes = shop_nodes[:8]


def unit(x, y):
    L = math.hypot(x, y) or 1
    return (x / L, y / L)


def tangent(line, s):
    L = line.length
    a, b = line.interpolate(max(0, s - 2.5)), line.interpolate(min(L, s + 2.5))
    return unit(b.x - a.x, b.y - a.y)


def nrm(line, s):  # left normal; pieces are oriented so that left = away from the road
    tx, ty = tangent(line, s)
    return (-ty, tx)


def collides(poly):
    if pave_prep.intersects(poly):
        return True
    for q in grid.near(poly):
        if q.intersects(poly) and q.intersection(poly).area > 0.05:
            return True
    return False


MATS = [0] * 38 + [1] * 13 + [2] * 16 + [3] * 10 + [4] * 15 + [5] * 4 + [6] * 5  # red, dark, buff stock, orange brick, render, pebbledash, painted brick
PAINT = [0] * 5 + [1] * 3 + [2, 3, 4, 5, 6]  # paint colour ids for render/painted houses (0 = white)
houses = []


def lay_piece(piece, r, ri):
    L = piece.length
    N = max(1, int(round(L / 5.0)))
    while N > 1 and L / N < 4.5:
        N -= 1
    if L / N < 4.1:
        return
    Wd = L / N
    slots = []
    for k in range(N):
        s0, s1, sm = k * Wd, (k + 1) * Wd, (k + .5) * Wd
        P0, P1, Pm = piece.interpolate(s0), piece.interpolate(s1), piece.interpolate(sm)
        nx, ny = nrm(piece, sm)
        tx, ty = ny, -nx
        hw = Wd * .35
        probe = Polygon([(Pm.x - tx * hw, Pm.y - ty * hw), (Pm.x + tx * hw, Pm.y + ty * hw),
                         (Pm.x + tx * hw + nx * 13, Pm.y + ty * hw + ny * 13), (Pm.x - tx * hw + nx * 13, Pm.y - ty * hw + ny * 13)])
        inter = probe.intersection(osm_union)
        built = inter.area > .15 * probe.area
        sbr = None
        if built:
            sbr = min((x - Pm.x) * nx + (y - Pm.y) * ny for g in parts(inter) for (x, y) in g.exterior.coords)
        slots.append({'P0': (P0.x, P0.y), 'P1': (P1.x, P1.y), 'n0': nrm(piece, s0), 'n1': nrm(piece, s1), 'built': built, 'sbr': sbr})
    if r['play']:  # the play streets are continuous terraces end to end (OSM gaps there are missing data)
        for sl in slots:
            sl['built'] = True
    for gap in (1, 2, 3):  # fill short gaps so terraces read as continuous rows
        for k in range(1, N - gap):
            if slots[k - 1]['built'] and slots[k + gap]['built'] and not any(slots[j]['built'] for j in range(k, k + gap)):
                for j in range(k, k + gap):
                    slots[j]['built'] = True
    k = 0
    while k < N:
        if not slots[k]['built']:
            k += 1; continue
        j = k
        while j < N and slots[j]['built']:
            j += 1
        group = slots[k:j]
        sbs = sorted(s['sbr'] for s in group if s['sbr'] is not None)
        med = sbs[len(sbs) // 2] if sbs else (0 if r['name'] == 'Catherine Street' else 1.6)
        sb = 0.0 if med < 0.9 else round(min(2.3, max(1.3, med)), 1)
        if r['name'] == 'Catherine Street':
            sb = 0.0 if med < 1.6 else sb
        depth = rng.uniform(7.4, 8.4)
        a = 0
        while a < len(group):
            b = min(len(group), a + rng.randint(3, 9))
            lay_run(group[a:b], r, sb, depth)
            a = b
        k = j


def lay_run(run, r, sb, depth):
    eave = round(rng.uniform(5.3, 6.0), 2)
    roof = 1 if rng.random() < .22 else 0
    otype = rng.choices([2, 1, 0], [45, 40, 15])[0]
    ow, od = rng.uniform(2.3, 2.9), rng.uniform(3.0, 5.5)
    mat = rng.choice(MATS)
    lay = rng.randint(0, 3)
    bay = sb >= 1.2 and rng.random() < .45
    paint = rng.choice(PAINT)
    prev = None
    for k, s in enumerate(run):
        (p0x, p0y), (p1x, p1y), (n0x, n0y), (n1x, n1y) = s['P0'], s['P1'], s['n0'], s['n1']
        h = None
        for D in (depth, 6.2):
            F0, F1 = (p0x + n0x * sb, p0y + n0y * sb), (p1x + n1x * sb, p1y + n1y * sb)
            B0, B1 = (p0x + n0x * (sb + D), p0y + n0y * (sb + D)), (p1x + n1x * (sb + D), p1y + n1y * (sb + D))
            body = Polygon([F0, F1, B1, B0])
            if body.is_valid and body.area > 12 and not collides(body):
                h = {'F0': F0, 'F1': F1, 'B0': B0, 'B1': B1, 'P0': s['P0'], 'P1': s['P1'], 'n0': s['n0'], 'n1': s['n1'], 'D': D, 'body': body}
                break
        if not h:
            prev = None; continue
        grid.add(body)
        m = mat if rng.random() < .8 else rng.choice(MATS)
        h.update({'road': r['name'], 'play': r['play'], 'sb': sb, 'eave': eave, 'roof': roof, 'm': m, 'lay': lay,
                  'paint': rng.choice(PAINT) if m >= 4 and rng.random() < .5 else paint,
                  'dr': (len(houses) + 1) % 2 if prev is None else 1 - prev['dr'], 'bay': 1 if bay and rng.random() < .9 else 0,
                  'door': rng.randint(0, 9), 'shop': -1, 'prev': prev, 'next': None, 'out': None})
        if prev:
            prev['next'] = h
        # rear outrigger on the door side, so that neighbours' outriggers pair up
        if otype:
            W = math.dist(h['B0'], h['B1'])
            f = min(.55, ow / W)
            if h['dr']:
                a0, a1, na, nb = 1 - f, 1.0, h['n0'], h['n1']
            else:
                a0, a1, na, nb = 0.0, f, h['n0'], h['n1']
            lerp = lambda A, B, t: (A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t)
            Ba, Bb = lerp(B0, B1, a0), lerp(B0, B1, a1)
            nA, nB = lerp(na, nb, a0), lerp(na, nb, a1)
            for d in (od, 2.6):
                Q = [Ba, Bb, (Bb[0] + nB[0] * d, Bb[1] + nB[1] * d), (Ba[0] + nA[0] * d, Ba[1] + nA[1] * d)]
                op = Polygon(Q)
                if op.is_valid and not collides(op):
                    grid.add(op)
                    h['out'] = {'q': Q, 't': otype, 'poly': op}
                    break
        houses.append(h)
        prev = h


order = sorted(range(len(RD)), key=lambda i: (not RD[i]['play'], -RD[i]['line'].length))
for ri in order:
    r = RD[ri]
    others = unary_union([q['pave'] for qi, q in enumerate(RD) if qi != ri])
    for side in (1, -1):
        fl = r['line'].offset_curve(side * (r['w'] / 2 + r['pw']), quad_segs=4, join_style='round')
        fl = fl.difference(others.buffer(0.7)).intersection(TOWN)
        for piece in parts(fl):
            if piece.length < 5.5:
                continue
            mid = piece.interpolate(.5, normalized=True)
            nx, ny = nrm(piece, piece.length / 2)
            if r['line'].distance(Point(mid.x + nx, mid.y + ny)) < r['line'].distance(mid):
                piece = LineString(list(piece.coords)[::-1])
            lay_piece(piece, r, ri)

# shops: the house whose front is nearest each named shop
shops = []
for name, x, y in shop_nodes:
    best = None
    for h in houses:
        cx, cy = (h['F0'][0] + h['F1'][0]) / 2, (h['F0'][1] + h['F1'][1]) / 2
        d = math.hypot(cx - x, cy - y)
        if h['shop'] < 0 and d < 12 and (best is None or d < best[0]):
            best = (d, h)
    if best:
        best[1]['shop'] = len(shops); shops.append(name)

# ---- back gardens: grown outward from every back wall in steps so that back-to-back plots meet halfway
claimed = Grid()
for h in houses:
    claimed.add(h['body'])
    if h['out']:
        claimed.add(h['out']['poly'])
for b in special:
    claimed.add(Polygon(b['p']))
# OSM car parks (Dalton Lodge, the one inside the triangle...) become tarmac, not lawn
parks = []
built = unary_union([h['body'] for h in houses] + [h['out']['poly'] for h in houses if h['out']])
for wid, (tg, refs) in ways.items():
    if tg.get('amenity') != 'parking' or len(refs) < 4 or refs[0] != refs[-1]:
        continue
    P = Polygon([nodes[r] for r in refs if r in nodes])
    if not P.is_valid or not P.intersects(TOWN):
        continue
    P = P.intersection(TOWN).difference(pave_all).difference(built.buffer(.5))
    for q in parts(P):
        if q.area > 30:
            parks.append(q); claimed.add(q)
parks_union = unary_union(parks) if parks else Polygon()
plots = [None] * len(houses)
alive = [True] * len(houses)
for g in range(3, 31, 3):
    for i, h in enumerate(houses):
        if not alive[i]:
            continue
        (b0x, b0y), (b1x, b1y), (n0x, n0y), (n1x, n1y) = h['B0'], h['B1'], h['n0'], h['n1']
        g0 = g - 3
        ext = Polygon([(b0x + n0x * g0, b0y + n0y * g0), (b1x + n1x * g0, b1y + n1y * g0), (b1x + n1x * g, b1y + n1y * g), (b0x + n0x * g, b0y + n0y * g)])
        if not ext.is_valid:
            alive[i] = False; continue
        near = claimed.near(ext)
        if near:
            ext = ext.difference(unary_union(near))
        ext = ext.difference(pave_all)
        anchor = plots[i] if plots[i] is not None else h['body']
        keep = [p for p in parts(ext) if p.area > .3 and p.distance(anchor) < .05]
        if not keep:
            alive[i] = False; continue
        add = unary_union(keep)
        plots[i] = add if plots[i] is None else unary_union([plots[i], add])
        claimed.add(add)

town_houses, town_plots, fences, sheds, gtrees = [], [], [], [], []
gen_union = []
for i, h in enumerate(houses):
    pr, nx_ = h['prev'], h['next']
    same = lambda o: o is not None and abs(o['eave'] - h['eave']) < .01 and abs(o['D'] - h['D']) < .01 and o['sb'] == h['sb']
    el, er = 0 if same(pr) else 1, 0 if same(nx_) else 1
    idx = 0
    p = h
    while p['prev'] is not None:
        idx += 1; p = p['prev']
    ch = 0
    if nx_ is not None and idx % 2 == 0:
        ch |= 2  # stack on the right party wall
    if er and nx_ is None and rng.random() < .7:
        ch |= 2
    if el and pr is None and rng.random() < .7:
        ch |= 1
    rec = {'f': [list(map(R2, h['F0'])), list(map(R2, h['F1']))], 'b': [list(map(R2, h['B0'])), list(map(R2, h['B1']))],
           'p': [list(map(R2, h['P0'])), list(map(R2, h['P1']))], 'e': h['eave'], 'm': h['m'], 'l': h['lay'], 'c': h['paint'],
           'dr': h['dr'], 'bay': h['bay'], 'dc': h['door'], 'x': el | (er << 1), 'ch': ch, 'rf': h['roof'], 'pl': 1 if h['play'] else 0}
    if h['shop'] >= 0:
        rec['shop'] = h['shop']
        rec['bay'] = 0
    if h['out']:
        rec['o'] = [[R2(x), R2(y)] for x, y in h['out']['q']] + [h['out']['t']]
    town_houses.append(rec)
    gen_union.append(h['body'])
    if h['out']:
        gen_union.append(h['out']['poly'])
    P = plots[i]
    if P is None:
        continue
    P = max(parts(P.simplify(.05)), key=lambda q: q.area)
    if P.area < 3:
        continue
    gen_union.append(P)
    kind = rng.choices([0, 1, 2, 3], [55, 15, 20, 10])[0]  # lawn, rough lawn, patio, gravel
    town_plots.append({'p': [[R2(x), R2(y)] for x, y in P.exterior.coords[:-1]], 'k': kind, 'h': i})
    # fences: plot boundary minus the house itself and anything along a pavement
    ring = P.buffer(-.06, join_style=2)
    if ring.is_empty:
        continue
    excl = h['body'].buffer(.2)
    if h['out']:
        excl = excl.union(h['out']['poly'].buffer(.2))
    excl = excl.union(pave_all.buffer(.35))
    for rp in parts(ring):
        ln = LineString(rp.exterior.coords).difference(excl)
        for seg in parts(ln):
            if seg.length > .6:
                fences.append({'p': [[R2(x), R2(y)] for x, y in seg.simplify(.05).coords], 't': 0 if rng.random() < .82 else 2})
    # shed and tree at the bottom of the garden
    bx, by = (h['B0'][0] + h['B1'][0]) / 2, (h['B0'][1] + h['B1'][1]) / 2
    nx, ny = unit(h['n0'][0] + h['n1'][0], h['n0'][1] + h['n1'][1])
    reach = max(((x - bx) * nx + (y - by) * ny) for x, y in P.exterior.coords)
    tx, ty = ny, -nx
    if reach > 8 and rng.random() < .4:
        side = rng.uniform(-1, 1)
        cx, cy = bx + nx * (reach - 1.6) + tx * side, by + ny * (reach - 1.6) + ty * side
        w, d = rng.uniform(1.8, 2.4), rng.uniform(1.6, 2.0)
        sh = Polygon([(cx + tx * w / 2 * a + nx * d / 2 * b, cy + ty * w / 2 * a + ny * d / 2 * b) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
        if P.buffer(-.1).contains(sh):
            sheds.append([R2(cx), R2(cy), round(math.atan2(ty, tx), 3), R2(w), R2(d)])
    if reach > 9 and rng.random() < .3:
        cx, cy = bx + nx * (reach - 2.5) + tx * rng.uniform(-1.5, 1.5), by + ny * (reach - 2.5) + ty * rng.uniform(-1.5, 1.5)
        if P.contains(Point(cx, cy)):
            gtrees.append([R2(cx), R2(cy)])
    if P.area > 110:  # big corner gardens get trees, not open lawn
        x0, y0, x1, y1 = P.bounds
        for _ in range(int(P.area / 70)):
            q = (rng.uniform(x0, x1), rng.uniform(y0, y1))
            if P.buffer(-1.5).contains(Point(q)) and all(math.dist(q, g) > 4.5 for g in gtrees[-12:]):
                gtrees.append([R2(q[0]), R2(q[1])])

# ---- frontage that isn't a house: garden walls, fences, hedges
front_zone = unary_union([Polygon([h['P0'], h['P1'], (h['F1'][0] + h['n1'][0] * .4, h['F1'][1] + h['n1'][1] * .4),
                                   (h['F0'][0] + h['n0'][0] * .4, h['F0'][1] + h['n0'][1] * .4)]).buffer(.25) for h in houses])
edge = unary_union([LineString(x.exterior.coords) for x in parts(pave_all)] + [LineString(i.coords) for x in parts(pave_all) for i in x.interiors])
edge = edge.difference(surf_all.buffer(1.0)).difference(front_zone).difference(parks_union.buffer(.6)).intersection(TOWN)
bwalls = []
for seg in parts(edge):
    if seg.length > .8:
        bwalls.append({'p': [[R2(x), R2(y)] for x, y in seg.simplify(.05).coords], 't': rng.choices([1, 0, 2], [55, 25, 20])[0]})

# ---- bollards where a decorative street meets the play streets (a modal filter: that's why you can't drive down it)
bollards = []
mouth = LineString()
play_edge = unary_union([LineString(x.exterior.coords) for x in parts(pave)])
for seg in parts(play_edge.intersection(deco_surf.buffer(.3))):
    n = max(2, int(seg.length / 1.5) + 1)
    for k in range(n):
        q = seg.interpolate(k / (n - 1), normalized=True)
        bollards.append([R2(q.x), R2(q.y)])

# ---- telegraph poles and overhead wires
poles, wires = [], []
pole_pts = []
for ri, r in enumerate(RD):
    line = r['line']
    others = unary_union([q['pave'] for qi, q in enumerate(RD) if qi != ri])
    side = 1 if ri % 2 else -1
    step = 32 if r['play'] else 40
    s, last = 6.0, None
    while s < line.length - 4:
        tx, ty = tangent(line, s)
        p = line.interpolate(s)
        off = side * (r['w'] / 2 + r['pw'] - .35)
        x, y = p.x - ty * off, p.y + tx * off
        if not others.buffer(2.5).contains(Point(x, y)) and TOWN.contains(Point(x, y)) and all(math.dist((x, y), q) > 8 for q in pole_pts):
            pole_pts.append((x, y))
            poles.append([R2(x), R2(y)])
            if last is not None and math.dist(last, (x, y)) < step * 1.6:
                wires.append([R2(last[0]), R2(last[1]), 7.6, R2(x), R2(y), 7.6])
            # drop wires to the nearest house fronts on both sides of the street
            near = []
            for h in houses:
                if h['road'] != r['name']:
                    continue
                cx, cy = (h['F0'][0] + h['F1'][0]) / 2, (h['F0'][1] + h['F1'][1]) / 2
                d = math.hypot(cx - x, cy - y)
                if 4 < d < 24:
                    near.append((d, cx, cy, h['eave']))
            near.sort()
            for d, cx, cy, e in near[:rng.randint(4, 7)]:
                wires.append([R2(x), R2(y), 7.9, R2(cx), R2(cy), R2(e - .5)])
            last = (x, y)
        s += step * rng.uniform(.85, 1.15)

# ---- OSM buildings that the terraces didn't replace (block interiors, flats, church...) and trees
gen = unary_union(gen_union)
prepare(gen)
kept = []
for b in buildings:
    P = Polygon(b['p'])
    if b in special or (P.intersection(gen).area < .12 * P.area and P.intersection(pave_all).area < .05 * P.area):
        kept.append(b)
trees2 = list(gtrees)
occupied = unary_union([gen, pave_all.buffer(1.5)] + [Polygon(b['p']).buffer(2) for b in kept])
prepare(occupied)
random.seed(11)
tries = 0
while len(trees2) < 240 and tries < 30000:
    tries += 1
    p = Point(random.uniform(-245, 245), random.uniform(-210, 270))
    if occupied.contains(p) or any(math.dist(t, (p.x, p.y)) < 6.5 for t in trees2):
        continue
    trees2.append([R2(p.x), R2(p.y)])
for t in trees:
    if not occupied.contains(Point(t)) and all(math.dist(t, q) > 3 for q in trees2):
        trees2.append(t)

town = {'houses': town_houses, 'plots': town_plots, 'fences': fences, 'walls': bwalls, 'sheds': sheds, 'bollards': bollards,
        'poles': poles, 'wires': wires, 'shops': shops, 'roadPoly': poly_out(deco_surf), 'pavePoly': poly_out(deco_pave), 'parking': poly_out(parks_union.simplify(.1))}
print('town: %d houses, %d plots, %d fences, %d walls, %d sheds, %d poles, %d wires, %d kept osm, %d trees, shops %s' % (
    len(town_houses), len(town_plots), len(fences), len(bwalls), len(sheds), len(poles), len(wires), len(kept), len(trees2), shops), file=sys.stderr)

json.dump({'roadPoly': poly_out(road_surf), 'pavePoly': poly_out(pave.difference(road_surf.buffer(0.01))), 'gardenEdge': poly_out(pave), 'deg': deg, 'nodes': gnodes, 'edges': edges, 'origin': [LAT0, LON0], 'area': [-215, -175, 215, 235], 'roads': roads, 'buildings': kept,
           'greens': greens, 'trees': trees2, 'town': town, 'attribution': '© OpenStreetMap contributors (ODbL)'}, sys.stdout, separators=(',', ':'))
