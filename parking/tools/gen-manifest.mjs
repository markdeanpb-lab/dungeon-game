// node gen-manifest.mjs <modelsDir>  -> writes <modelsDir>/models.json from the GLBs themselves (via inspect-glb.mjs)
import fs from 'node:fs';
import { inspect } from './inspect-glb.mjs';
const dir = process.argv[2];
const KENNEY_CAR = { pack: 'Kenney Car Kit 3.1', author: 'Kenney (kenney.nl)', licence: 'CC0-1.0' };
const KENNEY_SUB = { pack: 'Kenney City Kit (Suburban)', author: 'Kenney (kenney.nl)', licence: 'CC0-1.0' };
const KENNEY_FAN = { pack: 'Kenney Fantasy Town Kit', author: 'Kenney (kenney.nl)', licence: 'CC0-1.0' };
const KENNEY_ROADS = { pack: 'Kenney City Kit (Roads)', author: 'Kenney (kenney.nl)', licence: 'CC0-1.0' };
const CUSTOM = { pack: 'custom (built for this game from primitives, textured with the Kenney Car Kit colormap)', author: 'this project', licence: 'CC0-1.0' };
const META = {
  suv:          { cat: 'vehicle', src: KENNEY_CAR, orig: 'suv.glb', paint: [3, 1], notes: 'Boxy 4x4 (Defender-like). Spare wheel node "wheel-back" is a child of body on the tailgate: do NOT spin it.' },
  suv_luxury:   { cat: 'vehicle', src: KENNEY_CAR, orig: 'suv-luxury.glb', paint: [4, 1], notes: 'The "Chelsea tractor" (Range-Rover-ish). Recolour black/white/silver/charcoal via paint.' },
  hatch:        { cat: 'vehicle', src: KENNEY_CAR, orig: 'hatchback-sports.glb', paint: [3, 1] },
  sedan:        { cat: 'vehicle', src: KENNEY_CAR, orig: 'sedan.glb', paint: [6, 1] },
  sports:       { cat: 'vehicle', src: KENNEY_CAR, orig: 'sedan-sports.glb', paint: [6, 1], notes: 'Sports coupe with spoiler.' },
  van:          { cat: 'vehicle', src: KENNEY_CAR, orig: 'van.glb', paint: [7, 1], notes: 'Panel van / people carrier; also usable as the mini-bus stand-in.' },
  delivery_van: { cat: 'vehicle', src: KENNEY_CAR, orig: 'delivery.glb', paint: [3, 1], notes: 'Box van (white cab, coloured box = paint).' },
  pickup:       { cat: 'vehicle', src: KENNEY_CAR, orig: 'truck.glb', paint: [3, 1] },
  taxi:         { cat: 'vehicle', src: KENNEY_CAR, orig: 'taxi.glb', paint: [4, 1], notes: 'Yellow cab; recolour paint to "black" for a London black cab.' },
  police:       { cat: 'vehicle', src: KENNEY_CAR, orig: 'police.glb', paint: null, notes: 'Black/white livery with light bar; no paint split.' },
  bin_lorry:    { cat: 'vehicle', src: KENNEY_CAR, orig: 'garbage-truck.glb', paint: [3, 1], notes: 'Extra nodes: "arm" (front lifting arm, root level) and "trash" (load, child of body) can be animated.' },
  ambulance:    { cat: 'vehicle', src: KENNEY_CAR, orig: 'ambulance.glb', paint: null },
  fire_engine:  { cat: 'vehicle', src: KENNEY_CAR, orig: 'firetruck.glb', paint: null },
  cone:         { cat: 'prop', src: KENNEY_CAR, orig: 'cone.glb', scale: 1, forward: 'none (symmetric)' },
  wheelie_bin:  { cat: 'prop', src: CUSTOM, orig: null, scale: 1, paint: [4, 2], forward: '+Z (front/lid-opening side; wheels + handle at -Z)', notes: 'Body + lid use material "paint" (default charcoal): recolour green/blue/brown/black for council bins.' },
  bollard:      { cat: 'prop', src: CUSTOM, orig: null, scale: 1, forward: 'none (radially symmetric)' },
  lamp:         { cat: 'prop', src: KENNEY_FAN, orig: 'lantern.glb', scale: 2.0, forward: 'none (symmetric)', notes: 'Victorian-style street lantern.' },
  lamp_modern:  { cat: 'prop', src: KENNEY_ROADS, orig: 'light-curved.glb', scale: 4.8, forward: 'arm overhangs toward -Z; origin = base of the pole (place on kerb, rotate arm over road)' },
  tree:         { cat: 'prop', src: KENNEY_SUB, orig: 'tree-large.glb', scale: 5.0, forward: 'none (symmetric)' },
  hedge:        { cat: 'prop', src: KENNEY_FAN, orig: 'hedge-large.glb', scale: 1.8, forward: 'runs along Z (1.8 long); kerb base included; tile every 1.8 units', notes: 'Original was off-centre; recentred.' },
  fence:        { cat: 'prop', src: KENNEY_SUB, orig: 'fence.glb', scale: 4.0, forward: 'panel runs along X (1.9 long), faces +/-Z; tile every 1.9 units' },
  planter:      { cat: 'prop', src: KENNEY_SUB, orig: 'planter.glb', scale: 3.0, forward: 'long side along X' },
  dumpster:     { cat: 'prop', src: KENNEY_ROADS, orig: 'dumpster.glb', scale: 5.0, forward: 'long side along Z', notes: 'Commercial bin / skip stand-in. Lid nodes were flattened (transforms baked), so they are not hinged for animation.' },
};
const PALETTE = { // atlas cell [col,row] -> flat colour of that cell in colormap.png (512x512, 8 cols x 4 rows of 64x128 px)
  black: [2, 2], charcoal: [4, 2], grey: [3, 2], silver: [5, 2], white: [6, 2], red: [6, 1], crimson: [2, 3], orange: [5, 1],
  yellow: [4, 1], bright_yellow: [1, 3], gold: [6, 3], green: [3, 1], teal: [4, 3], blue: [7, 1], royal_blue: [3, 3],
  sky_blue: [0, 0], purple: [1, 0], lavender: [5, 3], magenta: [2, 0], pink: [7, 3], salmon: [7, 2], brown: [0, 1], tan: [1, 1], cream: [2, 1], beige: [0, 2] };
