#!/usr/bin/env python3
"""
Bake OpenStreetMap + terrain elevation for St Albans into a compact JS data file.

Inputs  (default: ../raw/):  tile_*.osm  (OSM API 0.6 /map extracts)
                             elev_<x>_<y>.png (AWS terrarium tiles, z14)
Output: ../data/stalbans-data.js   ->  window.SA_DATA = {...}

Map data (c) OpenStreetMap contributors, ODbL.
"""
import sys, os, glob, math, json, collections, base64
import xml.etree.ElementTree as ET
import numpy as np
from PIL import Image, ImageDraw

RAW = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..', 'raw')
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), '..', 'data', 'stalbans-data.js')

LAT0, LON0 = 51.75262, -0.34063          # The Clock Tower, High Street
BOUNDS = (-0.370, 51.735, -0.300, 51.770)  # lon0, lat0, lon1, lat1
phi = math.radians(LAT0)
M_LAT = 111132.92 - 559.82 * math.cos(2 * phi) + 1.175 * math.cos(4 * phi)
M_LON = 111412.84 * math.cos(phi) - 93.5 * math.cos(3 * phi)


def proj(lat, lon):
    return ((lon - LON0) * M_LON, -(lat - LAT0) * M_LAT)


MINX, MINZ = proj(BOUNDS[3], BOUNDS[0])
MAXX, MAXZ = proj(BOUNDS[1], BOUNDS[2])
print('extent x', MINX, MAXX, 'z', MINZ, MAXZ)

# ------------------------------------------------------------------ parse OSM
nodes, ways, rels = {}, {}, {}
for f in sorted(glob.glob(os.path.join(RAW, 'tile_*.osm'))):
    root = ET.parse(f).getroot()
    for e in root:
        if e.tag == 'node':
            nid = int(e.get('id'))
            if nid not in nodes:
                t = {x.get('k'): x.get('v') for x in e.findall('tag')}
                nodes[nid] = (float(e.get('lat')), float(e.get('lon')), t)
        elif e.tag == 'way':
            wid = int(e.get('id'))
            if wid not in ways:
                ways[wid] = ([int(n.get('ref')) for n in e.findall('nd')],
                             {x.get('k'): x.get('v') for x in e.findall('tag')})
        elif e.tag == 'relation':
            rid = int(e.get('id'))
            if rid not in rels:
                rels[rid] = ([(m.get('type'), int(m.get('ref')), m.get('role')) for m in e.findall('member')],
                             {x.get('k'): x.get('v') for x in e.findall('tag')})
print('nodes', len(nodes), 'ways', len(ways), 'rels', len(rels))

NP = {}
for nid, (la, lo, t) in nodes.items():
    NP[nid] = proj(la, lo)


def way_pts(wid):
    nds, _ = ways[wid]
    return [NP[n] for n in nds if n in NP]


def inside(p, m=0):
    return MINX - m <= p[0] <= MAXX + m and MINZ - m <= p[1] <= MAXZ + m


strings = []
str_idx = {}


def S(s):
    if s is None:
        return -1
    if s not in str_idx:
        str_idx[s] = len(strings)
        strings.append(s)
    return str_idx[s]


def q(v):  # decimetres
    return int(round(v * 10))


def flat(pts):
    out = []
    for x, z in pts:
        out += [q(x), q(z)]
    return out


def dp(pts, tol):
    if len(pts) < 3:
        return pts
    a, b = np.array(pts[0]), np.array(pts[-1])
    ab = b - a
    L = np.hypot(*ab)
    best, bi = -1, -1
    for i in range(1, len(pts) - 1):
        p = np.array(pts[i])
        if L < 1e-9:
            d = np.hypot(*(p - a))
        else:
            d = abs(ab[0] * (p - a)[1] - ab[1] * (p - a)[0]) / L
        if d > best:
            best, bi = d, i
    if best > tol:
        return dp(pts[:bi + 1], tol)[:-1] + dp(pts[bi:], tol)
    return [pts[0], pts[-1]]


def area(pts):
    s = 0
    for i in range(len(pts)):
        x1, z1 = pts[i]
        x2, z2 = pts[(i + 1) % len(pts)]
        s += x1 * z2 - x2 * z1
    return s / 2


def centroid(pts):
    A = area(pts)
    if abs(A) < 1e-6:
        return (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
    cx = cz = 0
    for i in range(len(pts)):
        x1, z1 = pts[i]
        x2, z2 = pts[(i + 1) % len(pts)]
        c = x1 * z2 - x2 * z1
        cx += (x1 + x2) * c
        cz += (z1 + z2) * c
    return (cx / (6 * A), cz / (6 * A))


def pip(pt, poly):
    x, z = pt
    c = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, zi = poly[i]
        xj, zj = poly[j]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi + 1e-12) + xi:
            c = not c
        j = i
    return c


def join_rings(wids):
    """join member ways into closed rings (list of node-id lists)."""
    segs = [list(ways[w][0]) for w in wids if w in ways]
    rings = []
    while segs:
        cur = segs.pop(0)
        changed = True
        while cur[0] != cur[-1] and changed:
            changed = False
            for i, s in enumerate(segs):
                if s[0] == cur[-1]:
                    cur += s[1:]
                elif s[-1] == cur[-1]:
                    cur += s[::-1][1:]
                elif s[-1] == cur[0]:
                    cur = s[:-1] + cur
                elif s[0] == cur[0]:
                    cur = s[::-1][:-1] + cur
                else:
                    continue
                segs.pop(i)
                changed = True
                break
        if len(cur) >= 4 and cur[0] == cur[-1]:
            rings.append(cur)
    return rings


