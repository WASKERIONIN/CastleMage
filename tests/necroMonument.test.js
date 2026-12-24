import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GeoBuilder } from '../src/utils/geoBuilder.js';
import { parseFigure } from '../src/world/figure/figureRig.js';
import { bakeFigureGeometry, poseStill } from '../src/world/figure/figureBake.js';
import { buildMonumentPlinth, MONUMENT, stoneShade } from '../src/world/necroMonument.js';
import { NECROPOLIS as n } from '../src/world/necropolisState.js';
import { LORE_ENTRIES } from '../src/config.js';
import { LORE_ANCHORS } from '../src/world/buildScene.js';
import { findNearestTarget } from '../src/gameplay/proximity.js';
import { WalkController } from '../src/gameplay/controller.js';
import { getRoomPolygon } from '../src/utils/archMath.js';

const FLOOR = n.COURT_FLOOR_Y;
const file = fs.readFileSync('public/models/knight.glb');
const figure = parseFigure(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));

const pose = poseStill(figure, {
  clip: 'vigil', at: 0, root: { x: 0, y: 0, z: 0, yaw: 0, scale: 1 },
  aims: [['neck', 0.18, 0], ['head', 0.15, 0]],
});
const geo = bakeFigureGeometry(figure, pose, {
  shade: stoneShade,
  headMorphs: { blink: 0.45, frown: 0.10 },
  partTints: { sword: [0.84, 0.87, 0.93] },
  partLift: { hair: 0.42 },
});

const builders = Object.fromEntries(['slate', 'monument', 'limestone', 'epitaph', 'relief', 'brass'].map((k) => [k, new GeoBuilder(k, null)]));
const colliders = [], candles = [], lights = [];
buildMonumentPlinth(builders, colliders, candles, lights);
const collider = colliders.find((c) => c.tag === 'necro-knight-monument');

function boneWorld(name) {
  const i = figure.index.get(name), r = figure.bones[i].rest, M = pose.palette, m = i * 12;
  const f = (row) => M[m + row * 4] * r[0] + M[m + row * 4 + 1] * r[1] + M[m + row * 4 + 2] * r[2] + M[m + row * 4 + 3];
  return [f(0), f(1), f(2)];
}

test('The monument bakes the knight figure into finite, outward-wound stone', () => {
  assert.equal(geo.vertices, 45496 + 1700 + 21912 + 4642 + 672);
  assert.equal(geo.triangles, 111145);
  assert.ok(geo.positions.every(Number.isFinite));
  assert.ok(geo.normals.every(Number.isFinite));
  assert.ok(geo.uvs.every(Number.isFinite));
  assert.ok(geo.colors.every((c) => c >= 0 && c <= 1));
  assert.equal(geo.indices.length, geo.triangles * 3);
  let maxIndex = 0;
  for (const i of geo.indices) if (i > maxIndex) maxIndex = i;
  assert.ok(maxIndex < geo.vertices);

  for (let i = 0; i < geo.normals.length; i += 3) {
    const l = Math.hypot(geo.normals[i], geo.normals[i + 1], geo.normals[i + 2]);
    assert.ok(Math.abs(l - 1) < 1e-4, `normal ${i / 3} len ${l}`);
  }
  // Front-face normal (c-a) x (b-a) must follow the skinned shading normal.
  const p = geo.positions, N = geo.normals;
  for (let t = 0; t < geo.indices.length; t += 3) {
    const a = geo.indices[t], b = geo.indices[t + 1], c = geo.indices[t + 2];
    const ax = p[a * 3], ay = p[a * 3 + 1], az = p[a * 3 + 2];
    const ux = p[c * 3] - ax, uy = p[c * 3 + 1] - ay, uz = p[c * 3 + 2] - az;
    const vx = p[b * 3] - ax, vy = p[b * 3 + 1] - ay, vz = p[b * 3 + 2] - az;
    const gx = uy * vz - uz * vy;
    const gy = uz * vx - ux * vz;
    const gz = ux * vy - uy * vx;
    const sx = N[a * 3] + N[b * 3] + N[c * 3];
    const sy = N[a * 3 + 1] + N[b * 3 + 1] + N[c * 3 + 1];
    const sz = N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2];
    assert.ok(gx * sx + gy * sy + gz * sz >= -1e-12, `triangle ${t / 3} wound inward`);
  }

  // The still fits the bed and touches it: the sword tip is cut into the stone.
  const [mn, mx] = [geo.bounds.min, geo.bounds.max];
  assert.ok(Math.max(Math.abs(mn[0]), Math.abs(mx[0])) < MONUMENT.BED_HALF, 'fits the bed across X');
  assert.ok(Math.max(Math.abs(mn[2]), Math.abs(mx[2])) < MONUMENT.BED_HALF, 'fits the bed across Z');
  assert.ok(mn[1] < -0.005 && mn[1] > -0.06, `sword tip planted, got ${mn[1].toFixed(3)}`);
  assert.ok(mx[1] > 1.85 && mx[1] < 1.96, `crown height, got ${mx[1].toFixed(3)}`);
});