const out = {
  generated: new Date().toISOString().slice(0, 10),
  conventions: {
    units: 'Kenney Car Kit units for everything (props were rescaled to match). A sedan is 1.5 wide x 1.3 tall x 2.55 long; roughly 1 unit ~ 1.2 m across / ~1.75 m along the (cartoon-short) car length.',
    up: '+Y', forward: '+Z for all vehicles (nose/headlights at +Z, rear at -Z). Vehicle left side = +X.',
    origin: 'Ground level (min Y = 0), centred in X/Z (lamp_modern: pole base).',
    wheels: 'Vehicle wheels are separate root-level nodes named wheel-front-left / wheel-front-right / wheel-back-left / wheel-back-right. Their origin is the axle centre, so spin with node.rotation.x += distance / 0.3 (wheel radius 0.3 units; +rotation.x rolls forward toward +Z). Steer front wheels with rotation.y (set rotation.order = "YXZ").',
    materials: 'All colour comes from ONE embedded 512x512 texture atlas (Kenney colormap.png, gradient swatches) - no vertex colours. Material "colormap" = everything else; material "paint" = body paint (same texture).',
    recolour: 'Atlas is 8 columns x 4 rows of swatch cells. To repaint a model, offset the paint texture by whole cells: offset = ((target.col - paint.col)/8, (target.row - paint.row)/4). three.js: obj.traverse(o => { if (o.isMesh && o.material.name === "paint") { const m = o.material.clone(); m.map = m.map.clone(); m.map.offset.set(dx, dy); m.map.needsUpdate = true; o.material = m; } }); Cloned textures share the same image/GPU upload. Cache one material per colour and reuse it.',
    compression: 'Plain GLB, no Draco/meshopt. Uses KHR_mesh_quantization (int8 normals, uint16 UVs; positions are float) which three.js GLTFLoader supports natively.',
    paletteCells: PALETTE,
  },
  models: [],
};
let total = 0;
for (const [role, m] of Object.entries(META)) {
  const f = `${dir}/${role}.glb`; const r = inspect(f); total += r.bytes;
  const wheelNodes = r.nodes.filter(n => /^wheel-(front|back)-(left|right)$/.test(n.name)).map(n => n.name);
  const otherNodes = r.nodes.filter(n => !wheelNodes.includes(n.name)).map(n => n.parent ? `${n.name} (child of ${n.parent})` : n.name);
  const paintMat = r.materials.some(x => x.name === 'paint');
  out.models.push({
    role, file: `${role}.glb`, category: m.cat, bytes: r.bytes, triangles: r.triangles,
    size: r.size, min: r.min, max: r.max,
    forward: m.forward || '+Z',
    wheels: wheelNodes.length ? { separateNodes: true, nodes: wheelNodes, spinAxis: 'local X', radius: 0.3 } : { separateNodes: false },
    otherNodes,
    colours: 'texture atlas (embedded colormap.png)',
    materials: r.materials.map(x => x.name),
    recolour: paintMat ? { material: 'paint', paintCell: m.paint, defaultColour: Object.entries(PALETTE).find(([, c]) => c[0] === m.paint[0] && c[1] === m.paint[1])?.[0] } : null,
    ...(m.scale !== undefined ? { scaleAppliedToOriginal: m.scale } : {}),
    source: { pack: m.src.pack, author: m.src.author, licence: m.src.licence, originalFile: m.orig },
    ...(m.notes ? { notes: m.notes } : {}),
  });
}
out.totalBytes = total;
out.missingRoles = ['estate', 'city_car (small)', 'camper / mini-bus (use van)'];
fs.writeFileSync(`${dir}/models.json`, JSON.stringify(out, null, 2) + '\n');
console.log('models', out.models.length, 'total bytes', total);
