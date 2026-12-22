// Распознавание стен, дверей и окон на растровом плане.
// Чистые функции без DOM: вход - массив яркости, выход - стены (осевые линии + толщина) и проёмы.

export function toGray(data, w, h) {
  const g = new Uint8Array(w * h);
  let sum = 0;
  for (let i = 0, p = 0; i < g.length; i++, p += 4) {
    const a = data[p + 3] / 255;
    const v = (data[p] * .299 + data[p + 1] * .587 + data[p + 2] * .114) * a + 255 * (1 - a);
    g[i] = v; sum += v;
  }
  if (sum / g.length < 110) for (let i = 0; i < g.length; i++) g[i] = 255 - g[i]; // белым по чёрному
  return g;
}

export function otsu(g) {
  const hist = new Float64Array(256);
  for (const v of g) hist[v]++;
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let wb = 0, sb = 0, best = 0, thr = 128;
  for (let i = 0; i < 256; i++) {
    wb += hist[i]; if (!wb) continue;
    const wf = g.length - wb; if (!wf) break;
    sb += i * hist[i];
    const d = sb / wb - (sum - sb) / wf, v = wb * wf * d * d;
    if (v > best) { best = v; thr = i; }
  }
  return Math.max(70, Math.min(215, thr));
}

// Наклон чертежа в градусах (-45..45): преобладающее направление границ.
export function skew(g, w, h) {
  const bins = new Float64Array(360); let tot = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const gx = g[i - w + 1] + 2 * g[i + 1] + g[i + w + 1] - g[i - w - 1] - 2 * g[i - 1] - g[i + w - 1];
    const gy = g[i + w - 1] + 2 * g[i + w] + g[i + w + 1] - g[i - w - 1] - 2 * g[i - w] - g[i - w + 1];
    const m = Math.hypot(gx, gy); if (m < 250) continue;
    let a = Math.atan2(gy, gx) * 180 / Math.PI; a = ((a % 90) + 90) % 90;
    bins[Math.round(a * 4) % 360] += m; tot += m;
  }
  if (!tot) return 0;
  const sm = i => { let s = 0; for (let k = -3; k <= 3; k++) s += bins[(i + k + 360) % 360]; return s; };
  let bi = 0, bv = 0;
  for (let i = 0; i < 360; i++) { const v = sm(i); if (v > bv) { bv = v; bi = i; } }
  if (bv < 1.6 * sm(0) || bv / tot < .2) return 0;
  let s = 0, c = 0;
  for (let k = -6; k <= 6; k++) { const v = bins[(bi + k + 360) % 360]; s += v * k; c += v; }
  let a = (bi + s / c) / 4; if (a > 45) a -= 90;
  if (Math.abs(a) < .35) return 0;
  // уточнение: при верном угле линии собираются в самые острые пики проекций
  const pts = [], st = Math.max(1, Math.round(Math.sqrt(w * h / 9e5)));
  for (let y = 0; y < h; y += st) for (let x = 0; x < w; x += st) if (g[y * w + x] < 128) pts.push(x, y);
  const D = Math.ceil(Math.hypot(w, h)); let best = a, bs = -1;
  for (let t = a - 1.5; t <= a + 1.5; t += .1) {
    const r = t * Math.PI / 180, cs = Math.cos(r), sn = Math.sin(r), H = new Float64Array(4 * D + 4); let e = 0;
    for (let i = 0; i < pts.length; i += 2) { H[Math.round(pts[i] * cs + pts[i + 1] * sn) + D]++; H[Math.round(pts[i + 1] * cs - pts[i] * sn) + 3 * D]++; }
    for (let i = 1; i < H.length; i++) e += (H[i] - H[i - 1]) ** 2; if (e > bs) { bs = e; best = t; }
  }
  return best;
}

