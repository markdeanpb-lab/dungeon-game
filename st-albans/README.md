# Living St Albans

A real-time, browser-based simulation of **St Albans, Hertfordshire** — built entirely in code
(Three.js + plain ES modules, no art assets). The town is generated from real map data and
then brought to life by an agent-based simulation of its people, traffic, trains, buses,
weather, wildlife and seasons.

## Run it

Any static web server will do (ES modules need http, not `file://`):

```bash
cd st-albans
python3 -m http.server 8000
# open http://localhost:8000/
```

URL options: `?h=18.5` (start at 18:30), `?date=2026-12-24`, `?wx=rain|fog|snow|clear|…`,
`?speed=60`, `?q=low|med|high`, `?cam=x,z,dist,yaw,pitch`.

## What's in it

**The place** — baked from OpenStreetMap (© OpenStreetMap contributors, ODbL) and AWS Terrain Tiles:
- ~18,000 real building footprints, extruded procedurally: brick (stretcher bond), render, flint with
  stone quoins, timber framing, pebbledash, tile-hanging; sash windows, doors, shopfronts with fascias;
  gabled/hipped roofs oriented by detected party walls (so terraces get continuous ridges), chimneys.
- The Cathedral & Abbey Church (crossing found from the footprint's width profile, Norman tower in Roman
  brick, St Alban's flag), the 15th-century Clock Tower with a working dial, parish church towers/spires.
- Real terrain of the Ver valley, the River Ver and Verulamium Lake (carved into the terrain), the
  Midland Main Line in its cutting with OLE masts, platforms, the Abbey Line.
- 9,000+ road segments with kerbs, pavements, markings (give-way lines, double yellows), zebra crossings
  with flashing Belisha beacons, traffic signals, LED street lamps, pillar boxes, K6 phone kiosks, benches,
  bus stops, front-garden hedges and walls, ~37,000 seasonal trees (oak, lime, birch, yew, willow…).

**The life**
- ~60,000 residents in households (names, ages, jobs, schools, cars, dogs), each with a daily plan:
  London commuters walk/drive/cycle to St Albans City and board actual Thameslink departures, coming
  home on evening arrivals; school runs; shop workers; retirees at the Wednesday & Saturday charter
  market; Sunday services at the Cathedral; dog walks; Friday-night pubs; taxis home.
- Traffic: Intelligent Driver Model on the real network, driving on the left, signal phases,
  give-way priority, roundabouts, pedestrians stopping cars at crossings, kerbside & car-park parking
  (station car park fills on weekdays), through-traffic and delivery vans.
- Thameslink, East Midlands Railway expresses, freight and the Abbey Line on a generated timetable;
  bus routes 300/301/302/304/321/357/601/602/724… on their real OSM routes, stopping at real stops.
- Building windows light up when the people who live/work there are inside and awake.
- Weather follows Hertfordshire climate (rain, drizzle, showers, fog in the Ver valley, frost, snow),
  with wet roads, umbrellas, puddles. Real sun & moon positions; seasonal leaf fall; Christmas lights.
- Wildlife: swans, geese, mallards and coots on the lake, gulls, jackdaws round the tower, red kites,
  market pigeons, urban foxes at night. Procedural sound: bells striking the hour, Sunday change-ringing,
  birdsong, rain, wind, traffic and trains.

## Rebuilding the data

```bash
tools/fetch_osm.sh            # downloads OSM tiles via the OSM API (be gentle)
# fetch terrarium elevation tiles z14 x 8175-8178, y 5428-5431 into the same folder
python3 tools/build_data.py <raw-folder> data/stalbans-data.js
python3 tools/make_index.py   # regenerate index.html from app.html
```
