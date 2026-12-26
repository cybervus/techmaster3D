// 3D: построение этажа из стен и проёмов, свет, макет и прогулка от первого лица.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { ITEM, OPS, SLAB, itemFrame, itemH, itemZ, wallH, spiral, lstair, spiralAt, stairsOf, isCam, fovPoly } from './items.js?v=ff4eaee6';

export const DOOR_H = 2.1;
export const FLOORS = ['wood', 'wood2', 'tile', 'marble', 'stone', 'carpet'];

// ---- процедурные текстуры ----
function tex(draw, m) {
  const c = document.createElement('canvas'); c.width = c.height = 512; draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / m, 1 / m); t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace; return t;
}
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const noise = (g, n, a) => { for (let i = 0; i < n; i++) { g.fillStyle = `rgba(${rnd() < .5 ? '0,0,0' : '255,255,255'},${a * rnd()})`; g.fillRect(rnd() * 512, rnd() * 512, 2, 2); } };
const planks = (g, R, G, B) => {
    for (let r = 0; r < 8; r++) { let x = -rnd() * 300; while (x < 512) { const l = 260 + rnd() * 120, k = rnd() * 22; for (const d of [0, 512]) { g.fillStyle = `rgb(${R + k},${G + k},${B + k * .9})`; g.fillRect(x + (x < 0 ? d : 0), r * 64, l, 64); } g.fillStyle = 'rgba(70,40,15,.45)'; g.fillRect(x, r * 64, 1.5, 64); x += l; } g.fillStyle = 'rgba(70,40,15,.4)'; g.fillRect(0, r * 64, 512, 1.5); }
    for (let i = 0; i < 420; i++) { g.fillStyle = `rgba(95,58,24,${.10 * rnd()})`; g.fillRect(rnd() * 512, rnd() * 512, 60 + rnd() * 160, 1); }
};
const TEX = {
  wood: () => tex(g => planks(g, 190, 160, 126), 1.3), wood2: () => tex(g => planks(g, 112, 78, 54), 1.3),
  marble: () => tex(g => { g.fillStyle = '#e9e8e4'; g.fillRect(0, 0, 512, 512); for (let i = 0; i < 16; i++) { g.strokeStyle = `rgba(110,112,118,${.08 + rnd() * .2})`; g.lineWidth = .6 + rnd() * 2.4; g.beginPath(); let x = rnd() * 512, y = rnd() * 512; g.moveTo(x, y); for (let k = 0; k < 7; k++) { x += 30 + rnd() * 60; y += (rnd() - .35) * 90; g.lineTo(x, y); } g.stroke(); } g.strokeStyle = '#c4c3be'; g.lineWidth = 2; g.strokeRect(0, 0, 512, 512); }, 1.2),
  tile: () => tex(g => { g.fillStyle = '#a9adad'; g.fillRect(0, 0, 512, 512); for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { const k = rnd() * 6; g.fillStyle = `rgb(${220 + k},${223 + k},${222 + k})`; g.fillRect(i * 256 + 2, j * 256 + 2, 252, 252); } noise(g, 1500, .05); }, 1.2),
  stone: () => tex(g => { g.fillStyle = '#b4b3ad'; g.fillRect(0, 0, 512, 512); noise(g, 9000, .1); }, 2),
  carpet: () => tex(g => { g.fillStyle = '#8b8f97'; g.fillRect(0, 0, 512, 512); noise(g, 26000, .22); }, 1)
};
let MAT;
function mats() {
  if (MAT) return MAT;
  const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: .92, ...o });
  MAT = { wall: std('#f6f5f2'), top: std('#1b1c1e'), base: std('#ffffff'), door: std('#b08d68', { roughness: .6 }), frame: std('#fbfbf9', { roughness: .5 }), metal: std('#8d9196', { roughness: .35, metalness: .7 }), ceil: std('#fafaf8', { side: THREE.DoubleSide }), sill: std('#c9c6bf'), woodD: std('#8a6545', { roughness: .6 }), woodL: std('#c39a6b', { roughness: .55 }), white: std('#fbfbfa', { roughness: .35 }), front: std('#dfe3e4', { roughness: .45 }), linen: std('#e9e4da'), fabric: std('#6f7f91'), dark: std('#2b2d30', { roughness: .4 }), stoneT: std('#5d6063', { roughness: .35 }), shade: std('#cfd6d9', { roughness: .3 }), art: std('#c8714a'), screen: std('#0d1014', { roughness: .15 }), mirror: std('#dfe9ee', { roughness: .08, metalness: .55 }), glow: std('#fff6e0', { emissive: '#ffdf9e', emissiveIntensity: .7 }), leaf: std('#4f7d47', { side: THREE.DoubleSide }), leaf2: std('#6b9a55'), soil: std('#4a382b'), fov: new THREE.MeshBasicMaterial({ color: '#e5261f', transparent: true, opacity: .2, depthWrite: false, side: THREE.DoubleSide }), fov2: new THREE.MeshBasicMaterial({ color: '#e5261f', transparent: true, opacity: .07, depthWrite: false, side: THREE.DoubleSide }),
    glass: new THREE.MeshStandardMaterial({ color: '#bfe0ee', transparent: true, opacity: .22, roughness: .05, depthWrite: false, side: THREE.DoubleSide }) };
  for (const k of FLOORS) MAT[k] = std('#fff', { map: TEX[k](), roughness: k === 'tile' ? .45 : .85 });
  return MAT;
}
const tinted = k => mats()[k] ||= new THREE.MeshStandardMaterial({ color: k.slice(1), roughness: .85 }); // '~#rrggbb'