test('The still keeps the anatomy: hands on the pommel, head bowed over the blade', () => {
  const pommel = [-0.030, 1.342, 0.348];
  for (const hand of ['handL', 'handR']) {
    const [x, y, z] = boneWorld(hand);
    const d = Math.hypot(x - pommel[0], y - pommel[1], z - pommel[2]);
    assert.ok(d < 0.22, `${hand} rests on the pommel, got ${d.toFixed(3)} m`);
  }
  const [, hy] = boneWorld('head');
  const [, ey] = boneWorld('eyeL');
  assert.ok(hy > 1.6 && hy < 1.75, `head height, got ${hy.toFixed(3)}`);
  assert.ok(ey - hy < 0.035, `downcast gaze, eye-head dy ${(ey - hy).toFixed(3)}`);
  const [, spY] = boneWorld('spine3');
  assert.ok(hy > spY + 0.3, 'head above the chest');
  assert.ok(boneWorld('handR')[1] > geo.bounds.min[1] + 1.2, 'hands far above the planted tip');
});

test('The plinth stands on the compass and leaves every route clear', () => {
  for (const b of Object.values(builders)) {
    assert.ok(b.indices.length > 0);
    assert.ok(b.positions.every(Number.isFinite));
  }
  // Bed top exactly under the statue's feet.
  assert.ok(builders.slate.positions.some((v, i) => i % 3 === 1 && Math.abs(v - (FLOOR + MONUMENT.BED_Y)) < 1e-9));
  // Epitaph on the north face, relief answering on the south.
  assert.ok(builders.epitaph.positions.some((v, i) => i % 3 === 2 && Math.abs(v - (MONUMENT.Z + MONUMENT.DICE_HALF + 0.03)) < 1e-9));
  assert.ok(builders.relief.positions.some((v, i) => i % 3 === 2 && Math.abs(v - (MONUMENT.Z - MONUMENT.DICE_HALF - 0.025)) < 1e-9));

  assert.ok(collider && collider.type === 'circle');
  assert.equal(collider.x, MONUMENT.X);
  assert.equal(collider.z, MONUMENT.Z);

  // Four votives, a cool moon key, a cool back-fill and one warm pool.
  assert.equal(candles.length, 4);
  for (const c of candles) assert.ok(Math.abs(c.y - (FLOOR + 0.35)) < 1e-9);
  assert.equal(lights.length, 3);
  assert.ok(lights[0].b > lights[0].r && lights[1].b > lights[1].r && lights[2].r > lights[2].b);

  // The Keeper's patrol and the QA walk route keep their clearance.
  const route = [[17.6, -42], [17.6, -34.3], [24, -34.3], [33.1, -34.3], [33.1, -42.1], [24, -41.9]];
  const segDist = (px, pz, ax, az, bx, bz) => {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
    return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
  };
  for (let i = 0; i < route.length; i++) {
    const [ax, az] = route[i], [bx, bz] = route[(i + 1) % route.length];
    const d = segDist(MONUMENT.X, MONUMENT.Z, ax, az, bx, bz);
    assert.ok(d > collider.r + 0.45, `keeper keeps ${d.toFixed(2)} m from the monument centre`);
  }
  for (const [px, pz] of [[24, -34], [24, -44], [24, -43.3], [24, -45.6], [15.3, -41.2], [32.6, -40.48]]) {
    const d = Math.hypot(px - MONUMENT.X, pz - MONUMENT.Z);
    assert.ok(d > collider.r + 0.42, `walk route point ${px},${pz} clears the dais (${d.toFixed(2)} m)`);
  }
});

test('The epitaph is readable from the floor in front of the north face', () => {
  const entry = LORE_ENTRIES.find((e) => e.id === 'necro_monument');
  assert.ok(entry && entry.body.length === 2);
  const anchor = LORE_ANCHORS.necro_monument;
  assert.ok(anchor && anchor.radius >= 2);
  assert.equal(new Set(LORE_ENTRIES.map((e) => e.id)).size, LORE_ENTRIES.length);

  const x = MONUMENT.X, z = MONUMENT.Z + MONUMENT.DICE_HALF + 1.86, y = FLOOR + 1.65;
  const c = Object.assign(Object.create(WalkController.prototype), {
    camera: { position: { set() {} }, rotation: { set() {} } },
    enabled: true, attractMode: false, posX: x, posZ: z, yaw: 0, pitch: 0,
    velX: 0, velZ: 0, keys: new Set(), touchMove: 0, bobPhase: 0, lastStepHalf: 0,
    ladderClimb: null, onStep: () => {}, poly: getRoomPolygon(), colliders,
  });
  assert.deepEqual(c._resolveCollisions(x, z), [x, z], 'reading spot stands on clear floor');

  const interactables = LORE_ENTRIES.map((e2) => ({ ...e2, ...LORE_ANCHORS[e2.id] }));
  const forward = { x: anchor.x - x, y: anchor.y - y, z: anchor.z - z };
  assert.equal(findNearestTarget({ interactables, x, y, z, forward })?.item.id, 'necro_monument');
});

test('Stone shading stays a dark, damp multiplier', () => {
  for (const [y, ny] of [[0, 1], [0.5, 0], [1.8, -1], [1.2, 0.6]]) {
    const c = stoneShade(0.3, y, -0.2, 0.1, ny, 0.05, [0.6, 0.8, 0, 0]);
    for (const k of c) assert.ok(k > 0.05 && k <= 1, `shade ${k}`);
  }
});
