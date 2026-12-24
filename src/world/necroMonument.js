// The Knight Monument at the centre of the Lower Necropolis court.
//
// A two-step dais sits exactly on the brass processional compass (24, -39.6);
// on it stands a gothic plinth carrying a stone still of the knight figure —
// the same MakeHuman-based anatomy as «Алый Предел», frozen in the `vigil`
// clip (both hands on the pommel of the greatsword planted in front), head
// bowed, eyes downcast, baked once by figureBake.js into world geometry.
import { GeoBuilder } from '../utils/geoBuilder.js';
import { NECROPOLIS as N } from './necropolisState.js';
import { bakeFigureGeometry, poseStill } from './figure/figureBake.js';
import { parseFigure } from './figure/figureRig.js';

const FLOOR = N.COURT_FLOOR_Y;

export const MONUMENT = Object.freeze({
  X: 24,
  Z: -39.6,
  BED_Y: 1.42,        // statue feet: plinth top, local metres above the court floor
  BED_HALF: 0.65,
  DICE_HALF: 0.86,
  DICE_Y0: 0.25,
  DICE_Y1: 1.27,
  DAIS_R: 1.46,
  COLLIDER_R: 1.62,
});

/** Frozen still of the knight: solemn bow over the planted sword. */
const STATUE_POSE = Object.freeze({
  clip: 'vigil',
  at: 0,
  root: { x: MONUMENT.X, y: FLOOR + MONUMENT.BED_Y, z: MONUMENT.Z, yaw: 0, scale: 1 },
  aims: Object.freeze([['neck', 0.18, 0], ['head', 0.15, 0]]),
});

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const hash2 = (x, z) => {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
/** Smooth two-octave value noise in the horizontal plane, for lichen and streaks. */
const vnoise = (x, z) => {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash2(xi, zi), b = hash2(xi + 1, zi), c = hash2(xi, zi + 1), d = hash2(xi + 1, zi + 1);
  return (a + (b - a) * u) + ((c + (d - c) * u) - (a + (b - a) * u)) * v;
};

/**
 * Weathered limestone for the whole figure: the figure bake's own plate
 * occlusion, rising damp at the feet, shadowed undersides, lichen colonies on
 * upward faces and rain streaks down the verticals. Returns a multiplier <= 1.
 */
export function stoneShade(x, y, z, nx, ny, nz, aux) {
  const ao = aux ? aux[1] : 1;
  let k = 0.60 + 0.40 * ao;
  k *= 0.82 + 0.18 * smooth(0, 1.05, y);                       // court grime climbing the feet
  if (ny < 0) k *= 0.84 + 0.16 * (1 + ny);                     // undersides hold the dark
  const up = smooth(0.4, 0.95, ny);
  const colonies = vnoise(x * 4.1 + 7.3, z * 4.1 - 2.9) * vnoise(x * 1.7, z * 1.7);
  const lichen = up * smooth(0.42, 0.8, colonies);             // pale-green crusts only where rain sits
  const vert = smooth(0.45, 0.88, 1 - Math.abs(ny));
  const streak = smooth(0.55, 0.92, vnoise(x * 9.0 + 31.7, z * 9.0)); // run-off lanes down the stone
  k *= 1 - 0.07 * streak * vert;
  const r = k * (1 - 0.09 * lichen);
  const g = k;
  const b = k * (1 - 0.13 * lichen);
  return [r, g, b];
}

/** The plinth, dais, votives, inlays and collider — pure geometry, testable without a scene. */
export function buildMonumentPlinth(b, colliders, candles, lights) {
  const y = (h) => FLOOR + h;
  const { X, Z, DICE_HALF: H, DICE_Y0, DICE_Y1 } = MONUMENT;

  // Two-step sixteen-sided dais: it lands inside the inner brass ring of the
  // compass, so the eight rays emerge from beneath the monument.
  b.slate.addLathe(X, y(0), Z, [[MONUMENT.DAIS_R, 0], [MONUMENT.DAIS_R, 0.075], [1.38, 0.12]], 16, { capBottom: false });
  b.monument.addLathe(X, y(0.12), Z, [[1.31, 0], [1.31, 0.08], [1.24, 0.13]], 16, { capBottom: false });

  // Die: four arcaded faces (the monument stone texture is a full carved
  // arcade per face) plus a hidden top cap under the cornice.
  const h0 = y(DICE_Y0), h1 = y(DICE_Y1);
  const face = (x0, z0, x1, z1, nx, nz) => b.monument.addQuad(
    [X + x0, h0, Z + z0], [X + x1, h0, Z + z1], [X + x1, h1, Z + z1], [X + x0, h1, Z + z0],
    [nx, 0, nz], [[0, 0], [1, 0], [1, 1], [0, 1]]);
  face(-H, H, H, H, 0, 1);    // north — greets the descent from the stair
  face(H, -H, -H, -H, 0, -1); // south — answers the star portal
  face(H, H, H, -H, 1, 0);
  face(-H, -H, -H, H, -1, 0);
  b.monument.addQuad([X - H, h1, Z + H], [X + H, h1, Z + H], [X + H, h1, Z - H], [X - H, h1, Z - H], [0, 1, 0]);

  // Corner pilasters with base blocks and capitals, in carved limestone.
  // Small features take a fine UV scale: at the world tile they would show a
  // noise-sized crop of the weathered texture instead of its carving.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const px = X + sx * H, pz = Z + sz * H;
    b.limestone.addBox(px, y(0.76), pz, 0.17, 1.02, 0.17, 0, 1.0, 0.02);
    b.limestone.addBox(px, y(0.32), pz, 0.23, 0.14, 0.23, 0, 0.7, 0.02);
    b.limestone.addBox(px, y(1.20), pz, 0.23, 0.14, 0.23, 0, 0.7, 0.02);
  }
  b.limestone.addBox(X, y(1.325), Z, 1.96, 0.11, 1.96, 0, 1.0, 0.04); // cornice
  b.slate.addBox(X, y(1.40), Z, 1.30, 0.04, 1.30, 0, 2.0, 0.015);     // statue bed

  // North face: the epitaph plate, recessed inside a limestone frame.
  const nz = Z + H + 0.03;
  b.epitaph.addQuad([X - 0.47, y(0.62), nz], [X + 0.47, y(0.62), nz], [X + 0.47, y(1.04), nz], [X - 0.47, y(1.04), nz],
    [0, 0, 1], [[0, 0], [1, 0], [1, 1], [0, 1]]);
  for (const [cx, cy, w, h] of [[X, y(0.585), 1.06, 0.07], [X, y(1.075), 1.06, 0.07], [X - 0.50, y(0.83), 0.07, 0.5], [X + 0.50, y(0.83), 0.07, 0.5]]) {
    b.limestone.addBox(cx, cy, Z + H + 0.035, w, h, 0.07, 0, 0.5, 0.012);
  }

  // South face: the owl-and-star relief, answering the crypt's own carving.
  const rz = Z - H - 0.025;
  b.relief.addQuad([X + 0.33, y(0.53), rz], [X - 0.33, y(0.53), rz], [X - 0.33, y(1.19), rz], [X + 0.33, y(1.19), rz],
    [0, 0, -1], [[0, 0], [1, 0], [1, 1], [0, 1]]);
  for (const [cx, cy, w, h] of [[X, y(0.50), 0.76, 0.06], [X, y(1.22), 0.76, 0.06], [X - 0.36, y(0.86), 0.06, 0.72], [X + 0.36, y(0.86), 0.06, 0.72]]) {
    b.limestone.addBox(cx, cy, Z - H - 0.03, w, h, 0.06, 0, 0.5, 0.012);
  }

  // The greatsword's tip enters a brass socket let into the bed.
  b.brass.addLathe(X + 0.030, y(MONUMENT.BED_Y), Z + 0.290,
    [[0.088, 0], [0.079, 0.012], [0.05, 0.02]], 10);

  // Four votive stubs stand on the compass rays just outside the dais.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const cx = X + sx * 1.15, cz = Z + sz * 1.15;
    b.slate.addLathe(cx, y(0), cz,
      [[0.17, 0], [0.155, 0.05], [0.10, 0.10], [0.09, 0.28], [0.125, 0.33], [0.11, 0.35]], 8,
      { capBottom: false, capTop: true });
    candles.push({ x: cx, y: y(0.35), z: cz, h: 0.17, r: 0.04, halo: 0.2 });
  }

  // Moon-key raked from high over the north face so the figure separates from
  // the bright crypt arch; a dim cool fill from the south keeps the back and
  // the hair readable between the two court braziers; warm pool from the
  // votives on the north side.
  lights.push({ x: X, y: y(4.3), z: Z + 2.4, range: 12.0, r: 0.44, g: 0.58, b: 0.98, base: 4.2, intensity: 4.2, fl: 0.05, sp: 1.1, phase: 3.1 });
  lights.push({ x: X, y: y(3.2), z: Z - 3.2, range: 9.0, r: 0.40, g: 0.52, b: 0.90, base: 1.7, intensity: 1.7, fl: 0.06, sp: 1.3, phase: 5.7 });
  lights.push({ x: X, y: y(0.8), z: Z + 1.1, range: 6.2, r: 1.0, g: 0.62, b: 0.26, base: 1.5, intensity: 1.5, fl: 0.24, sp: 5.5, phase: 1.7 });

  colliders.push({ type: 'circle', x: X, z: Z, r: MONUMENT.COLLIDER_R, tag: 'necro-knight-monument' });
}