// ---- накопитель геометрии по материалам ----
class Bag {
  constructor() { this.m = {}; }
  quad(mat, p, n, uv) { const b = this.m[mat] ||= { p: [], n: [], u: [] }; for (const k of [0, 1, 2, 0, 2, 3]) { b.p.push(...p[k]); b.n.push(...n); b.u.push(...uv[k]); } }
  // короб в осях стены: s вдоль, v поперёк, y вверх
  box(mat, F, s0, s1, v0, v1, y0, y1, topMat, sides) { // sides(s0, s1, y0, y1, грань) рисует боковые грани сам
    if (s1 - s0 < 1e-3 || v1 - v0 < 1e-4 || y1 - y0 < 1e-3) return;
    const P = (s, v, y) => [F.x + F.ux * s - F.uy * v, y, F.y + F.uy * s + F.ux * v], N = (s, v) => [F.ux * s - F.uy * v, 0, F.uy * s + F.ux * v];
    const q = (a, b, c, d, n, m, uw) => this.quad(m || mat, [a, b, c, d], n, [[0, y0], [uw, y0], [uw, y1], [0, y1]]);
    const A = (a, b, m) => q(P(a, v1, y0), P(b, v1, y0), P(b, v1, y1), P(a, v1, y1), N(0, 1), m, b - a), B = (a, b, m) => q(P(b, v0, y0), P(a, v0, y0), P(a, v0, y1), P(b, v0, y1), N(0, -1), m, b - a);
    if (sides) for (const [R, D] of [[sides[0], A], [sides[1], B]]) for (const [a, b, m] of R) { const x = Math.max(a, s0), y = Math.min(b, s1); if (y - x > 1e-4) D(x, y, m); } else { A(s0, s1); B(s0, s1); }
    q(P(s1, v1, y0), P(s1, v0, y0), P(s1, v0, y1), P(s1, v1, y1), N(1, 0), null, v1 - v0);
    q(P(s0, v0, y0), P(s0, v1, y0), P(s0, v1, y1), P(s0, v0, y1), N(-1, 0), null, v1 - v0);
    q(P(s0, v1, y1), P(s1, v1, y1), P(s1, v0, y1), P(s0, v0, y1), [0, 1, 0], topMat, s1 - s0);
    if (y0 > .01) q(P(s0, v0, y0), P(s1, v0, y0), P(s1, v1, y0), P(s0, v1, y0), [0, -1, 0], null, s1 - s0);
  }
  // призма по выпуклому контуру [[x, z], ...]
  prism(mat, P, y0, y1, topMat) {
    let a = 0; P.forEach((p, i) => { const q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; }); if (a > 0) P = [...P].reverse(); const uv = [[0, 0], [1, 0], [1, 1], [0, 1]], h = p => p[2] || 0; // p[2] - подъём точки, для наклонных поручней
    for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l > 1e-5) this.quad(mat, [[p[0], y0 + h(p), p[1]], [q[0], y0 + h(q), q[1]], [q[0], y1 + h(q), q[1]], [p[0], y1 + h(p), p[1]]], [-(q[1] - p[1]) / l, 0, (q[0] - p[0]) / l], uv); }
    for (let i = 1; i < P.length - 1; i += 2) { const q = [P[0], P[i], P[i + 1], P[i + 2] || P[i + 1]], t = q.map(p => [p[0], p[1]]); this.quad(topMat || mat, q.map(p => [p[0], y1 + h(p), p[1]]), [0, 1, 0], t); this.quad(mat, [...q].reverse().map(p => [p[0], y0 + h(p), p[1]]), [0, -1, 0], t); }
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
      const me = new THREE.Mesh(g, M[k] || tinted(k)); me.position.y = y; me.name = k; me.castShadow = me.receiveShadow = k !== 'glass' && !k.startsWith('fov'); if (k.startsWith('fov')) me.renderOrder = 6; group.add(me);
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

