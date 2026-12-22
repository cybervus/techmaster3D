// Мебель, сантехника и лестницы: замкнутые фигуры внутри комнат, тип - по размерам в метрах и внутреннему рисунку.
import { components } from './recognize.js?v=424b7812';

// r: результат recognize; R: rooms(); lines: textLines(); возвращает [{type, x, y, w, d, rot}] в пикселях плана.
// w - ширина вдоль стены, d - глубина, rot - четверть оборота: 0 - спинка сверху, 1 - справа, 2 - снизу, 3 - слева.
export function findObjects(r, R, lines, mpp, w, h) {
  if (!R) return []; const px = m => m / mpp, F = (r.all || r.fine).slice(), M = r.M;
  for (const l of lines) { const a = l.vert ? l.size : l.len, b = l.vert ? l.len : l.size; if (!l.s || l.c < 55 || !/[\p{L}\d]{2,}/u.test(l.s)) continue; for (let y = Math.max(0, Math.floor(l.y - b / 2 - 2)); y <= Math.min(h - 1, l.y + b / 2 + 2); y++) for (let x = Math.max(0, Math.floor(l.x - a / 2 - 2)); x <= Math.min(w - 1, l.x + a / 2 + 2); x++) F[y * w + x] = 0; }
  const G = new Uint8Array(w * h), room = new Int16Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, id = R.at((x + .5) * mpp, (y + .5) * mpp); room[i] = id > 0 ? id : 0; if (id > 0 && !M[i] && !F[i]) G[i] = 1; }
  // сектор открывания двери - не предмет
  const doors = []; for (const q of r.walls) { const L = Math.hypot(q.x2 - q.x1, q.y2 - q.y1) || 1, ux = (q.x2 - q.x1) / L, uy = (q.y2 - q.y1) / L; for (const o of q.ops) if (o.type === 'door') for (const e of o.double ? [-1, 1] : [o.hinge ? 1 : -1]) doors.push({ x: q.x1 + ux * (o.s + e * o.len / 2), y: q.y1 + uy * (o.s + e * o.len / 2), r: (o.double ? o.len / 2 : o.len) * 1.08 + q.t / 2 }); }
  const mark = new Int32Array(w * h), cells = []; const all = components(G, w, h).list, free = {};
  for (const c of all) { const id = room[c.px[0]]; if (!free[id] || free[id].px.length < c.px.length) free[id] = c; }
  const k2 = mpp * mpp;
  for (const c of all) {
    const id = room[c.px[0]], A = c.px.length * k2; if (free[id] === c || A < .006 || A > 6) continue; const W = (c.x1 - c.x0 + 1) * mpp, H = (c.y1 - c.y0 + 1) * mpp; if (Math.min(W, H) < .05) continue;
    let sx = 0, sy = 0; for (const p of c.px) { sx += p % w; sy += (p / w) | 0; } const cx = sx / c.px.length, cy = sy / c.px.length;
    if (doors.some(d => { let n = 0, k = 0; for (let i = 0; i < c.px.length; i += Math.max(1, c.px.length >> 6)) { const p = c.px[i]; k++; if (Math.hypot(p % w - d.x, ((p / w) | 0) - d.y) < d.r) n++; } return n > .9 * k && A > .12 * (d.r * mpp) ** 2; })) continue;
    cells.push({ ...c, id, A, W, H, cx, cy, fill: c.px.length / ((c.x1 - c.x0 + 1) * (c.y1 - c.y0 + 1)) });
  }
  const out = [], used = new Set(), box = L => ({ x0: Math.min(...L.map(c => c.x0)), x1: Math.max(...L.map(c => c.x1)) + 1, y0: Math.min(...L.map(c => c.y0)), y1: Math.max(...L.map(c => c.y1)) + 1 });
  // лестница: четыре и больше одинаковых ступеней подряд
  for (const v of [0, 1]) {
    const S = cells.filter(c => { const t = v ? c.W : c.H, l = v ? c.H : c.W; return !used.has(c) && c.fill > .8 && t > .14 && t < .42 && l > .3 && l < 2.6 && l > t * 1.15; }), done = new Set();
    for (const c of S) { if (done.has(c)) continue; const run = [c], st = [c]; done.add(c);
      while (st.length) { const a = st.pop(); for (const b of S) if (!done.has(b)) { const [t0, t1, l0, l1] = v ? ['x0', 'x1', 'y0', 'y1'] : ['y0', 'y1', 'x0', 'x1'], gap = Math.max(a[t0], b[t0]) - Math.min(a[t1], b[t1]), ov = Math.min(a[l1], b[l1]) - Math.max(a[l0], b[l0]), g2 = Math.max(a[l0], b[l0]) - Math.min(a[l1], b[l1]), o2 = Math.min(a[t1], b[t1]) - Math.max(a[t0], b[t0]), ta = a[t1] - a[t0], tb = b[t1] - b[t0]; if (Math.min(ta, tb) / Math.max(ta, tb) < .72) continue; if ((gap > 0 && gap < 8 && ov > .8 * Math.min(a[l1] - a[l0], b[l1] - b[l0])) || (g2 > 0 && g2 < 8 && o2 > .8 * ta)) { done.add(b); run.push(b); st.push(b); } } }
      const rows = new Set(run.map(q => Math.round((v ? q.cx : q.cy) / (px(.12))))).size, b = box(run), l = (v ? b.y1 - b.y0 : b.x1 - b.x0) * mpp, n = (v ? b.x1 - b.x0 : b.y1 - b.y0); if (run.length < 4 || rows < 4 || l < .55) continue; const step = n / Math.max(...[run.map(q => v ? q.x1 - q.x0 : q.y1 - q.y0).sort((p, q) => p - q)[run.length >> 1] + 3]);
      run.forEach(q => used.add(q)); out.push({ type: 'stairs', x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, w: v ? b.y1 - b.y0 : b.x1 - b.x0, d: v ? b.x1 - b.x0 : b.y1 - b.y0, rot: v ? 1 : 0, n: Math.max(3, Math.round(step)) }); }
  }
  // соседние фигуры, разделённые линией, - один предмет
  const rest = cells.filter(c => !used.has(c)); rest.forEach((c, i) => { for (const p of c.px) mark[p] = i + 1; });
  const par = rest.map((_, i) => i), f = i => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; }, O = new Uint8Array(w * h);
  for (const c of rest) for (const p of c.px) O[p] = 1;
  const link = (dx, dy) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, a = mark[i]; if (!a) continue; const x1 = x + dx, y1 = y + dy; if (x1 >= w || y1 >= h || mark[y1 * w + x1]) continue; for (let k = 2; k <= 7; k++) { const X = x + dx * k, Y = y + dy * k; if (X >= w || Y >= h) break; const j = Y * w + X; if (M[j] || (G[j] && !mark[j])) break; const b = mark[j]; if (b) { if (b !== a && rest[a - 1].id === rest[b - 1].id) { par[f(a - 1)] = f(b - 1); for (let q = 1; q < k; q++) O[(y + dy * q) * w + x + dx * q] = 1; } break; } } } };
  link(1, 0); link(0, 1);
  const groups = {}; rest.forEach((c, i) => (groups[f(i)] ||= []).push(c));
  const wallSide = b => { // к какой стороне прижат предмет
    const near = Math.max(4, px(.16)), s = [0, 0, 0, 0]; const N = 9; for (let i = 0; i < N; i++) { const x = Math.round(b.x0 + (b.x1 - b.x0) * (i + .5) / N), y = Math.round(b.y0 + (b.y1 - b.y0) * (i + .5) / N); const t = (x, y, dx, dy) => { for (let k = 0; k < near; k++) { const X = x + dx * k, Y = y + dy * k; if (X < 0 || Y < 0 || X >= w || Y >= h) return 0; if (M[Y * w + X]) return 1; } return 0; }; s[0] += t(x, Math.round(b.y0), 0, -1); s[2] += t(x, Math.round(b.y1), 0, 1); s[3] += t(Math.round(b.x0), y, -1, 0); s[1] += t(Math.round(b.x1), y, 1, 0); } return s.map(v => v / N);
  };
  const round = c => c.fill > .68 && c.fill < .9 && Math.max(c.W, c.H) / Math.min(c.W, c.H) < 1.9, items = [];
  const add = (type, b, rot, id, c) => { const v = rot % 2, W = b.x1 - b.x0, H = b.y1 - b.y0; items.push({ type, x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, w: v ? H : W, d: v ? W : H, rot, id, c }); };
  const back = (b, W, H, side) => { let i = side.indexOf(Math.max(...side)); if (Math.max(...side) < .5) i = W >= H ? 0 : 3; return i; };
  const classify = (b, L, id) => {
    const W = (b.x1 - b.x0) * mpp, H = (b.y1 - b.y0) * mpp, a = Math.max(W, H), s = Math.min(W, H), side = wallSide(b), bk = back(b, W, H, side), longSide = W >= H ? [0, 2] : [3, 1], atLong = longSide.find(i => side[i] > .6), n = L.length;
    const small = L.filter(c => round(c) && Math.max(c.W, c.H) > .09 && Math.max(c.W, c.H) < .28), bowl = L.filter(c => round(c) && Math.max(c.W, c.H) >= .26 && Math.max(c.W, c.H) < .66 && Math.min(c.W, c.H) > .2), inner = L.slice().sort((p, q) => q.A - p.A)[0], rm = R.list.find(q => q.id === id), wet = rm && rm.area < 13;
    if (small.length >= 3 && a < 1 && s > .3) return ['stove', atLong ?? bk];
    if (a > .42 && a < .95 && s > .28 && s < .6 && bowl.length === 1 && wet && (a / s > 1.2) && Math.max(bowl[0].W, bowl[0].H) > .3) { const g = bowl[0], end = W >= H ? ((g.cx - b.x0) > (b.x1 - g.cx) ? 3 : 1) : ((g.cy - b.y0) > (b.y1 - g.cy) ? 0 : 2); return ['toilet', Math.max(side[end], 0) >= .3 || side.every(v => v < .3) ? end : end]; }
    if (a > 1.3 && a < 2.05 && s > .55 && s < 1 && wet && inner.A > .45 * a * s && inner.x0 > b.x0 + 1 && inner.y0 > b.y0 + 1 && inner.x1 < b.x1 - 2 && inner.y1 < b.y1 - 2) return ['bath', atLong ?? bk];
    if (a > .62 && a < 1.35 && s > .6 && a / s < 1.45 && wet && (L.filter(c => c.fill > .38 && c.fill < .66).length >= 2 || (n <= 3 && side.filter(v => v > .6).length >= 2))) return ['shower', bk];
    if (a < .95 && s > .25 && bowl.length >= 1) return ['sink', atLong ?? bk];
    const pil = L.filter(c => c.fill > .7 && Math.max(c.W, c.H) > .3 && Math.max(c.W, c.H) < 1 && Math.min(c.W, c.H) > .18 && Math.min(c.W, c.H) < .65 && c.A < .25 * a * s);
    if (a > 1.7 && a < 2.45 && s > .75 && s < 2.3 && pil.length && pil.length < 6) { const p = pil[0], d = [p.cy - b.y0, b.x1 - p.cx, b.y1 - p.cy, p.cx - b.x0], opt = s > a * .85 ? [0, 1, 2, 3] : W >= H ? [1, 3] : [0, 2], e = opt.sort((i, j) => d[i] - d[j])[0]; if (d[e] * mpp < .75) return ['bed', e]; }
    if (s > .42 && s < .8 && a > 1.05 && atLong != null) return ['counter', atLong];
    if (a > 1.25 && a < 3.4 && s > .7 && s < 1.15 && n >= 2) return ['sofa', atLong ?? bk];
    if (a > .28 && a < .72 && s > .28) return ['chair', bk];
    if (a > .5 && a < 3 && s > .35 && s < 1.7) return ['table', bk];
    return null;
  };
  for (const L of Object.values(groups)) {
    const b = box(L), id = L[0].id, A = L.reduce((s, c) => s + c.A, 0), W = (b.x1 - b.x0) * mpp, H = (b.y1 - b.y0) * mpp; if (Math.max(W, H) < .26 || A < .05) continue;
    if (L.length > 45) continue; // плитка
    const fill = A / (W * H);
    if (fill > .62) { const t = classify(b, L, id); if (t) { add(t[0], b, t[1], id); if (t[0] === 'counter') for (const c of L) { const cb = box([c]); if (round(c) && Math.max(c.W, c.H) > .26 && Math.max(c.W, c.H) < .6) add('sink', cb, t[1], id); } continue; } }
    // составная фигура (кухня углом, стол со стульями): по отдельным ячейкам
    for (const c of L) { if (c.A < .1) continue; const cb = box([c]), sub = L.filter(q => q !== c && q.x0 >= c.x0 - 3 && q.x1 <= c.x1 + 3 && q.y0 >= c.y0 - 3 && q.y1 <= c.y1 + 3); if (c.fill < .55) { for (const q of split(c, w)) { const t = classify(q, [c], id); if (t && t[0] !== 'chair') add(t[0], q, t[1], id); } continue; } if (L.some(q => q !== c && q.A > c.A && q.x0 <= c.x0 + 3 && q.x1 >= c.x1 - 3 && q.y0 <= c.y0 + 3 && q.y1 >= c.y1 - 3)) { if (round(c) && Math.max(c.W, c.H) < .62 && c.A > .06) add('sink', cb, back(cb, c.W, c.H, wallSide(cb)), id); continue; } const t = classify(cb, [c, ...sub], id); if (t) add(t[0], cb, t[1], id); }
  }
  // уточнение по соседям: что стоит в той же комнате
  const area = id => R.list.find(q => q.id === id)?.area || 0, nm = id => R.names?.[id] || '', KIT = /k[uü]ch|kitch|m[əe]tb[əe]x|кухн|kök/i, WET = /bath|shower|wc|toilet|sanuz|vanna|hamam|tualet|санузел|ванн|туал|душ|с\/у/i;
  const ids = new Set(items.map(q => q.id)); for (const id of ids) {
    const I = items.filter(q => q.id === id), kit = KIT.test(nm(id)) || I.some(q => q.type === 'stove') || (area(id) > 7 && I.filter(q => q.type === 'counter').length > 1), wet = !kit && (WET.test(nm(id)) || I.some(q => q.type === 'toilet' || (q.type === 'bath' && area(id) < 13)));
    for (const q of I) {
      const a = Math.max(q.w, q.d) * mpp, s = Math.min(q.w, q.d) * mpp, b = q.rot % 2 ? { x0: q.x - q.d / 2, x1: q.x + q.d / 2, y0: q.y - q.w / 2, y1: q.y + q.w / 2 } : { x0: q.x - q.w / 2, x1: q.x + q.w / 2, y0: q.y - q.d / 2, y1: q.y + q.d / 2 }, side = wallSide(b), m = Math.max(...side);
      if (kit) { if (q.type === 'toilet') q.type = 'sink'; if (['shower', 'table', 'chair', 'bath'].includes(q.type) && m > .6 && s > .3 && s < .85) { q.type = 'counter'; } }
      else if (wet) { if (['wardrobe', 'counter', 'table', 'sofa'].includes(q.type) && a > 1.3 && a < 2.05 && s > .55 && s < 1) q.type = 'bath'; else if (['table', 'chair'].includes(q.type) && a < .75) q.type = m > .5 ? 'sink' : 'toilet'; else if (q.type === 'table' && a < 1.3 && s > .6) q.type = 'shower'; }
      else { if (q.type === 'shower') q.type = area(id) < 3 ? '' : 'table'; if (q.type === 'table' && m > .6 && s > .35 && s < .78 && a > .9 && !/living|sitting|qonaq|zal|гостин|зал|office|kabinet|кабинет/i.test(nm(id))) q.type = 'counter'; if (area(id) < 2.2 && q.type !== 'wardrobe') q.type = ''; if (q.type === 'toilet' || q.type === 'bath') q.type = q.type === 'bath' ? 'counter' : 'chair'; }
      if (q.type === 'table' && (a * s > area(id) * .5 || side.filter(v => v > .6).length > 2)) q.type = '';
      if (out.some(z => { const v = z.rot % 2, zw = (v ? z.d : z.w) / 2, zh = (v ? z.w : z.d) / 2, g = px(.2); return b.x0 < z.x + zw + g && b.x1 > z.x - zw - g && b.y0 < z.y + zh + g && b.y1 > z.y - zh - g; })) q.type = ''; if (!q.type) q.dead = 1;
    }
  }
  // комната подсказывает назначение: шкаф, а не столешница
  const has = (id, t) => items.some(q => q.id === id && t.includes(q.type));
  for (const q of items) if (q.type === 'counter' && !has(q.id, ['stove', 'sink']) && !/k[uü]ch|kitch|mətbəx|metbex|кухн|kök/i.test(R.names?.[q.id] || '')) q.type = has(q.id, ['bed']) || q.w * mpp < 2.6 ? 'wardrobe' : 'counter';
  for (const q of items) { if (items.some(z => z !== q && !z.dead && z.type !== 'counter' && Math.abs(z.x - q.x) < (z.w + z.d) / 4 && Math.abs(z.y - q.y) < (z.w + z.d) / 4 && z.w * z.d > q.w * q.d && !(q.type === 'sink' && z.type === 'counter'))) q.dead = 1; }
  return [...out, ...items.filter(q => !q.dead).map(({ id, c, dead, ...q }) => q)];
}
function split(c, w) { // Г-образная фигура: два прямоугольника
  const W = c.x1 - c.x0 + 1, H = c.y1 - c.y0 + 1, res = []; let px = c.px;
  for (let k = 0; k < 3 && px.length > c.px.length * .15; k++) { const g = new Uint8Array(W * H), hh = new Int32Array(W + 1); for (const p of px) g[(((p / w) | 0) - c.y0) * W + p % w - c.x0] = 1; let best = { s: 0 }; for (let y = 0; y < H; y++) { const st = []; for (let x = 0; x <= W; x++) { const v = x < W ? (hh[x] = g[y * W + x] ? hh[x] + 1 : 0) : 0; let i0 = x; while (st.length && st[st.length - 1][1] >= v) { const [i, z] = st.pop(), s = z * (x - i); if (s > best.s) best = { s, x0: c.x0 + i, x1: c.x0 + x, y0: c.y0 + y - z + 1, y1: c.y0 + y + 1 }; i0 = i; } st.push([i0, v]); } } if (best.s < c.px.length * .12) break; res.push(best); px = px.filter(p => { const x = p % w, y = (p / w) | 0; return x < best.x0 || x >= best.x1 || y < best.y0 || y >= best.y1; }); }
  return res;
}