def ring_pts(nids):
    pts = [NP[n] for n in nids if n in NP]
    if len(pts) > 1 and pts[0] == pts[-1]:
        pts = pts[:-1]
    return pts


# collect areas: (tags, outer_pts, [holes])
areas = []
for wid, (nds, t) in ways.items():
    if len(nds) >= 4 and nds[0] == nds[-1] and t:
        areas.append((t, ring_pts(nds), [], wid))
for rid, (mem, t) in rels.items():
    if t.get('type') != 'multipolygon':
        continue
    outer = [m[1] for m in mem if m[0] == 'way' and m[2] in ('outer', '')]
    inner = [m[1] for m in mem if m[0] == 'way' and m[2] == 'inner']
    tt = dict(t)
    if len(tt) <= 1:  # tags on outer way (old style)
        continue
    holes = [ring_pts(r) for r in join_rings(inner)]
    for r in join_rings(outer):
        areas.append((tt, ring_pts(r), holes, -rid))

# ------------------------------------------------------------------ POIs
POI_KEYS = ('amenity', 'shop', 'tourism', 'leisure', 'historic', 'office', 'craft')
pois = []
for nid, (la, lo, t) in nodes.items():
    if not t:
        continue
    p = NP[nid]
    if not inside(p):
        continue
    kind = None
    for k in POI_KEYS:
        if k in t:
            kind = k + ':' + t[k]
            break
    if kind:
        pois.append({'p': p, 'kind': kind, 'name': t.get('name'), 'tags': t})

# ------------------------------------------------------------------ buildings
B_TYPES = ['yes', 'house', 'semidetached_house', 'detached', 'terrace', 'apartments', 'residential',
           'garage', 'shed', 'retail', 'commercial', 'office', 'school', 'church', 'cathedral', 'industrial',
           'warehouse', 'hospital', 'train_station', 'bungalow', 'civic', 'pub', 'hotel', 'university', 'other']
BT = {n: i for i, n in enumerate(B_TYPES)}
ROOFS = ['auto', 'flat', 'gabled', 'hipped', 'pyramidal', 'skillion', 'round']
RF = {n: i for i, n in enumerate(ROOFS)}
MATS = ['auto', 'brick', 'stone', 'render', 'flint', 'timber', 'glass', 'concrete']

LANDUSE_ORDER = []
buildings = []
for t, pts, holes, wid in areas:
    if 'building' not in t or t.get('building') in ('no', 'construction', 'roof'):
        continue
    if t.get('location') == 'underground' or t.get('layer', '0').startswith('-'):
        continue
    if len(pts) < 3:
        continue
    c = centroid(pts)
    if not inside(c):
        continue
    if area(pts) < 0:
        pts = pts[::-1]
    pts = dp(pts + [pts[0]], 0.25)[:-1]
    if len(pts) < 3:
        continue
    A = abs(area(pts))
    if A < 4:
        continue
    btag = t.get('building')
    if t.get('amenity') == 'pub':
        btag = 'pub'
    if t.get('amenity') == 'place_of_worship' and btag == 'yes':
        btag = 'church'
    bt = BT.get(btag, BT['other'] if btag not in ('yes',) else 0)
    if btag in ('garages', 'carport'):
        bt = BT['garage']
    if btag in ('kindergarten', 'college'):
        bt = BT['school']
    if btag in ('chapel',):
        bt = BT['church']
    if btag in ('supermarket', 'shop', 'kiosk'):
        bt = BT['retail']
    if btag in ('government', 'public', 'townhall', 'fire_station', 'museum'):
        bt = BT['civic']
    if btag in ('hut', 'cabin', 'greenhouse', 'storage_tank', 'barn', 'farm_auxiliary', 'stable', 'service', 'toilets', 'pavilion'):
        bt = BT['shed']
    if btag in ('farm', 'dormitory'):
        bt = BT['house']
    if btag in ('parking',):
        bt = BT['commercial']
    if btag in ('stadium', 'sports_hall', 'sports_centre'):
        bt = BT['warehouse']
    lv = 0
    try:
        lv = float(t.get('building:levels', '0').split(';')[0])
    except ValueError:
        pass
    h = 0
    try:
        h = float(t.get('height', '0').replace('m', '').strip())
    except ValueError:
        pass
    roof = RF.get(t.get('roof:shape', 'auto'), 0)
    if t.get('roof:shape') in ('half-hipped', 'side_hipped'):
        roof = RF['hipped']
    mat = 0
    bm = t.get('building:material', '')
    for i, m in enumerate(MATS):
        if m in bm:
            mat = i
    if 'flint' in t.get('building:material', ''):
        mat = 4
    name = t.get('name')
    if not name and t.get('addr:housename'):
        name = t.get('addr:housename')
    addr = None
    if t.get('addr:street'):
        addr = (t.get('addr:housenumber', '') + ' ' + t['addr:street']).strip()
    kind = None
    for k in POI_KEYS:
        if k in t:
            kind = k + ':' + t[k]
            break
    heritage = 1 if (t.get('heritage') or t.get('listed_status') or t.get('HE_ref')) else 0
    buildings.append({'pts': pts, 'bt': bt, 'lv': lv, 'h': h, 'roof': roof, 'mat': mat, 'name': name,
                      'addr': addr, 'kind': kind, 'her': heritage, 'osm': wid, 'c': c, 'A': A,
                      'start': t.get('start_date')})
