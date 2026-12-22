// 3D: построение этажа из стен и проёмов, свет, макет и прогулка от первого лица.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export const DOOR_H = 2.1;
const FLOORS = ['wood', 'tile', 'stone', 'carpet'];

// ---- процедурные текстуры ----
function tex(draw, m) {
  const c = document.createElement('canvas'); c.width = c.height = 512; draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / m, 1 / m); t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace; return t;
}
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const noise = (g, n, a) => { for (let i = 0; i < n; i++) { g.fillStyle = `rgba(${rnd() < .5 ? '0,0,0' : '255,255,255'},${a * rnd()})`; g.fillRect(rnd() * 512, rnd() * 512, 2, 2); } };
const TEX = {
  wood: () => tex(g => {
    for (let r = 0; r < 8; r++) { let x = -rnd() * 300; while (x < 512) { const l = 260 + rnd() * 120, k = rnd() * 22; for (const d of [0, 512]) { g.fillStyle = `rgb(${190 + k},${160 + k},${126 + k * .9})`; g.fillRect(x + (x < 0 ? d : 0), r * 64, l, 64); } g.fillStyle = 'rgba(70,40,15,.45)'; g.fillRect(x, r * 64, 1.5, 64); x += l; } g.fillStyle = 'rgba(70,40,15,.4)'; g.fillRect(0, r * 64, 512, 1.5); }
    for (let i = 0; i < 420; i++) { g.fillStyle = `rgba(95,58,24,${.10 * rnd()})`; g.fillRect(rnd() * 512, rnd() * 512, 60 + rnd() * 160, 1); }
  }, 1.3),
  tile: () => tex(g => { g.fillStyle = '#a9adad'; g.fillRect(0, 0, 512, 512); for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { const k = rnd() * 6; g.fillStyle = `rgb(${220 + k},${223 + k},${222 + k})`; g.fillRect(i * 256 + 2, j * 256 + 2, 252, 252); } noise(g, 1500, .05); }, 1.2),
  stone: () => tex(g => { g.fillStyle = '#b4b3ad'; g.fillRect(0, 0, 512, 512); noise(g, 9000, .1); }, 2),
  carpet: () => tex(g => { g.fillStyle = '#8b8f97'; g.fillRect(0, 0, 512, 512); noise(g, 26000, .22); }, 1)
};
let MAT;
function mats() {
  if (MAT) return MAT;
  const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: .92, ...o });
  MAT = { wall: std('#f6f5f2'), top: std('#1b1c1e'), base: std('#ffffff'), door: std('#b08d68', { roughness: .6 }), frame: std('#fbfbf9', { roughness: .5 }), metal: std('#8d9196', { roughness: .35, metalness: .7 }), ceil: std('#fafaf8', { side: THREE.DoubleSide }), sill: std('#c9c6bf'), woodD: std('#8a6545', { roughness: .6 }), woodL: std('#c39a6b', { roughness: .55 }), white: std('#fbfbfa', { roughness: .35 }), front: std('#dfe3e4', { roughness: .45 }), linen: std('#e9e4da'), fabric: std('#6f7f91'), dark: std('#2b2d30', { roughness: .4 }), stoneT: std('#5d6063', { roughness: .35 }), shade: std('#cfd6d9', { roughness: .3 }),
    glass: new THREE.MeshStandardMaterial({ color: '#bfe0ee', transparent: true, opacity: .22, roughness: .05, depthWrite: false, side: THREE.DoubleSide }) };
  for (const k of FLOORS) MAT[k] = std('#fff', { map: TEX[k](), roughness: k === 'tile' ? .45 : .85 });
  return MAT;
}

