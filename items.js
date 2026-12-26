// Каталог предметов и геометрия редактора: куда попал луч, где встанет предмет, какие стены связаны.
// Все функции чистые: метры этажа для 3D, единицы плана для стен.

// группа, ширина, глубина, высота, крепление (f пол, w стена, c потолок, r плоский на полу), высота низа
const I = (g, w, d, h, m = 'f', z = 0) => ({ g, w, d, h, m, z });
export const ITEM = {
  bed: I('room', 1.6, 2, 1), sofa: I('room', 2, .9, .82), armchair: I('room', .85, .85, .85), table: I('room', 1.2, .8, .75), chair: I('room', .45, .45, .9), wardrobe: I('room', 1.6, .6, 2.2), dresser: I('room', 1.2, .45, .85), night: I('room', .45, .4, .5), bookcase: I('room', .9, .32, 2),
  counter: I('wet', 1.8, .6, .9), wcab: I('wet', 1.2, .35, .7, 'w', 1.45), stove: I('wet', .6, .6, .92), fridge: I('wet', .6, .65, 1.9), washer: I('wet', .6, .6, .85), sink: I('wet', .55, .45, 1.08), toilet: I('wet', .4, .65, .8), bath: I('wet', 1.7, .75, .74), shower: I('wet', .9, .9, 2.1),
  tv: I('decor', 1.25, .06, .72, 'w', 1), picture: I('decor', .8, .03, .6, 'w', 1.3), mirror: I('decor', .6, .03, 1.1, 'w', .9), wshelf: I('decor', .9, .22, .27, 'w', 1.5), curtain: I('decor', 2, .12, 2.5, 'w', .03), lamp: I('decor', .4, .4, 1.6), pendant: I('decor', .45, .45, .8, 'c'), plant: I('decor', .5, .5, 1.25), rug: I('decor', 2, 3, .015, 'r'), rtable: I('decor', .6, .6, .5), piano: I('decor', 1.5, 1.9, 1), fireplace: I('decor', 1.5, .4, 1.2), billiard: I('decor', 2.5, 1.4, .85), football: I('decor', 1.4, .75, .9), bowling: I('decor', 19, 1.9, .5),
  radiator: I('tech', 1, .1, .5, 'w', .12), ac: I('tech', .85, .21, .29, 'w', 2.2), camera: I('tech', .1, .24, .13, 'w', 2.35), dome: I('tech', .16, .16, .12, 'c'), sensor: I('tech', .07, .05, .12, 'w', 2.3), intercom: I('tech', .24, .03, .17, 'w', 1.4), column: I('tech', .4, .4, 9), stairs: I('tech', 1, 2.6, 9), cstairs: I('tech', 4.7, 5.6, 9), lstairs: I('tech', 3.6, 3.6, 9)
};
export const OPS = { window: { type: 'window', w: 1.5 }, pano: { type: 'window', w: 2.4, sill: .05, top: 2.4 }, door: { type: 'door', w: .9 }, door2: { type: 'door', w: 1.5, double: true }, open: { type: 'open', w: 1 } };
export const ITEMS = Object.keys(ITEM), GROUPS = ['ops', 'room', 'wet', 'decor', 'tech'];
export const itemH = (o, H) => Math.min(o.h || ITEM[o.type].h, Math.max(.1, H - (o.z || 0) + (o.type === 'column' && o.h ? SLAB : 0)));
export const itemZ = (o, H) => { const c = ITEM[o.type]; return c.m === 'c' ? H - Math.min(o.h || c.h, H - .2) : o.z ?? (c.m === 'w' ? Math.max(0, Math.min(c.z, H - (o.h || c.h) - .02)) : 0); };
// ---- круглая лестница: вход с дальнего прямого марша, подъём против часовой через полукруг, выход с ближнего ----
export const SLAB = .25, CW = 1.5; // толщина перекрытия и ширина марша
export function spiral(o, m) { const F = itemFrame(o, m), R = F.d / 2, wd = Math.min(o.wd || CW, R - .15), rm = R - wd / 2, A = Math.max(0, F.w - R), L = 2 * A + Math.PI * rm; return { F, R, wd, rm, A, L }; }
// место на лестнице: доля пути 0..1 или -1 мимо
export function lstair(o, m) { const F = itemFrame(o, m), wd = Math.min(o.wd || 1, F.w - .3, F.d - .3), a = F.w - wd, b = F.d - wd; return { kind: 'L', F, wd, a, b, k: a / (a + b) }; }
export function spiralAt(S, x, y) {
  if (S.kind === 'L') { const [s, v] = loc(S.F, x, y), { F, wd, a, b, k } = S; if (s < 0 || s > F.w || v < 0 || v > F.d) return -1; return v > b ? (s < a ? s / a * k : k) : s > a ? k + (1 - k) * (b - v) / b : -1; }
  const [s, v0] = loc(S.F, x, y), v = S.flip ? S.F.d - v0 : v0, { R, wd, rm, A, L } = S; if (s > S.F.w || s < 0) return -1; if (s >= R) { const q = Math.abs(v - R); return q < R - wd || q > R ? -1 : (v < R ? S.F.w - s : A + Math.PI * rm + s - R) / L; } const r = Math.hypot(R - s, R - v); return r < R - wd || r > R ? -1 : (A + Math.atan2(R - s, R - v) * rm) / L; }