print('buildings', len(buildings))

# spatial hash for buildings
GRID = 50
bgrid = collections.defaultdict(list)
for i, b in enumerate(buildings):
    xs = [p[0] for p in b['pts']]
    zs = [p[1] for p in b['pts']]
    for gx in range(int(math.floor(min(xs) / GRID)), int(math.floor(max(xs) / GRID)) + 1):
        for gz in range(int(math.floor(min(zs) / GRID)), int(math.floor(max(zs) / GRID)) + 1):
            bgrid[(gx, gz)].append(i)


def building_at(p):
    for i in bgrid.get((int(math.floor(p[0] / GRID)), int(math.floor(p[1] / GRID))), []):
        if pip(p, buildings[i]['pts']):
            return i
    return -1


# attach POIs to buildings
for poi in pois:
    bi = building_at(poi['p'])
    poi['b'] = bi
    if bi >= 0:
        b = buildings[bi]
        b.setdefault('pois', []).append(poi)
        if not b['name'] and poi['name']:
            b['name'] = poi['name']
        if not b['kind']:
            b['kind'] = poi['kind']
        if not b['addr'] and poi['tags'].get('addr:street'):
            b['addr'] = (poi['tags'].get('addr:housenumber', '') + ' ' + poi['tags']['addr:street']).strip()

# ------------------------------------------------------------------ landuse / landcover
LC = ['grass', 'park', 'wood', 'scrub', 'farmland', 'meadow', 'residential', 'commercial', 'industrial',
      'parking', 'cemetery', 'allotments', 'pitch', 'playground', 'school', 'railway', 'construction',
      'water', 'garden', 'golf', 'pavement', 'religious', 'wetland', 'sand', 'track', 'hospital', 'retail']
LCI = {n: i for i, n in enumerate(LC)}


def lc_of(t):
    lu, le, na, am = t.get('landuse'), t.get('leisure'), t.get('natural'), t.get('amenity')
    if na == 'water' or lu in ('reservoir', 'basin') or t.get('water'):
        return 'water'
    if na in ('wood',) or lu == 'forest':
        return 'wood'
    if na in ('scrub', 'heath'):
        return 'scrub'
    if na in ('wetland',):
        return 'wetland'
    if na in ('grassland',) or lu in ('meadow', 'village_green'):
        return 'meadow'
    if na in ('sand', 'beach'):
        return 'sand'
    if lu in ('farmland', 'farmyard', 'orchard'):
        return 'farmland'
    if lu in ('grass', 'recreation_ground', 'flowerbed'):
        return 'grass'
    if le in ('park', 'common', 'nature_reserve', 'dog_park'):
        return 'park'
    if le in ('garden',):
        return 'garden'
    if le == 'pitch':
        return 'pitch'
    if le == 'track':
        return 'track'
    if le == 'playground':
        return 'playground'
    if le == 'golf_course':
        return 'golf'
    if le in ('stadium', 'sports_centre'):
        return 'pitch'
    if lu == 'residential':
        return 'residential'
    if lu == 'retail':
        return 'retail'
    if lu in ('commercial',):
        return 'commercial'
    if lu in ('industrial', 'garages'):
        return 'industrial'
    if lu == 'railway':
        return 'railway'
    if lu in ('construction', 'brownfield'):
        return 'construction'
    if lu in ('cemetery',) or am == 'grave_yard':
        return 'cemetery'
    if lu == 'allotments':
        return 'allotments'
    if lu == 'religious' or am == 'place_of_worship':
        return 'religious'
    if am == 'parking' and t.get('parking', 'surface') in ('surface', 'yes'):
        return 'parking'
    if am in ('school', 'college', 'kindergarten', 'university'):
        return 'school'
    if am == 'hospital':
        return 'hospital'
    if t.get('highway') == 'pedestrian' or t.get('area:highway') or am == 'marketplace' or t.get('place') == 'square':
        return 'pavement'
    return None


landcover = []
for t, pts, holes, wid in areas:
    if 'building' in t:
        continue
    k = lc_of(t)
    if not k or len(pts) < 3:
        continue
    A = abs(area(pts))
    if A < 2:
        continue
    pts2 = dp(pts + [pts[0]], 0.6)[:-1]
    if len(pts2) < 3:
        continue
    bb = (min(p[0] for p in pts2), min(p[1] for p in pts2), max(p[0] for p in pts2), max(p[1] for p in pts2))
    if bb[2] < MINX or bb[0] > MAXX or bb[3] < MINZ or bb[1] > MAXZ:
        continue
    landcover.append({'k': k, 'pts': pts2, 'holes': [dp(h + [h[0]], 0.6)[:-1] for h in holes if len(h) >= 3],
                      'A': A, 'name': t.get('name'), 'wid': wid})
