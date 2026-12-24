// Bake a posed skinned figure into static world geometry, once, on the CPU.
// The palette math mirrors the GLSL skin() of peopleShaders.js exactly, so a
// monument or any other still figure costs no bones and no palette per frame.
import { FaceMorphs, FigurePose } from './figureRig.js';

/** Parts of tools/figures/build_knight.py worth keeping in a stone still. */
export const KNIGHT_STILL_PARTS = Object.freeze(['gear', 'sword', 'hair', 'head', 'eyes']);

/** Solve one still: a frozen clip layer plus authored aim tweaks on top of it. */
export function poseStill(figure, { clip = 'vigil', at = 0, root = null, aims = [] } = {}) {
  const pose = new FigurePose(figure);
  if (root) Object.assign(pose.root, root);
  pose.fade(clip, { time: 0, at, loop: false });
  pose.advance(0);
  for (const a of aims) pose.aim(a[0], a[1], a[2] ?? 0, a[3] ?? 0);
  pose.solve();
  return pose;
}

/** Blend expression morphs once for a still; `null` means "leave the base head alone". */
function blendHead(mesh, morphs) {
  if (!morphs || !mesh.morphs || !mesh.morphs.length) return null;
  const face = new FaceMorphs(mesh);
  for (const [name, w] of Object.entries(morphs)) face.set(name, w);
  return face.apply() ? face.out : null;
}

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Skin `parts` of `figure` through the solved `pose` and return one flat mesh:
 * world positions and normals, world-triplanar UVs, optional art-directed
 * vertex colours, and indices wound so the front face follows the skinned
 * shading normal (the GeoBuilder/Babylon convention verified in geoBuilder.js).
 *
 * `shade(x, y, z, nx, ny, nz, aux)` works in statue-local metres (y = 0 at the
 * feet) and returns [r, g, b]; `partTints` multiplies that per part, and
 * `partLift` pulls a part's shading back toward white (1 = untouched, 0 = as
 * shaded) — dense strand meshes such as hair carry far too much baked AO to
 * take the same weathering as plate.
 */