// ---- морфология ----
function erode1(src, w, h, k, vert) {
  const out = new Uint8Array(w * h);
  const [A, B, sa, sb] = vert ? [w, h, 1, w] : [h, w, w, 1];
  for (let a = 0; a < A; a++) { let run = 0; for (let b = B - 1; b >= 0; b--) { const i = a * sa + b * sb; run = src[i] ? run + 1 : 0; if (run >= k) out[i] = 1; } }
  return out;
}
function dilate1(src, w, h, k, vert) { // якорь в начале: обратная операция к erode1
  const out = new Uint8Array(w * h);
  const [A, B, sa, sb] = vert ? [w, h, 1, w] : [h, w, w, 1];
  for (let a = 0; a < A; a++) { let left = 0; for (let b = 0; b < B; b++) { const i = a * sa + b * sb; if (src[i]) left = k; if (left > 0) { out[i] = 1; left--; } } }
  return out;
}
const open = (m, w, h, kx, ky) => dilate1(dilate1(erode1(erode1(m, w, h, kx), w, h, ky, 1), w, h, ky, 1), w, h, kx);
function shift(m, w, h, dx, dy) {
  const o = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) { const yy = y + dy; if (yy < 0 || yy >= h) continue; for (let x = 0; x < w; x++) { const xx = x + dx; if (xx >= 0 && xx < w && m[y * w + x]) o[yy * w + xx] = 1; } }
  return o;
}
function dilateC(m, w, h, r) { const k = 2 * r + 1; return shift(dilate1(dilate1(m, w, h, k), w, h, k, 1), w, h, -r, -r); }
function closeC(m, w, h, r) {
  const d = dilateC(m, w, h, r), k = 2 * r + 1;
  return shift(erode1(erode1(d, w, h, k), w, h, k, 1), w, h, r, r);
}
function runs(m, w, h, vert) {
  const out = new Uint16Array(w * h);
  const [A, B, sa, sb] = vert ? [w, h, 1, w] : [h, w, w, 1];
  for (let a = 0; a < A; a++) for (let b = 0; b < B;) {
    if (!m[a * sa + b * sb]) { b++; continue; }
    let e = b; while (e < B && m[a * sa + e * sb]) e++;
    for (let k = b; k < e; k++) out[a * sa + k * sb] = e - b;
    b = e;
  }
  return out;
}
function components(m, w, h) {
  const lab = new Int32Array(w * h), list = [], st = [];
  for (let i = 0; i < m.length; i++) {
    if (!m[i] || lab[i]) continue;
    const id = list.length + 1, px = []; lab[i] = id; st.push(i);
    let x0 = w, x1 = 0, y0 = h, y1 = 0;
    while (st.length) {
      const p = st.pop(), x = p % w, y = (p / w) | 0; px.push(p);
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && m[p - 1] && !lab[p - 1]) { lab[p - 1] = id; st.push(p - 1); }
      if (x < w - 1 && m[p + 1] && !lab[p + 1]) { lab[p + 1] = id; st.push(p + 1); }
      if (y > 0 && m[p - w] && !lab[p - w]) { lab[p - w] = id; st.push(p - w); }
      if (y < h - 1 && m[p + w] && !lab[p + w]) { lab[p + w] = id; st.push(p + w); }
    }
    list.push({ px, x0, x1, y0, y1 });
  }
  return { lab, list };
}
function wmedian(hist, q = .5) {
  let t = 0; for (const v of hist) t += v; if (!t) return 0;
  let s = 0; for (let i = 0; i < hist.length; i++) { s += hist[i]; if (s >= t * q) return i; } return 0;
}