# draw big first
landcover.sort(key=lambda a: -a['A'])
print('landcover', len(landcover), collections.Counter(a['k'] for a in landcover).most_common())

# ------------------------------------------------------------------ roads & network
HW = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street',
      'service', 'pedestrian', 'footway', 'path', 'cycleway', 'steps', 'track', 'bridleway']
HWI = {n: i for i, n in enumerate(HW)}
road_ways = {}
for wid, (nds, t) in ways.items():
    hw = t.get('highway')
    if not hw:
        continue
    base = hw.replace('_link', '')
    if base not in HWI:
        continue
    if t.get('area') == 'yes':
        continue
    if t.get('tunnel') in ('yes', 'building_passage') and base in ('footway', 'path'):
        pass
    road_ways[wid] = (nds, t, base)

# node usage count -> junctions
use = collections.Counter()
for wid, (nds, t, base) in road_ways.items():
    for i, n in enumerate(nds):
        use[n] += 1
        if i == 0 or i == len(nds) - 1:
            use[n] += 1

net_nodes = {}  # osm id -> index
net_node_list = []


def nn(osm):
    if osm not in net_nodes:
        net_nodes[osm] = len(net_node_list)
        net_node_list.append(osm)
    return net_nodes[osm]


edges = []
for wid, (nds, t, base) in road_ways.items():
    nds = [n for n in nds if n in NP]
    if len(nds) < 2:
        continue
    # skip ways entirely outside
    if not any(inside(NP[n], 50) for n in nds):
        continue
    oneway = 0
    ow = t.get('oneway')
    if ow in ('yes', '1', 'true') or t.get('junction') in ('roundabout', 'circular') or base == 'motorway':
        oneway = 1
    elif ow == '-1':
        oneway = -1
    if base in ('footway', 'path', 'cycleway', 'steps', 'pedestrian', 'track', 'bridleway') and t.get('oneway:bicycle') is None:
        if base in ('footway', 'path', 'steps', 'pedestrian', 'bridleway'):
            oneway = 0
    lanes = 0
    try:
        lanes = int(t.get('lanes', '0').split(';')[0])
    except ValueError:
        pass
    ms = 0
    m = t.get('maxspeed', '')
    try:
        ms = int(m.split()[0])
    except (ValueError, IndexError):
        pass
    flags = 0
    if t.get('bridge') in ('yes', 'viaduct') or t.get('man_made') == 'bridge':
        flags |= 1
    if t.get('tunnel') in ('yes', 'building_passage'):
        flags |= 2
    if t.get('junction') in ('roundabout', 'circular'):
        flags |= 4
    if t.get('access') in ('private', 'no') or t.get('motor_vehicle') in ('no', 'private') or t.get('service') in ('parking_aisle', 'driveway'):
        flags |= 8
    if t.get('lit') == 'yes':
        flags |= 16
    if t.get('sidewalk') in ('both', 'left', 'right', 'separate', 'yes') or base in ('residential', 'tertiary', 'secondary', 'primary', 'unclassified', 'living_street'):
        flags |= 32
    if t.get('foot') == 'no' or base in ('motorway', 'trunk'):
        flags |= 64
    if t.get('service') == 'parking_aisle':
        flags |= 128
    if t.get('surface') in ('gravel', 'dirt', 'ground', 'grass', 'compacted', 'fine_gravel', 'unpaved', 'mud', 'earth'):
        flags |= 256
    layer = 0
    try:
        layer = int(t.get('layer', '0'))
    except ValueError:
        pass
    width = 0
    try:
        width = float(t.get('width', '0').replace('m', ''))
    except ValueError:
        pass
    name = t.get('name') or t.get('ref')
    ref = t.get('ref')
    # split at junctions
    start = 0
    for i in range(1, len(nds)):
        if use[nds[i]] > 1 or i == len(nds) - 1:
            seg = nds[start:i + 1]
            pts = [NP[n] for n in seg]
            L = sum(math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]) for k in range(len(pts) - 1))
            if L > 0.3:
                spts = dp(pts, 0.35)
                edges.append({'a': nn(seg[0]), 'b': nn(seg[-1]), 'hw': HWI[base], 'ow': oneway, 'ln': lanes,
                              'ms': ms, 'fl': flags, 'ly': layer, 'w': width, 'name': name, 'ref': ref,
                              'pts': spts, 'wid': wid, 'nds': seg, 'link': t.get('highway', '').endswith('_link')})
            start = i
print('edges', len(edges), 'netnodes', len(net_node_list))

# junction controls
node_ctrl = []
for i, osm in enumerate(net_node_list):
    t = nodes[osm][2] if osm in nodes else {}
    c = 0
    hw = t.get('highway')
    if hw == 'traffic_signals' or t.get('crossing') == 'traffic_signals':
        c = 1
    elif hw == 'stop':
        c = 2
    elif hw == 'give_way':
        c = 3
    elif hw == 'mini_roundabout':
        c = 4
    elif hw == 'crossing' or t.get('railway') == 'crossing':
        c = 5
    node_ctrl.append(c)

