// Надписи на плане: подготовка картинки для чтения текста, разбор размеров и площадей, масштаб по ним.
import { components } from './recognize.js?v=a9f55d04';

// Находит строки надписей и вырезает каждую отдельно: стены, мебель и линии в вырезку не попадают.
// Строка: {vert, x, y, len, size, img: {g, w, h}} - центр, длина и высота в пикселях плана.
export function textLines(gray, fine, M, w, h) {
  const dim = Math.max(w, h), max = Math.max(26, dim * .034), ch = [], dots = [];
  const m = new Uint8Array(w * h); for (let i = 0; i < m.length; i++) m[i] = fine[i] && !M[i] ? 1 : 0;
  for (const c of components(m, w, h).list) { const W = c.x1 - c.x0 + 1, H = c.y1 - c.y0 + 1, a = Math.max(W, H); if (a > max * 2.6 || (a > max && Math.min(W, H) > max)) continue; if (a < 6) { if (c.px.length > 1) dots.push(c); } else ch.push(c); }
  const group = (list, v) => {
    const A = v ? ['y0', 'y1', 'x0', 'x1'] : ['x0', 'x1', 'y0', 'y1'], par = list.map((_, i) => i), f = i => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; }, S = c => c[A[3]] - c[A[2]] + 1, ord = list.map((c, i) => i).sort((p, q) => list[p][A[0]] - list[q][A[0]]);
    for (let n = 0; n < ord.length; n++) { const a = list[ord[n]], sa = S(a); if (sa > max) continue; for (let k = n + 1; k < ord.length; k++) { const b = list[ord[k]], sb = S(b), hh = Math.max(sa, sb); if (b[A[0]] - a[A[1]] > hh * 1.15) { if (b[A[0]] - a[A[1]] > max * 1.3) break; continue; } if (sb > max || Math.min(sa, sb) < hh * .38) continue; if (Math.min(a[A[3]], b[A[3]]) - Math.max(a[A[2]], b[A[2]]) < Math.min(sa, sb) * .55) continue; par[f(ord[n])] = f(ord[k]); } }
    const g = {}; list.forEach((c, i) => (g[f(i)] ||= []).push(c)); return Object.values(g);
  };
  const lines = [], left = [];
  for (const g of group(ch, false)) { const W = Math.max(...g.map(c => c.x1)) - Math.min(...g.map(c => c.x0)), H = Math.max(...g.map(c => c.y1 - c.y0)); if (g.length > 1 && W > H * 1.1) lines.push({ g, vert: false }); else left.push(...g); }
  for (const g of group(left, true)) { const L = Math.max(...g.map(c => c.y1)) - Math.min(...g.map(c => c.y0)), H = Math.max(...g.map(c => c.x1 - c.x0)); if (g.length > 1 && L > H * 1.1) lines.push({ g, vert: true }); else for (const c of g) if (c.x1 - c.x0 > (c.y1 - c.y0) * 1.4 && c.y1 - c.y0 > 7) lines.push({ g: [c], vert: false }); }
  const out = [];
  for (const { g, vert } of lines) {
    let x0 = Math.min(...g.map(c => c.x0)), x1 = Math.max(...g.map(c => c.x1)), y0 = Math.min(...g.map(c => c.y0)), y1 = Math.max(...g.map(c => c.y1)); const size = vert ? x1 - x0 + 1 : y1 - y0 + 1; if (size < 7) continue;
    const pad = Math.round(size * .25), all = [...g, ...dots.filter(c => c.x0 >= x0 - pad && c.x1 <= x1 + pad && c.y0 >= y0 - pad && c.y1 <= y1 + pad)], bx = x0 - 3, by = y0 - 3, W = x1 - x0 + 7, H = y1 - y0 + 7; let c = new Uint8Array(W * H).fill(255);
    for (const q of all) for (const p of q.px) { const x = p % w, y = (p / w) | 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const X = x + i - bx, Y = y + j - by; if (X >= 0 && Y >= 0 && X < W && Y < H && x + i >= 0 && x + i < w && y + j >= 0 && y + j < h) c[Y * W + X] = gray[(y + j) * w + x + i]; } }
    let cw = W, chh = H; if (vert) { const r = new Uint8Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) r[x * H + H - 1 - y] = c[y * W + x]; c = r; cw = H; chh = W; }
    out.push({ vert, x: (x0 + x1) / 2, y: (y0 + y1) / 2, len: vert ? y1 - y0 : x1 - x0, size, n: g.length, img: prepare(c, cw, chh) });
  }
  return out.sort((a, b) => b.n - a.n).slice(0, 140);
}
function prepare(g, w, h) { // к высоте около 48 точек, контраст до полного, поля
  const k = Math.max(1, Math.min(5, 48 / h)), W = Math.round(w * k), H = Math.round(h * k), P = 14, OW = W + 2 * P, o = new Uint8Array(OW * (H + 2 * P)).fill(255); let lo = 255; for (const v of g) if (v < lo) lo = v; const s = 255 / Math.max(30, 250 - lo);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const fx = Math.max(0, (x + .5) / k - .5), fy = Math.max(0, (y + .5) / k - .5), i = fx | 0, j = fy | 0, a = fx - i, b = fy - j, i1 = Math.min(w - 1, i + 1), j1 = Math.min(h - 1, j + 1), v = (g[j * w + i] * (1 - a) + g[j * w + i1] * a) * (1 - b) + (g[j1 * w + i] * (1 - a) + g[j1 * w + i1] * a) * b; o[(y + P) * OW + x + P] = Math.max(0, Math.min(255, (v - lo) * s)); }
  return { g: o, w: OW, h: H + 2 * P };
}