export const stairsOf = f => (f.objs || []).filter(o => o.type === 'cstairs' || o.type === 'lstairs').map(o => o.type === 'lstairs' ? (S => ({ ...S, cov: o.cov ?? S.k + .002, n: o.n || 28 }))(lstair(o, f.mpp)) : ({ ...spiral(o, f.mpp), cov: o.cov || 0, n: o.n || 28, flip: o.flip }));
// ---- зона обзора камеры, обрезанная стенами; точки в метрах этажа ----
export const isCam = o => o.type === 'camera' || o.type === 'dome';
export function fovPoly(f, o) {
  const m = f.mpp, a0 = (o.rot + 1) * Math.PI / 2, fv = (o.fov || 100) * Math.PI / 180, rg = o.range || 8, x = o.x * m, y = o.y * m, n = Math.max(8, Math.round(fv / .035)), P = [];
  const W = (f.walls || []).filter(q => !q.low && wallH(q, f.height) > 1.6).map(q => ({ F: wallFrame(q, m), H: q.ops.filter(o => o.type !== 'door').map(o => [(o.s - o.len / 2) * m, (o.s + o.len / 2) * m]) }));
  for (let i = 0; i <= n; i++) { const a = a0 - fv / 2 + fv * i / n, c = Math.cos(a), d = Math.sin(a); let t = rg; for (const { F, H } of W) { const [s, v] = loc(F, x, y), ds = c * F.ux + d * F.uy, dv = d * F.ux - c * F.uy; if (Math.abs(v) < F.t / 2 && s > 0 && s < F.l) continue; let lo = 0, hi = t; for (const [o, k, p, q] of [[s, ds, 0, F.l], [v, dv, -F.t / 2, F.t / 2]]) { if (Math.abs(k) < 1e-9) { if (o < p || o > q) lo = 1e9; continue; } let g = (p - o) / k, h = (q - o) / k; if (g > h) [g, h] = [h, g]; lo = Math.max(lo, g); hi = Math.min(hi, h); } if (lo >= hi || lo > t) continue; const e = s + ds * (lo + hi) / 2; if (H.some(([p, q]) => e > p && e < q)) continue; t = lo; } P.push([x + c * t, y + d * t]); }
  return P;
}
export const wallH = (q, H) => Math.min(q.h || (q.low ? 1 : H), H);

// оси предмета в метрах: s вдоль ширины, v от спинки к лицу
export function itemFrame(o, m) { const a = o.rot * Math.PI / 2, u = Math.cos(a), v = Math.sin(a), w = o.w * m, d = o.d * m; return { x: o.x * m - u * w / 2 + v * d / 2, y: o.y * m - v * w / 2 - u * d / 2, ux: u, uy: v, w, d }; }
const wallFrame = (q, m) => { const l = Math.hypot(q.x2 - q.x1, q.y2 - q.y1) || 1e-6; return { x: q.x1 * m, y: q.y1 * m, ux: (q.x2 - q.x1) / l, uy: (q.y2 - q.y1) / l, l: l * m, t: q.t * m }; };
const loc = (F, x, z) => { const a = x - F.x, b = z - F.y; return [a * F.ux + b * F.uy, b * F.ux - a * F.uy]; };