// ---- мебель: простые объёмы. Локально: s вдоль ширины, v от спинки к лицу ----
const MAIN = { bed: 'fabric', sofa: 'fabric', armchair: 'fabric', table: 'woodL', chair: 'woodL', wardrobe: 'front', dresser: 'front', night: 'woodL', bookcase: 'woodL', counter: 'front', wcab: 'front', fridge: 'metal', picture: 'art', rug: 'fabric', curtain: 'linen', lamp: 'linen', pendant: 'linen', column: 'wall', stairs: 'woodL', wshelf: 'woodL', shower: 'metal', tv: 'dark', mirror: 'metal' };
export const canTint = t => t in MAIN;
// ступени круглой лестницы с перилами
function stair(bag, o, m, H) {
  const S = spiral(o, m), { F, R, wd, rm, A, L } = S, n = o.n || 28, T = H + SLAB, W = (s, v) => { if (o.flip) v = F.d - v; return [F.x + F.ux * s - F.uy * v, F.y + F.uy * s + F.ux * v]; };
  const at = (u, k) => { const r = R - k; if (u <= A) return W(F.w - u, R - r); if (u >= L - A) return W(R + u - (L - A), R + r); const a = (u - A) / rm; return W(R - r * Math.sin(a), R - r * Math.cos(a)); };
  const up = (u, k) => [...at(u, k), T * u / L];
  for (let i = 0; i < n; i++) {
    const a = L * i / n, b = L * (i + 1) / n, y = T * (i + 1) / n, y0 = Math.max(0, y - .34), cut = [a, ...[A, L - A].filter(c => c > a + .01 && c < b - .01), b];
    for (let j = 0; j + 1 < cut.length; j++) { const p = cut[j], q = cut[j + 1]; bag.prism('white', [at(p, 0), at(q, 0), at(q, wd), at(p, wd)], y0, y - .04); bag.prism('woodL', [at(p, -.0), at(q, 0), at(q, wd), at(p, wd)], y - .04, y); for (const k of [.05, wd - .05]) bag.prism('woodD', [up(p, k - .025), up(q, k - .025), up(q, k + .025), up(p, k + .025)], T / 2 / n + .88, T / 2 / n + .94); }
    const c = (a + b) / 2, e = .012; for (const k of [.05, wd - .05]) bag.prism('metal', [at(c - e, k - e), at(c + e, k - e), at(c + e, k + e), at(c - e, k + e)], y, y + .88);
  }
}
// угловая лестница: марш вдоль s у передней стороны, площадка в углу, второй марш к задней
function angled(bag, o, m, H) {
  const { F, wd, a, b, k } = lstair(o, m), n = o.n || 28, T = H + SLAB, W = (s, v, h = 0) => [F.x + F.ux * s - F.uy * v, F.y + F.uy * s + F.ux * v, h], n1 = Math.max(1, Math.round(n * k)), n2 = Math.max(1, n - n1), D = F.d;
  const box = (s0, s1, v0, v1, y) => { const P = [W(s0, v0), W(s1, v0), W(s1, v1), W(s0, v1)]; bag.prism('white', P, Math.max(0, y - .34), y - .04); bag.prism('woodL', P, y - .04, y); };
  const rail = (s0, v0, s1, v1, h0, h1) => { const l = Math.hypot(s1 - s0, v1 - v0), e = .025, x = (v1 - v0) / l * e, y = (s1 - s0) / l * e; bag.prism('woodD', [W(s0 - x, v0 - y, h0), W(s1 - x, v1 - y, h1), W(s1 + x, v1 + y, h1), W(s0 + x, v0 + y, h0)], .9, .96); const c = Math.max(1, Math.round(l / .5)); for (let i = 0; i <= c; i++) { const s = s0 + (s1 - s0) * i / c, v = v0 + (v1 - v0) * i / c, h = h0 + (h1 - h0) * i / c; bag.prism('metal', [W(s - .012, v - .012), W(s + .012, v - .012), W(s + .012, v + .012), W(s - .012, v + .012)], h, h + .9); } };
  for (let i = 0; i < n1; i++) box(a * i / n1, a * (i + 1) / n1, b, D, T * k * (i + 1) / n1);
  box(a, F.w, b, D, T * k); for (let i = 0; i < n2; i++) box(a, F.w, b * (n2 - i - 1) / n2, b * (n2 - i) / n2, T * (k + (1 - k) * (i + 1) / n2));
  rail(0, b + .05, a, b + .05, .05, T * k); rail(a + .05, b, a + .05, 0, T * k, T);
}
// зона обзора: веер на полу и лучи от объектива
function zone(bag, f, o) {
  const P = fovPoly(f, o), m = f.mpp, x = o.x * m, y = o.y * m, h = itemZ(o, f.height) + .04; for (let i = 0; i + 1 < P.length; i++) { const [a, b] = [P[i], P[i + 1]]; bag.quad('fov', [[x, .035, y], [a[0], .035, a[1]], [b[0], .035, b[1]], [b[0], .035, b[1]]], [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]]); bag.quad('fov2', [[x, h, y], [a[0], .04, a[1]], [b[0], .04, b[1]], [b[0], .04, b[1]]], [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]]); }
  for (const p of [P[0], P[P.length - 1]]) bag.quad('fov2', [[x, h, y], [p[0], .04, p[1]], [x, .04, y], [x, .04, y]], [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]]);
}
function furnish(bag, o, m, H, solids) {
  const F = itemFrame(o, m), w = F.w, d = F.d, c = ITEM[o.type], z = itemZ(o, H), dh = Math.min(c.h, H), ky = o.type === 'stairs' ? 1 : itemH(o, H) / dh, X = k => o.color && k === MAIN[o.type] ? '~' + o.color : k; let h = c.m === 'f' ? itemH(o, H) : 0;
  const B = (mt, a, b, c, e, y0, y1, top) => bag.box(X(mt), F, a, b, c, e, z + y0 * ky, z + y1 * ky, top && X(top)), O = (mt, cs, cv, rs, rv, y0, y1, top) => bag.oval(X(mt), F, cs, cv, rs, rv, z + y0 * ky, z + y1 * ky, top && X(top));
  const legs = (t, k = .05) => { for (const a of [.03, w - .03 - k]) for (const c of [.03, d - .03 - k]) B('woodD', a, a + k, c, c + k, 0, t); };
  switch (o.type) {
    case 'bed': { B('woodD', 0, w, 0, .06, 0, 1); B('woodD', 0, w, .06, d, .08, .3); B('linen', .03, w - .03, .08, d - .03, .3, .52); B('fabric', .02, w - .02, d * .36, d - .01, .3, .55); const n = w > 1.25 ? 2 : 1, g = .08, pw = (w - g * (n + 1)) / n; for (let i = 0; i < n; i++) B('white', g + i * (pw + g), g + i * (pw + g) + pw, .12, .5, .52, .63); break; }
    case 'sofa': { const a = Math.min(.2, w * .12); B('fabric', 0, w, 0, d, .1, .42); B('fabric', 0, w, 0, .22, .42, .82); B('fabric', 0, a, .22, d, .42, .6); B('fabric', w - a, w, .22, d, .42, .6); const n = Math.max(1, Math.round((w - 2 * a) / .75)), q = (w - 2 * a) / n; for (let i = 0; i < n; i++) B('linen', a + i * q + .015, a + (i + 1) * q - .015, .22, d - .02, .42, .5); break; }
    case 'table': { const T = !o.h && Math.min(w, d) < .6 && Math.max(w, d) < 1.1 ? .45 : .75; B('woodL', 0, w, 0, d, T - .04, T); legs(T - .04); break; }
    case 'chair': B('woodL', 0, w, 0, d, .42, .46); legs(.42, .04); B('woodL', 0, w, 0, .04, .46, .9); break;
    case 'wardrobe': { B('white', 0, w, 0, d - .02, 0, dh); const n = Math.max(1, Math.round(w / .55)); for (let i = 0; i < n; i++) { B('front', w * i / n + .006, w * (i + 1) / n - .006, d - .02, d, .06, dh - .02); B('metal', w * (i + (i % 2 ? .1 : .9)) / n - .01, w * (i + (i % 2 ? .1 : .9)) / n + .01, d, d + .025, .95, 1.15); } break; }
    case 'counter': { B('white', 0, w, 0, d - .04, .1, .86); B('dark', .02, w - .02, .02, d - .1, 0, .1); B('stoneT', 0, w, 0, d, .86, .9); const n = Math.max(1, Math.round(w / .6)); for (let i = 0; i < n; i++) { B('front', w * i / n + .005, w * (i + 1) / n - .005, d - .04, d - .02, .12, .85); B('metal', w * (i + .3) / n, w * (i + .7) / n, d - .02, d, .77, .785); } break; }
    case 'stove': B('white', 0, w, 0, d - .02, 0, .89); B('dark', .02, w - .02, .02, d - .03, .89, .905); B('dark', .05, w - .05, d - .02, d, .2, .7); for (const a of [.3, .7]) for (const c of [.3, .7]) O('metal', w * a, d * c, w * .13, d * .13, .905, .915); break;
    case 'sink': if (o.over) { O('white', w / 2, d / 2, w * .46, d * .44, .9, .93, 'shade'); } else { B('white', w * .38, w * .62, 0, d * .4, 0, .72); B('white', 0, w, 0, d, .72, .85); O('shade', w / 2, d * .56, w * .36, d * .32, .85, .853); } B('metal', w / 2 - .015, w / 2 + .015, .03, .17, o.over ? 1.05 : .98, o.over ? 1.08 : 1.01); B('metal', w / 2 - .015, w / 2 + .015, .03, .06, .85, 1.08); break;
    case 'toilet': B('white', w * .06, w * .94, 0, d * .27, .38, .8); O('white', w / 2, d * .62, w * .36, d * .34, 0, .38); O('white', w / 2, d * .62, w * .46, d * .38, .36, .43, 'linen'); break;
    case 'bath': B('white', 0, w, 0, .07, 0, .58); B('white', 0, w, d - .07, d, 0, .58); B('white', 0, .08, .07, d - .07, 0, .58); B('white', w - .08, w, .07, d - .07, 0, .58); B('shade', .08, w - .08, .07, d - .07, .1, .16); B('metal', .06, .1, d / 2 - .02, d / 2 + .02, .58, .74); break;
    case 'shower': B('white', 0, w, 0, d, 0, .1, 'shade'); B('glass', 0, w, d - .012, d, .1, 2); B('glass', w - .012, w, 0, d, .1, 2); B('metal', w * .5 - .012, w * .5 + .012, .02, .045, 1, 2.1); B('metal', w * .5 - .1, w * .5 + .1, .05, .25, 2.08, 2.1); break;
    case 'stairs': { const n = o.n || 10, r = Math.min(.18, H / n), q = d / n; for (let i = 0; i < n; i++) B('woodL', 0, w, i * q, (i + 1) * q, 0, r * (n - i)); return; }
    case 'armchair': { const a = Math.min(.18, w * .2); B('fabric', 0, w, 0, d, .1, .4); B('fabric', 0, w, 0, .2, .4, .85); B('fabric', 0, a, .2, d, .4, .6); B('fabric', w - a, w, .2, d, .4, .6); B('linen', a + .01, w - a - .01, .2, d - .02, .4, .5); break; }
    case 'dresser': { B('white', 0, w, 0, d - .02, .06, .85, 'woodL'); const n = Math.max(1, Math.round(w / .6)); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const y = .08 + k * .255; B('front', w * i / n + .006, w * (i + 1) / n - .006, d - .02, d, y, y + .245); B('metal', w * (i + .35) / n, w * (i + .65) / n, d, d + .015, y + .19, y + .205); } break; }
    case 'night': B('woodL', 0, w, 0, d - .02, .08, .5); B('white', .02, w - .02, d - .02, d, .1, .28); B('white', .02, w - .02, d - .02, d, .3, .48); break;
    case 'bookcase': { B('woodL', 0, .025, 0, d, 0, 2); B('woodL', w - .025, w, 0, d, 0, 2); B('woodL', 0, w, 0, .012, 0, 2); const C = ['fabric', 'dark', 'woodD', 'linen', 'art', 'metal']; for (let i = 0; i <= 5; i++) { const y = i * .395; B('woodL', .025, w - .025, 0, d, y, y + .025); if (i < 5) for (let x = .04, k = i * 7; x < w - .12 && x < w * (.55 + (i * 37 % 5) * .1); k++) { const q = .025 + (k * 31 % 5) * .006; B(C[k * 5 % 6], x, x + q, .03, d - .06, y + .025, y + .22 + (k * 17 % 6) * .015); x += q + .002; } } break; }
    case 'wcab': { B('white', 0, w, 0, d - .02, 0, .7); const n = Math.max(1, Math.round(w / .5)); for (let i = 0; i < n; i++) { B('front', w * i / n + .005, w * (i + 1) / n - .005, d - .02, d, .005, .695); B('metal', w * (i + (i % 2 ? .12 : .88)) / n - .008, w * (i + (i % 2 ? .12 : .88)) / n + .008, d, d + .02, .05, .2); } break; }
    case 'fridge': B('metal', 0, w, 0, d - .05, .03, 1.9); B('metal', .004, w - .004, d - .045, d, .06, .68); B('metal', .004, w - .004, d - .045, d, .7, 1.89); B('dark', .05, .07, d, d + .03, .35, .62); B('dark', .05, .07, d, d + .03, .78, 1.2); break;
    case 'washer': B('white', 0, w, 0, d - .02, 0, .85); B('dark', w * .2, w * .8, d - .02, d, .2, .62); B('metal', w * .24, w * .76, d, d + .012, .24, .58); B('dark', w * .29, w * .71, d + .012, d + .016, .28, .54); B('shade', .02, w - .02, d - .02, d - .01, .72, .83); break;
    case 'tv': B('dark', 0, w, .02, d, 0, .72); B('screen', .015, w - .015, d, d + .002, .02, .705); break;
    case 'picture': B('woodD', 0, w, 0, d, 0, .6); B('white', .025, w - .025, d, d + .003, .025, .575); B('art', w * .14, w * .86, d + .003, d + .005, .09, .51); break;
    case 'mirror': B('metal', 0, w, 0, d, 0, 1.1); B('mirror', .02, w - .02, d, d + .003, .02, 1.08); break;
    case 'wshelf': { B('woodL', 0, w, 0, d, 0, .03); const C = ['fabric', 'art', 'woodD', 'linen']; for (let i = 0; i < 6; i++) B(C[i % 4], .06 + i * .035, .09 + i * .035, .02, d - .05, .03, .2 + (i * 7 % 4) * .018); O('white', w * .78, d * .5, .05, .05, .03, .17); break; }
    case 'curtain': { const n = Math.max(6, Math.round(w / .09)); B('metal', -.05, w + .05, .04, .06, 2.46, 2.49); for (let i = 0; i < n; i++) if (Math.abs((i + .5) / n - .5) > .2) B('linen', w * i / n, w * (i + 1) / n, i % 2 ? .02 : .05, i % 2 ? .06 : .09, 0, 2.46); break; }
    case 'lamp': O('metal', w / 2, d / 2, w * .35, d * .35, 0, .03); O('metal', w / 2, d / 2, .012, .012, .03, 1.3); O('linen', w / 2, d / 2, w * .5, d * .5, 1.25, 1.6, 'glow'); break;
    case 'pendant': O('metal', w / 2, d / 2, .05, .05, .77, .8); O('dark', w / 2, d / 2, .006, .006, .25, .77); O('linen', w / 2, d / 2, w * .5, d * .5, 0, .26); O('glow', w / 2, d / 2, w * .42, d * .42, -.004, .01); break;
    case 'plant': { O('white', w / 2, d / 2, w * .3, d * .3, 0, .35, 'soil'); O('woodD', w / 2, d / 2, .018, .018, .35, .75); for (let i = 0; i < 14; i++) { const a = i * 2.4, k = .1 + (i * 7 % 5) * .03, y = .55 + i * .047; O(i % 3 ? 'leaf' : 'leaf2', w / 2 + Math.cos(a) * w * k, d / 2 + Math.sin(a) * d * k, w * .19, d * .19, y, y + .06); } break; }
    case 'rug': B('fabric', 0, w, 0, d, .002, .012); B('linen', .12, w - .12, .12, d - .12, .012, .014); B('fabric', .17, w - .17, .17, d - .17, .014, .016); break;
    case 'radiator': { const n = Math.max(3, Math.round(w / .08)); B('white', 0, w, .03, d - .03, .03, .47); for (let i = 0; i < n; i++) B('white', w * i / n + .008, w * (i + 1) / n - .008, .015, d, 0, .5); break; }
    case 'ac': B('white', 0, w, 0, d, .05, .29); B('white', .01, w - .01, 0, d - .03, 0, .05); B('dark', .05, w - .05, d - .05, d - .028, .02, .045); B('metal', w * .82, w * .9, d, d + .002, .2, .215); break;
    case 'camera': B('white', w * .2, w * .8, 0, .02, .02, .12); B('white', w * .4, w * .6, .02, d * .4, .05, .08); B('white', .01, w - .01, d * .3, d, .035, .125); B('dark', .02, w - .02, d, d + .004, .045, .115); break;
    case 'rtable': O('metal', w / 2, d / 2, w * .28, d * .28, 0, .02); O('metal', w / 2, d / 2, .025, .025, .02, .47); O('woodL', w / 2, d / 2, w / 2, d / 2, .47, .5); break;
    case 'piano': { B('dark', 0, w, d * .16, d * .5, .68, .98); O('dark', w * .36, d * .56, w * .36, d * .44, .68, .98); B('white', .06, w - .06, 0, d * .14, .72, .75); B('dark', 0, w, 0, d * .17, .62, .72); for (const [a, c] of [[.08, .2], [w - .16, .2], [w * .34, d * .85]]) B('dark', a, a + .08, c, c + .08, 0, .68); break; }
    case 'fireplace': B('marble', 0, w, 0, d, 0, .12); B('marble', 0, w * .2, 0, d - .04, .12, 1.08); B('marble', w * .8, w, 0, d - .04, .12, 1.08); B('marble', w * .2, w * .8, 0, d - .04, .82, 1.08); B('marble', -.04, w + .04, 0, d, 1.08, 1.2); B('dark', w * .2, w * .8, 0, .06, .12, .82); B('woodD', w * .32, w * .68, .1, .2, .14, .24); B('glow', w * .38, w * .62, .12, .17, .24, .42); break;
    case 'dome': O('white', w / 2, d / 2, w / 2, d / 2, .06, .12); O('dark', w / 2, d / 2, w * .36, d * .36, 0, .06); break;
    case 'sensor': B('white', 0, w, 0, d, 0, .12); B('shade', w * .15, w * .85, d, d + .004, .02, .07); break;
    case 'intercom': B('white', 0, w, 0, d, 0, .17); B('screen', .02, w * .72, d, d + .003, .02, .15); B('metal', w * .8, w * .92, d, d + .003, .06, .11); break;
    case 'cstairs': stair(bag, o, m, H); return;
    case 'lstairs': angled(bag, o, m, H); return;
    case 'billiard': B('woodD', 0, w, 0, d, .62, .8); B('leaf', .1, w - .1, .1, d - .1, .8, .81); for (const [a, b, c, e] of [[0, w, 0, .1], [0, w, d - .1, d], [0, .1, .1, d - .1], [w - .1, w, .1, d - .1]]) B('woodD', a, b, c, e, .8, .85); for (const a of [.12, w - .27]) for (const c of [.12, d - .27]) B('woodD', a, a + .15, c, c + .15, 0, .62); for (let i = 0; i < 9; i++) O(['white', 'art', 'dark', 'fabric'][i % 4], w * (.25 + (i * 7 % 9) * .06), d * (.25 + (i * 4 % 9) * .06), .03, .03, .81, .865); break;
    case 'football': B('woodD', 0, w, 0, d, .6, .9); B('leaf', .06, w - .06, .06, d - .06, .9, .901); legs(.6, .08); for (let i = 0; i < 6; i++) { const a = w * (i + 1) / 7; B('metal', a - .008, a + .008, -.18, d + .18, .93, .946); for (let j = 1; j < 4; j++) B(i % 2 ? 'art' : 'fabric', a - .02, a + .02, d * j / 4 - .03, d * j / 4 + .03, .9, 1.0); } break;
    case 'bowling': { const n = Math.max(1, Math.round(d / 1.7)), q = d / n; for (let i = 0; i < n; i++) { const c = i * q; B('dark', 0, w, c, c + q, 0, .05); B('woodL', 0, w, c + .25, c + q - .25, .05, .09); for (let r = 0; r < 4; r++) for (let j = 0; j <= r; j++) { const x = w - 2.2 + r * .24, y = c + q / 2 + (j - r / 2) * .27; O('white', x, y, .055, .055, .09, .32); O('white', x, y, .032, .032, .32, .47); O('art', x, y, .034, .034, .36, .39); } } h = 0; break; }
    case 'column': B('wall', 0, w, 0, d, 0, dh, z + dh * ky < H - .05 ? 'wall' : 'top'); break;
  }
  if (h > .3 && z < 1.6) solids.push({ F, a: 0, b: w, ht: d / 2, vc: d / 2 });
}

