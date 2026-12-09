"""Build assets/map.json from OpenStreetMap extracts (c) OpenStreetMap contributors, ODbL.
Usage: python3 build_map.py map2.osm map3.osm > ../assets/map.json
Coordinates: metres, x = east, y = north, origin at LAT0/LON0."""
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
json.dump({'roadPoly': poly_out(road_surf), 'pavePoly': poly_out(pave.difference(road_surf.buffer(0.01))), 'gardenEdge': poly_out(pave), 'deg': deg, 'nodes': gnodes, 'edges': edges, 'origin': [LAT0, LON0], 'area': [-215, -175, 215, 235], 'roads': roads, 'buildings': buildings,
           'greens': greens, 'trees': trees, 'attribution': '© OpenStreetMap contributors (ODbL)'}, sys.stdout, separators=(',', ':'))