// луч и короб в осях F
function slab(F, r, a, b, v0, v1, y0, y1) {
  const [os, ov] = loc(F, r.o[0], r.o[2]), ds = r.d[0] * F.ux + r.d[2] * F.uy, dv = r.d[2] * F.ux - r.d[0] * F.uy; let t0 = 0, t1 = 1e9;
  for (const [o, d, p, q] of [[os, ds, a, b], [ov, dv, v0, v1], [r.o[1], r.d[1], y0, y1]]) { if (Math.abs(d) < 1e-9) { if (o < p || o > q) return null; continue; } let m = (p - o) / d, n = (q - o) / d; if (m > n) [m, n] = [n, m]; if (m > t0) t0 = m; if (n < t1) t1 = n; if (t0 > t1) return null; }
  return t0 > 0 ? { t: t0, s: os + ds * t0, v: ov + dv * t0, y: r.o[1] + r.d[1] * t0 } : null;
}
// ближайшее под курсором: предмет, проём, стена, пол
export function pick(f, r, noObjs) {
  const m = f.mpp, H = f.height; let best = null, thru = null; const take = h => { if (!best || h.t < best.t) best = h; };
  if (!noObjs) for (const o of f.objs || []) { const F = itemFrame(o, m), z = itemZ(o, H), e = ITEM[o.type].m === 'w' ? .03 : 0, h = slab(F, r, -e, F.w + e, 0, F.d + e, z - e, z + (o.type === 'cstairs' || o.type === 'lstairs' ? .6 : itemH(o, H)) + e); if (h) take({ ...h, k: 'obj', b: o }); }
  for (const q of f.walls) {
    const F = wallFrame(q, m), h = slab(F, r, 0, F.l, -F.t / 2, F.t / 2, 0, wallH(q, H)); if (!h) continue; const o = q.ops.find(o => Math.abs(h.s - o.s * m) < o.len * m / 2);
    if (o?.type === 'open' && h.y < (o.top ?? 2.1)) { if (!thru || h.t < thru.t) thru = { ...h, k: 'op', w: q, o }; continue; }
    take({ ...h, k: o ? 'op' : 'wall', w: q, o, side: h.v < 0 ? -1 : 1 });
  }
  if (r.d[1] < -1e-6) { const t = -r.o[1] / r.d[1], x = r.o[0] + r.d[0] * t, z = r.o[2] + r.d[2] * t; if (t > 0 && (!best || t < best.t)) best = { t, k: 'floor', x, z, r: f._R ? f._R.at(x, z) : -2 }; }
  return best && (best.k === 'obj' || !thru || (best.k !== 'floor' && best.t < thru.t)) ? best : thru || best;
}
const roomSide = (f, F, s, v) => { // сторона стены, обращённая в комнату и ближе к точке
  const n = d => f._R ? f._R.at(F.x + F.ux * s - F.uy * d, F.y + F.uy * s + F.ux * d) : 0, e = F.t / 2 + .12, a = n(e) > 0, b = n(-e) > 0; return a === b ? (v < 0 ? -1 : 1) : a ? 1 : -1; };
function nearWall(f, x, z, lim) { let r = null; for (const q of f.walls) { const F = wallFrame(q, f.mpp), [s, v] = loc(F, x, z), d = Math.abs(v) - F.t / 2; if (s > -.05 && s < F.l + .05 && d < lim && (!r || d < r.d)) r = { q, F, s, d, side: v < 0 ? -1 : 1 }; } return r; }