// ---- маска стен ----
function solidMask(ink, w, h, sens, maxT) {
  const hr = runs(ink, w, h), vr = runs(ink, w, h, 1), hist = new Float64Array(maxT * 2 + 2);
  for (let i = 0; i < ink.length; i++) if (ink[i]) { const a = Math.min(hr[i], vr[i]), b = Math.max(hr[i], vr[i]); if (a < hist.length && b >= 3 * a) hist[a]++; }
  // тонкие линии: первый пик гистограммы
  let thin = 1; for (let i = 1; i <= 6; i++) if (hist[i] > hist[thin]) thin = i;
  const cut = Math.max(3, Math.ceil(thin * 1.8));
  const th = hist.map((v, i) => i >= cut && i <= maxT * 1.2 ? v : 0);
  const T = wmedian(th) || cut + 1, tMin = Math.max(3, Math.round(Math.max(cut, T * .38) / sens));
  return { M: open(ink, w, h, tMin, tMin), T: Math.max(T, tMin), tMin };
}
function hollowMask(ink, w, h, sens, maxT) {
  const inv = ink.map(v => v ? 0 : 1), list = components(inv, w, h).list.filter(c => c.x0 > 0 && c.y0 > 0 && c.x1 < w - 1 && c.y1 < h - 1); // поле листа - не стена
  const d = new Uint16Array(w * h); // шахматное расстояние до линии
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (inv[i]) d[i] = x && y && x < w - 1 ? 1 + Math.min(d[i - 1], d[i - w], d[i - w - 1], d[i - w + 1]) : 1; }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (inv[i]) d[i] = x && y < h - 1 && x < w - 1 ? Math.min(d[i], 1 + Math.min(d[i + 1], d[i + w], d[i + w + 1], d[i + w - 1])) : 1; }
  const hist = new Float64Array(maxT + 2), cand = [];
  for (const c of list) {
    let m = 0; for (const p of c.px) if (d[p] > m) m = d[p];
    const wd = 2 * m - 1; if (wd > maxT || wd < 3 || c.px.length < 2 * wd * wd) continue;
    c.wd = wd; hist[wd] += c.px.length; cand.push(c);
  }
  const T0 = wmedian(hist) || 6, lo = Math.max(3, T0 * .3 / sens), F = new Uint8Array(w * h);
  // параллельные узкие полосы одной длины - окно, ступени или мебель, а не стена
  const thinC = list.filter(c => c.px.length > .85 * (c.x1 - c.x0 + 1) * (c.y1 - c.y0 + 1) && Math.min(c.x1 - c.x0, c.y1 - c.y0) < T0 * 1.7 && c.px.length > 30);
  const twin = (a, b, l0, l1, s0, s1) => { const la = a[l1] - a[l0], lb = b[l1] - b[l0], ov = Math.min(a[l1], b[l1]) - Math.max(a[l0], b[l0]), gap = Math.max(a[s0], b[s0]) - Math.min(a[s1], b[s1]); return ov > .85 * Math.max(la, lb) && gap > 0 && gap < 7 && la > 1.5 * (a[s1] - a[s0]); };
  for (const a of cand) a.skip = a.wd > T0 * 1.75 || thinC.some(b => b !== a && (twin(a, b, 'x0', 'x1', 'y0', 'y1') || twin(a, b, 'y0', 'y1', 'x0', 'x1')));
  // короткие простенки и углы: прямоугольная ячейка размером с толщину стены
  for (const c of list) if (c.wd == null) { const a = c.x1 - c.x0 + 1, b = c.y1 - c.y0 + 1, m = Math.min(a, b); if (Math.max(a, b) < 2.2 * T0 && m > T0 * .4 && c.px.length > .9 * a * b) { c.wd = m; cand.push(c); } }
  for (const c of cand) if (c.wd >= lo && !c.skip) for (const p of c.px) F[p] = 1;
  const grown = dilateC(F, w, h, 2), M = new Uint8Array(w * h);
  for (let i = 0; i < M.length; i++) M[i] = F[i] || (grown[i] && ink[i]) ? 1 : 0;
  const T = T0 + 3, big = Math.round(Math.max(wmedian(hist, .92) + 4, T) * 1.7);
  const B = open(M, w, h, big, big); // лестницы и заливка мебели - не стены
  for (let i = 0; i < M.length; i++) if (B[i]) M[i] = 0;
  const tMin = Math.max(3, Math.round(lo));
  return { M: open(M, w, h, tMin, tMin), T, tMin };
}