// ---- накопитель геометрии по материалам ----
class Bag {
  constructor() { this.m = {}; }
  quad(mat, p, n, uv) { const b = this.m[mat] ||= { p: [], n: [], u: [] }; for (const k of [0, 1, 2, 0, 2, 3]) { b.p.push(...p[k]); b.n.push(...n); b.u.push(...uv[k]); } }
  // короб в осях стены: s вдоль, v поперёк, y вверх
  box(mat, F, s0, s1, v0, v1, y0, y1, topMat) {
    if (s1 - s0 < 1e-3 || v1 - v0 < 1e-4 || y1 - y0 < 1e-3) return;
    const P = (s, v, y) => [F.x + F.ux * s - F.uy * v, y, F.y + F.uy * s + F.ux * v], N = (s, v) => [F.ux * s - F.uy * v, 0, F.uy * s + F.ux * v];
    const q = (a, b, c, d, n, m, uw) => this.quad(m || mat, [a, b, c, d], n, [[0, y0], [uw, y0], [uw, y1], [0, y1]]);
    q(P(s0, v1, y0), P(s1, v1, y0), P(s1, v1, y1), P(s0, v1, y1), N(0, 1), null, s1 - s0);
    q(P(s1, v0, y0), P(s0, v0, y0), P(s0, v0, y1), P(s1, v0, y1), N(0, -1), null, s1 - s0);
    q(P(s1, v1, y0), P(s1, v0, y0), P(s1, v0, y1), P(s1, v1, y1), N(1, 0), null, v1 - v0);
    q(P(s0, v0, y0), P(s0, v1, y0), P(s0, v1, y1), P(s0, v0, y1), N(-1, 0), null, v1 - v0);
    q(P(s0, v1, y1), P(s1, v1, y1), P(s1, v0, y1), P(s0, v0, y1), [0, 1, 0], topMat, s1 - s0);
    if (y0 > .01) q(P(s0, v0, y0), P(s1, v0, y0), P(s1, v1, y0), P(s0, v1, y0), [0, -1, 0], null, s1 - s0);
  }
  oval(mat, F, cs, cv, rs, rv, y0, y1, topMat) {
    const n = 18, P = (i, y) => { const a = i / n * 2 * Math.PI, s = cs + rs * Math.cos(a), v = cv + rv * Math.sin(a); return [F.x + F.ux * s - F.uy * v, y, F.y + F.uy * s + F.ux * v]; }, uv = [[0, 0], [1, 0], [1, 1], [0, 1]], C = [F.x + F.ux * cs - F.uy * cv, y1, F.y + F.uy * cs + F.ux * cv];
    for (let i = 0; i < n; i++) { const a = (i + .5) / n * 2 * Math.PI, ns = Math.cos(a), nv = Math.sin(a), N = [F.ux * ns - F.uy * nv, 0, F.uy * ns + F.ux * nv]; this.quad(mat, [P(i + 1, y0), P(i, y0), P(i, y1), P(i + 1, y1)], N, uv); this.quad(topMat || mat, [P(i + 1, y1), P(i, y1), C, C], [0, 1, 0], uv); }
  }
  build(group, y) {
    const M = mats();
    for (const k in this.m) {
      const b = this.m[k], g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(b.u, 2));
      const me = new THREE.Mesh(g, M[k]); me.position.y = y; me.name = k; me.castShadow = k !== 'glass'; me.receiveShadow = k !== 'glass'; group.add(me);
    }
  }
}

// объединение ячеек сетки в прямоугольники
function rects(R, test, cb) {
  const { w, h } = R, done = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const p = j * w + i, k = done[p] ? 0 : test(p); if (!k) continue;
    let e = i + 1; while (e < w && !done[j * w + e] && test(j * w + e) === k) e++;
    let f = j + 1; out: for (; f < h; f++) for (let x = i; x < e; x++) if (done[f * w + x] || test(f * w + x) !== k) break out;
    for (let y = j; y < f; y++) for (let x = i; x < e; x++) done[y * w + x] = 1;
    cb(k, R.ox + i * R.cs, R.oy + j * R.cs, R.ox + e * R.cs, R.oy + f * R.cs);
  }
}

export function frameOf(q, m) {
  const x1 = q.x1 * m, y1 = q.y1 * m, l = Math.hypot(q.x2 - q.x1, q.y2 - q.y1) * m || 1e-6;
  return { x: x1, y: y1, ux: (q.x2 - q.x1) * m / l, uy: (q.y2 - q.y1) * m / l, l, t: q.t * m };
}