# traffic signals that are on intermediate (non-junction) nodes -> keep as separate list w/ position
signals = []
for wid, (nds, t, base) in road_ways.items():
    for n in nds:
        if n in nodes and n not in net_nodes:
            tt = nodes[n][2]
            if tt.get('highway') == 'traffic_signals' or tt.get('crossing') in ('traffic_signals', 'zebra', 'marked', 'uncontrolled') or tt.get('highway') == 'crossing':
                p = NP[n]
                if inside(p):
                    kind = 1 if (tt.get('highway') == 'traffic_signals' or tt.get('crossing') == 'traffic_signals') else 5
                    signals.append([q(p[0]), q(p[1]), kind, 1 if tt.get('crossing_ref') == 'zebra' or tt.get('crossing') == 'zebra' else 0])
sig_seen = set()
signals2 = []
for s in signals:
    k = (s[0], s[1])
    if k in sig_seen:
        continue
    sig_seen.add(k)
    signals2.append(s)
signals = signals2

# ------------------------------------------------------------------ railways
rails = []
for wid, (nds, t) in ways.items():
    r = t.get('railway')
    if r not in ('rail', 'platform', 'light_rail', 'disused', 'abandoned'):
        continue
    pts = [NP[n] for n in nds if n in NP]
    if len(pts) < 2:
        continue
    if not any(inside(p, 20) for p in pts):
        continue
    kind = {'rail': 0, 'platform': 1}.get(r, 2)
    rails.append({'k': kind, 'pts': dp(pts, 0.3) if kind != 0 else pts, 'svc': t.get('service'), 'usage': t.get('usage'),
                  'name': t.get('name'), 'br': 1 if t.get('bridge') in ('yes', 'viaduct') else 0,
                  'tn': 1 if t.get('tunnel') else 0, 'wid': wid, 'nds': [n for n in nds if n in NP],
                  'closed': nds[0] == nds[-1]})
# platforms may be areas as well
for t, pts, holes, wid in areas:
    if t.get('railway') == 'platform' or t.get('public_transport') == 'platform' and t.get('train') == 'yes':
        if not any(r['wid'] == wid for r in rails):
            rails.append({'k': 1, 'pts': dp(pts + [pts[0]], 0.3), 'name': t.get('name'), 'br': 0, 'tn': 0, 'wid': wid, 'nds': [], 'closed': True})
print('rails', len(rails))

# ------------------------------------------------------------------ waterways
waterways = []
for wid, (nds, t) in ways.items():
    w = t.get('waterway')
    if w not in ('river', 'stream', 'canal', 'drain', 'ditch'):
        continue
    if t.get('tunnel') or t.get('location') == 'underground':
        continue
    pts = [NP[n] for n in nds if n in NP]
    if len(pts) < 2 or not any(inside(p, 20) for p in pts):
        continue
    width = {'river': 7.0, 'stream': 2.5, 'canal': 8, 'drain': 1.5, 'ditch': 1.2}[w]
    try:
        width = float(t.get('width', width))
    except ValueError:
        pass
    waterways.append({'k': w, 'pts': dp(pts, 0.5), 'w': width, 'name': t.get('name')})
print('waterways', len(waterways))

# ------------------------------------------------------------------ barriers (walls, hedges, fences), historic ruins
barriers = []
for wid, (nds, t) in ways.items():
    b = t.get('barrier')
    hist = t.get('historic')
    k = None
    if b in ('wall', 'retaining_wall'):
        k = 0
    elif b == 'hedge':
        k = 1
    elif b in ('fence', 'guard_rail'):
        k = 2
    elif b == 'city_wall' or hist == 'city_wall':
        k = 3
    if k is None:
        continue
    pts = [NP[n] for n in nds if n in NP]
    if len(pts) < 2 or not any(inside(p) for p in pts):
        continue
    h = 0
    try:
        h = float(t.get('height', '0').replace('m', ''))
    except ValueError:
        pass
    barriers.append({'k': k, 'pts': dp(pts, 0.3), 'h': h})
for t, pts, holes, wid in areas:
    if t.get('barrier') == 'hedge' and 'building' not in t:
        barriers.append({'k': 1, 'pts': dp(pts + [pts[0]], 0.3), 'h': 0})
    if t.get('historic') == 'ruins' and 'building' not in t:
        barriers.append({'k': 3, 'pts': dp(pts + [pts[0]], 0.3), 'h': 2.5})
print('barriers', len(barriers))

# ------------------------------------------------------------------ trees (nodes + rows)
trees = []
for nid, (la, lo, t) in nodes.items():
    if t.get('natural') == 'tree':
        p = NP[nid]
        if inside(p):
            lt = t.get('leaf_type', '')
            trees.append([q(p[0]), q(p[1]), 1 if lt == 'needleleaved' else 0])
tree_rows = []
for wid, (nds, t) in ways.items():
    if t.get('natural') == 'tree_row':
        pts = [NP[n] for n in nds if n in NP]
        if len(pts) >= 2:
            tree_rows.append(pts)

# ------------------------------------------------------------------ transit routes
def chain_route(member_ways):
    """chain ordered member ways into node sequences (several runs if gaps)."""
    runs = []
    cur = []
    for wid in member_ways:
        if wid not in ways:
            if cur:
                runs.append(cur)
            cur = []
            continue
        nds = [n for n in ways[wid][0]]
        if not cur:
            cur = list(nds)
            continue
        if cur[-1] == nds[0]:
            cur += nds[1:]
        elif cur[-1] == nds[-1]:
            cur += nds[::-1][1:]
        elif cur[0] in (nds[0], nds[-1]):
            # first way was reversed
            cur = cur[::-1]
            if cur[-1] == nds[0]:
                cur += nds[1:]
            else:
                cur += nds[::-1][1:]
        else:
            runs.append(cur)
            cur = list(nds)
    if cur:
        runs.append(cur)
    return runs


