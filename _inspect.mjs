// Explore knight.glb: correct bone world positions (M·rest), sword pommel, cloth mask.
import fs from 'node:fs';
import { parseFigure, FigurePose } from './src/world/figure/figureRig.js';

const buf = fs.readFileSync('public/models/knight.glb');
const fig = parseFigure(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));

function bake(clipName, t) {
  const p = new FigurePose(fig);
  Object.assign(p.root, { x: 0, y: 0, z: 0, yaw: 0, scale: 1 });
  p.fade(clipName, { time: 0, at: t, loop: false });
  p.advance(0); p.solve();
  return p;
}

function boneWorld(p, name) {
  const i = fig.index.get(name), r = fig.bones[i].rest, M = p.palette, m = i * 12;
  const f = (row) => M[m+row]*r[0] + M[m+row+1]*r[1] + M[m+row+2]*r[2] + M[m+row+3];
  return [f(0), f(1), f(2)];
}
const fmt = (v) => v.map(x=>x.toFixed(3)).join(', ');

// sword: topmost verts = pommel area; find centroid of verts with y > maxY-0.06
function swordInfo(p) {
  const m = fig.meshes.get('sword'), P = m.streams.POSITION, J = m.streams.JOINTS_0, W = m.streams.WEIGHTS_0;
  const pts = [];
  let maxY = -1e9;
  for (let i = 0; i < P.count; i++) {
    const x = P.data[i*P.stride], y = P.data[i*P.stride+1], z = P.data[i*P.stride+2];
    let px=0, py=0, pz=0;
    for (let k = 0; k < 4; k++) {
      const w = W.data[i*W.stride+k]/255; if (w<=0) continue;
      const j = J.data[i*J.stride+k], m12=j*12, M=p.palette;
      px += w*(M[m12]*x+M[m12+1]*y+M[m12+2]*z+M[m12+3]);
      py += w*(M[m12+4]*x+M[m12+5]*y+M[m12+6]*z+M[m12+7]);
      pz += w*(M[m12+8]*x+M[m12+9]*y+M[m12+10]*z+M[m12+11]);
    }
    pts.push([px,py,pz]); maxY = Math.max(maxY, py);
  }
  const top = pts.filter(q=>q[1]>maxY-0.05);
  const tip = pts.reduce((a,b)=>b[1]<a[1]?b:a);
  const cen = (arr) => [0,1,2].map(k=>arr.reduce((s,q)=>s+q[k],0)/arr.length);
  return { pommel: cen(top), tip, maxY, count: pts.length };
}

// cloth mask: how many gear verts have aux.w > 0, and their bounds
function clothInfo() {
  const m = fig.meshes.get('gear'), A = m.streams._AUX, P = m.streams.POSITION;
  let n = 0; let mn=[1e9,1e9,1e9], mx=[-1e9,-1e9,-1e9];
  for (let i=0;i<P.count;i++) if (A.data[i*A.stride+3] > 8) {
    n++;
    const p=[P.data[i*P.stride],P.data[i*P.stride+1],P.data[i*P.stride+2]];
    for(let k=0;k<3;k++){mn[k]=Math.min(mn[k],p[k]);mx[k]=Math.max(mx[k],p[k]);}
  }
  return { n, mn, mx };
}
console.log('cloth (aux.w>8):', JSON.stringify(clothInfo()));

for (const [cn,t] of [['vigil',0],['poise',1]]) {
  const p = bake(cn,t);
  console.log(`\n=== ${cn}@${t} ===`);
  for (const b of ['hips','spine3','neck','head','handL','handR','twistL','twistR','forearmL','forearmR','footL','footR','toeL','toeR','shoulderL','shoulderR'])
    console.log(` ${b}: ${fmt(boneWorld(p,b))}`);
  const s = swordInfo(p);
  console.log(` sword pommel(top): ${fmt(s.pommel)} maxY=${s.maxY.toFixed(3)} tip=${fmt(s.tip)}`);
}