// ---- прямые участки вдоль одной оси; сегмент {c, t, a, b}: центр, толщина, начало, конец ----
function segments(M, w, h, T, tMin, vert) {
  const L = Math.max(tMin + 2, Math.round(T * 1.4));
  const O = vert ? open(M, w, h, tMin, L) : open(M, w, h, L, tMin), out = [];
  const tol = Math.max(2, T * .15);
  for (const c of components(O, w, h).list) {
    const o = vert ? c.y0 : c.x0, n = (vert ? c.y1 : c.x1) - o + 1;
    const lo = new Int32Array(n).fill(1e9), hi = new Int32Array(n).fill(-1);
    for (const p of c.px) { const x = p % w, y = (p / w) | 0, k = (vert ? y : x) - o, v = vert ? x : y; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
    let s = 0, ml = lo[0], mh = hi[0];
    const flush = e => {
      const len = e - s; if (len < 1) return;
      const l = [...lo.slice(s, e)].sort((a, b) => a - b)[len >> 1], u = [...hi.slice(s, e)].sort((a, b) => a - b)[len >> 1], t = u - l + 1;
      if (len >= t && len >= T * .8 && t <= T * 4) out.push({ c: (l + u + 1) / 2, t, a: o + s, b: o + e });
    };
    for (let k = 1; k <= n; k++) {
      if (k === n || Math.abs(lo[k] - ml) > tol || Math.abs(hi[k] - mh) > tol) { flush(k); s = k; ml = lo[k]; mh = hi[k]; }
    }
  }
  return out;
}

// Наклонные стены: остаток маски, приближённый отрезками.
function diagonals(M, w, h, T, tMin, segsH, segsV) {
  const R = M.slice(), m = 2;
  const wipe = (x0, y0, x1, y1) => { for (let y = Math.max(0, Math.floor(y0 - m)); y < Math.min(h, y1 + m); y++) for (let x = Math.max(0, Math.floor(x0 - m)); x < Math.min(w, x1 + m); x++) R[y * w + x] = 0; };
  for (const s of segsH) wipe(s.a, s.c - s.t / 2, s.b, s.c + s.t / 2);
  for (const s of segsV) wipe(s.c - s.t / 2, s.a, s.c + s.t / 2, s.b);
  const k = Math.max(2, Math.round(tMin * .7)), out = [];
  const fit = (px, depth) => {
    if (px.length < T * T * 1.6) return;
    let mx = 0, my = 0; for (const p of px) { mx += p % w; my += (p / w) | 0; } mx /= px.length; my /= px.length;
    let xx = 0, yy = 0, xy = 0; for (const p of px) { const x = p % w - mx, y = ((p / w) | 0) - my; xx += x * x; yy += y * y; xy += x * y; }
    const an = .5 * Math.atan2(2 * xy, xx - yy), ux = Math.cos(an), uy = Math.sin(an);
    let a = 1e9, b = -1e9, dv = 0; for (const p of px) { const x = p % w - mx, y = ((p / w) | 0) - my, s = x * ux + y * uy, q = Math.abs(y * ux - x * uy); if (s < a) a = s; if (s > b) b = s; if (q > dv) dv = q; }
    const len = b - a + 1, t = px.length / len;
    if (dv > t * .5 + Math.max(2, t * .35) && depth < 4 && len > 3 * T) {
      const mid = (a + b) / 2, A = [], B = [];
      for (const p of px) ((p % w - mx) * ux + (((p / w) | 0) - my) * uy < mid ? A : B).push(p);
      fit(A, depth + 1); fit(B, depth + 1); return;
    }
    if (len < 1.7 * t || t < tMin * .7) return;
    const e = depth ? t * .3 : T * .5; // небольшой нахлёст, чтобы стыки не светились
    out.push({ x1: mx + ux * (a - e) + .5, y1: my + uy * (a - e) + .5, x2: mx + ux * (b + e) + .5, y2: my + uy * (b + e) + .5, t, diag: 1 });
  };
  for (const c of components(open(R, w, h, k, k), w, h).list) fit(c.px, 0);
  return out;
}

// ---- проёмы ----
function probe(ink, w, h, vert) {
  const at = (s, v) => { const x = Math.round(vert ? v : s), y = Math.round(vert ? s : v); return x >= 0 && y >= 0 && x < w && y < h ? ink[y * w + x] : 0; };
  const near = (s, v, r) => { for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) if (at(s + i, v + j)) return 1; return 0; };
  return {
    lines(a, b, c, t) { // сколько тонких линий идёт вдоль проёма
      let n = 0, prev = 0; const g = b - a;
      for (let v = c - t * .62; v <= c + t * .62; v++) {
        let hit = 0, N = 0; for (let s = a + g * .06; s <= b - g * .06; s += 1) { N++; if (at(s, v)) hit++; }
        const on = hit > .86 * N; if (on && !prev) n++; prev = on;
      }
      return n;
    },
    arc(a, b, c, t) { // дуга открывания: петля, сторона, качество
      const g = b - a, tol = Math.max(1, Math.round(g * .035)); let best = null;
      const test = (hs, dir, side, r) => {
        for (const off of [0, .5, -.5]) for (const k of [1, .93, 1.07]) {
          let hit = 0, inn = 0; const N = 14;
          for (let i = 0; i < N; i++) { const an = (14 + 62 * i / (N - 1)) * Math.PI / 180, cs = Math.cos(an) * dir, sn = Math.sin(an) * side, v0 = c + off * side * t; if (near(hs + cs * r * k, v0 + sn * r * k, tol)) hit++; if (near(hs + cs * r * .62, v0 + sn * r * .62, 0)) inn++; }
          const q = hit / N - (inn / N > .5 ? 1 : 0); if (!best || q > best.q) best = { q, hinge: dir > 0 ? 0 : 1, side };
        }
      };
      for (const side of [1, -1]) { test(a, 1, side, g); test(b, -1, side, g); }
      if (best.q >= .75) return best;
      const single = best; best = null;
      for (const side of [1, -1]) { test(a, 1, side, g / 2); const l = best.q; best = null; test(b, -1, side, g / 2); const r = best.q; best = null; if (l >= .75 && r >= .75) return { q: Math.min(l, r), hinge: 0, side, double: true }; }
      return single.q >= .75 ? single : null;
    }
  };
}