// Проём: стена, место и ширина; null - некуда поставить
export function aimOp(f, r, def, skip) {
  const h = pick(f, r, true); if (!h) return null; const m = f.mpp; let q = h.w, s = h.s;
  if (h.k === 'floor') { const n = nearWall(f, h.x, h.z, .6); if (!n) return null; q = n.q; s = n.s; }
  return fitOp(f, q, s, def, skip);
}
export function fitOp(f, q, s, def, skip) {
  const m = f.mpp, L = Math.hypot(q.x2 - q.x1, q.y2 - q.y1) * m, w = Math.min(def.w, L * .94), [lo, hi] = [w / 2 + .01, L - w / 2 - .01]; if (L < .35 || lo > hi) return null; s = Math.max(lo, Math.min(hi, s));
  const O = q.ops.filter(o => o !== skip), bad = c => O.find(o => Math.abs(o.s * m - c) < (o.len * m + w) / 2 - .001); let b = bad(s);
  if (b) { const g = (b.len * m + w) / 2 + .02, c = [b.s * m - g, b.s * m + g].filter(c => c >= lo && c <= hi && !bad(c)).sort((p, q) => Math.abs(p - s) - Math.abs(q - s))[0]; if (c == null || Math.abs(c - s) > w) return { q, s, w, bad: 1 }; s = c; }
  return { q, s, w };
}
// Предмет: новые x, y, rot (в единицах плана) с прилипанием к стенам
export function aimItem(f, r, o, grab) {
  const m = f.mpp, H = f.height, c = ITEM[o.type], w = o.w * m, d = o.d * m, wr = (F, s, sd, dy) => { const a = Math.atan2(F.uy, F.ux) + (sd < 0 ? Math.PI : 0), k = sd * (F.t / 2 + d / 2 + .002); s = F.l > w ? Math.max(w / 2, Math.min(F.l - w / 2, s)) : F.l / 2; return { x: F.x + F.ux * s - F.uy * k, z: F.y + F.uy * s + F.ux * k, rot: a / (Math.PI / 2), ...(dy != null ? { y: dy } : {}) }; };
  let P, h = pick(f, r, true);
  if (c.m === 'c' && r.d[1] > 1e-6) { const t = (H - r.o[1]) / r.d[1]; h = { k: 'floor', x: r.o[0] + r.d[0] * t, z: r.o[2] + r.d[2] * t }; }
  // снаружи на стену, за которой комната: мебель встаёт внутрь
  if (h?.w && c.m !== 'w' && f._R && r.d[1] < -1e-6) { const F = wallFrame(h.w, m), k = (h.v < 0 ? -1 : 1) * (F.t / 2 + .15), t = -r.o[1] / r.d[1], x = r.o[0] + r.d[0] * t, z = r.o[2] + r.d[2] * t; if (f._R.at(x, z) > 0 && (h.y > wallH(h.w, H) - .01 || f._R.at(F.x + F.ux * h.s - F.uy * k, F.y + F.uy * h.s + F.ux * k) <= 0)) h = { k: 'floor', x, z }; }
  if (!h) return null; if (h.k === 'floor' && grab) { h = { ...h, x: h.x + grab[0], z: h.z + grab[1] }; }
  if (h.w) { const F = wallFrame(h.w, m), top = h.y > wallH(h.w, H) - .01, sd = top ? roomSide(f, F, h.s, h.v) : h.v < 0 ? -1 : 1; if (c.m === 'w' || c.m === 'f') P = wr(F, h.s, sd, c.m === 'w' && !top ? h.y : null); else { const k = sd * (F.t / 2 + Math.min(w, d) / 2); P = { x: F.x + F.ux * h.s - F.uy * k, z: F.y + F.uy * h.s + F.ux * k, rot: o.rot }; } }
  else {
    P = { x: h.x, z: h.z, rot: o.rot }; const n = c.m === 'w' ? nearWall(f, h.x, h.z, 1.5) : c.m === 'f' && o.type !== 'plant' && o.type !== 'lamp' && o.type !== 'column' ? nearWall(f, h.x, h.z, d / 2 + .3) : null;
    if (n) P = wr(n.F, n.s, n.side); else if (c.m === 'w') return null;
  }
  // бока вплотную к соседним стенам, без захода внутрь
  if (c.m !== 'r') for (const [ax, ay, half] of [[1, 0, w / 2], [0, 1, d / 2]]) for (const g of [1, -1]) {
    const a = P.rot * Math.PI / 2, ux = (Math.cos(a) * ax - Math.sin(a) * ay) * g, uy = (Math.sin(a) * ax + Math.cos(a) * ay) * g; let near = half + (c.m === 'f' ? .18 : 0), sh = null;
    for (const q of f.walls) { const F = wallFrame(q, m), dv = uy * F.ux - ux * F.uy; if (Math.abs(dv) < .9) continue; const [s, v] = loc(F, P.x, P.z), k = (Math.abs(v) - F.t / 2) / Math.abs(dv); if (v * dv > 0 || k < 0 || k >= near || s < .02 || s > F.l - .02) continue; near = k; sh = k - half; }
    if (sh != null) { P.x += ux * sh; P.z += uy * sh; }
  }
  return { x: P.x / m, y: P.z / m, rot: ((P.rot % 4) + 4) % 4, h: P.y };
}