routes = []
for rid, (mem, t) in rels.items():
    if t.get('type') != 'route' or t.get('route') not in ('bus', 'train'):
        continue
    mw = [m[1] for m in mem if m[0] == 'way' and m[2] in ('', 'forward', 'backward', 'route')]
    runs = chain_route(mw)
    # keep the run(s) inside our area: choose longest run with most inside nodes
    best = None
    bestc = 0
    for r in runs:
        c = sum(1 for n in r if n in NP and inside(NP[n]))
        if c > bestc:
            best, bestc = r, c
    if not best or bestc < 5:
        continue
    # trim to inside part (with margin)
    idx = [i for i, n in enumerate(best) if n in NP and inside(NP[n], 30)]
    best = best[idx[0]: idx[-1] + 1]
    best = [n for n in best if n in NP]
    stops = []
    for m in mem:
        if m[0] == 'node' and m[2] and ('stop' in m[2] or 'platform' in m[2]) and m[1] in NP and inside(NP[m[1]]):
            nt = nodes[m[1]][2]
            stops.append((m[1], nt.get('name')))
    routes.append({'mode': t['route'], 'ref': t.get('ref') or t.get('name', '')[:8], 'name': t.get('name'),
                   'op': t.get('operator'), 'col': t.get('colour'), 'nds': best, 'stops': stops, 'rid': rid})
print('routes', len(routes))

# ------------------------------------------------------------------ terrain
Z = 14
x_tiles = sorted(set(int(os.path.basename(f).split('_')[1]) for f in glob.glob(os.path.join(RAW, 'elev_*.png'))))
y_tiles = sorted(set(int(os.path.basename(f).split('_')[2].split('.')[0]) for f in glob.glob(os.path.join(RAW, 'elev_*.png'))))
mos = np.zeros((len(y_tiles) * 256, len(x_tiles) * 256), np.float64)
for xi, tx in enumerate(x_tiles):
    for yi, ty in enumerate(y_tiles):
        im = np.asarray(Image.open(os.path.join(RAW, f'elev_{tx}_{ty}.png')).convert('RGB')).astype(np.float64)
        e = im[:, :, 0] * 256 + im[:, :, 1] + im[:, :, 2] / 256 - 32768
        mos[yi * 256:(yi + 1) * 256, xi * 256:(xi + 1) * 256] = e
print('elev range', mos.min(), mos.max())


def lonlat_to_px(lon, lat):
    n = 2 ** Z
    fx = (lon + 180) / 360 * n
    r = math.radians(lat)
    fy = (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * n
    return (fx - x_tiles[0]) * 256, (fy - y_tiles[0]) * 256


CELL = 8.0
TX0, TZ0 = math.floor(MINX / CELL) * CELL - CELL * 4, math.floor(MINZ / CELL) * CELL - CELL * 4
NX = int(math.ceil((MAXX - TX0) / CELL)) + 5
NZ = int(math.ceil((MAXZ - TZ0) / CELL)) + 5
xs = TX0 + np.arange(NX) * CELL
zs = TZ0 + np.arange(NZ) * CELL
XX, ZZ = np.meshgrid(xs, zs)
LON = XX / M_LON + LON0
LAT = -ZZ / M_LAT + LAT0
n = 2 ** Z
PX = (LON + 180) / 360 * n * 256 - x_tiles[0] * 256 - 0.5
rad = np.radians(LAT)
PY = (1 - np.log(np.tan(rad) + 1 / np.cos(rad)) / math.pi) / 2 * n * 256 - y_tiles[0] * 256 - 0.5
x0 = np.clip(np.floor(PX).astype(int), 0, mos.shape[1] - 2)
y0 = np.clip(np.floor(PY).astype(int), 0, mos.shape[0] - 2)
fx = np.clip(PX - x0, 0, 1)
fy = np.clip(PY - y0, 0, 1)
H = (mos[y0, x0] * (1 - fx) * (1 - fy) + mos[y0, x0 + 1] * fx * (1 - fy) +
     mos[y0 + 1, x0] * (1 - fx) * fy + mos[y0 + 1, x0 + 1] * fx * fy)


def blur(a, sigma_cells):
    r = int(math.ceil(sigma_cells * 3))
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma_cells) ** 2)
    k /= k.sum()
    p = np.pad(a, r, mode='edge')
    t = np.apply_along_axis(lambda m: np.convolve(m, k, mode='valid'), 1, p)
    t = np.apply_along_axis(lambda m: np.convolve(m, k, mode='valid'), 0, t)
    return t


H = blur(H, 2.0)  # ~16m sigma: removes DSM building bumps
print('terrain grid', NX, NZ, 'h', H.min(), H.max())