// f: этаж {walls, mpp, height, ...}; R: rooms(); roomMat(room)->имя материала
// ---- мебель: простые объёмы. Локально: s вдоль ширины, v от спинки к лицу ----
function furnish(bag, o, m, H, solids) {
  const w = o.w * m, d = o.d * m, x = o.x * m, y = o.y * m, F = [{ x: x - w / 2, y: y - d / 2, ux: 1, uy: 0 }, { x: x + d / 2, y: y - w / 2, ux: 0, uy: 1 }, { x: x + w / 2, y: y + d / 2, ux: -1, uy: 0 }, { x: x - d / 2, y: y + w / 2, ux: 0, uy: -1 }][o.rot % 4];
  const B = (mt, a, b, c, e, y0, y1, top) => bag.box(mt, F, a, b, c, e, y0, y1, top), O = (mt, cs, cv, rs, rv, y0, y1, top) => bag.oval(mt, F, cs, cv, rs, rv, y0, y1, top); let h = .8;
  const legs = (t, k = .05) => { for (const a of [.03, w - .03 - k]) for (const c of [.03, d - .03 - k]) B('woodD', a, a + k, c, c + k, 0, t); };
  switch (o.type) {
    case 'bed': { h = .55; B('woodD', 0, w, 0, .06, 0, 1); B('woodD', 0, w, .06, d, .08, .3); B('linen', .03, w - .03, .08, d - .03, .3, .52); B('fabric', .02, w - .02, d * .36, d - .01, .3, .55); const n = w > 1.25 ? 2 : 1, g = .08, pw = (w - g * (n + 1)) / n; for (let i = 0; i < n; i++) B('white', g + i * (pw + g), g + i * (pw + g) + pw, .12, .5, .52, .63); break; }
    case 'sofa': { h = .75; const a = Math.min(.2, w * .12); B('fabric', 0, w, 0, d, .1, .42); B('fabric', 0, w, 0, .22, .42, .82); B('fabric', 0, a, .22, d, .42, .6); B('fabric', w - a, w, .22, d, .42, .6); const n = Math.max(1, Math.round((w - 2 * a) / .75)), q = (w - 2 * a) / n; for (let i = 0; i < n; i++) B('linen', a + i * q + .015, a + (i + 1) * q - .015, .22, d - .02, .42, .5); break; }
    case 'table': h = Math.min(w, d) < .6 && Math.max(w, d) < 1.1 ? .45 : .75; B('woodL', 0, w, 0, d, h - .04, h); legs(h - .04); break;
    case 'chair': h = .5; B('woodL', 0, w, 0, d, .42, .46); legs(.42, .04); B('woodL', 0, w, 0, .04, .46, .9); break;
    case 'wardrobe': { h = Math.min(2.2, H - .1); B('white', 0, w, 0, d - .02, 0, h); const n = Math.max(1, Math.round(w / .55)); for (let i = 0; i < n; i++) { B('front', w * i / n + .006, w * (i + 1) / n - .006, d - .02, d, .06, h - .02); B('metal', w * (i + (i % 2 ? .1 : .9)) / n - .01, w * (i + (i % 2 ? .1 : .9)) / n + .01, d, d + .025, .95, 1.15); } break; }
    case 'counter': { h = .9; B('white', 0, w, 0, d - .04, .1, .86); B('dark', .02, w - .02, .02, d - .1, 0, .1); B('stoneT', 0, w, 0, d, .86, .9); const n = Math.max(1, Math.round(w / .6)); for (let i = 0; i < n; i++) { B('front', w * i / n + .005, w * (i + 1) / n - .005, d - .04, d - .02, .12, .85); B('metal', w * (i + .3) / n, w * (i + .7) / n, d - .02, d, .77, .785); } break; }
    case 'stove': h = .9; B('white', 0, w, 0, d - .02, 0, .89); B('dark', .02, w - .02, .02, d - .03, .89, .905); B('dark', .05, w - .05, d - .02, d, .2, .7); for (const a of [.3, .7]) for (const c of [.3, .7]) O('metal', w * a, d * c, w * .13, d * .13, .905, .915); break;
    case 'sink': h = .85; if (o.over) { O('white', w / 2, d / 2, w * .46, d * .44, .9, .93, 'shade'); } else { B('white', w * .38, w * .62, 0, d * .4, 0, .72); B('white', 0, w, 0, d, .72, .85); O('shade', w / 2, d * .56, w * .36, d * .32, .85, .853); } B('metal', w / 2 - .015, w / 2 + .015, .03, .17, o.over ? 1.05 : .98, o.over ? 1.08 : 1.01); B('metal', w / 2 - .015, w / 2 + .015, .03, .06, .85, 1.08); break;
    case 'toilet': h = .75; B('white', w * .06, w * .94, 0, d * .27, .38, .8); O('white', w / 2, d * .62, w * .36, d * .34, 0, .38); O('white', w / 2, d * .62, w * .46, d * .38, .36, .43, 'linen'); break;
    case 'bath': h = .58; B('white', 0, w, 0, .07, 0, .58); B('white', 0, w, d - .07, d, 0, .58); B('white', 0, .08, .07, d - .07, 0, .58); B('white', w - .08, w, .07, d - .07, 0, .58); B('shade', .08, w - .08, .07, d - .07, .1, .16); B('metal', .06, .1, d / 2 - .02, d / 2 + .02, .58, .74); break;
    case 'shower': h = 2; B('white', 0, w, 0, d, 0, .1, 'shade'); B('glass', 0, w, d - .012, d, .1, 2); B('glass', w - .012, w, 0, d, .1, 2); B('metal', w * .5 - .012, w * .5 + .012, .02, .045, 1, 2.1); B('metal', w * .5 - .1, w * .5 + .1, .05, .25, 2.08, 2.1); break;
    case 'stairs': { const n = o.n || 10, r = Math.min(.18, H / n), q = d / n; for (let i = 0; i < n; i++) B('woodL', 0, w, i * q, (i + 1) * q, 0, r * (n - i)); return; }
  }
  if (h > .3) solids.push({ F, a: 0, b: w, ht: d / 2, vc: d / 2 });
}