function link(segs, perp, ink, w, h, T, vert, gapMax, inner) {
  const P = probe(ink, w, h, vert), walls = [];
  segs.sort((p, q) => p.a - q.a);
  const used = new Set();
  const crossing = (a, b, c) => perp.some(p => p.c > a + T * .3 && p.c < b - T * .3 && p.a < c + T * .3 && p.b > c - T * .3);
  const kind = (a, b, c, t) => {
    const g = b - a, d = g < gapMax * .62 && P.arc(a, b, c, t);
    if (d) return { type: 'door', hinge: d.hinge, side: d.side, double: !!d.double };
    const n = P.lines(a, b, c, t);
    if (n >= 2) return { type: 'window' };
    if (n === 1) return { type: g < gapMax * .35 ? 'door' : 'window', hinge: 0, side: 1 };
    return null;
  };
  for (const s of segs) {
    if (used.has(s)) continue; used.add(s);
    const W = { a: s.a, b: s.b, cs: s.c * (s.b - s.a), ts: s.t * (s.b - s.a), n: s.b - s.a, ops: [] };
    let end = s;
    for (;;) {
      const c = W.cs / W.n, t = W.ts / W.n; let nx = null;
      for (const q of segs) if (!used.has(q) && Math.abs(q.c - c) < .5 * Math.min(Math.max(q.t, t), 1.6 * Math.min(q.t, t)) && Math.min(q.t, t) / Math.max(q.t, t) > .55 && q.a > end.b - T * 1.2 && (!nx || q.a < nx.a)) nx = q;
      if (!nx) break;
      const g = nx.a - W.b;
      if (g > T * .9) {
        if (g > gapMax || crossing(W.b, nx.a, c)) break;
        const k = kind(W.b, nx.a, c, t);
        if (!k && g > gapMax * .5) break;
        W.ops.push({ s: (W.b + nx.a) / 2, len: g, ...(k || { type: 'open' }) });
      }
      used.add(nx); const n = nx.b - nx.a; W.cs += nx.c * n; W.ts += nx.t * n; W.n += n; W.b = Math.max(W.b, nx.b); end = nx;
    }
    walls.push({ c: W.cs / W.n, t: W.ts / W.n, a: W.a, b: W.b, ops: W.ops });
  }
  // проём вплотную к поперечной стене
  for (const W of walls) for (const dir of [1, -1]) {
    const e = dir > 0 ? W.b : W.a; let hit = null;
    for (const p of perp) if (p.a < W.c + T * .5 && p.b > W.c - T * .5) {
      const f = p.c - dir * p.t / 2, g = (f - e) * dir;
      if (g > -p.t - 2 && g < T * .9) { hit = null; if (g > 0) { if (dir > 0) W.b = f + 1; else W.a = f - 1; } break; }
      if (g >= T * .9 && g < gapMax * .62 && (!hit || g < hit.g)) hit = { g, f };
    }
    if (!hit || walls.some(q => q !== W && Math.abs(q.c - W.c) < T && q.a < Math.max(e, hit.f) && q.b > Math.min(e, hit.f))) continue;
    const a = Math.min(e, hit.f), b = Math.max(e, hit.f), k = kind(a, b, W.c, W.t);
    if (!k) continue;
    W.ops.push({ s: (a + b) / 2, len: b - a, ...k });
    if (dir > 0) W.b = hit.f + 1; else W.a = hit.f - 1;
  }
  // контурные стены: окно нарисовано линиями внутри толщины стены
  if (inner) for (const W of walls) {
    const lo = Math.round(W.c - W.t * .27), hi = Math.round(W.c + W.t * .27); let s0 = -1, miss = 0;
    for (let s = Math.round(W.a); s <= W.b + 1; s++) {
      let on = 0; if (s < W.b) for (let v = lo; v <= hi && !on; v++) { const i = vert ? s * w + v : v * w + s; if (inner[i] > W.t * 1.6) on = 1; }
      if (on) { if (s0 < 0) s0 = s; miss = 0; } else if (s0 >= 0 && ++miss > 3) {
        const e = s - miss + 1, g = e - s0;
        if (g > W.t * 1.4 && g < gapMax * 1.3 && g < (W.b - W.a) * .97 && !W.ops.some(o => Math.abs(o.s - (s0 + e) / 2) < (o.len + g) / 2)) W.ops.push({ s: (s0 + e) / 2, len: g, type: 'window' });
        s0 = -1; miss = 0;
      }
    }
  }
  return walls;
}