const N = '(\\d{1,2}[.,]\\d{1,3}|\\d{1,5})', clean = s => s.replace(/[OОо](?=\d)|(?<=\d)[OОо]/g, '0').replace(/[lI|](?=\d)|(?<=\d)[lI|](?=\d|$)/g, '1').replace(/[’‘´`]/g, "'").replace(/[”“″]|''/g, '"').replace(/\s+/g, ' ').trim();
const val = s => parseFloat(s.replace(',', '.'));
const metres = (s, u) => { const v = val(s); if (u) return /^(mm|мм)$/i.test(u) ? v / 1000 : /^(cm|sm|см)$/i.test(u) || (v >= 60 && !/[.,]/.test(s)) ? v / 100 : v; if (/[.,]/.test(s)) return v; if (v >= 500) return v / 1000; if (v >= 60) return v / 100; return null; };
// Одна строка текста: что это
export function parse(raw) {
  const s = clean(raw); let m;
  if ((m = s.match(/(\d+)\s*'\s*(\d+)?\s*"?\s*[xхX×*]\s*(\d+)\s*'\s*(\d+)?/))) return { k: 'pair', a: (+m[1] + (+m[2] || 0) / 12) * .3048, b: (+m[3] + (+m[4] || 0) / 12) * .3048 };
  if ((m = s.match(new RegExp(`${N}\\s*(mm|мм|cm|sm|см|m|м)?\\s*[xхXХ×*]\\s*${N}\\s*(mm|мм|cm|sm|см|m|м)?(?![\\d'])`, 'i')))) { const a = metres(m[1], m[2] || m[4]), b = metres(m[3], m[4] || m[2]); if (a > .5 && b > .5 && a < 40 && b < 40 && !/ft|фут/i.test(s)) return { k: 'pair', a, b }; return null; }
  if ((m = s.match(/(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:m|м|kv\.?\s*m|кв\.?\s*м)\s*[²2?*°'"]?(?![a-zа-я])/i)) && /[²2?*°'"]\s*$|kv|кв/i.test(s)) return { k: 'area', a: val(m[1]) };
  if ((m = s.match(/^(\d{1,3})\s*(?:m|м)$/i)) && +m[1] > 1 && +m[1] < 300) return { k: 'area', a: +m[1], weak: 1 };
  if ((m = s.match(/^S?\s*[=:]?\s*(\d{1,3}[.,]\d{1,2})$/))) return { k: 'num', v: val(m[1]), dec: 1 };
  if ((m = s.match(new RegExp(`^[^\\p{L}\\d]*${N}\\s*(mm|мм|cm|sm|см|m|м)?[^\\p{L}\\d]*$`, 'iu')))) { const v = metres(m[1], m[2]); return v ? { k: 'num', v, dec: /[.,]/.test(m[1]) ? 1 : 0 } : null; }
  if (/^(w\.?\s?c\.?|с\/у)\s*\d?$/i.test(s)) return { k: 'name', s };
  const words = s.match(/\p{L}{3,}/gu); if (words && !/\d{3}/.test(s) && s.length < 32 && words.join('').length > s.length * .6) return { k: 'name', s: s.replace(/^[^\p{L}]+|[^\p{L}\d.)]+$/gu, '') };
  return null;
}

// Масштаб: каждая надпись предлагает метры на пиксель, выбирается самая поддержанная величина.
export function scaleFrom(items, R, mpp, fine, w, h, sure = false) {
  const prior = v => { const q = Math.log(v / mpp); return Math.exp(-q * q / (2 * (sure ? .06 : .3))); };
  const votes = [], add = (v, wgt, it) => { if (v > 0 && isFinite(v)) votes.push({ v, w: wgt * prior(v), it }); };
  const room = it => { if (!R) return null; const id = R.at(it.x * mpp, it.y * mpp); if (id <= 0) return null; let x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1, n = 0; for (let j = 0; j < R.h; j++) for (let i = 0; i < R.w; i++) if (R.g[j * R.w + i] === id) { n++; if (i < x0) x0 = i; if (i > x1) x1 = i; if (j < y0) y0 = j; if (j > y1) y1 = j; } const k = R.cs / mpp; return { id, area: n * k * k, W: (x1 - x0 + 1) * k, H: (y1 - y0 + 1) * k, full: n / ((x1 - x0 + 1) * (y1 - y0 + 1)), ...ray(it, id, k) }; };
  const ray = (it, id, k) => { // свободное расстояние от надписи до стен: для открытых помещений точнее рамки
    const ci = Math.floor((it.x * mpp - R.ox) / R.cs), cj = Math.floor((it.y * mpp - R.oy) / R.cs), g = (i, j) => R.g[j * R.w + i] === id, med = a => a.sort((p, q) => p - q)[a.length >> 1], X = [], Y = [], n = Math.round(.35 / R.cs);
    for (let d = -n; d <= n; d += Math.max(1, n >> 2)) { if (g(ci, cj + d)) { let a = ci, b = ci; while (g(a - 1, cj + d)) a--; while (g(b + 1, cj + d)) b++; X.push(b - a + 1); } if (g(ci + d, cj)) { let a = cj, b = cj; while (g(ci + d, a - 1)) a--; while (g(ci + d, b + 1)) b++; Y.push(b - a + 1); } }
    return X.length && Y.length ? { rx: med(X) * k, ry: med(Y) * k } : {};
  };
  for (const it of items) {
    const p = it.p; if (!p) continue;
    if (p.k === 'pair') { const r = room(it); if (r) { const a = Math.max(p.a, p.b), b = Math.min(p.a, p.b), W = Math.max(r.W, r.H), H = Math.min(r.W, r.H); add(a / W, 1.2, it); add(b / H, 1.2, it); if (r.rx) { add(a / Math.max(r.rx, r.ry), 1.2, it); add(b / Math.min(r.rx, r.ry), 1.2, it); } if (r.full > .9) add(Math.sqrt(a * b / r.area), 1, it); } }
    if (p.k === 'area' || (p.k === 'num' && p.dec && !it.vert)) { const r = room(it), a = p.k === 'area' ? p.a : p.v; if (r && a > .8) add(Math.sqrt(a / r.area), p.k === 'area' ? (p.weak ? 1.5 : 2.5) : 1.2, it); }
    if (p.k === 'num') for (const L of dimLines(it, fine, w, h)) add(p.v / L, p.v < 1 ? .5 : 2, it);
  }
  if (!votes.length) return null; let best = null;
  for (const q of votes) { const s = votes.filter(z => Math.abs(z.v / q.v - 1) < .035), by = new Map(); for (const z of s) by.set(z.it, Math.max(by.get(z.it) || 0, z.w) + (by.has(z.it) ? z.w * .4 : 0)); const wt = [...by.values()].reduce((a, z) => a + z, 0), n = new Set(s.map(z => z.it)).size; if (!best || wt * n > best.wt * best.n) best = { wt, n, s }; }
  const s = best.s.sort((a, b) => a.v - b.v); let half = best.wt / 2, v = s[0].v; for (const z of s) { half -= z.w; v = z.v; if (half <= 0) break; }
  const used = [...new Set(s.map(z => z.it))]; const one = best.n === 1 && used[0].p.k === 'num' && used[0].p.v > 2 && Math.abs(Math.log(v / mpp)) < .14;
  return one || (best.n >= 2 && best.wt > 1.6) || used.some(i => i.p.k === 'area' && !i.p.weak) ? { mpp: v, n: best.n, used, total: new Set(votes.map(z => z.it)).size } : null;
}
// Размерная линия рядом с числом: длинная тонкая линия, на концах засечки или выносные линии.
function dimLines(it, fine, w, h) {
  const v = it.vert, out = [], at = (s, c) => { const x = v ? c : s, y = v ? s : c; return x >= 0 && y >= 0 && x < w && y < h ? fine[y * w + x] : 0; }, S = Math.round(v ? it.y : it.x), C = v ? it.x : it.y, H = Math.max(10, it.size), lim = v ? h : w;
  for (let d = 0; d <= H * 1.8; d++) for (const sg of d ? [1, -1] : [1]) {
    const c = Math.round(C + sg * d), on = s => at(s, c) || at(s, c - 1) || at(s, c + 1);
    // линия может прерываться под числом
    let L = S, R = S; const half = it.len / 2 + H * .8; while (L > S - half && !on(L)) L--; while (R < S + half && !on(R)) R++; if (!on(L) || !on(R)) continue;
    let a = L, b = R, miss = 0; for (let s = L; s > 0 && miss < 3; s--) if (on(s)) { a = s; miss = 0; } else miss++; miss = 0; for (let s = R; s < lim && miss < 3; s++) if (on(s)) { b = s; miss = 0; } else miss++;
    if (b - a < it.len * .9 || b - a < H * 1.5) continue;
    // засечки вдоль линии
    const tick = s => { let up = 0, dn = 0; for (let k = 2; k <= 7; k++) { let u = 0, q = 0; for (let e = -k; e <= k; e++) { if (at(s + e, c - k)) u = 1; if (at(s + e, c + k)) q = 1; } up += u; dn += q; } return up >= 5 && dn >= 5; };
    const T = []; for (let s = a - 2; s <= b + 2; s++) if (tick(s)) { const l = T[T.length - 1]; if (l && s - l[1] <= 3) l[1] = s; else T.push([s, s]); } const t = T.map(q => (q[0] + q[1]) / 2);
    const l = t.filter(q => q < S - it.len * .1).pop(), r = t.find(q => q > S + it.len * .1); if (l != null && r != null && r - l > it.len * .6) { out.push(r - l); break; } if (!t.length) { out.push(b - a); break; }
  }
  return out;
}