/** Parts of the plinth and their world materials. */
const PAIRS = Object.freeze([
  ['slate', 'necroSlate'],
  ['monument', 'necroMonumentStone'],
  ['limestone', 'necroCarvedLimestone'],
  ['epitaph', 'necroEpitaph'],
  ['relief', 'necroRelief'],
  ['brass', 'brass'],
]);

/**
 * The 5 MB figure file goes through the dev/proxy chain, where a single dropped
 * request would silently leave the plinth without its knight — retry before
 * giving up, and let the caller shout in the console.
 */
async function fetchGlb(url, attempts = 3) {
  let lastErr = null;
  for (let i = 0; i < attempts; i += 1) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`knight.glb: ${res.status}`);
      return await res.arrayBuffer();
    } catch (err) {
      lastErr = err;
      if (i < attempts - 1) await new Promise((r) => setTimeout(r, 700 * (i + 1)));
    }
  }
  throw lastErr;
}

/** Skinned still -> static mesh with the carved-limestone world material. */
async function loadKnightStatue(scene, mats) {
  const figure = parseFigure(await fetchGlb('./models/knight.glb'));
  const pose = poseStill(figure, STATUE_POSE);
  const geo = bakeFigureGeometry(figure, pose, {
    shade: stoneShade,
    headMorphs: { blink: 0.45, frown: 0.10 },
    partTints: { sword: [0.84, 0.87, 0.93] },
    partLift: { hair: 0.42 },
  });
  const builder = new GeoBuilder('necro_knight_monument', null);
  builder.positions = geo.positions;
  builder.normals = geo.normals;
  builder.uvs = geo.uvs;
  builder.colors = geo.colors;
  builder.indices = geo.indices;
  const mesh = builder.toMesh(scene, mats.necroCarvedLimestone);
  if (mesh) mesh.freezeWorldMatrix();
  return mesh;
}

/**
 * Build the plinth synchronously and let the knight arrive right after —
 * the figure file is fetched and baked once, without a skeleton at runtime.
 */
export function buildNecroMonument(scene, mats, colliders, candleSpots) {
  const b = Object.fromEntries(PAIRS.map(([k]) => [k, new GeoBuilder(`mon_${k}`, null)]));
  const lightDefs = [];
  buildMonumentPlinth(b, colliders, candleSpots, lightDefs);
  const meshes = [];
  for (const [k, mat] of PAIRS) {
    const mesh = b[k].toMesh(scene, mats[mat]);
    if (mesh) meshes.push(mesh);
  }
  loadKnightStatue(scene, mats)
    .then((mesh) => {
      if (mesh) meshes.push(mesh);
      console.info('Нижний некрополь: статуя рыцаря установлена на постаменте');
    })
    .catch((err) => console.error('Нижний некрополь: статуя рыцаря не загрузилась', err));
  return { meshes, lightDefs };
}