export function buildFloor(f, R, roomMat, y0, under, objs = []) {
  const g = new THREE.Group(), bag = new Bag(), H = f.height, solids = [];
  for (const q of f.walls) {
    const F = frameOf(q, f.mpp), ht = F.t / 2, H = q.low ? Math.min(1, f.height) : f.height;
    const ops = q.ops.map(o => ({ ...o, a: Math.max(0, (o.s - o.len / 2) * f.mpp), b: Math.min(F.l, (o.s + o.len / 2) * f.mpp) })).filter(o => o.b - o.a > .05).sort((a, b) => a.a - b.a);
    if (under) bag.box('wall', F, 0, F.l, -ht, ht, -under, 0);
    let s = 0;
    const solid = (a, b) => { if (b - a < .002) return; bag.box('wall', F, a, b, -ht, ht, 0, H, 'top'); bag.box('base', F, a, b, -ht - .012, ht + .012, 0, .08); solids.push({ F, a, b, ht }); };
    for (const o of ops) {
      if (o.a < s) o.a = s; if (o.b <= o.a) continue;
      solid(s, o.a); s = o.b; const w = o.b - o.a;
      if (o.type === 'window') {
        const sill = Math.min(o.sill ?? .9, H - .4), top = Math.min(H - .1, Math.max(sill + .3, o.top ?? 2.2));
        bag.box('wall', F, o.a, o.b, -ht, ht, 0, sill); bag.box('wall', F, o.a, o.b, -ht, ht, top, H, 'top'); if (sill > .1) bag.box('base', F, o.a, o.b, -ht - .012, ht + .012, 0, .08);
        bag.box('sill', F, o.a, o.b, -ht - .04, ht + .04, sill, sill + .03);
        const d = .03, k = .055, n = Math.max(1, Math.round(w / .9));
        bag.box('frame', F, o.a, o.b, -d, d, sill + .03, sill + .03 + k); bag.box('frame', F, o.a, o.b, -d, d, top - k, top);
        for (let i = 0; i <= n; i++) { const c = o.a + (w - k) * i / n; bag.box('frame', F, c, c + k, -d, d, sill + .03, top); }
        bag.box('glass', F, o.a, o.b, -.004, .004, sill + .03, top); solids.push({ F, a: o.a, b: o.b, ht });
      } else {
        if (q.low) continue; const top = Math.min(H - .05, o.top ?? DOOR_H); bag.box('wall', F, o.a, o.b, -ht, ht, top, H, 'top');
        if (o.type === 'door') {
          const k = .05, e = ht + .01; bag.box('frame', F, o.a, o.a + k, -e, e, 0, top); bag.box('frame', F, o.b - k, o.b, -e, e, 0, top); bag.box('frame', F, o.a, o.b, -e, e, top - k, top);
          const leaf = (hinge, len) => { // открытая створка
            const sd = o.side || 1, a = 80 * Math.PI / 180, dir = hinge ? -1 : 1, hs = hinge ? o.b - k : o.a + k, hv = sd * ht;
            const lx = Math.cos(a) * dir, lv = Math.sin(a) * sd, D = { x: F.x + F.ux * hs - F.uy * hv, y: F.y + F.uy * hs + F.ux * hv, ux: F.ux * lx - F.uy * lv, uy: F.uy * lx + F.ux * lv };
            bag.box('door', D, 0, len, -.02, .02, .01, top - k); for (const v of [[-.06, -.02], [.02, .06]]) bag.box('metal', D, len - .16, len - .05, v[0], v[1], 1, 1.02);
          };
          if (o.double) { leaf(0, w / 2 - k); leaf(1, w / 2 - k); } else leaf(o.hinge || 0, w - 2 * k);
        }
      }
    }
    solid(s, F.l);
  }
  for (const o of objs) furnish(bag, o.type === 'sink' && objs.some(q => q.type === 'counter' && Math.abs(q.x - o.x) < (q.rot % 2 ? q.d : q.w) / 2 && Math.abs(q.y - o.y) < (q.rot % 2 ? q.w : q.d) / 2) ? { ...o, over: 1 } : o, f.mpp, H, solids);
  // пол и потолок
  const ceil = new Bag(), up = [0, 1, 0], fq = (b, m, x0, z0, x1, z1, y) => b.quad(m, [[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]], up, [[x0, z1], [x1, z1], [x1, z0], [x0, z0]]);
  if (R) {
    const names = {}; for (const r of R.list) names[r.id] = roomMat(r);
    const area = R.list.reduce((s, r) => s + r.area, 0), closed = area > .2 * (R.x1 - R.x0) * (R.y1 - R.y0);
    if (closed) {
      rects(R, p => { const v = R.g[p]; if (v > 0) return names[v] || 0; if (v !== -1) return 0; for (const d of [1, -1, R.w, -R.w]) if (R.g[p + d] > 0) return names[R.g[p + d]]; return 'stone'; }, (k, ...a) => fq(bag, k, ...a, 0));
      rects(R, p => R.g[p] !== -2 && !R.sky?.has(R.g[p]) ? 1 : 0, (k, ...a) => { fq(ceil, 'ceil', ...a, H); fq(ceil, 'ceil', ...a, H + .12); }); // второй слой не пропускает солнце на стыке
    } else { fq(bag, 'stone', R.x0, R.y0, R.x1, R.y1, 0); fq(ceil, 'ceil', R.x0, R.y0, R.x1, R.y1, H); }
    g.userData.closed = closed;
  }
  bag.build(g, y0); const c = new THREE.Group(); ceil.build(c, y0 - .002); c.name = 'ceiling'; g.add(c); g.userData.ceiling = c;
  g.userData.solids = solids;
  return g;
}