// материалы двух сторон стены: в какую комнату смотрит каждый её отрезок
function sidesOf(F, R, tint) {
  if (!R || !tint) return null; const n = Math.max(1, Math.round(F.l / .06)), e = F.t / 2 + R.cs * 1.6;
  return [e, -e].map(v => { const L = []; for (let i = 0; i < n; i++) { const s = F.l * (i + .5) / n, id = R.at(F.x + F.ux * s - F.uy * v, F.y + F.uy * s + F.ux * v), m = id === -1 ? L.length ? L[L.length - 1][2] : 'wall' : tint(id), p = L[L.length - 1]; if (p && p[2] === m) p[1] = F.l * (i + 1) / n; else L.push([p ? p[1] : 0, F.l * (i + 1) / n, m]); } return L; });
}
export function buildWalls(f, R, y0, under, tint) {
  const g = new THREE.Group(), bag = new Bag(), solids = [];
  for (const q of f.walls) {
    const F = frameOf(q, f.mpp), ht = F.t / 2, H = wallH(q, f.height), sd = sidesOf(F, R, tint);
    const ops = q.ops.map(o => ({ ...o, a: Math.max(0, (o.s - o.len / 2) * f.mpp), b: Math.min(F.l, (o.s + o.len / 2) * f.mpp) })).filter(o => o.b - o.a > .05).sort((a, b) => a.a - b.a);
    if (under) bag.box(f.ext ? '~' + f.ext : 'wall', F, 0, F.l, -ht, ht, -under, 0);
    let s = 0; const fr = f.frames === 'dark' ? 'dark' : 'frame';
    const solid = (a, b) => { if (b - a < .002) return; bag.box('wall', F, a, b, -ht, ht, 0, H, q.low ? 'wall' : 'top', sd); if (q.green && ht > .15) bag.box('leaf', F, a, b, -ht + .07, ht - .07, H, H + .22);
      if (q.rail) { const n = Math.max(1, Math.round((b - a) / 1.4)); bag.box('glass', F, a, b, -.006, .006, H + .03, q.rail - .03); bag.box('metal', F, a, b, -.025, .025, q.rail - .04, q.rail); for (let i = 0; i <= n; i++) { const c = a + (b - a - .03) * i / n; bag.box('metal', F, c, c + .03, -.015, .015, H, q.rail - .04); } }
      if (H > .3) bag.box('base', F, a, b, -ht - .012, ht + .012, 0, .08); solids.push({ F, a, b, ht, H }); };
    for (const o of ops) {
      if (o.a < s) o.a = s; if (o.b <= o.a) continue;
      solid(s, o.a); s = o.b; const w = o.b - o.a;
      if (o.type === 'window') {
        const sill = Math.max(.02, Math.min(o.sill ?? .9, H - .4)), top = Math.min(H - .1, Math.max(sill + .3, o.top ?? 2.2));
        bag.box('wall', F, o.a, o.b, -ht, ht, 0, sill, null, sd); bag.box('wall', F, o.a, o.b, -ht, ht, top, H, 'top', sd); if (sill > .1) bag.box('base', F, o.a, o.b, -ht - .012, ht + .012, 0, .08);
        bag.box('sill', F, o.a, o.b, -ht - .04, ht + .04, sill, sill + .03);
        const d = .03, k = .055, n = Math.max(1, Math.round(w / .9));
        bag.box(fr, F, o.a, o.b, -d, d, sill + .03, sill + .03 + k); bag.box(fr, F, o.a, o.b, -d, d, top - k, top);
        for (let i = 0; i <= n; i++) { const c = o.a + (w - k) * i / n; bag.box(fr, F, c, c + k, -d, d, sill + .03, top); }
        if (fr === 'dark' && top - sill > 1.6) bag.box(fr, F, o.a, o.b, -d, d, top - (top - sill) * .3, top - (top - sill) * .3 + k);
        bag.box('glass', F, o.a, o.b, -.004, .004, sill + .03, top); solids.push({ F, a: o.a, b: o.b, ht });
      } else {
        if (H < 1.6) continue; const top = Math.min(H - .05, o.top ?? DOOR_H); bag.box('wall', F, o.a, o.b, -ht, ht, top, H, 'top', sd);
        if (o.type === 'door') {
          const k = .05, e = ht + .01; bag.box(fr, F, o.a, o.a + k, -e, e, 0, top); bag.box(fr, F, o.b - k, o.b, -e, e, 0, top); bag.box(fr, F, o.a, o.b, -e, e, top - k, top);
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
  bag.build(g, y0); return { g, solids };
}
export function buildObjs(f, y0, objs = f.objs || []) {
  const g = new THREE.Group(), bag = new Bag(), solids = [];
  for (const o of objs) furnish(bag, o.type === 'sink' && objs.some(q => q.type === 'counter' && Math.abs(q.x - o.x) < (Math.round(q.rot) % 2 ? q.d : q.w) / 2 && Math.abs(q.y - o.y) < (Math.round(q.rot) % 2 ? q.w : q.d) / 2) ? { ...o, over: 1 } : o, f.mpp, f.height, solids);
  if (!f.noFov) for (const o of objs) if (isCam(o)) zone(bag, f, o);
  bag.build(g, y0); return { g, solids };
}
// карниз: профиль [[вынос, высота]...] вдоль контура P (метры этажа, снаружи - справа по ходу); roof - плита по контуру
function trim(bag, T, y, mat) {
  let P = T.P; const n = P.length, cl = T.closed; let ar = 0; if (cl || T.roof) { P.forEach((p, i) => { const q = P[(i + 1) % n]; ar += p[0] * q[1] - q[0] * p[1]; }); if (ar < 0) P = [...P].reverse(); }
  if (T.roof) { const tr = THREE.ShapeUtils.triangulateShape(P.map(p => new THREE.Vector2(p[0], p[1])), []), h = y + T.roof; for (const t of tr) { const q = t.map(i => [P[i][0], h, P[i][1]]).reverse(); bag.quad('stone', [q[0], q[1], q[2], q[2]], [0, 1, 0], q.concat([q[2]]).map(p => [p[0], p[2]])); } }
  const nr = i => { const a = P[(i + n) % n], b = P[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; };
  const mi = P.map((p, i) => { const a = cl || i > 0 ? nr(i - 1) : nr(0), b = cl || i < n - 1 ? nr(i) : nr(n - 2), k = 1 + a[0] * b[0] + a[1] * b[1]; return [(a[0] + b[0]) / k, (a[1] + b[1]) / k]; }), at = (i, o, h) => [P[i][0] + mi[i][0] * o, y + h, P[i][1] + mi[i][1] * o], G = T.prof;
  for (let i = 0; i < (cl ? n : n - 1); i++) {
    const j = (i + 1) % n, N = nr(i), l = Math.hypot(P[j][0] - P[i][0], P[j][1] - P[i][1]);
    for (let k = 0; k + 1 < G.length; k++) { const [a, b] = G[k], [c, d] = G[k + 1], e = Math.hypot(c - a, d - b) || 1, nn = [N[0] * (d - b) / e, (a - c) / e, N[1] * (d - b) / e]; bag.quad(mat, [at(j, a, b), at(i, a, b), at(i, c, d), at(j, c, d)], nn, [[l, 0], [0, 0], [0, e], [l, e]]); }
    if (T.dent) { const [o, h] = T.dent, m = Math.max(1, Math.floor(l / .34)), u = [(P[j][0] - P[i][0]) / l, (P[j][1] - P[i][1]) / l], D = { x: P[i][0], y: P[i][1], ux: u[0], uy: u[1] }; for (let q = 0; q < m; q++) { const c = (q + .5) * l / m; bag.box(mat, D, c - .09, c + .09, -o - .12, -o + .02, y + h - .15, y + h); } }
  }
}
// f: этаж {walls, mpp, height, ...}; R: rooms(); roomMat(room)->имя материала; tint(id комнаты)->материал её стен
// hole: проёмы под лестницу снизу, в метрах этого этажа
export function buildFloor(f, R, roomMat, y0, under, objs = [], tint, hole = []) {
  const g = new THREE.Group(), bag = new Bag(), H = f.height, W = buildWalls(f, R, y0, under, tint), O = buildObjs(f, y0, objs); g.add(W.g, O.g); g.userData.parts = { walls: W, objs: O };
  // пол и потолок
  const ceil = new Bag(), up = [0, 1, 0], fq = (b, m, x0, z0, x1, z1, y) => b.quad(m, [[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]], up, [[x0, z1], [x1, z1], [x1, z0], [x0, z0]]);
  const own = stairsOf({ ...f, objs }), cut = (L, p) => { if (!L.length) return false; const x = R.ox + (p % R.w + .5) * R.cs, y = R.oy + (((p / R.w) | 0) + .5) * R.cs; return L.some(S => spiralAt(S, x, y) > (S.cov || 0)); };
  if (R) {
    const names = {}; for (const r of R.list) names[r.id] = roomMat(r);
    const area = R.list.reduce((s, r) => s + r.area, 0), closed = area > .2 * (R.x1 - R.x0) * (R.y1 - R.y0);
    if (closed) {
      rects(R, p => { if (cut(hole, p)) return 0; const v = R.g[p]; if (v > 0) return names[v] || 0; if (v !== -1) return 0; for (const d of [1, -1, R.w, -R.w]) if (R.g[p + d] > 0) return names[R.g[p + d]]; return 'stone'; }, (k, ...a) => fq(bag, k, ...a, 0));
      const wf = f.walls.map(q => ({ F: frameOf(q, f.mpp), low: q.low })), over = (F, x, y) => { const dx = x - F.x, dy = y - F.y, a = dx * F.ux + dy * F.uy; return a > -.06 && a < F.l + .06 && Math.abs(dy * F.ux - dx * F.uy) < F.t / 2 + .06; };
      const open = p => { if (R.g[p] !== -1) return false; const x = R.ox + (p % R.w + .5) * R.cs, y = R.oy + (((p / R.w) | 0) + .5) * R.cs; return wf.some(k => k.low && over(k.F, x, y)) && !wf.some(k => !k.low && over(k.F, x, y)); }; // над парапетом потолка нет
      rects(R, p => R.g[p] !== -2 && !R.sky?.has(R.g[p]) && !open(p) && !cut(own, p) ? 1 : 0, (k, ...a) => { fq(ceil, 'ceil', ...a, H); fq(ceil, 'ceil', ...a, H + .12); }); // второй слой не пропускает солнце на стыке
    } else { fq(bag, 'stone', R.x0, R.y0, R.x1, R.y1, 0); fq(ceil, 'ceil', R.x0, R.y0, R.x1, R.y1, H); }
    if (under && closed) rects(R, p => R.g[p] !== -2 && !cut(hole, p) ? 1 : 0, (k, ...a) => fq(ceil, 'ceil', ...a, -under + .015));
    g.userData.closed = closed;
    const guard = W.solids; for (const S of hole) { // торец перекрытия вокруг проёма
      if (S.kind === 'L') { const { F, a, b } = S, w = F.w, e = .02, K = (s0, s1, v0, v1) => bag.box('white', F, s0, s1, v0, v1, -SLAB, -.002); K(a - e, a, 0, b); K(w, w + e, 0, b); K(a - e, w + e, b, b + e); K(a - e, w + e, -e, 0);
        const r = (s0, s1, v0, v1) => { bag.box('glass', F, s0, s1, v0, v1, .05, 1); bag.box('metal', F, s0 - .015, s1 + .015, v0 - .015, v1 + .015, 1, 1.05); guard.push({ F, a: s0, b: s1, ht: (v1 - v0) / 2 + .02, vc: (v0 + v1) / 2, H: 1 }); }; r(a - .05, a - .04, 0, b); r(a - .05, w, b + .04, b + .05); continue; }
      const { F, R: Q, rm, A, L, wd } = S, W = (s, v) => { if (S.flip) v = F.d - v; return [F.x + F.ux * s - F.uy * v, F.y + F.uy * s + F.ux * v]; }, at = (u, r) => u <= A ? W(F.w - u, Q - r) : u >= L - A ? W(Q + u - (L - A), Q + r) : W(Q - r * Math.sin((u - A) / rm), Q - r * Math.cos((u - A) / rm)), N = 48, u0 = S.cov * L;
      for (const [r, k] of [[Q, .02], [Q - wd, -.02]]) for (let i = 0; i < N; i++) { const a = u0 + (L - u0) * i / N, b = u0 + (L - u0) * (i + 1) / N; bag.prism('white', [at(a, r), at(b, r), at(b, r + k), at(a, r + k)], -SLAB, -.002); }
      for (const u of [u0, L]) if (u > 0) { const d = u === L ? .02 : -.02; bag.prism('white', [at(u, Q), at(u, Q - wd), at(u + d, Q - wd), at(u + d, Q)], -SLAB, -.002); }
    }
  }
  for (const T of f.trim || []) trim(ceil, T, H + SLAB + (T.up || 0), f.ext ? '~' + f.ext : 'wall');
  bag.build(g, y0); const c = new THREE.Group(); ceil.build(c, y0 - .002); c.name = 'ceiling'; g.add(c); g.userData.ceiling = c;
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
    const gr = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshStandardMaterial({ color: '#c3c8ca', roughness: 1 })); gr.rotation.x = -Math.PI / 2; gr.position.y = -.05; gr.receiveShadow = true; s.add(gr); this.gr = gr;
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
    const pit = list.filter(f => f.y < -.1 && f.R), S = new THREE.Shape([[-450, -450], [450, -450], [450, 450], [-450, 450]].map(p => new THREE.Vector2(...p))); // вырез в земле под подвал
    if (pit.length) { const m = (k, fn) => fn(...pit.map(f => f.R[k] + (k[0] === 'x' ? f.off.x : f.off.z))), [a, b, c, d] = [m('x0', Math.min), m('x1', Math.max), m('y0', Math.min), m('y1', Math.max)]; S.holes.push(new THREE.Path([[a, -c], [a, -d], [b, -d], [b, -c]].map(p => new THREE.Vector2(...p)))); }
    this.gr.geometry.dispose(); this.gr.geometry = new THREE.ShapeGeometry(S);
    this.labels.traverse(o => { if (o.material) { o.material.map?.dispose(); o.material.dispose(); } }); this.labels.clear(); this.setFloor(cur);
    const b = this.bounds(), r = Math.max(b.w, b.d, 6) * .75 + b.top, s = this.sun; s.position.set(b.cx - r * .9, r * 1.5, b.cz + r * .75); s.target.position.set(b.cx, 0, b.cz); Object.assign(s.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: .1, far: r * 4 }); s.shadow.camera.updateProjectionMatrix();
  }
  bounds() {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, top = 3; for (const f of this.floors) if (f.R) { x0 = Math.min(x0, f.R.x0 + f.off.x); x1 = Math.max(x1, f.R.x1 + f.off.x); z0 = Math.min(z0, f.R.y0 + f.off.z); z1 = Math.max(z1, f.R.y1 + f.off.z); top = Math.max(top, f.y + f.h); }
    if (x0 > x1) { x0 = z0 = -4; x1 = z1 = 4; } return { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0, top };
  }
  solid() { const p = this.floors[this.cur]?.group.userData.parts; this.solids = p ? [...p.walls.solids, ...p.objs.solids] : []; }
  // замена одной части этажа без перестройки остального
  part(key, v) { const G = this.floors[this.cur].group, o = G.userData.parts[key]; o.g.traverse(q => q.geometry?.dispose()); G.remove(o.g); G.add(v.g); G.userData.parts[key] = v; this.solid(); this.dirty = 1; }
  // рамка выделения и предмет «в руке»; box: {F, a, b, v0, v1, y0, y1}
  mark(box, item, bad) {
    const G = this.over ||= (() => { const g = new THREE.Group(); this.scene.add(g); return g; })(); G.traverse(o => { o.geometry?.dispose(); if (o.userData.own) o.material.dispose(); }); G.clear(); const f = this.floors[this.cur]; this.dirty = 1; if (!f) return; G.position.set(f.off.x, f.y, f.off.z);
    if (item) G.add(item); if (!box) return; const { F, a, b, v0, v1, y0, y1 } = box, g = new THREE.BoxGeometry(b - a, y1 - y0, v1 - v0), col = bad ? '#d22b2b' : '#ff5a1f', M = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: .16, depthTest: false })), L = new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({ color: col, depthTest: false, transparent: true })), s = (a + b) / 2, v = (v0 + v1) / 2;
    for (const o of [M, L]) { o.userData.own = 1; o.renderOrder = 8; o.position.set(F.x + F.ux * s - F.uy * v, (y0 + y1) / 2, F.y + F.uy * s + F.ux * v); o.rotation.y = -Math.atan2(F.uy, F.ux); G.add(o); }
  }
  // луч из точки экрана в метрах текущего этажа
  ray(x, y) { const b = this.canvas.getBoundingClientRect(), r = new THREE.Raycaster(), f = this.floors[this.cur], lk = document.pointerLockElement === this.canvas; this.cam.updateMatrixWorld(); r.setFromCamera(lk ? new THREE.Vector2() : new THREE.Vector2((x - b.left) / b.width * 2 - 1, 1 - (y - b.top) / b.height * 2), this.cam); const { origin: o, direction: d } = r.ray; return { o: [o.x - f.off.x, o.y - f.y, o.z - f.off.z], d: [d.x, d.y, d.z] }; }
  setFloor(i) {
    this.full = false;     this.cur = Math.max(0, Math.min(i, this.floors.length - 1)); const f = this.floors[this.cur]; this.solid(); this.labels.clear();
    if (f?.R) for (const r of f.R.list) { if (r.area < 1.2) continue; const s = label(f.names(r), r.area, this.unit || 'm²'); s.position.set(r.x + f.off.x, f.y + .5, r.y + f.off.z); this.labels.add(s); }
    this.show();
  }
  show() {
    const w = this.mode === 'walk';
    this.floors.forEach((f, i) => { const all = w || this.full; f.group.visible = all || i <= this.cur; f.group.userData.ceiling.visible = all || i < this.cur; f.group.traverse(o => { if (o.name === 'fov') o.visible = i === this.cur && !this.full; else if (o.name === 'fov2') o.visible = i === this.cur && !w && !this.full; }); }); this.onShow?.(); this.labels.visible = !w && !this.full && this.showLabels !== false;
    this.orbit.enabled = !w; this.cam.fov = w ? 72 : 42; this.cam.updateProjectionMatrix(); this.scene.fog.near = w ? 40 : 200; this.scene.fog.far = w ? 200 : 700; this.hemi.intensity = w ? 2.1 : 1.6; this.dirty = 1;
  }
  setMode(m) { this.mode = m; this.full = false; this.keys.clear(); this.stick.x = this.stick.y = 0; if (m !== 'walk' && document.pointerLockElement) document.exitPointerLock(); this.show(); if (m === 'orbit') this.frame(); }
  // весь дом снаружи: с крышей, все этажи
  outside(on = true) {
    this.full = on; this.show(); if (!on) return this.frame();
    const b = this.bounds(), a = this.cam.aspect || 1, d = Math.max(b.w * .95 + b.d * .5, b.top * 2) / Math.min(a, 1.75) * 1.42 + b.d * .35; this.orbit.target.set(b.cx, b.top * .46, b.cz); this.cam.position.set(b.cx - d * .52, Math.max(2.2, b.top * .3), b.cz + d * .85); this.orbit.update(); this.dirty = 1;
  }
  frame(top) {
    if (this.full) { this.full = false; this.show(); }
    const b = this.bounds(), asp = this.cam.aspect || 1, y = this.floors[this.cur]?.y || 0; let d = Math.max(b.d * 1.25, b.w / Math.min(asp, 1.7) * 1.1, 5) * 1.36 + 1.8 + Math.max(0, y) * 1.1; d *= this.roomy ? 1.14 : 1.1;
    this.orbit.target.set(b.cx, (y < 0 ? y : y * .5) + .4, b.cz); this.cam.position.set(b.cx + (top ? 0 : -d * .2), y + d * (top ? 1.05 : .98), b.cz + (top ? .01 : d * .46)); this.orbit.update(); this.dirty = 1;
  }
  place(x, z, yaw) { const f = this.floors[this.cur]; this.p.x = x; this.p.z = z; if (yaw != null) this.p.yaw = yaw; this.p.pitch = 0; this.fy = f?.y ?? 0; this.vy = null; if (f) this.collide(); this.dirty = 1; }
  // высота опоры под точкой: перекрытия и ступени; null - шагнуть нельзя
  ground(x, z, y) {
    let best = null; const put = (h, i) => { if (h <= y + .5 && (!best || h > best.h)) best = { h, i }; };
    for (let i = 0; i < this.floors.length; i++) { const f = this.floors[i], dn = this.floors[i - 1], X = x - f.off.x, Z = z - f.off.z, v = f.R ? f.R.at(X, Z) : -2; if (Math.abs(f.y - y) > 7) continue;
      if ((f.y > -.01 && !(dn && dn.y > -.01) ? true : v !== -2) && !(dn && (dn.st || []).some(S => spiralAt(S, x - dn.off.x, z - dn.off.z) > S.cov))) put(f.y, i);
      for (const S of f.st || []) { const u = spiralAt(S, X, Z); if (u < 0) continue; const h = f.y + (f.h + SLAB) * u; if (h > y + .5 && h - .34 < y + 1.8) return null; put(h, i); } }
    return best && best.h > y - .5 ? best : null;
  }
  step(dx, dz) { // шаг с учётом высоты
    const { x, z } = this.p, st = this.floors.some(f => f.st?.length); this.p.x += dx; this.p.z += dz; this.collide(); if (!st) return; const y = this.fy ?? this.floors[this.cur].y; let g = this.ground(this.p.x, this.p.z, y);
    if (!g) { const far = !this.ground(x, z, y); if (far) return; this.p.x = x; this.p.z = z; return; } this.fy = g.h; const top = this.floors.findIndex((f, i) => g.h >= f.y - .25 && !(this.floors[i + 1] && g.h >= this.floors[i + 1].y - .25)); if (top >= 0 && top !== this.cur) { this.cur = top; this.solid(); this.show(); this.onFloor?.(top); }
  }
  collide() {
    const f = this.floors[this.cur], r = .22; if (!f) return; let x = this.p.x - f.off.x, z = this.p.z - f.off.z;
    for (let n = 0; n < 4; n++) for (const { F, a, b, ht, vc = 0, H } of this.solids) {
      if (H && this.fy != null && this.fy - f.y > H - .05) continue; // стена ниже ступени, на которой стоим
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
      if (l > .05) { const v = (k('ShiftLeft', 'ShiftRight') ? 3.6 : 1.9) * Math.min(1, l) / l * dt, s = Math.sin(this.p.yaw), c = Math.cos(this.p.yaw), n = Math.ceil(v * l / .08) || 1; for (let i = 0; i < n; i++) { this.step((-s * fw + c * st) * v / n, (-c * fw - s * st) * v / n); } this.bob += dt * 9; this.dirty = 1; }
      const f = this.floors[this.cur]; { const t = this.fy ?? f?.y ?? 0; this.vy = this.vy == null || Math.abs(this.vy - t) > 1 || !dt ? t : this.vy + (t - this.vy) * Math.min(1, dt * 12); if (Math.abs(this.vy - t) > .002) this.dirty = 1; } this.cam.position.set(this.p.x, this.vy + Math.min(this.eye, (f?.h || 3) - .15) + (this.calm ? 0 : Math.sin(this.bob) * .012), this.p.z); this.cam.rotation.set(this.p.pitch, this.p.yaw, 0, 'YXZ');
      if (this.dirty) this.onMove?.();
    } else {
      this.orbit.update(); const d = this.cam.position.distanceTo(this.orbit.target); if (this.dirty) for (const s of this.labels.children) { const h = Math.max(.2, d * (this.cam.aspect < 1 ? .04 : .046)); s.scale.set(h * s.userData.asp, h, 1); }
    }
    if (this.dirty) { this.dirty = 0; this.r.render(this.scene, this.cam); }
  }
  // картинки каталога: каждый предмет рисуется отдельным маленьким рендером
  async thumbs(list, W, H, put) {
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }), s = new THREE.Scene(), c = new THREE.PerspectiveCamera(28, W / H, .05, 60); r.setSize(W, H, false); r.toneMapping = THREE.NeutralToneMapping; s.add(new THREE.HemisphereLight('#fff', '#d9d5cf', 2.1)); const l = new THREE.DirectionalLight('#fff', 2.2); l.position.set(2, 4, 3); s.add(l);
    for (const k of list) {
      let g; if (k in OPS) { const o = OPS[k], w = o.w + .7; g = buildWalls({ mpp: 1, height: 2.6, walls: [{ x1: -w / 2, y1: 0, x2: w / 2, y2: 0, t: .16, ops: [{ ...o, len: o.w, s: w / 2, side: 1 }] }] }, null, 0, 0).g; } else { const t = ITEM[k]; g = buildObjs({ mpp: 1, height: 2.6 }, 0, [{ type: k, x: 0, y: 0, w: t.w, d: t.d, rot: 0 }]).g; }
      s.add(g); const b = new THREE.Box3().setFromObject(g), q = b.getBoundingSphere(new THREE.Sphere()), d = q.radius / Math.sin(14 * Math.PI / 180) * .98 / Math.min(1, c.aspect); c.position.set(q.center.x + d * .42, q.center.y + d * .38, q.center.z + d * .82); c.lookAt(q.center); r.render(s, c); put(k, r.domElement); s.remove(g); g.traverse(o => o.geometry?.dispose()); await new Promise(r => setTimeout(r));
    }
    r.dispose(); r.forceContextLoss?.();
  }
  size() { const b = this.canvas.parentElement.getBoundingClientRect(); if (!b.width || !b.height) return; this.r.setPixelRatio(Math.min(devicePixelRatio, 2)); this.r.setSize(b.width, b.height, false); this.cam.aspect = b.width / b.height; this.cam.updateProjectionMatrix(); this.dirty = 1; }
  shot() { this.dirty = 1; this.tick(0); return new Promise(r => this.canvas.toBlob(r, 'image/png')); }
  async glb() {
    const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js'); const v = this.floors.map(f => [f.group.visible, f.group.userData.ceiling.visible]); for (const f of this.floors) { f.group.visible = true; f.group.userData.ceiling.visible = true; }
    try { return new Blob([await new GLTFExporter().parseAsync(this.world, { binary: true })], { type: 'model/gltf-binary' }); } finally { this.floors.forEach((f, i) => { f.group.visible = v[i][0]; f.group.userData.ceiling.visible = v[i][1]; }); }
  }
}
