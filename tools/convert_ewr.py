#!/usr/bin/env python3
"""Convert Extreme Warfare Revenge 4.2 .dat files into one JSON file for the web game.

The .dat files are Visual Basic 6 random-access files: fixed-length records,
each starting with the byte 0x34, little-endian 16-bit integers, -1 for True,
and space-padded fixed-width strings. Offsets below were reverse engineered.

Usage: python3 tools/convert_ewr.py original/DATA www/js/data.js

The output is a script (window.EWR_DATA = {...}) rather than plain JSON so the
game can load it from file:// inside the Android WebView, where fetch() is blocked.
"""
import json
import os
import struct
import sys


def records(path, length):
    data = open(path, 'rb').read()
    return [data[i * length:(i + 1) * length] for i in range(len(data) // length)]


def i16(r, o):
    return struct.unpack_from('<h', r, o)[0]


def i32(r, o):
    return struct.unpack_from('<i', r, o)[0]


def txt(r, o, n):
    return r[o:o + n].decode('cp1252').strip().strip('\x00')


def flag(r, o):
    return i16(r, o) != 0


def wrestlers(path):
    out = []
    for r in records(path, 307):
        emps = []
        for eo, po in ((65, 82), (67, 84), (69, 86)):
            if i16(r, eo):
                emps.append([i16(r, eo), i16(r, po)])
        disp = chr(r[88])
        out.append({
            'id': i16(r, 1),
            'name': txt(r, 3, 25),
            'short': txt(r, 28, 10),
            'male': flag(r, 38),
            'bmonth': i16(r, 40),
            'age': i16(r, 42),
            'light': chr(r[44]) == 'L',
            'emps': emps,                      # [promotion id, roster position]
            'pos': i16(r, 82),                 # position with main employer
            'contract': txt(r, 71, 3),         # Non / Opn / Wri
            'japan': txt(r, 76, 2),
            'unsackable': flag(r, 78),
            'wage': i16(r, 80),                # $1000s
            'disp': {'H': 'H', 'F': 'F', 'T': 'T'}.get(disp, 'F'),
            'split': txt(r, 91, 10),
            'manager': i16(r, 121),
            'brawl': i16(r, 147),
            'speed': i16(r, 149),
            'tech': i16(r, 151),
            'stiff': i16(r, 153),
            'sell': i16(r, 155),
            'over': i16(r, 157),
            'cha': i16(r, 159),
            'highspots': flag(r, 161),
            'attitude': i16(r, 163),
            'speaks': flag(r, 187),
            'fin1': txt(r, 189, 25),
            'fin2': txt(r, 220, 25),
            'behave': i16(r, 255),
            'nat': i16(r, 275),
            'look': flag(r, 273),
            'menace': flag(r, 277),
            'fonz': flag(r, 281),
            'booker': flag(r, 283),
            'diva': flag(r, 293),
        })
    return out


def promotions(path):
    out = []
    for r in records(path, 397):
        out.append({
            'id': i16(r, 1),
            'name': txt(r, 3, 40),
            'init': txt(r, 43, 6),
            'size': i16(r, 89),                # 1 Global .. 6 Backyard
            'region': i16(r, 91),              # 1 USA, 2 Canada
            'money': i32(r, 93),
            'image': i16(r, 103),
            'prod': i16(r, 107),
            'risk': i16(r, 109),
            'splits': [s for s in (txt(r, 271 + 10 * k, 10) for k in range(4)) if s and s != 'None'],
            'camp': txt(r, 319, 25),
            'dev': txt(r, 358, 25) if txt(r, 358, 25) != 'None' else '',
        })
    return out


def belts(path):
    out = []
    for r in records(path, 457):
        out.append({
            'name': txt(r, 1, 30),
            'singles': flag(r, 31),
            'promo': i16(r, 33),
            'h1': i16(r, 35),
            'h2': i16(r, 37),
            'light': flag(r, 39),
            'women': flag(r, 41),
            'prestige': i16(r, 43),
        })
    return out


def teams(path):
    out = []
    for r in records(path, 59):
        out.append({
            'name': txt(r, 1, 25),
            'a': i16(r, 26),
            'b': i16(r, 28),
            'fin': txt(r, 30, 25),
            'exp': i16(r, 55),
            'active': flag(r, 57),
        })
    return out


def tv(path):
    out = []
    for r in records(path, 51):
        out.append({
            'name': txt(r, 1, 20),
            'promo': i16(r, 21),
            'day': txt(r, 23, 9),
            'slot': chr(r[32]),                # P prime, E early, L late, G graveyard
            'network': i16(r, 33),
        })
    return out


def events(path):
    out = []
    for r in records(path, 47):
        promo, month, kind = struct.unpack_from('<hhh', r, 33)
        out.append({'name': txt(r, 1, 32), 'promo': promo, 'month': month, 'kind': kind})
    return out


def networks(path):
    out = []
    for r in records(path, 43):
        v = struct.unpack_from('<10h', r, 23)
        out.append({'id': i16(r, 1), 'name': txt(r, 3, 20), 'reach': v[0], 'risk': v[5], 'prod': v[8]})
    return out


def stables(path):
    out = []
    for r in records(path, 70):
        v = struct.unpack_from('<22h', r, 26)
        out.append({'name': txt(r, 1, 25), 'promo': v[0], 'leader': v[1], 'members': [m for m in v[2:] if m]})
    return out


def main():
    src, dst = sys.argv[1], sys.argv[2]
    p = lambda n: os.path.join(src, n + '.dat')
    data = {
        'wrestlers': wrestlers(p('wrestler')),
        'promotions': promotions(p('promos')),
        'belts': belts(p('belt')),
        'teams': teams(p('teams')),
        'tv': tv(p('tv')),
        'events': events(p('event')),
        'networks': networks(p('network')),
        'stables': stables(p('stables')),
    }
    with open(dst, 'w') as f:
        f.write('window.EWR_DATA=' + json.dumps(data, separators=(',', ':'), ensure_ascii=False) + ';\n')
    print({k: len(v) for k, v in data.items()}, os.path.getsize(dst), 'bytes')


if __name__ == '__main__':
    main()