function label(name, area, unit) {
  const c = document.createElement('canvas'), k = c.getContext('2d'), font = '600 40px "Onest",sans-serif'; k.font = font;
  const a = area.toFixed(1).replace('.', ',') + ' ' + unit, w = Math.ceil(Math.max(k.measureText(name).width, k.measureText(a).width)) + 48; c.width = w; c.height = 124;
  k.fillStyle = 'rgba(255,255,255,.94)'; k.beginPath(); k.roundRect(0, 0, w, 124, 14); k.fill(); k.fillStyle = '#17181a'; k.textAlign = 'center'; k.font = font; k.fillText(name, w / 2, 52); k.font = '500 36px "Onest",sans-serif'; k.fillStyle = '#5b5e62'; k.fillText(a, w / 2, 100);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true })); s.userData.asp = w / 124; s.renderOrder = 9; return s;
}

export class Viewer {
  constructor(canvas) {
    this.canvas = canvas; const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1.05;
    const s = this.scene = new THREE.Scene(); s.background = new THREE.Color('#cfdde6'); s.fog = new THREE.Fog('#cfdde6', 60, 260);
    s.add(this.hemi = new THREE.HemisphereLight('#ffffff', '#ece9e4', 1.9)); const fill = this.fill = new THREE.DirectionalLight('#dfe9ff', .7); fill.position.set(3, 2.2, -6); s.add(fill); const fill2 = new THREE.DirectionalLight('#ffffff', .35); fill2.position.set(6, -3, 2); s.add(fill2);
    const sun = this.sun = new THREE.DirectionalLight('#fff1d8', 2.6); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0004; sun.shadow.normalBias = .03; s.add(sun, sun.target);
    const gr = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshStandardMaterial({ color: '#c3c8ca', roughness: 1 })); gr.rotation.x = -Math.PI / 2; gr.position.y = -.05; gr.receiveShadow = true; s.add(gr);
    this.world = new THREE.Group(); s.add(this.world); this.labels = new THREE.Group(); s.add(this.labels);
    this.cam = new THREE.PerspectiveCamera(50, 1, .05, 600); this.orbit = new OrbitControls(this.cam, canvas); this.orbit.enableDamping = true; this.orbit.maxPolarAngle = 1.5; this.orbit.addEventListener('change', () => this.dirty = 1);
    this.mode = 'orbit'; this.eye = 1.65; this.p = { x: 0, z: 0, yaw: 0, pitch: 0 }; this.keys = new Set(); this.stick = { x: 0, y: 0 }; this.floors = []; this.cur = 0; this.solids = []; this.dirty = 1; this.on = false; this.bob = 0;
    this.input(); let last = 0; const loop = t => { requestAnimationFrame(loop); const dt = Math.min(.05, (t - last) / 1000); last = t; if (this.on) this.tick(dt); }; if (!window.__noLoop) requestAnimationFrame(loop);
  }
  input() {
    const c = this.canvas, K = this.keys, mv = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'KeyQ', 'KeyE'];
    addEventListener('keydown', e => { if (!this.on || this.mode !== 'walk' || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || e.ctrlKey || e.metaKey) return; if (mv.includes(e.code)) { K.add(e.code); e.preventDefault(); } });
    addEventListener('keyup', e => K.delete(e.code)); addEventListener('blur', () => K.clear());
    let look = null, start = null;
    const turn = (dx, dy, k) => { this.p.yaw -= dx * k; this.p.pitch = Math.max(-1.35, Math.min(1.35, this.p.pitch - dy * k)); this.dirty = 1; };
    c.addEventListener('pointerdown', e => { start = [e.clientX, e.clientY, performance.now()]; if (this.mode !== 'walk') return; look = { id: e.pointerId, x: e.clientX, y: e.clientY }; try { c.setPointerCapture(e.pointerId); } catch { } });
    c.addEventListener('pointermove', e => { if (this.mode !== 'walk') return; if (document.pointerLockElement === c) return turn(e.movementX, e.movementY, .0022); if (look && look.id === e.pointerId) { turn(e.clientX - look.x, e.clientY - look.y, e.pointerType === 'touch' ? .0055 : .004); look.x = e.clientX; look.y = e.clientY; } });
    const up = e => { if (look && look.id === e.pointerId) look = null; }; c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('dblclick', e => { if (this.mode === 'orbit') { const h = this.pick(e); if (h) this.onDrop?.(h.x, h.z); } });
    c.addEventListener('click', e => { if (this.mode === 'orbit' && start && Math.hypot(e.clientX - start[0], e.clientY - start[1]) < 5) { const h = this.pick(e); if (h) this.onPick?.(h.x, h.z); } });
  }
  pick(e) {
    const b = this.canvas.getBoundingClientRect(), v = new THREE.Vector2((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2), r = new THREE.Raycaster(); r.setFromCamera(v, this.cam);
    const pl = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(this.floors[this.cur]?.y || 0)); return r.ray.intersectPlane(pl, new THREE.Vector3());
  }
  // list: [{group, y, h, R, names, off:{x,z}}]
  setWorld(list, cur) {
    this.world.traverse(o => o.geometry?.dispose()); this.world.clear(); this.floors = list; for (const f of list) { f.group.position.set(f.off.x, 0, f.off.z); this.world.add(f.group); }
    this.labels.traverse(o => { if (o.material) { o.material.map?.dispose(); o.material.dispose(); } }); this.labels.clear(); this.setFloor(cur);
    const b = this.bounds(), r = Math.max(b.w, b.d, 6) * .75 + b.top, s = this.sun; s.position.set(b.cx - r * .9, r * 1.5, b.cz + r * .75); s.target.position.set(b.cx, 0, b.cz); Object.assign(s.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: .1, far: r * 4 }); s.shadow.camera.updateProjectionMatrix();
  }
  bounds() {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, top = 3; for (const f of this.floors) if (f.R) { x0 = Math.min(x0, f.R.x0 + f.off.x); x1 = Math.max(x1, f.R.x1 + f.off.x); z0 = Math.min(z0, f.R.y0 + f.off.z); z1 = Math.max(z1, f.R.y1 + f.off.z); top = Math.max(top, f.y + f.h); }
    if (x0 > x1) { x0 = z0 = -4; x1 = z1 = 4; } return { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0, top };
  }
  setFloor(i) {
    this.cur = Math.max(0, Math.min(i, this.floors.length - 1)); const f = this.floors[this.cur]; this.solids = f ? f.group.userData.solids : []; this.labels.clear();
    if (f?.R) for (const r of f.R.list) { if (r.area < 1.2) continue; const s = label(f.names(r), r.area, this.unit || 'm²'); s.position.set(r.x + f.off.x, f.y + .5, r.y + f.off.z); this.labels.add(s); }
    this.show();
  }
  show() {
    const w = this.mode === 'walk';
    this.floors.forEach((f, i) => { f.group.visible = w ? true : i <= this.cur; f.group.userData.ceiling.visible = w || i < this.cur; }); this.labels.visible = !w && this.showLabels !== false;
    this.orbit.enabled = !w; this.cam.fov = w ? 72 : 42; this.cam.updateProjectionMatrix(); this.scene.fog.near = w ? 40 : 200; this.scene.fog.far = w ? 200 : 700; this.hemi.intensity = w ? 2.1 : 1.6; this.dirty = 1;
  }
  setMode(m) { this.mode = m; this.keys.clear(); this.stick.x = this.stick.y = 0; if (m !== 'walk' && document.pointerLockElement) document.exitPointerLock(); this.show(); if (m === 'orbit') this.frame(); }
  frame(top) {
    const b = this.bounds(), asp = this.cam.aspect || 1, y = this.floors[this.cur]?.y || 0; let d = Math.max(b.d * 1.25, b.w / Math.min(asp, 1.7) * 1.1, 5) * 1.36 + 1.8 + y * 1.1; if (this.roomy) d *= 1.14;
    this.orbit.target.set(b.cx, y * .5 + .4, b.cz); this.cam.position.set(b.cx + (top ? 0 : -d * .2), y + d * (top ? 1.05 : .98), b.cz + (top ? .01 : d * .46)); this.orbit.update(); this.dirty = 1;
  }
  place(x, z, yaw) { const f = this.floors[this.cur]; this.p.x = x; this.p.z = z; if (yaw != null) this.p.yaw = yaw; this.p.pitch = 0; if (f) this.collide(); this.dirty = 1; }
  collide() {
    const f = this.floors[this.cur], r = .22; if (!f) return; let x = this.p.x - f.off.x, z = this.p.z - f.off.z;
    for (let n = 0; n < 4; n++) for (const { F, a, b, ht, vc = 0 } of this.solids) {
      const dx = x - F.x, dz = z - F.y, s = dx * F.ux + dz * F.uy, v = dz * F.ux - dx * F.uy - vc; if (s < a - r || s > b + r || Math.abs(v) > ht + r) continue;
      const cs = Math.max(a, Math.min(b, s)), cv = Math.max(-ht, Math.min(ht, v)); let ns = s, nv = v; const ex = s - cs, ey = v - cv, d = Math.hypot(ex, ey);
      if (d > r) continue; if (d > 1e-6) { ns = cs + ex / d * r; nv = cv + ey / d * r; } else { const o = [ht - v, v + ht, b - s, s - a], k = o.indexOf(Math.min(...o)); if (k === 0) nv = ht + r; else if (k === 1) nv = -ht - r; else if (k === 2) ns = b + r; else ns = a - r; }
      nv += vc; x = F.x + F.ux * ns - F.uy * nv; z = F.y + F.uy * ns + F.ux * nv;
    }
    this.p.x = x + f.off.x; this.p.z = z + f.off.z;
  }
  tick(dt) {
    if (this.mode === 'walk') {
      const K = this.keys, k = (a, b) => (K.has(a) || K.has(b) ? 1 : 0); let fw = k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown') - this.stick.y, st = k('KeyD', '_') - k('KeyA', '_') + this.stick.x; const rot = k('ArrowLeft', 'KeyQ') - k('ArrowRight', 'KeyE');
      if (rot) { this.p.yaw += rot * 1.9 * dt; this.dirty = 1; }
      const l = Math.hypot(fw, st);
      if (l > .05) { const v = (k('ShiftLeft', 'ShiftRight') ? 3.6 : 1.9) * Math.min(1, l) / l * dt, s = Math.sin(this.p.yaw), c = Math.cos(this.p.yaw), n = Math.ceil(v * l / .08) || 1; for (let i = 0; i < n; i++) { this.p.x += (-s * fw + c * st) * v / n; this.p.z += (-c * fw - s * st) * v / n; this.collide(); } this.bob += dt * 9; this.dirty = 1; }
      const f = this.floors[this.cur]; this.cam.position.set(this.p.x, (f?.y || 0) + Math.min(this.eye, (f?.h || 3) - .15) + (this.calm ? 0 : Math.sin(this.bob) * .012), this.p.z); this.cam.rotation.set(this.p.pitch, this.p.yaw, 0, 'YXZ');
      if (this.dirty) this.onMove?.();
    } else {
      this.orbit.update(); const d = this.cam.position.distanceTo(this.orbit.target); if (this.dirty) for (const s of this.labels.children) { const h = Math.max(.2, d * (this.cam.aspect < 1 ? .04 : .046)); s.scale.set(h * s.userData.asp, h, 1); }
    }
    if (this.dirty) { this.dirty = 0; this.r.render(this.scene, this.cam); }
  }
  size() { const b = this.canvas.parentElement.getBoundingClientRect(); if (!b.width || !b.height) return; this.r.setPixelRatio(Math.min(devicePixelRatio, 2)); this.r.setSize(b.width, b.height, false); this.cam.aspect = b.width / b.height; this.cam.updateProjectionMatrix(); this.dirty = 1; }
  shot() { this.dirty = 1; this.tick(0); return new Promise(r => this.canvas.toBlob(r, 'image/png')); }
  async glb() {
    const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js'); const v = this.floors.map(f => [f.group.visible, f.group.userData.ceiling.visible]); for (const f of this.floors) { f.group.visible = true; f.group.userData.ceiling.visible = true; }
    try { return new Blob([await new GLTFExporter().parseAsync(this.world, { binary: true })], { type: 'model/gltf-binary' }); } finally { this.floors.forEach((f, i) => { f.group.visible = v[i][0]; f.group.userData.ceiling.visible = v[i][1]; }); }
  }
}