def sample(x, z):
    gx = (x - TX0) / CELL
    gz = (z - TZ0) / CELL
    ix = int(min(max(math.floor(gx), 0), NX - 2))
    iz = int(min(max(math.floor(gz), 0), NZ - 2))
    fx = min(max(gx - ix, 0), 1)
    fz = min(max(gz - iz, 0), 1)
    return (H[iz, ix] * (1 - fx) * (1 - fz) + H[iz, ix + 1] * fx * (1 - fz) + H[iz + 1, ix] * (1 - fx) * fz + H[iz + 1, ix + 1] * fx * fz)


def raster_mask(polys, holes=()):
    img = Image.new('L', (NX, NZ), 0)
    d = ImageDraw.Draw(img)
    for poly in polys:
        d.polygon([((x - TX0) / CELL, (z - TZ0) / CELL) for x, z in poly], fill=255)
    for h in holes:
        d.polygon([((x - TX0) / CELL, (z - TZ0) / CELL) for x, z in h], fill=0)
    return np.asarray(img) > 127


def raster_line(pts, width):
    img = Image.new('L', (NX, NZ), 0)
    d = ImageDraw.Draw(img)
    d.line([((x - TX0) / CELL, (z - TZ0) / CELL) for x, z in pts], fill=255, width=max(1, int(round(width / CELL))))
    return np.asarray(img) > 127


def dist_field(mask, maxd=6):
    """approx distance (cells) from outside of mask, inside mask."""
    d = np.where(mask, maxd, 0).astype(np.float64)
    m = mask.copy()
    for i in range(1, maxd):
        er = m.copy()
        er[1:, :] &= m[:-1, :]
        er[:-1, :] &= m[1:, :]
        er[:, 1:] &= m[:, :-1]
        er[:, :-1] &= m[:, 1:]
        d[m & ~er] = np.minimum(d[m & ~er], i)
        m = er
    return d


# rivers first: water surface profile monotonic
river_out = []
for w in waterways:
    pts = w['pts']
    # resample every 4m
    rs = [pts[0]]
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        k = max(1, int(L / 4))
        for j in range(1, k + 1):
            rs.append((a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k))
    hs = []
    for p in rs:
        m = min(sample(p[0] + dx, p[1] + dz) for dx in (-12, 0, 12) for dz in (-12, 0, 12))
        hs.append(m)
    # monotonic downstream (way direction = flow)
    for i in range(1, len(hs)):
        hs[i] = min(hs[i], hs[i - 1])
    surf = [h - 0.35 for h in hs]
    w['surf'] = surf
    w['rs'] = rs
    river_out.append(w)

# carve rivers
for w in river_out:
    mask = raster_line(w['rs'], w['w'] + 6)
    ys, xs_ = np.nonzero(mask)
    for zi, xi in zip(ys, xs_):
        x = TX0 + xi * CELL
        z = TZ0 + zi * CELL
        # nearest resample point
        best, bd = 0, 1e9
        for i in range(0, len(w['rs']), 1):
            p = w['rs'][i]
            dd = (p[0] - x) ** 2 + (p[1] - z) ** 2
            if dd < bd:
                bd, best = dd, i
        dist = math.sqrt(bd)
        s = w['surf'][best]
        half = w['w'] / 2
        if dist < half + 1:
            tgt = s - 0.9
        else:
            tgt = s + (dist - half) * 0.5
        H[zi, xi] = min(H[zi, xi], tgt)

# lakes / ponds
lakes = []
for a in landcover:
    if a['k'] != 'water':
        continue
    poly = a['pts']
    # level = low percentile of boundary heights
    ring = []
    for i in range(len(poly)):
        p1, p2 = poly[i], poly[(i + 1) % len(poly)]
        L = math.hypot(p2[0] - p1[0], p2[1] - p1[1])
        k = max(1, int(L / 5))
        for j in range(k):
            ring.append(sample(p1[0] + (p2[0] - p1[0]) * j / k, p1[1] + (p2[1] - p1[1]) * j / k))
    level = float(np.percentile(ring, 15)) - 0.25
    mask = raster_mask([poly], a['holes'])
    if mask.sum() == 0:
        lakes.append({'pts': poly, 'holes': a['holes'], 'lvl': level, 'name': a['name']})
        continue
    dfield = dist_field(mask, 5)
    depth = 0.6 + dfield * 0.35
    H[mask] = np.minimum(H[mask], level - depth[mask])
    # slight bank lowering around
    lakes.append({'pts': poly, 'holes': a['holes'], 'lvl': level, 'name': a['name']})
print('lakes', len(lakes))

# railway profiles: smooth gradient + cuttings/embankments
rail_out = []
for r in rails:
    if r['k'] != 0:
        continue
    pts = r['pts']
    rs = [pts[0]]
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        k = max(1, int(L / 6))
        for j in range(1, k + 1):
            rs.append((a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k))
    r['rs'] = rs
all_rail_pts = []
for r in rails:
    if r['k'] == 0:
        all_rail_pts += r['rs']
# global smooth rail height field: average along-track over 300m window using nearby rail points
rp = np.array(all_rail_pts)
rh = np.array([sample(x, z) for x, z in rp])
smooth_rh = np.zeros_like(rh)
for i in range(len(rp)):
    d2 = ((rp[:, 0] - rp[i, 0]) ** 2 + (rp[:, 1] - rp[i, 1]) ** 2)
    wgt = np.exp(-d2 / (2 * 120.0 ** 2))
    smooth_rh[i] = (rh * wgt).sum() / wgt.sum()