// ---- стены на плане ----
const L2 = q => Math.hypot(q.x2 - q.x1, q.y2 - q.y1), dir = q => { const l = L2(q) || 1; return [(q.x2 - q.x1) / l, (q.y2 - q.y1) / l]; };
const at = (q, x, y) => { const [a, b] = dir(q); return [(x - q.x1) * a + (y - q.y1) * b, (y - q.y1) * a - (x - q.x1) * b]; };
// стена, в которую упирается конец n стены q
export function joint(walls, q, n) {
  const [a, b] = dir(q), k = n === 1 ? 1 : -1, x = q['x' + n] + a * k * q.t / 2, y = q['y' + n] + b * k * q.t / 2; let r = null;
  for (const p of walls) { if (p === q) continue; const [c, d] = dir(p), cr = Math.abs(a * d - b * c); if (cr < .35) continue; const [s, v] = at(p, x, y), e = p.t / 2 + q.t / 2 + 2; if (Math.abs(v) > e || s < -e || s > L2(p) + e) continue; if (!r || Math.abs(v) < r.v) r = { p, v: Math.abs(v), sv: v, cr }; }
  if (r) { const [c, d] = dir(r.p), sn = a * d - b * c; r.s = (n === 1 ? q.t / 2 : L2(q) - q.t / 2) + r.sv / sn; r.half = r.p.t / 2 / r.cr; }
  return r;
}
// длина стены: внутри между соседними стенами, по осям и снаружи
export function sizes(walls, q) { const A = joint(walls, q, 1), B = joint(walls, q, 2), L = L2(q), a = A ? A.s : 0, b = B ? B.s : L; return { in: b - (B?.half || 0) - a - (A?.half || 0), ax: b - a, out: b + (B?.half || 0) - a + (A?.half || 0), a: a + (A?.half || 0), b: b - (B?.half || 0), A, B }; }
// концы других стен, которые держатся за стену w
export function attached(walls, w) { const [a, b] = dir(w), L = L2(w), r = []; for (const p of walls) if (p !== w) { const [c, d] = dir(p); if (Math.abs(a * d - b * c) < .35) continue; for (const n of [1, 2]) { const k = n === 1 ? 1 : -1, [s, v] = at(w, p['x' + n] + c * k * p.t / 2, p['y' + n] + d * k * p.t / 2), e = w.t / 2 + p.t / 2 + 2; if (Math.abs(v) <= e && s > -e && s < L + e) r.push({ p, n }); } } return r; }
const pull = (q, n, dx, dy) => { const l = L2(q); q['x' + n] += dx; q['y' + n] += dy; if (n === 1) for (const o of q.ops) o.s += L2(q) - l; };
// сдвиг стены вместе с концами примыкающих
export function shift(walls, w, dx, dy, att = attached(walls, w)) { w.x1 += dx; w.y1 += dy; w.x2 += dx; w.y2 += dy; for (const { p, n } of att) pull(p, n, dx, dy); }
// новая длина: двигается конец n, а с ним стена, в которую он упирается
export function resize(walls, q, v, how, n) { const S = sizes(walls, q), dl = v - S[how], [a, b] = dir(q), k = n === 1 ? -1 : 1, J = n === 1 ? S.A : S.B; if (Math.abs(dl) < 1e-6) return; if (J) shift(walls, J.p, a * dl * k, b * dl * k); else pull(q, n, a * dl * k, b * dl * k); for (const p of walls) { const L = L2(p); p.ops = p.ops.filter(o => o.s > 0 && o.s < L); } }
// половина толщины стены в точке (для расчёта длины от угла)
export function halfAt(walls, x, y, a, b, def) { let r = null; for (const p of walls) { const [c, d] = dir(p); if (Math.abs(a * d - b * c) < .35) continue; const [s, v] = at(p, x, y), L = L2(p); if (Math.abs(v) < Math.max(2, p.t * .3) && s > -2 && s < L + 2) r = Math.max(r || 0, p.t / 2); } return r ?? def; }
// новая стена от угла до угла; уже занятые участки той же линии пропускаются
export function addWall(walls, a, b, t, mk) {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 1) return []; const u = (b[0] - a[0]) / l, v = (b[1] - a[1]) / l, e1 = halfAt(walls, a[0], a[1], u, v, t / 2), e2 = halfAt(walls, b[0], b[1], u, v, t / 2); let free = [[-e1, l + e2]]; const out = [];
  for (const p of walls) { const [c, d] = dir(p); if (Math.abs(u * d - v * c) > .02) continue; const f = (x, y) => [(x - a[0]) * u + (y - a[1]) * v, (y - a[1]) * u - (x - a[0]) * v], [s1, w1] = f(p.x1, p.y1), [s2] = f(p.x2, p.y2); if (Math.abs(w1) > (p.t + t) * .3) continue; const lo = Math.min(s1, s2), hi = Math.max(s1, s2); free = free.flatMap(([x, y]) => hi <= x || lo >= y ? [[x, y]] : [[x, Math.max(x, lo)], [Math.min(y, hi), y]]).filter(([x, y]) => y - x > t * 1.05); }
  for (const [x, y] of free) out.push(mk({ x1: a[0] + u * x, y1: a[1] + v * x, x2: a[0] + u * y, y2: a[1] + v * y, t, ops: [] }));
  return out;
}
