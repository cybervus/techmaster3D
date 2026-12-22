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

export function otsu(g, lo = 70) {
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
  return Math.max(lo, Math.min(215, thr));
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

// ---- выравнивание освещения и тонкие линии ----
function slide(g, w, h, rad, max) { // скользящий максимум или минимум, два прохода (ван Херк)
  const k = 2 * rad + 1, pass = (src, A, B, sa, sb) => {
    const out = new Uint8Array(src.length), n = B + 2 * rad, P = new Uint8Array(n), L = new Uint8Array(n), R = new Uint8Array(n), f = max ? Math.max : Math.min;
    for (let a = 0; a < A; a++) {
      for (let i = 0; i < n; i++) P[i] = src[a * sa + Math.max(0, Math.min(B - 1, i - rad)) * sb];
      for (let i = 0; i < n; i++) L[i] = i % k ? f(L[i - 1], P[i]) : P[i];
      for (let i = n - 1; i >= 0; i--) R[i] = (i + 1) % k && i < n - 1 ? f(R[i + 1], P[i]) : P[i];
      for (let b = 0; b < B; b++) out[a * sa + b * sb] = f(R[b], L[b + 2 * rad]);
    }
    return out;
  };
  return pass(pass(g, h, w, w, 1), w, h, 1, w);
}
const closeG = (g, w, h, r) => slide(slide(g, w, h, r, true), w, h, r, false);
export function flatten(g, w, h, r) { const b = closeG(g, w, h, r), o = new Uint8Array(g.length); for (let i = 0; i < g.length; i++) o[i] = Math.min(255, g[i] * 255 / Math.max(40, b[i])); return o; }
function fineInk(g, w, h, r) { const b = closeG(g, w, h, r), o = new Uint8Array(g.length); for (let i = 0; i < g.length; i++) o[i] = b[i] - g[i] > 20 ? 1 : 0; return o; }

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
export function components(m, w, h) {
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
function solidMask(ink, w, h, sens, maxT, thinWalls) {
  const hr = runs(ink, w, h), vr = runs(ink, w, h, 1), hist = new Float64Array(maxT * 2 + 2);
  for (let i = 0; i < ink.length; i++) if (ink[i]) { const a = Math.min(hr[i], vr[i]), b = Math.max(hr[i], vr[i]); if (a < hist.length && b >= 3 * a) hist[a]++; }
  // тонкие линии: первый пик гистограммы
  let thin = 1; for (let i = 1; i <= 6; i++) if (hist[i] > hist[thin]) thin = i;
  const cut = thinWalls ? 3 : Math.max(3, Math.ceil(thin * 1.8));
  const th = hist.map((v, i) => i >= cut && i <= maxT * 1.2 ? v : 0);
  const T = wmedian(th) || cut + 1, tMin = Math.max(3, Math.round((thinWalls ? 3 : Math.max(cut, T * .38)) / sens));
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

// Слой стен из чертежа: стена - промежуток между двумя параллельными линиями, контур может быть разорван.
function pairMask(ink, w, h, sens, dim, mpp) { // предел толщины растёт, пока большая часть линий не найдёт пару
  let best = null; for (const k of mpp ? [.65 / mpp / dim] : [.022, .034, .055]) { const r = pairs(ink, w, h, sens, dim, k); if (r && (!best || r.cover > best.cover * 1.25)) best = r; if (best && best.cover > .6) break; } return best;
}
function pairs(ink, w, h, sens, dim, share) {
  const q = closeC(ink, w, h, 1), hr = runs(q, w, h), vr = runs(q, w, h, 1), lim = Math.round(dim * share), hist = new Float64Array(lim + 2);
  const scan = (vert, cb) => { const [A, B, sa, sb] = vert ? [h, w, w, 1] : [w, h, 1, w], len = vert ? vr : hr; for (let a = 0; a < A; a++) { let p = -1; for (let b = 0; b < B; b++) { const i = a * sa + b * sb; if (!q[i]) continue; if (p >= 0 && b - p > 3 && b - p <= lim) { const L = Math.min(len[a * sa + p * sb], len[i]); if (L > Math.max(6, (b - p) * .8)) cb(a, p, b, b - p - 1, L); } p = b; } } };
  for (const v of [0, 1]) scan(v, (a, p, b, g, L) => { if (L > g * 2.5) hist[g]++; });
  let tot = 0; for (const v of hist) tot += v; const near = g => (hist[g - 1] || 0) + hist[g] + (hist[g + 1] || 0); let hi = 0, lo = 0; for (let g = 3; g <= lim; g++) if (near(g) > tot * .1) { hi = g; lo ||= g; }
  if (!hi) return null; const F = new Uint8Array(w * h), mx = hi * 1.3;
  for (const v of [0, 1]) scan(v, (a, p, b, g) => { if (g <= mx && g >= lo * .5) for (let k = p; k <= b; k++) F[v ? a * w + k : k * w + a] = 1; });
  // внутри толстой стены нарисована рама: берём внешние линии
  for (const v of [0, 1]) { const [A, B, sa, sb] = v ? [h, w, w, 1] : [w, h, 1, w], len = v ? vr : hr; for (let a = 0; a < A; a++) { const P = []; for (let b = 0; b < B; b++) { const i = a * sa + b * sb; if (!q[i]) continue; if (len[i] > hi * 1.5) { for (const p of P) { const g = b - p - 1; if (g > hi * .85 && g < hi * 1.15) for (let k = p; k <= b; k++) F[a * sa + k * sb] = 1; } P.push(b); while (P.length && b - P[0] > hi * 1.3) P.shift(); } } } }
  // замкнутые косые стены
  for (const c of components(q.map(v => v ? 0 : 1), w, h).list) { const W = c.x1 - c.x0 + 1, H = c.y1 - c.y0 + 1, L = Math.hypot(W, H), t = c.px.length / L; if (c.x0 > 0 && c.y0 > 0 && c.x1 < w - 1 && c.y1 < h - 1 && t > lo * .6 && t < mx && L > t * 3 && c.px.length < .5 * W * H) for (const p of c.px) F[p] = 1; }
  const T = Math.round((lo + hi) / 2) + 2, tMin = Math.max(3, Math.round(lo * .6 / sens)); const M = open(F, w, h, tMin, tMin); let a = 0, n = 0; for (let i = 0; i < M.length; i++) if (ink[i]) { n++; a += M[i]; } return { M, T, tMin, lo, hi, cover: a / (n || 1) };
}

// ---- прямые участки вдоль одной оси; сегмент {c, t, a, b}: центр, толщина, начало, конец ----
function segments(M, w, h, T, tMin, vert, hi = 0) {
  const L = Math.max(tMin + 2, Math.round(T * 1.4));
  const O = vert ? open(M, w, h, tMin, L) : open(M, w, h, L, tMin), out = [];
  if (hi) { const al = runs(O, w, h, vert), ac = runs(O, w, h, !vert); for (let i = 0; i < O.length; i++) if (O[i] && al[i] < hi * 1.2 + 3 && ac[i] > hi * 2.2) O[i] = 0; } // толстая поперечная стена не склеивает параллельные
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

function biggest(c, w) { // наибольший прямоугольник внутри компоненты
  const W = c.x1 - c.x0 + 1, H = c.y1 - c.y0 + 1, g = new Uint8Array(W * H), hh = new Int32Array(W + 1); let best = { s: 0 };
  for (const p of c.px) g[(((p / w) | 0) - c.y0) * W + p % w - c.x0] = 1;
  for (let y = 0; y < H; y++) { const st = []; for (let x = 0; x <= W; x++) { const v = x < W ? (hh[x] = g[y * W + x] ? hh[x] + 1 : 0) : 0; let i0 = x; while (st.length && st[st.length - 1][1] >= v) { const [i, z] = st.pop(), s = z * (x - i); if (s > best.s) best = { s, x0: c.x0 + i, x1: c.x0 + x, y0: c.y0 + y - z + 1, y1: c.y0 + y + 1 }; i0 = i; } st.push([i0, v]); } }
  return best;
}
const cutRect = (c, b, w) => ({ ...c, px: c.px.filter(p => { const x = p % w, y = (p / w) | 0; return x < b.x0 || x >= b.x1 || y < b.y0 || y >= b.y1; }) });

// Остаток маски после прямых участков: простенки и столбы - прямоугольники, остальное - наклонные отрезки.
function leftovers(M, w, h, T, tMin, segsH, segsV) {
  const R = M.slice(), m = 2, rects = [], diag = [];
  const wipe = (x0, y0, x1, y1, m) => { for (let y = Math.max(0, Math.floor(y0 - m)); y < Math.min(h, y1 + m); y++) for (let x = Math.max(0, Math.floor(x0 - m)); x < Math.min(w, x1 + m); x++) R[y * w + x] = 0; };
  for (const s of segsH) wipe(s.a, s.c - s.t / 2, s.b, s.c + s.t / 2, m);
  for (const s of segsV) wipe(s.c - s.t / 2, s.a, s.c + s.t / 2, s.b, m);
  const fit = (px, depth) => {
    if (px.length < T * T * .8) return;
    let mx = 0, my = 0; for (const p of px) { mx += p % w; my += (p / w) | 0; } mx /= px.length; my /= px.length;
    let xx = 0, yy = 0, xy = 0; for (const p of px) { const x = p % w - mx, y = ((p / w) | 0) - my; xx += x * x; yy += y * y; xy += x * y; }
    const an = .5 * Math.atan2(2 * xy, xx - yy), ux = Math.cos(an), uy = Math.sin(an);
    let a = 1e9, b = -1e9, dv = 0; for (const p of px) { const x = p % w - mx, y = ((p / w) | 0) - my, s = x * ux + y * uy, q = Math.abs(y * ux - x * uy); if (s < a) a = s; if (s > b) b = s; if (q > dv) dv = q; }
    const len = b - a + 1, t = px.length / len;
    if (dv > t * .5 + Math.max(2, t * .35) && depth < 4 && len > 2.6 * T) {
      const mid = (a + b) / 2, A = [], B = [];
      for (const p of px) ((p % w - mx) * ux + (((p / w) | 0) - my) * uy < mid ? A : B).push(p);
      fit(A, depth + 1); fit(B, depth + 1); return;
    }
    if (len < 1.3 * t || t < tMin * .7) return;
    const e = T * .3; diag.push({ x1: mx + ux * (a - e) + .5, y1: my + uy * (a - e) + .5, x2: mx + ux * (b + e) + .5, y2: my + uy * (b + e) + .5, t, diag: 1 });
  };
  const k = Math.max(2, Math.round(tMin * .7));
  for (const c of components(open(R, w, h, k, k), w, h).list) {
    const n0 = c.px.length; if (n0 < T * tMin * .35) continue;
    const got = []; let q = { ...c }, left = n0;
    for (let i = 0; i < 3 && left > n0 * .12; i++) { const b = biggest(q, w); if (b.s < T * tMin * .3) break; got.push(b); q = cutRect(q, b, w); left = q.px.length; if (!left) break; }
    if (left < n0 * .22) rects.push(...got); else { const d = diag.length; fit(c.px, 0); if (diag.length === d) rects.push(...got.slice(0, 1)); }
  }
  return { rects, diag };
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
    leaf(a, b, c, t) { // створка одной линией под углом 30-90 градусов
      const g = b - a;
      for (const side of [1, -1]) for (const [hs, dir, hinge] of [[a, 1, 0], [b, -1, 1]]) for (const dg of [60, 45, 30, 52, 38, 120, 135]) for (const k of [1, .85]) {
        const an = dg * Math.PI / 180, cs = Math.cos(an) * dir, sn = Math.sin(an) * side; let hit = 0, off = 0; const N = 16;
        for (let i = 1; i <= N; i++) { const q = g * k * i / N, s = hs + cs * q, v = c + side * t * .5 + sn * q; if (near(s, v, 1)) hit++; if (near(s - sn * side * g * .14 * dir, v + cs * dir * g * .14 * side, 0)) off++; }
        if (hit >= N - 1 && off < N * .35 && !near(hs + cs * g * k * 1.3, c + side * t * .5 + sn * g * k * 1.3, 1)) return { hinge, side };
      }
      return null;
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

function link(segs, perp, ink, w, h, T, vert, gapMax, inner, M, outside, D, win, gapDoor, lay) {
  const P = probe(ink, w, h, vert), PA = lay && probe(lay.all, w, h, vert), PW = lay && probe(lay.ink, w, h, vert), walls = [];
  const filled = (a, b, c, t) => { let n = 0, k = 0; for (let s = Math.ceil(a); s < b; s++) for (let v = Math.round(c - t * .3); v <= c + t * .3; v++) { const x = vert ? v : s, y = vert ? s : v; k++; if (x >= 0 && y >= 0 && x < w && y < h && M[y * w + x]) n++; } return k ? n / k : 1; };
  const dens = (a, b, c, t, m = lay.all) => { let n = 0, k = 0; for (let s = Math.ceil(a); s < b; s++) for (let v = Math.round(c - t * .4); v <= c + t * .4; v++) { const i = vert ? s * w + v : v * w + s; k++; n += m[i] || 0; } return k ? n / k : 0; };
  // окно не на своём слое: три и более линии вдоль проёма, занимающие большую его часть
  const sub = (a, b, c, t) => { const G = []; let pv = -9; for (let v = Math.round(c - t * .6); v <= c + t * .6; v++) { let s0 = -1, ms = 0, best = [0, 0]; for (let s = Math.ceil(a); s <= b; s++) { const on = s < b && (lay.all[vert ? s * w + v : v * w + s]); if (on) { if (s0 < 0) s0 = s; ms = 0; } else if (s0 >= 0 && (++ms > 3 || s + 1 > b)) { if (s - ms - s0 > best[1] - best[0]) best = [s0, s - ms + 1]; s0 = -1; } } if (best[1] - best[0] > (b - a) * .4) { if (v - pv > 1) G.push(best); else if (best[1] - best[0] < G[G.length - 1][1] - G[G.length - 1][0]) G[G.length - 1] = best; pv = v; } }
    if (G.length < 3 || dens(a, b, c, t) > .6 || (lay.fill && dens(a, b, c, t, lay.fill) > .2)) return null; G.sort((p, q) => (p[1] - p[0]) - (q[1] - q[0])); const q = G.slice(0, 2); return [Math.min(...q.map(p => p[0])), Math.max(...q.map(p => p[1]))]; };
  segs.sort((p, q) => p.a - q.a);
  const used = new Set();
  const crossing = (a, b, c) => perp.some(p => p.b - p.a > T * 2.4 && (win ? p.c - p.t / 2 > a + T * .6 && p.c + p.t / 2 < b - T * .6 : p.c > a + T * .3 && p.c < b - T * .3) && p.a < c + T * .3 && p.b > c - T * .3);
  // пустые промежутки внутри разрыва: примыкающая стена делит его на отдельные проёмы
  const holes = (a, b, c, t) => { const out = []; let s0 = -1; const e = Math.floor(b); for (let s = Math.ceil(a); s <= e; s++) { const f = s < e && filled(s, s + 1, c, t) < .6 && !perp.some(p => Math.abs(s - p.c) < p.t / 2 && p.a < c + t / 2 + T * .5 && p.b > c - t / 2 - T * .5); if (f && s0 < 0) s0 = s; if (!f && s0 >= 0) { if (s - s0 > T * .45) out.push([s0, s]); s0 = -1; } } if (out.length) { if (out[0][0] - a < 3) out[0][0] = a; if (b - out[out.length - 1][1] < 3) out[out.length - 1][1] = b; } return out; };
  const kind = (a, b, c, t, corner, lone) => {
    const g = b - a, dw = D ? g > D * .5 && g < D * 2.4 : g < gapMax * .62, a0 = dw && P.arc(a, b, c, t), d = a0 && D && !a0.double && g > D * 1.6 ? null : a0; if (win) { if (win(a, b, c, t, vert) > .4) return { type: 'window', o: 1 }; const sb = g > T * 2 && !lone && outside(a, b, c, t, vert) && sub(a, b, c, t); if (sb) return { type: 'window', a: sb[0], b: sb[1] }; if (PW.lines(a, b, c, Math.max(t, lay.hi) * 1.1) >= 1) return { type: 'wall' }; if (g > T && PA.lines(a, b, c, t) >= 2 && dens(a, b, c, t) < .6 && outside(a, b, c, t, vert)) return { type: 'window' }; } if (D && corner && g > D * (d ? 2.4 : 4)) return null;
    if (win) { if (d) return { type: 'door', hinge: d.hinge, side: d.side, double: !!d.double, arc: 1 }; if (g > gapDoor) return null; const lf = !corner && P.leaf(a, b, c, t); return lf ? { type: 'door', hinge: lf.hinge, side: lf.side } : { type: 'open' }; }
    const n = P.lines(a, b, c, t), o = outside(a, b, c, t, vert);
    if (d && !(n >= 2 && d.q < (o ? .97 : .88))) return { type: 'door', hinge: d.hinge, side: d.side, double: !!d.double, arc: 1, o };
    if (corner && !o) return null;
    if (n >= 2) return { type: 'window', o };
    const lf = !corner && dw && (!D || g < D * 1.5) && P.leaf(a, b, c, t);
    if (lf) return { type: 'door', hinge: lf.hinge, side: lf.side };
    if (o && (!corner || g < (D || gapMax * .3) * (n ? 4 : 2))) return { type: 'window', o };
    if (n === 1 && !corner) return { type: g < gapMax * .35 ? 'door' : 'window', hinge: 0, side: 1 };
    return null;
  };
  for (const s of segs) {
    if (used.has(s)) continue; used.add(s); if (s.single) { walls.push({ c: s.c, t: s.t, a: s.a, b: s.b, ops: [], ids: [s] }); continue; }
    const W = { a: s.a, b: s.b, cs: s.c * (s.b - s.a), ts: s.t * (s.b - s.a), n: s.b - s.a, ops: [], ids: [s] };
    let end = s;
    for (;;) {
      const c = W.cs / W.n, t = W.ts / W.n; let nx = null;
      for (const q of segs) if (!used.has(q) && Math.abs(q.c - c) < .5 * Math.min(Math.max(q.t, t), 1.6 * Math.min(q.t, t)) && Math.min(q.t, t) / Math.max(q.t, t) > (win ? .33 : .55) && q.a > end.b - T * 1.2 && (!nx || q.a < nx.a)) nx = q;
      if (!nx) break;
      const g = nx.a - W.b;
      if (g > T * .4 && filled(W.b, nx.a, c, t) < .6) {
        if (g > gapMax || crossing(W.b, nx.a, c)) break;
        const hs = holes(W.b, nx.a, c, t).map(([a, b]) => ({ a, b, k: kind(a, b, c, t, false, Math.max(W.n, nx.b - nx.a) < t * 1.6) }));
        if (hs.some(q => !q.k && q.b - q.a > (win ? 0 : D ? D * 2.2 : gapMax * .5))) break;
        if (win && hs.length && hs.every(q => q.k?.type === 'open') && Math.max(W.n, nx.b - nx.a) < t * 2) break; // между отдельными колоннами стены нет
        for (const q of hs) if (q.k?.type !== 'wall') W.ops.push({ s: ((q.k?.a ?? q.a) + (q.k?.b ?? q.b)) / 2, len: (q.k?.b ?? q.b) - (q.k?.a ?? q.a), ...(q.k || { type: 'open' }) });
      }
      W.ids.push(nx); used.add(nx); const n = nx.b - nx.a; W.cs += nx.c * n; W.ts += nx.t * n; W.n += n; W.b = Math.max(W.b, nx.b); end = nx;
    }
    // отдельная колонна в конце цепочки: проёма к ней нет
    if (win && W.ops.length && end.b - end.a < end.t * 1.6) { const o = W.ops[W.ops.length - 1]; if (o.type === 'open' && Math.abs(o.s + o.len / 2 - end.a) < 4 && !perp.some(p => p.b - p.a > T * 2.4 && Math.abs(p.c - (end.a + end.b) / 2) < T * 1.5 && p.a < end.c + T && p.b > end.c - T)) { W.ops.pop(); W.ids.pop(); used.delete(end); segs.push(end); W.b = o.s - o.len / 2; const n = end.b - end.a; W.n -= n; W.cs -= end.c * n; W.ts -= end.t * n; end.single = 1; } }
    // почти без стены и не наружу: случайная цепочка обрывков
    if (W.ops.length && W.n < .3 * (W.b - W.a) && !W.ops.some(q => q.o || q.arc || q.type === 'window' && win)) { for (const q of W.ids) walls.push({ c: q.c, t: q.t, a: q.a, b: q.b, ops: [], ids: [q] }); continue; }
    walls.push({ c: W.cs / W.n, t: W.ts / W.n, a: W.a, b: W.b, ops: W.ops, ids: W.ids });
  }
  // проём вплотную к поперечной стене
  for (const W of walls) for (const dir of [1, -1]) {
    const e = dir > 0 ? W.b : W.a; let hit = null;
    for (const p of perp) if (p.a < W.c + T * (win ? 1.5 : .5) && p.b > W.c - T * (win ? 1.5 : .5)) {
      const f = p.c - dir * p.t / 2, g = (f - e) * dir;
      if (g > -p.t - 2 && g < T * .9) { hit = null; if (g > 0) { if (dir > 0) W.b = f + 1; else W.a = f - 1; } break; }
      if (g >= T * .9 && g < gapMax * (win ? 1 : .62) && (!hit || g < hit.g)) hit = { g, f };
    }
    if (!hit || walls.some(q => q !== W && Math.abs(q.c - W.c) < T && q.a < Math.max(e, hit.f) && q.b > Math.min(e, hit.f))) continue;
    let a = Math.min(e, hit.f), b = Math.max(e, hit.f); const hs = holes(a, b, W.c, W.t); if (hs.length === 1) [a, b] = hs[0]; const k = kind(a, b, W.c, W.t, true);
    if (filled(a, b, W.c, W.t) > .6) { if (dir > 0) W.b = hit.f + 1; else W.a = hit.f - 1; continue; }
    if (!k) continue;
    if (k.type !== 'wall') W.ops.push({ s: ((k.a ?? a) + (k.b ?? b)) / 2, len: (k.b ?? b) - (k.a ?? a), ...k });
    if (dir > 0) W.b = hit.f + 1; else W.a = hit.f - 1;
  }
  // контурные стены: окно нарисовано линиями внутри толщины стены
  if (inner) for (const W of walls) {
    const lo = Math.round(W.c - W.t * .27), hi = Math.round(W.c + W.t * .27); let s0 = -1, miss = 0;
    for (let s = Math.round(W.a); s <= W.b + 1; s++) {
      let on = 0; if (s < W.b) for (let v = lo; v <= hi && !on; v++) { const i = vert ? s * w + v : v * w + s; if (inner[i] > W.t * 1.6) on = 1; }
      if (on) { if (s0 < 0) s0 = s; miss = 0; } else if (s0 >= 0 && ++miss > 3) {
        const e = s - miss + 1, g = e - s0;
        if (g > W.t * 1.4 && g < gapMax * 1.3 && (!win || outside(s0, e, W.c, W.t, vert)) && g < (W.b - W.a) * .97 && !W.ops.some(o => Math.abs(o.s - (s0 + e) / 2) < (o.len + g) / 2)) W.ops.push({ s: (s0 + e) / 2, len: g, type: 'window' });
        s0 = -1; miss = 0;
      }
    }
  }
  return walls;
}

export function recognize(gray, w, h, o = {}) {
  const r = o.region, dim = r ? Math.max(r.w, r.h) : Math.max(w, h), flat = flatten(gray, w, h, Math.round(dim * .05)), sens = o.sens || 1;
  const thr = o.thr || otsu(flat), ink = new Uint8Array(w * h), fine = fineInk(gray, w, h, 6);
  const inR = (x, y) => !r || (x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (inR(x, y)) { ink[i] = flat[i] <= thr ? 1 : 0; if (ink[i]) fine[i] = 1; } else fine[i] = 0; }
  const lay = o.lay, all = lay ? fine.slice() : fine;
  if (lay && !lay.clean) { lay.clean = 1; const Z = Math.max(w, h), S = components(lay.wall, w, h).list.filter(c => { const a = c.x1 - c.x0 + 1, b = c.y1 - c.y0 + 1; return Math.min(a, b) < Z * .003 + 2 && Math.max(a, b) < Z * .02; }); for (const c of S) if (S.filter(q => Math.abs(q.x0 - c.x0) < Z * .025 && Math.abs(q.y0 - c.y0) < Z * .025).length > 5) for (const p of c.px) lay.wall[p] = 0; if (lay.color) lay.fill = open(lay.color, w, h, Math.round(Z * .003) + 2, Math.round(Z * .003) + 2); } // мелкие штрихи
  if (lay) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, k = inR(x, y); ink[i] = k && lay.wall[i] ? 1 : 0; fine[i] = k && (lay.wall[i] || (lay.win && lay.win[i]) || (lay.door && lay.door[i])) ? 1 : 0; }
  // буквы, цифры и пунктир не участвуют в поиске стен
  const main = ink.slice(), small = lay ? 0 : dim * .028;
  for (const c of components(ink, w, h).list) { const a = c.x1 - c.x0 + 1, b = c.y1 - c.y0 + 1; if (Math.max(a, b) < small && c.px.length < .8 * a * b) for (const p of c.px) main[p] = 0; }
  // на цветных и серых планах стены - самые тёмные линии: отдельная маска только для них
  let dark = null; { const v = []; for (let i = 0; i < main.length; i++) if (main[i]) v.push(flat[i]); if (v.length) { const t2 = otsu(v, 20); let a = 0, na = 0, b = 0, nb = 0; for (const q of v) q <= t2 ? (a += q, na++) : (b += q, nb++); if (na && nb && b / nb - a / na > 60 && t2 < 140) { dark = new Uint8Array(w * h); for (let i = 0; i < main.length; i++) dark[i] = main[i] && flat[i] <= t2 ? 1 : 0; } } }
  const maxT = Math.max(12, Math.round(o.mpp ? .75 / o.mpp : dim * .045));
  const run = style => {
    let k;
    if (lay && style === 'pairs') { k = pairMask(main, w, h, sens, dim, o.mpp); if (!k) return { len: 0 }; }
    else if (style === 'hollow') k = hollowMask(closeC(main, w, h, 1), w, h, sens, maxT);
    else if (style === 'hatch') k = solidMask(closeC(main, w, h, Math.max(2, Math.round(dim * .004))), w, h, sens, maxT);
    else if (style === 'line') { const q = closeC(main, w, h, 2), hr = runs(q, w, h), vr = runs(q, w, h, 1), hh = new Float64Array(40); for (let i = 0; i < q.length; i++) if (q[i]) { const a = Math.min(hr[i], vr[i]); if (a < 40 && Math.max(hr[i], vr[i]) > 6 * a) hh[a]++; } const t = Math.max(3, wmedian(hh)); k = { M: dilateC(q, w, h, 1), T: t + 2, tMin: Math.max(3, Math.round(t * .5)) }; }
    else if (style === 'dark') k = solidMask(dark, w, h, sens, maxT, true);
    else k = solidMask(main, w, h, sens, maxT);
    const { M, T, tMin } = k; if (lay) columnsInto(M, lay.col, w, h, T); else dropSpecks(M, w, h, T);
    let H = segments(M, w, h, T, tMin, 0, k.hi), V = segments(M, w, h, T, tMin, 1, k.hi);
    const block = s => s.t > T * 2.1 && s.b - s.a < s.t * 4.5, blocks = [];
    // толстые массивы (дымоход, пилон) - отдельные объёмы, проёмов в них нет
    const big = [...H.filter(block).map(s => ({ x0: s.a, x1: s.b, y0: s.c - s.t / 2, y1: s.c + s.t / 2 })), ...V.filter(block).map(s => ({ x0: s.c - s.t / 2, x1: s.c + s.t / 2, y0: s.a, y1: s.b }))].sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0));
    for (const b of big) if (!blocks.some(q => (Math.min(q.x1, b.x1) - Math.max(q.x0, b.x0)) > .6 * (b.x1 - b.x0) && (Math.min(q.y1, b.y1) - Math.max(q.y0, b.y0)) > .6 * (b.y1 - b.y0))) blocks.push(b);
    H = H.filter(s => !block(s)); V = V.filter(s => !block(s));
    const sH = [...H, ...blocks.map(b => ({ a: b.x0, b: b.x1, c: (b.y0 + b.y1) / 2, t: b.y1 - b.y0 }))], L = leftovers(M, w, h, T, tMin, sH, V);
    const len = [...H, ...V].reduce((s, q) => s + q.b - q.a, 0) + L.diag.reduce((s, q) => s + Math.hypot(q.x2 - q.x1, q.y2 - q.y1), 0);
    return { style: style === 'dark' ? 'solid' : style === 'pairs' ? 'hollow' : style, T, lo: k.lo, hi: k.hi, M, H, V, L, blocks, len };
  };
  let R, done = false;
  if (lay) { const a = run('pairs'), b = run('solid'); R = a.len >= b.len * .8 ? a : b; if (!R.len) R = run('hollow'); }
  else if (!o.style || o.style === 'auto') { const a = run('solid'), b = run('hollow'); R = a.len > dim * 1.2 && a.len >= b.len * .4 || a.len >= b.len ? a : b; if (R === a && dark) { const c = run('dark'); if (c.len > R.len * 1.2) R = c; } if (R !== a || R.len < dim * 2.2) { const q = run('hatch'); if (q.len > dim * 1.5 && q.T > R.T * 1.7 && q.H.length + q.V.length < 90) { R = q; done = true; } } if (!done && R.len < dim * 2.2) { const c = run('line'); if (c.len > R.len * 4 && c.H.length + c.V.length + c.L.diag.length < 120) R = c; } }
  else R = run(o.style);
  const { T, M, H, V, L, blocks, style } = R, gapDoor = lay ? o.mpp ? 2.1 / o.mpp : (R.lo || T) * 12 : 0, gapMax = lay ? Math.min(dim * .3, o.mpp ? 6.5 / o.mpp : (R.lo || T) * 60) : o.mpp ? 3.4 / o.mpp : Math.min(dim * .3, T * 18);
  // короткий простенок может быть концом и горизонтальной, и вертикальной стены
  for (const b of L.rects) {
    const W = b.x1 - b.x0, Hh = b.y1 - b.y0, nib = {}; if (Math.min(W, Hh) > T * 2.1) { blocks.push(b); continue; }
    if (W >= Hh * .45) H.push({ a: b.x0, b: b.x1, c: (b.y0 + b.y1) / 2, t: Hh, nib }); if (Hh >= W * .45) V.push({ a: b.y0, b: b.y1, c: (b.x0 + b.x1) / 2, t: W, nib });
  }
  const wallAt = (x, y) => M[y * w + x];
  const outside = (a, b, c, t, vert) => { // лучи наружу от проёма: не встречают стен до края листа
    let best = 0; for (const sd of [1, -1]) { let free = 0; const N = 7; for (let i = 0; i < N; i++) { const s = Math.round(a + (b - a) * (i + .5) / N); let ok = 1; for (let v = Math.round(c + sd * (t * .5 + 3)); ; v += sd) { const x = vert ? v : s, y = vert ? s : v; if (!inR(x, y) || x < 0 || y < 0 || x >= w || y >= h) break; if (wallAt(x, y)) { ok = 0; break; } } free += ok; } best = Math.max(best, free / N); }
    return best > .7;
  };
  const inn = style !== 'solid' ? [runs(ink, w, h), runs(ink, w, h, 1)] : [null, null];
  // толстый массив тоже ограничивает проём
  const pV = [...V, ...blocks.map(b => ({ c: (b.x0 + b.x1) / 2, t: b.x1 - b.x0, a: b.y0, b: b.y1 }))], pH = [...H, ...blocks.map(b => ({ c: (b.y0 + b.y1) / 2, t: b.y1 - b.y0, a: b.x0, b: b.x1 }))];
  const both = (gm, D) => [link(H, pV, fine, w, h, T, 0, gm, inn[0], M, outside, D, win, gapDoor, lk), link(V, pH, fine, w, h, T, 1, gm, inn[1], M, outside, D, win, gapDoor, lk)];
  const win = lay ? (a, b, c, t, vert) => { if (!lay.win) return 0; let n = 0, k = 0; for (let s = Math.ceil(a); s < b; s++) { k++; for (let v = Math.round(c - t * .6); v <= c + t * .6; v++) { const x = vert ? v : s, y = vert ? s : v; if (x >= 0 && y >= 0 && x < w && y < h && lay.win[y * w + x]) { n++; break; } } } return k ? n / k : 0; } : null;
  const lk = lay ? { all, ink, fill: lay.fill, hi: (R.hi || T) + 2 } : null;
  let [lh, lv] = both(gapMax, 0);
  // второй проход: ширина дверей с дугой задаёт разумные размеры всех проёмов
  const ds = [...lh, ...lv].flatMap(q => q.ops).filter(p => p.type === 'door' && p.arc && !p.double).map(p => p.len).sort((a, b) => a - b), D = ds.length ? ds[Math.floor(ds.length * .4)] : o.mpp ? .85 / o.mpp : 0;
  if (D) [lh, lv] = both(lay ? gapMax : Math.min(gapMax, D * 5), D);
  const joined = new Set(); for (const q of [...lh, ...lv]) if (q.ids.length > 1 || q.ops.length) for (const s of q.ids) if (s.nib) joined.add(s.nib);
  const seen = new Set(), lone = q => { const n = q.ids.length === 1 && !q.ops.length && q.ids[0].nib; if (!n) return true; if (joined.has(n) || seen.has(n)) return false; seen.add(n); return true; };
  lh = lh.filter(lone); lv = lv.filter(lone);
  // углы, где линии стен не дотянуты друг до друга
  if (lay) for (const [A, B] of [[lh, lv], [lv, lh]]) for (const p of A) for (const [k, d] of [['a', -1], ['b', 1]]) for (const q of B) {
    const g = (q.c - p[k]) * d; if (g < -q.t * .5 || g > q.t * .5 + T * 1.3 || q.a > p.c + p.t / 2 + T * 1.3 || q.b < p.c - p.t / 2 - T * 1.3) continue;
    const e = q.c + d * q.t / 2; if ((e - p[k]) * d > 0) p[k] = e; if (q.a > p.c - p.t / 2 && q.a < p.c + p.t / 2 + T * 1.3) q.a = p.c - p.t / 2; if (q.b < p.c + p.t / 2 && q.b > p.c - p.t / 2 - T * 1.3) q.b = p.c + p.t / 2;
  }
  let walls = [
    ...lh.map(q => ({ x1: q.a, y1: q.c, x2: q.b, y2: q.c, t: q.t, ops: q.ops.map(p => ({ ...p, s: p.s - q.a })) })),
    // для вертикальной оси поворот меняет знак стороны
    ...lv.map(q => ({ x1: q.c, y1: q.a, x2: q.c, y2: q.b, t: q.t, ops: q.ops.map(p => ({ ...p, s: p.s - q.a, side: -(p.side || 1) })) })),
    ...linkDiag(L.diag, T, gapMax),
    ...blocks.map(b => b.x1 - b.x0 >= b.y1 - b.y0 ? { x1: b.x0, y1: (b.y0 + b.y1) / 2, x2: b.x1, y2: (b.y0 + b.y1) / 2, t: b.y1 - b.y0, ops: [] } : { x1: (b.x0 + b.x1) / 2, y1: b.y0, x2: (b.x0 + b.x1) / 2, y2: b.y1, t: b.x1 - b.x0, ops: [] })];

  if (lay && lay.win) for (const q of walls) q.ops = q.ops.filter(p => p.type !== 'window' || !p.o);
  if (lay && lay.win) for (const q of walls) winInWall(q, lay.win, w, h, T);

  // парапеты террас: длинные закрашенные полосы снаружи, доведённые до колонны или стены
  if (lay && lay.color) {
    const lo = R.lo || T, C = open(lay.color.map((v, i) => v && !M[i] ? 1 : 0), w, h, Math.round(lo), Math.round(lo)), low = [], reach = o.mpp ? 2.2 / o.mpp : lo * 15;
    for (const v of [0, 1]) for (const s of segments(C, w, h, Math.max(T, lo * 5), Math.max(3, Math.round(lo)), v)) if (s.b - s.a > s.t * 2.5 && s.t > (R.hi || T) * .7 && s.t < lo * 5 && outside(s.a, s.b, s.c, s.t, v)) low.push({ ...s, v });
    const P = new Uint8Array(w * h); for (const s of low) for (let a = Math.ceil(s.a); a < s.b; a++) for (let b = Math.ceil(s.c - s.t / 2); b < s.c + s.t / 2; b++) { const x = s.v ? b : a, y = s.v ? a : b; if (x >= 0 && y >= 0 && x < w && y < h) P[y * w + x] = 1; }
    for (const s of low) { const ops = [], go = (e, d) => { for (let k = 2; k < reach; k++) for (const u of [0, -s.t * .3, s.t * .3]) { const a = Math.round(e + d * k), b = Math.round(s.c + u), x = s.v ? b : a, y = s.v ? a : b; if (x < 0 || y < 0 || x >= w || y >= h) return 0; if (M[y * w + x] || P[y * w + x]) return k; } return 0; }; let { a, b } = s; const ka = go(a, -1), kb = go(b, 1); if (ka > T) ops.push([a - ka, a]); if (kb > T) ops.push([b, b + kb]); a -= ka; b += kb;
      const Q = ops.map(([p, q]) => ({ type: 'open', s: (p + q) / 2 - a, len: q - p })); walls.push(s.v ? { x1: s.c, y1: a, x2: s.c, y2: b, t: s.t, ops: Q, low: 1 } : { x1: a, y1: s.c, x2: b, y2: s.c, t: s.t, ops: Q, low: 1 }); }
  }

  // Отсев: обрывки, не связанные с основной сетью стен (надписи, мебель, штамп)
  const n = walls.length, par = [...Array(n).keys()], find = i => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (segDist(walls[i], walls[j]) < (walls[i].t + walls[j].t) / 2 + T * .3) par[find(i)] = find(j);
  const N = {}; walls.forEach((q, i) => { const k = find(i); N[k] = (N[k] || 0) + Math.hypot(q.x2 - q.x1, q.y2 - q.y1); });
  const top = Math.max(0, ...Object.values(N));
  const core = walls.filter((q, i) => N[find(i)] > top * .3), bx = [Math.min(...core.map(q => Math.min(q.x1, q.x2))), Math.min(...core.map(q => Math.min(q.y1, q.y2))), Math.max(...core.map(q => Math.max(q.x1, q.x2))), Math.max(...core.map(q => Math.max(q.y1, q.y2)))];
  const isCol = q => { if (!lay || !lay.col) return false; const L = Math.hypot(q.x2 - q.x1, q.y2 - q.y1), r = Math.max(L, q.t) / 2 + 2, cx = (q.x1 + q.x2) / 2, cy = (q.y1 + q.y2) / 2; let n = 0; for (let y = Math.max(0, Math.round(cy - r)); y < Math.min(h, cy + r); y++) for (let x = Math.max(0, Math.round(cx - r)); x < Math.min(w, cx + r); x++) n += lay.col[y * w + x]; return n > L * .8; };
  const inside = q => { const x = (q.x1 + q.x2) / 2, y = (q.y1 + q.y2) / 2; return x > bx[0] - T && x < bx[2] + T && y > bx[1] - T && y < bx[3] + T; };
  walls = walls.filter((q, i) => N[find(i)] > ((style === 'solid' || lay) && inside(q) ? T * (lay && isCol(q) ? .5 : 3) : Math.max(top * .07, T * 5)));

  // Масштаб: дверь около 0,9 м, иначе типичная толщина стены
  let mpp = o.mpp, by = 'file';
  if (!mpp) {
    const d = walls.flatMap(q => q.ops).filter(p => p.type === 'door' && !p.double && p.len > T * .9).map(p => p.len).sort((a, b) => a - b);
    if (d.length) { mpp = .9 / d[d.length >> 1]; by = 'door'; } else { mpp = .2 / T; by = 'wall'; }
  }
  return { walls, T, thr, style, mpp, by, fine, all, ink, M };
}

// колонны: заштрихованный или пустой контур становится сплошным
function columnsInto(M, col, w, h, T) {
  if (!col) return; const r = Math.max(1, Math.round(T * .3)), F = closeC(col, w, h, r), inv = F.map(v => v ? 0 : 1);
  for (const c of components(inv, w, h).list) if (c.x0 > 0 && c.y0 > 0 && c.x1 < w - 1 && c.y1 < h - 1 && Math.max(c.x1 - c.x0, c.y1 - c.y0) < T * 6) for (const p of c.px) F[p] = 1;
  const k = Math.max(3, Math.round(T * .5)), O = open(F, w, h, k, k);
  for (const c of components(O, w, h).list) { const W = c.x1 - c.x0 + 1, H = c.y1 - c.y0 + 1; if (Math.max(W, H) > T * 1.2 && c.px.length < .8 * W * H && W < T * 8 && H < T * 8 && biggest(c, w).s < .55 * c.px.length) for (const p of c.px) O[p] = 0; } // кресло на слое колонн
  for (let i = 0; i < M.length; i++) if (O[i]) M[i] = 1;
}
// окно нарисовано поверх стены: отрезок, где в толщине стены есть линии слоя окон
function winInWall(q, win, w, h, T) {
  const L = Math.hypot(q.x2 - q.x1, q.y2 - q.y1); if (L < T) return; const ux = (q.x2 - q.x1) / L, uy = (q.y2 - q.y1) / L, runs = []; let s0 = -1, last = -1; const lim = Math.max(3, T * .8);
  for (let s = 0; s <= L; s++) { let on = 0; for (let v = -q.t * .5; v <= q.t * .5 && !on; v++) { const x = Math.round(q.x1 + ux * s - uy * v), y = Math.round(q.y1 + uy * s + ux * v); if (x >= 0 && y >= 0 && x < w && y < h && win[y * w + x]) on = 1; } if (on) { if (s0 < 0) s0 = s; last = s; } else if (s0 >= 0 && s - last > lim) { runs.push([s0, last]); s0 = -1; } }
  if (s0 >= 0) runs.push([s0, last]);
  for (const [a, b] of runs) { if (b - a < T * 1.3) continue; const m = (a + b) / 2; if (q.ops.some(p => p.type === 'window' && Math.abs(p.s - m) < (p.len + b - a) / 2)) continue; q.ops = q.ops.filter(p => Math.abs(p.s - m) >= (p.len + b - a) / 2 * .9); q.ops.push({ s: m, len: b - a, type: 'window' }); }
}

// пятна, похожие на стену, но мелкие и не лежащие на линии других стен (иероглифы, жирный текст, значки)
function dropSpecks(M, w, h, T) {
  const L = components(M, w, h).list, size = c => Math.max(c.x1 - c.x0, c.y1 - c.y0) + 1, big = L.filter(c => size(c) > T * 7), sm = L.filter(c => size(c) <= T * 7); if (!big.length) return;
  const row = new Uint8Array(h), col = new Uint8Array(w), k = Math.round(T * 4);
  for (const c of big) { const X = new Uint16Array(c.x1 - c.x0 + 1), Y = new Uint16Array(c.y1 - c.y0 + 1); for (const p of c.px) { X[p % w - c.x0]++; Y[((p / w) | 0) - c.y0]++; } X.forEach((v, i) => { if (v > k) col[c.x0 + i] = 1; }); Y.forEach((v, i) => { if (v > k) row[c.y0 + i] = 1; }); }
  for (const c of sm) {
    const W = c.x1 - c.x0 + 1, H = c.y1 - c.y0 + 1, fill = c.px.length / (W * H); let hy = 0, hx = 0; for (let y = c.y0; y <= c.y1; y++) hy += row[y]; for (let x = c.x0; x <= c.x1; x++) hx += col[x];
    const b1 = biggest(c, w), rest = cutRect(c, b1, w), b2 = rest.px.length ? biggest(rest, w) : { s: 0 };
    const th = q => q.s ? Math.min(q.x1 - q.x0, q.y1 - q.y0) : 99, solid = b1.s + b2.s > .8 * c.px.length && th(b1) >= T * .35 && Math.max(W, H) > T * .9 && (b2.s < c.px.length * .15 || th(b2) >= T * .35), line = Math.max(hx, hy) > T * .4 && fill > .42;
    if (!solid && !line) for (const p of c.px) M[p] = 0;
  }
}
function linkDiag(D, T, gapMax) { // наклонные куски одной прямой: между ними окно
  const L = D.map(q => ({ ...q, ops: [] }));
  for (let again = true; again;) {
    again = false;
    out: for (const a of L) for (const b of L) if (a !== b) {
      const l = Math.hypot(a.x2 - a.x1, a.y2 - a.y1), ux = (a.x2 - a.x1) / l, uy = (a.y2 - a.y1) / l, s = (x, y) => (x - a.x1) * ux + (y - a.y1) * uy, v = (x, y) => Math.abs((y - a.y1) * ux - (x - a.x1) * uy);
      if (l < T * 1.2 || v(b.x1, b.y1) > T * .7 || v(b.x2, b.y2) > T * .7) continue; const s1 = Math.min(s(b.x1, b.y1), s(b.x2, b.y2)), s2 = Math.max(s(b.x1, b.y1), s(b.x2, b.y2)), g = s1 - l; if (g < -T * 2 || g > gapMax || s2 < l) continue;
      if (g > T * .6) a.ops.push({ s: l + g / 2, len: g + T * .5, type: 'window' }); const lb = Math.hypot(b.x2 - b.x1, b.y2 - b.y1), rev = s(b.x1, b.y1) > s(b.x2, b.y2); for (const o of b.ops) a.ops.push({ ...o, s: s1 + (rev ? lb - o.s : o.s) });
      a.x2 = a.x1 + ux * s2; a.y2 = a.y1 + uy * s2; a.t = Math.max(a.t, b.t * .8); L.splice(L.indexOf(b), 1); again = true; break out;
    }
  }
  return L;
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
  // стены с пропуском: снаружи щели до 1,2 м считаются закрытыми, иначе вся квартира окажется улицей
  const seal = Math.round(.6 / cs), plain = g.slice(), count = a => { let n = 0; for (const v of a) if (!v) n++; return n; };
  { const near = a => { const q = new Uint8Array(w * h), H = new Int32Array(w * h); for (let j = 0; j < h; j++) { let d = 1e6; for (let i = 0; i < w; i++) { d = a[j * w + i] ? 0 : d + 1; H[j * w + i] = d; } d = 1e6; for (let i = w - 1; i >= 0; i--) { d = a[j * w + i] ? 0 : d + 1; if (d < H[j * w + i]) H[j * w + i] = d; } } for (let i = 0; i < w; i++) { let d = 1e6; for (let j = 0; j < h; j++) { d = H[j * w + i] <= seal ? 0 : d + 1; if (d <= seal) q[j * w + i] = 1; } d = 1e6; for (let j = h - 1; j >= 0; j--) { d = H[j * w + i] <= seal ? 0 : d + 1; if (d <= seal) q[j * w + i] = 1; } } return q; };
    flood(0, -2); const inA = count(g), P2 = plain.slice(), fat = near(plain.map(v => v ? 1 : 0)); for (let i = 0; i < w; i++) for (const j of [0, h - 1]) fat[j * w + i] = 0; for (let j = 0; j < h; j++) for (const i of [0, w - 1]) fat[j * w + i] = 0;
    const z = new Int32Array(w * h); for (let i = 0; i < z.length; i++) z[i] = fat[i] ? -1 : 0; const keep = g.slice(); g.set(z); flood(0, -2); const out = near(g.map(v => v === -2 ? 1 : 0)); let nB = 0; for (let i = 0; i < g.length; i++) { g[i] = P2[i] ? -1 : out[i] ? -2 : 0; if (!g[i]) nB++; }
    if (nB < inA * 1.15 + 1 / (cs * cs)) g.set(keep); }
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
      else if (a === 230) e.nz = f(b); else if (a === 1) e.txt = b; else if (a === 3) e.txt0 = (e.txt0 || '') + b;
    }
    i = j;
    if (v === 'BLOCK') { block = { base: e.p[0] || { x: 0, y: 0 }, ents: [] }; blocks[e.name] = block; continue; }
    if (v === 'ENDBLK') { block = null; continue; }
    if (v === 'POLYLINE') { e.p = []; e.k = 'LWPOLYLINE'; while (i < pr.length && !(pr[i][0] === 0 && pr[i][1] !== 'VERTEX')) { if (pr[i][0] === 0) e.p.push({ x: 0, y: 0, bulge: 0 }); const q = e.p[e.p.length - 1]; if (q) { if (pr[i][0] === 10) q.x = f(pr[i][1]); if (pr[i][0] === 20) q.y = f(pr[i][1]); if (pr[i][0] === 42) q.bulge = f(pr[i][1]); } i++; } }
    if (!e.paper) (block && sec === 'BLOCKS' ? block.ents : main).push(e);
  }
  const out = [], texts = [];
  const emit = (e, T, layer) => {
    const lay = e.layer === '0' && layer ? layer : e.layer, P = (x, y) => [T[0] * x + T[2] * y + T[4], T[1] * x + T[3] * y + T[5]];
    const add = pts => out.push({ layer: lay, pts }), z = e.nz < 0 ? -1 : 1;
    const arc = (cx, cy, r, a, b) => { const n = Math.max(4, Math.ceil(Math.abs(b - a) / .12)), q = []; for (let k = 0; k <= n; k++) { const t = a + (b - a) * k / n; q.push(P(z * (cx + r * Math.cos(t)), cy + r * Math.sin(t))); } add(q); };
    if ((e.k === 'TEXT' || e.k === 'MTEXT') && e.p[0]) { const s = ((e.txt0 || '') + (e.txt || '')).replace(/\\P/g, '\n').replace(/\\[A-Za-z][^;\\]*;/g, '').replace(/[{}]/g, '').replace(/%%[a-z]/gi, ''), hh = (e.r || 1) * Math.hypot(T[2], T[3]); s.split('\n').forEach((q, i) => { if (!q.trim()) return; const len = q.length * (e.r || 1) * .7, [x, y] = P(z * e.p[0].x + (e.k === 'TEXT' ? len / 2 : 0), e.p[0].y - (e.k === 'TEXT' ? -(e.r || 1) / 2 : (i + .5) * 1.5 * (e.r || 1))); texts.push({ s: q.trim(), x, y, size: hh, len: q.length * hh * .7 }); }); }
    else if (e.k === 'LINE' && e.p[0]) add([P(e.p[0].x, e.p[0].y), P(e.x2 || 0, e.y2 || 0)]);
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
  return { lines: out, texts, unit: u, layers: [...new Set(out.map(l => l.layer))].sort() };
}