export function bakeFigureGeometry(figure, pose, {
  parts = KNIGHT_STILL_PARTS,
  uvScale = 1.6,
  shade = null,
  headMorphs = null,
  partTints = null,
  partLift = null,
} = {}) {
  const M = pose.palette, root = pose.root;
  const cy = Math.cos(root.yaw), sy = Math.sin(root.yaw);
  const out = { positions: [], normals: [], uvs: [], colors: [], indices: [], vertices: 0, triangles: 0 };
  const bounds = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };

  // Statue-local frame for the shader: undo the root translation and yaw.
  const local = (x, y, z) => {
    const dx = (x - root.x) / root.scale, dy = (y - root.y) / root.scale, dz = (z - root.z) / root.scale;
    return [-dx * cy + dz * sy, dy, dx * sy + dz * cy];
  };

  for (const name of parts) {
    const mesh = figure.meshes.get(name);
    if (!mesh) continue;
    const P = mesh.streams.POSITION, N = mesh.streams.NORMAL, J = mesh.streams.JOINTS_0, W = mesh.streams.WEIGHTS_0;
    const A = mesh.streams._AUX;
    const blend = name === 'head' ? blendHead(mesh, headMorphs) : null;
    const tint = partTints && partTints[name] ? partTints[name] : null;
    const lift = partLift && partLift[name] != null ? partLift[name] : null;
    const count = P.count, base = out.vertices;

    for (let i = 0; i < count; i++) {
      let px = P.data[i * P.stride], py = P.data[i * P.stride + 1], pz = P.data[i * P.stride + 2];
      let rx = N.data[i * N.stride] / 127, ry = N.data[i * N.stride + 1] / 127, rz = N.data[i * N.stride + 2] / 127;
      if (blend) {
        const o = i * 6;
        px = blend[o]; py = blend[o + 1]; pz = blend[o + 2];
        rx = blend[o + 3]; ry = blend[o + 4]; rz = blend[o + 5];
      }
      let x = 0, y = 0, z = 0, nx = 0, ny = 0, nz = 0;
      for (let k = 0; k < 4; k++) {
        const w = W.data[i * W.stride + k]; if (w <= 0) continue;
        const m = J.data[i * J.stride + k] * 12, s = w / 255;
        x += s * (M[m] * px + M[m + 1] * py + M[m + 2] * pz + M[m + 3]);
        y += s * (M[m + 4] * px + M[m + 5] * py + M[m + 6] * pz + M[m + 7]);
        z += s * (M[m + 8] * px + M[m + 9] * py + M[m + 10] * pz + M[m + 11]);
        nx += s * (M[m] * rx + M[m + 1] * ry + M[m + 2] * rz);
        ny += s * (M[m + 4] * rx + M[m + 5] * ry + M[m + 6] * rz);
        nz += s * (M[m + 8] * rx + M[m + 9] * ry + M[m + 10] * rz);
      }
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;

      let u, v;
      if (Math.abs(ny) > 0.7) { u = x / uvScale; v = z / uvScale; }
      else if (Math.abs(nz) >= Math.abs(nx)) { u = x / uvScale; v = y / uvScale; }
      else { u = z / uvScale; v = y / uvScale; }

      let col = null;
      if (shade || tint) {
        const [lx, ly, lz] = local(x, y, z);
        const aux = A ? [A.data[i * A.stride] / 255, A.data[i * A.stride + 1] / 255, A.data[i * A.stride + 2] / 255, A.data[i * A.stride + 3] / 255] : null;
        col = shade ? shade(lx, ly, lz, nx, ny, nz, aux) : [1, 1, 1];
        if (lift != null) col = [1 - (1 - col[0]) * lift, 1 - (1 - col[1]) * lift, 1 - (1 - col[2]) * lift];
        if (tint) col = [col[0] * tint[0], col[1] * tint[1], col[2] * tint[2]];
      }

      out.positions.push(x, y, z);
      out.normals.push(nx, ny, nz);
      out.uvs.push(u, v);
      out.colors.push(col ? clamp01(col[0]) : 1, col ? clamp01(col[1]) : 1, col ? clamp01(col[2]) : 1, 1);
      if (x < bounds.min[0]) bounds.min[0] = x; if (x > bounds.max[0]) bounds.max[0] = x;
      if (y < bounds.min[1]) bounds.min[1] = y; if (y > bounds.max[1]) bounds.max[1] = y;
      if (z < bounds.min[2]) bounds.min[2] = z; if (z > bounds.max[2]) bounds.max[2] = z;
    }
    out.vertices += count;

    const idx = mesh.indices;
    for (let t = 0; t < idx.length; t += 3) {
      const a = base + idx[t], b = base + idx[t + 1], c = base + idx[t + 2];
      const ax = out.positions[a * 3], ay = out.positions[a * 3 + 1], az = out.positions[a * 3 + 2];
      const bx = out.positions[b * 3], by = out.positions[b * 3 + 1], bz = out.positions[b * 3 + 2];
      const cx = out.positions[c * 3], cy2 = out.positions[c * 3 + 1], cz = out.positions[c * 3 + 2];
      // Front-face normal for indices (a,b,c) is (c-a) x (b-a); keep it aligned
      // with the skinned shading normal so back-face culling sees the outside.
      const ux = cx - ax, uy = cy2 - ay, uz = cz - az;
      const vx = bx - ax, vy = by - ay, vz = bz - az;
      const gx = uy * vz - uz * vy;
      const gy = uz * vx - ux * vz;
      const gz = ux * vy - uy * vx;
      const sx = out.normals[a * 3] + out.normals[b * 3] + out.normals[c * 3];
      const sy2 = out.normals[a * 3 + 1] + out.normals[b * 3 + 1] + out.normals[c * 3 + 1];
      const sz = out.normals[a * 3 + 2] + out.normals[b * 3 + 2] + out.normals[c * 3 + 2];
      if (gx * sx + gy * sy2 + gz * sz < 0) out.indices.push(a, c, b);
      else out.indices.push(a, b, c);
      out.triangles++;
    }
  }
  out.bounds = bounds;
  return out;
}