export function recognize(gray, w, h, o = {}) {
  const thr = o.thr || otsu(gray), sens = o.sens || 1, dim = o.region ? Math.max(o.region.w, o.region.h) : Math.max(w, h);
  const ink = new Uint8Array(w * h), r = o.region;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!r || (x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h)) ink[y * w + x] = gray[y * w + x] <= thr ? 1 : 0;
  // буквы, цифры и пунктир не участвуют в поиске стен
  const main = ink.slice(), small = dim * .028;
  for (const c of components(ink, w, h).list) { const a = c.x1 - c.x0 + 1, b = c.y1 - c.y0 + 1; if (Math.max(a, b) < small && c.px.length < .8 * a * b) for (const p of c.px) main[p] = 0; }
  const maxT = Math.max(12, Math.round(o.mpp ? .75 / o.mpp : dim * .045));
  const run = style => {
    let k;
    if (style === 'hollow') k = hollowMask(closeC(main, w, h, 1), w, h, sens, maxT);
    else if (style === 'hatch') k = solidMask(closeC(main, w, h, Math.max(2, Math.round(dim * .004))), w, h, sens, maxT);
    else k = solidMask(main, w, h, sens, maxT);
    const { M, T, tMin } = k;
    const H = segments(M, w, h, T, tMin, 0), V = segments(M, w, h, T, tMin, 1), D = diagonals(M, w, h, T, tMin, H, V);
    const len = [...H, ...V].reduce((s, q) => s + q.b - q.a, 0) + D.reduce((s, q) => s + Math.hypot(q.x2 - q.x1, q.y2 - q.y1), 0);
    return { style, T, H, V, D, len };
  };
  let R;
  if (!o.style || o.style === 'auto') { const a = run('solid'), b = run('hollow'); R = a.len > dim * 1.2 && a.len >= b.len * .4 || a.len >= b.len ? a : b; }
  else R = run(o.style);
  const { T, H, V, D, style } = R, gapMax = o.mpp ? 3.4 / o.mpp : Math.min(dim * .3, T * 18);
  const inn = style !== 'solid' ? [runs(ink, w, h), runs(ink, w, h, 1)] : [null, null];
  const lh = link(H, V, ink, w, h, T, 0, gapMax, inn[0]), lv = link(V, H, ink, w, h, T, 1, gapMax, inn[1]);
  let walls = [
    ...lh.map(q => ({ x1: q.a, y1: q.c, x2: q.b, y2: q.c, t: q.t, ops: q.ops.map(p => ({ ...p, s: p.s - q.a })) })),
    // для вертикальной оси поворот меняет знак стороны
    ...lv.map(q => ({ x1: q.c, y1: q.a, x2: q.c, y2: q.b, t: q.t, ops: q.ops.map(p => ({ ...p, s: p.s - q.a, side: -(p.side || 1) })) })),
    ...D.map(q => ({ ...q, ops: [] }))];

  // Отсев: обрывки, не связанные с основной сетью стен (надписи, мебель, штамп)
  const n = walls.length, par = [...Array(n).keys()], find = i => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (segDist(walls[i], walls[j]) < (walls[i].t + walls[j].t) / 2 + T * .3) par[find(i)] = find(j);
  const L = {}; walls.forEach((q, i) => { const k = find(i); L[k] = (L[k] || 0) + Math.hypot(q.x2 - q.x1, q.y2 - q.y1); });
  const top = Math.max(0, ...Object.values(L));
  walls = walls.filter((q, i) => L[find(i)] > Math.max(top * .07, T * 5));

  // Масштаб: дверь около 0,9 м, иначе типичная толщина стены
  let mpp = o.mpp, by = 'file';
  if (!mpp) {
    const d = walls.flatMap(q => q.ops).filter(p => p.type === 'door' && !p.double && p.len > T * .9).map(p => p.len).sort((a, b) => a - b);
    if (d.length) { mpp = .9 / d[d.length >> 1]; by = 'door'; } else { mpp = .2 / T; by = 'wall'; }
  }
  return { walls, T, thr, style, mpp, by };
}