def rail_h(x, z):
    d2 = ((rp[:, 0] - x) ** 2 + (rp[:, 1] - z) ** 2)
    i = int(np.argmin(d2))
    return smooth_rh[i]


# carve/fill along rails except on bridges
rail_mask = np.zeros((NZ, NX), bool)
for r in rails:
    if r['k'] != 0 or r['br'] or r['tn']:
        continue
    rail_mask |= raster_line(r['rs'], 14)
ys, xs_ = np.nonzero(rail_mask)
for zi, xi in zip(ys, xs_):
    x = TX0 + xi * CELL
    z = TZ0 + zi * CELL
    H[zi, xi] = rail_h(x, z) - 0.6
H = blur(H, 0.7)  # soften carving edges a bit
# re-assert water depth after blur
for a in lakes:
    m = raster_mask([a['pts']], a['holes'])
    H[m] = np.minimum(H[m], a['lvl'] - 0.6)

rail_profiles = []
for r in rails:
    if r['k'] != 0:
        continue
    r['h'] = [round(rail_h(x, z), 2) for x, z in r['pts']]

# ------------------------------------------------------------------ assemble output
HBASE = 60.0
terr = np.clip(np.round((H - HBASE) * 10), -32000, 32000).astype('<i2')
print('terrain final', H.min(), H.max())

out = {
    'meta': {'lat0': LAT0, 'lon0': LON0, 'minX': MINX, 'maxX': MAXX, 'minZ': MINZ, 'maxZ': MAXZ, 'hbase': HBASE,
             'attribution': 'Map data © OpenStreetMap contributors (ODbL). Elevation: Mapzen/AWS Terrain Tiles.'},
    'terrain': {'nx': NX, 'nz': NZ, 'cell': CELL, 'x0': TX0, 'z0': TZ0,
                'h': base64.b64encode(terr.tobytes()).decode()},
    'enums': {'btype': B_TYPES, 'roof': ROOFS, 'mat': MATS, 'lc': LC, 'hw': HW},
}

# buildings: [bt, lv*10, h*10, roof, mat, her, nameIdx, addrIdx, kindIdx, startYear, pts...]
B = []
for b in buildings:
    sy = 0
    if b['start']:
        import re
        m = re.search(r'(\d{3,4})', b['start'])
        if m:
            sy = int(m.group(1))
    B.append([b['bt'], int(b['lv'] * 10), int(b['h'] * 10), b['roof'], b['mat'], b['her'],
              S(b['name']), S(b['addr']), S(b['kind']), sy, flat(b['pts'])])
out['buildings'] = B
out['landcover'] = [[LCI[a['k']], flat(a['pts']), [flat(h) for h in a['holes']], S(a['name'])] for a in landcover]
out['nodes'] = [[q(NP[o][0]), q(NP[o][1]), node_ctrl[i]] for i, o in enumerate(net_node_list)]
out['edges'] = [[e['a'], e['b'], e['hw'], e['ow'], e['ln'], e['ms'], e['fl'], e['ly'], int(e['w'] * 10), S(e['name']),
                 1 if e['link'] else 0, flat(e['pts'])] for e in edges]
out['signals'] = signals
out['rails'] = [[r['k'], r['br'], S(r.get('name')), S(r.get('svc')), flat(r['pts']), [int(h * 10) for h in r.get('h', [])],
                 1 if r.get('closed') else 0] for r in rails]
out['water'] = {'rivers': [[S(w['name']), int(w['w'] * 10), flat(w['pts']),
                            [int(round(s * 10)) for s in np.interp(
                                np.arange(len(w['pts'])),
                                np.arange(len(w['pts'])), [w['surf'][min(len(w['surf']) - 1, int(j))] for j in np.linspace(0, len(w['surf']) - 1, len(w['pts']))])]]
                           for w in river_out],
                'lakes': [[S(l['name']), int(l['lvl'] * 10), flat(l['pts']), [flat(h) for h in l['holes']]] for l in lakes]}
out['barriers'] = [[b['k'], int(b['h'] * 10), flat(b['pts'])] for b in barriers]
out['trees'] = trees
out['treeRows'] = [flat(r) for r in tree_rows]
P = []
for p in pois:
    P.append([q(p['p'][0]), q(p['p'][1]), S(p['kind']), S(p['name']), p['b']])
out['pois'] = P

# routes: map OSM node ids to net node indices where possible, else keep positions
R = []
for r in routes:
    seq = []
    for n in r['nds']:
        seq.append(net_nodes.get(n, -1))
    pts = flat([NP[n] for n in r['nds']])
    stops = []
    for sid, sname in r['stops']:
        stops.append([q(NP[sid][0]), q(NP[sid][1]), S(sname)])
    R.append([r['mode'], r['ref'], S(r['name']), S(r['op']), r['col'], seq, pts, stops])
out['routes'] = R
out['strings'] = strings

js = 'window.SA_DATA=' + json.dumps(out, separators=(',', ':')) + ';\n'
os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, 'w') as f:
    f.write('/* St Albans data. Map data (c) OpenStreetMap contributors, ODbL. Elevation: AWS Terrain Tiles. */\n')
    f.write(js)
print('wrote', OUT, len(js) / 1e6, 'MB')