export function segDist(a, b) {
  const pt = (px, py, s) => { const dx = s.x2 - s.x1, dy = s.y2 - s.y1, k = Math.max(0, Math.min(1, ((px - s.x1) * dx + (py - s.y1) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(px - s.x1 - k * dx, py - s.y1 - k * dy); };
  const cr = (ax, ay, bx, by, cx, cy) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const d1 = cr(a.x1, a.y1, a.x2, a.y2, b.x1, b.y1), d2 = cr(a.x1, a.y1, a.x2, a.y2, b.x2, b.y2), d3 = cr(b.x1, b.y1, b.x2, b.y2, a.x1, a.y1), d4 = cr(b.x1, b.y1, b.x2, b.y2, a.x2, a.y2);
  if (d1 * d2 < 0 && d3 * d4 < 0) return 0;
  return Math.min(pt(a.x1, a.y1, b), pt(a.x2, a.y2, b), pt(b.x1, b.y1, a), pt(b.x2, b.y2, a));
}

// ---- помещения: заливка сетки между стенами ----
export function rooms(walls, mpp) {
  if (!walls.length) return null;
  const W = walls.map(q => ({ x1: q.x1 * mpp, y1: q.y1 * mpp, x2: q.x2 * mpp, y2: q.y2 * mpp, t: q.t * mpp }));
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const q of W) { const l = Math.hypot(q.x2 - q.x1, q.y2 - q.y1) || 1, ex = Math.abs(q.y2 - q.y1) / l * q.t / 2, ey = Math.abs(q.x2 - q.x1) / l * q.t / 2; x0 = Math.min(x0, q.x1 - ex, q.x2 - ex); x1 = Math.max(x1, q.x1 + ex, q.x2 + ex); y0 = Math.min(y0, q.y1 - ey, q.y2 - ey); y1 = Math.max(y1, q.y1 + ey, q.y2 + ey); }
  const cs = Math.max(.05, Math.max(x1 - x0, y1 - y0) / 700), ox = x0 - 2 * cs, oy = y0 - 2 * cs, w = Math.ceil((x1 - x0) / cs) + 4, h = Math.ceil((y1 - y0) / cs) + 4;
  const g = new Int32Array(w * h); // -1 стена, -2 улица, >0 помещение
  for (const q of W) {
    const dx = q.x2 - q.x1, dy = q.y2 - q.y1, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l, ht = Math.max(q.t / 2, cs * .8);
    const ex = Math.abs(uy) * ht, ey = Math.abs(ux) * ht;
    for (let j = Math.max(0, Math.floor((Math.min(q.y1, q.y2) - ey - oy) / cs)); j <= Math.min(h - 1, (Math.max(q.y1, q.y2) + ey - oy) / cs); j++)
      for (let i = Math.max(0, Math.floor((Math.min(q.x1, q.x2) - ex - ox) / cs)); i <= Math.min(w - 1, (Math.max(q.x1, q.x2) + ex - ox) / cs); i++) {
        const px = ox + (i + .5) * cs - q.x1, py = oy + (j + .5) * cs - q.y1, s = px * ux + py * uy, v = Math.abs(py * ux - px * uy);
        if (s >= -cs * .5 && s <= l + cs * .5 && v <= ht) g[j * w + i] = -1;
      }
  }
  const flood = (start, id) => {
    const st = [start], px = []; g[start] = id;
    while (st.length) { const p = st.pop(), x = p % w; px.push(p); if (x > 0 && !g[p - 1]) { g[p - 1] = id; st.push(p - 1); } if (x < w - 1 && !g[p + 1]) { g[p + 1] = id; st.push(p + 1); } if (p >= w && !g[p - w]) { g[p - w] = id; st.push(p - w); } if (p < w * (h - 1) && !g[p + w]) { g[p + w] = id; st.push(p + w); } }
    return px;
  };
  flood(0, -2);
  const list = [];
  for (let i = 0; i < g.length; i++) if (!g[i]) {
    const id = list.length + 1, px = flood(i, id), area = px.length * cs * cs;
    if (area < .35) { for (const p of px) g[p] = -1; continue; }
    // точка подписи: самая удалённая от стен
    const set = px.length > 4000 ? px.filter((_, k) => k % Math.ceil(px.length / 4000) === 0) : px; let bp = px[0], bd = -1;
    for (const p of set) { const x = p % w, y = (p / w) | 0; let r = 0; while (r < 200 && g[y * w + x - r] === id && g[y * w + x + r] === id && g[(y - r) * w + x] === id && g[(y + r) * w + x] === id) r++; if (r > bd) { bd = r; bp = p; } }
    list.push({ id, area, x: ox + (bp % w + .5) * cs, y: oy + (((bp / w) | 0) + .5) * cs });
  }
  return { g, w, h, cs, ox, oy, list, x0, y0, x1, y1, at(x, y) { const i = Math.floor((x - ox) / cs), j = Math.floor((y - oy) / cs); return i < 0 || j < 0 || i >= w || j >= h ? -2 : g[j * w + i]; } };
}

// ---- DXF: линии плана в метрах ----
export function parseDXF(txt) {
  const ln = txt.split(/\r\n|\r|\n/), pr = [];
  for (let i = 0; i + 1 < ln.length; i += 2) pr.push([+ln[i].trim(), ln[i + 1].trim()]);
  let unit = 0, sec = '', i = 0; const blocks = {}, main = []; let block = null;
  const f = v => parseFloat(v) || 0;
  while (i < pr.length) {
    const [c, v] = pr[i];
    if (c === 9 && v === '$INSUNITS') { unit = +pr[i + 1][1]; i += 2; continue; }
    if (c !== 0) { i++; continue; }
    if (v === 'SECTION') { sec = pr[i + 1]?.[1]; i += 2; continue; }
    if (v === 'ENDSEC') { sec = ''; i++; continue; }
    if (sec !== 'BLOCKS' && sec !== 'ENTITIES') { i++; continue; }
    let j = i + 1; const e = { k: v, layer: '0', p: [] };
    let cur = null;
    while (j < pr.length && pr[j][0] !== 0) {
      const [a, b] = pr[j++];
      if (a === 8) e.layer = b; else if (a === 2) e.name = b; else if (a === 67) e.paper = +b;
      else if (a === 10) { cur = { x: f(b), y: 0, bulge: 0 }; e.p.push(cur); } else if (a === 20) { if (cur) cur.y = f(b); }
      else if (a === 11) e.x2 = f(b); else if (a === 21) e.y2 = f(b);
      else if (a === 40) e.r = f(b); else if (a === 41) e.v41 = f(b); else if (a === 42) { e.v42 = f(b); if (cur) cur.bulge = f(b); }
      else if (a === 50) e.a0 = f(b); else if (a === 51) e.a1 = f(b); else if (a === 70) e.flag = +b;
      else if (a === 230) e.nz = f(b);
    }
    i = j;
    if (v === 'BLOCK') { block = { base: e.p[0] || { x: 0, y: 0 }, ents: [] }; blocks[e.name] = block; continue; }
    if (v === 'ENDBLK') { block = null; continue; }
    if (v === 'POLYLINE') { e.p = []; e.k = 'LWPOLYLINE'; while (i < pr.length && !(pr[i][0] === 0 && pr[i][1] !== 'VERTEX')) { if (pr[i][0] === 0) e.p.push({ x: 0, y: 0, bulge: 0 }); const q = e.p[e.p.length - 1]; if (q) { if (pr[i][0] === 10) q.x = f(pr[i][1]); if (pr[i][0] === 20) q.y = f(pr[i][1]); if (pr[i][0] === 42) q.bulge = f(pr[i][1]); } i++; } }
    if (!e.paper) (block && sec === 'BLOCKS' ? block.ents : main).push(e);
  }
  const out = [];
  const emit = (e, T, layer) => {
    const lay = e.layer === '0' && layer ? layer : e.layer, P = (x, y) => [T[0] * x + T[2] * y + T[4], T[1] * x + T[3] * y + T[5]];
    const add = pts => out.push({ layer: lay, pts }), z = e.nz < 0 ? -1 : 1;
    const arc = (cx, cy, r, a, b) => { const n = Math.max(4, Math.ceil(Math.abs(b - a) / .12)), q = []; for (let k = 0; k <= n; k++) { const t = a + (b - a) * k / n; q.push(P(z * (cx + r * Math.cos(t)), cy + r * Math.sin(t))); } add(q); };
    if (e.k === 'LINE' && e.p[0]) add([P(e.p[0].x, e.p[0].y), P(e.x2 || 0, e.y2 || 0)]);
    else if (e.k === 'CIRCLE' && e.p[0]) arc(e.p[0].x, e.p[0].y, e.r, 0, 2 * Math.PI);
    else if (e.k === 'ARC' && e.p[0]) { const a = (e.a0 || 0) * Math.PI / 180; let b = (e.a1 || 0) * Math.PI / 180; if (b <= a) b += 2 * Math.PI; arc(e.p[0].x, e.p[0].y, e.r, a, b); }
    else if (e.k === 'LWPOLYLINE') {
      const v = e.p, n = v.length, m = e.flag & 1 ? n : n - 1;
      for (let k = 0; k < m; k++) {
        const p = v[k], q = v[(k + 1) % n];
        if (!p.bulge) { add([P(z * p.x, p.y), P(z * q.x, q.y)]); continue; }
        const th = 4 * Math.atan(p.bulge), dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 1e-9, r = d / 2 / Math.sin(th / 2), hh = r * Math.cos(th / 2), cx = (p.x + q.x) / 2 - dy / d * hh, cy = (p.y + q.y) / 2 + dx / d * hh, a = Math.atan2(p.y - cy, p.x - cx);
        arc(cx, cy, Math.abs(r), a, a + th);
      }
    } else if (e.k === 'INSERT' && blocks[e.name] && T.d < 8) {
      const b = blocks[e.name], a = (e.a0 || 0) * Math.PI / 180, sx = (e.v41 || 1) * z, sy = e.v42 || 1, ca = Math.cos(a), sa = Math.sin(a), px = (e.p[0]?.x || 0) * z, py = e.p[0]?.y || 0;
      const m = [ca * sx, sa * sx, -sa * sy, ca * sy]; const tx = px - m[0] * b.base.x - m[2] * b.base.y, ty = py - m[1] * b.base.x - m[3] * b.base.y;
      const N = [T[0] * m[0] + T[2] * m[1], T[1] * m[0] + T[3] * m[1], T[0] * m[2] + T[2] * m[3], T[1] * m[2] + T[3] * m[3], T[0] * tx + T[2] * ty + T[4], T[1] * tx + T[3] * ty + T[5]]; N.d = T.d + 1;
      for (const s of b.ents) emit(s, N, lay);
    }
  };
  const I = [1, 0, 0, 1, 0, 0]; I.d = 0;
  for (const e of main) emit(e, I, null);
  const u = { 1: .0254, 2: .3048, 4: .001, 5: .01, 6: 1, 14: .1 }[unit] || 0;
  return { lines: out, unit: u, layers: [...new Set(out.map(l => l.layer))].sort() };
}
