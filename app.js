import { toGray, skew, recognize, rooms, parseDXF } from './recognize.js';
import { demoPlan, DEMO_ROOMS } from './demo.js';
import * as THREE from 'three';
import { Viewer, buildFloor, FLOORS } from './scene.js';

const $ = i => document.getElementById(i), num = (v, d = 2) => (+v).toFixed(d).replace('.', ',');
const el = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e; };
let P = { v: 1, floors: [], cur: 0, eye: 1.65, demo: false }, mode = 'plan', tool = 'select', sel = null, view = { x: 0, y: 0, k: 1 }, drag = null, scaleLine = null, hist = [], fut = [], stale = true, uid = 1;
const F = () => P.floors[P.cur], stage = $('stage'), cv = $('cv'), cx = cv.getContext('2d');
let V;
try { V = new Viewer($('gl')); } catch (e) { console.error(e); }

// ---- сообщения ----
let tt; const toast = m => { $('toast').textContent = m; $('toast').hidden = false; clearTimeout(tt); tt = setTimeout(() => $('toast').hidden = true, 5000); };
const busy = async (m, fn) => { $('busy').textContent = m; $('busy').hidden = false; await new Promise(r => setTimeout(r, 40)); try { return await fn(); } catch (e) { console.error(e); toast(e.user || 'Не получилось обработать файл. Попробуйте другой формат: PNG, JPG, PDF или DXF.'); } finally { $('busy').hidden = true; } };
const fail = m => { throw Object.assign(new Error(m), { user: m }); };

// ---- загрузка чертежа ----
const canvasOf = (w, h) => { const c = el('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; return [c, g]; };
function normalize(src, w, h) { const m = Math.max(w, h), k = m > 1900 ? 1900 / m : m < 1200 ? Math.min(3, 1200 / m) : 1, [c, g] = canvasOf(w * k, h * k); g.drawImage(src, 0, 0, c.width, c.height); return c; }
function rotated(c, deg) { const a = deg * Math.PI / 180, s = Math.abs(Math.sin(a)), q = Math.abs(Math.cos(a)), [o, g] = canvasOf(c.width * q + c.height * s, c.width * s + c.height * q); g.translate(o.width / 2, o.height / 2); g.rotate(a); g.drawImage(c, -c.width / 2, -c.height / 2); return o; }
const grayOf = c => toGray(c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data, c.width, c.height);
const loadImg = url => new Promise((r, j) => { const i = new Image(); i.onload = () => r(i); i.onerror = j; i.src = url; });
const script = src => new Promise((r, j) => document.head.append(el('script', { src, onload: r, onerror: () => j(Object.assign(new Error(src), { user: 'Не загрузился модуль чтения PDF. Проверьте интернет или сохраните план картинкой.' })) })));

async function pdfPages(buf) {
  const base = 'vendor/pdf/';
  if (!window.pdfjsLib) { await script(base + 'pdf.min.js'); await script(base + 'pdf.worker.min.js'); }
  const d = await pdfjsLib.getDocument({ data: buf, isEvalSupported: false }).promise, out = [];
  for (let i = 1; i <= Math.min(d.numPages, 12); i++) { const p = await d.getPage(i), v = p.getViewport({ scale: 1 }), k = 1900 / Math.max(v.width, v.height), vp = p.getViewport({ scale: k }), [c, g] = canvasOf(vp.width, vp.height); await p.render({ canvasContext: g, viewport: vp }).promise; out.push(c); }
  return out;
}
function dxfCanvas(D, layers) {
  const L = D.lines.filter(l => layers.has(l.layer)); if (!L.length) fail('В выбранных слоях нет линий.');
  let x0 = 1e18, x1 = -1e18, y0 = 1e18, y1 = -1e18; for (const l of L) for (const [x, y] of l.pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const m = Math.max(x1 - x0, y1 - y0) || 1, u = D.unit || (m > 2000 ? .001 : m > 200 ? .01 : 1), k = 1760 / m, [c, g] = canvasOf((x1 - x0) * k + 80, (y1 - y0) * k + 80);
  g.lineWidth = 2; g.strokeStyle = '#000'; g.beginPath(); for (const l of L) l.pts.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](40 + (x - x0) * k, 40 + (y1 - y) * k)); g.stroke();
  return { c, mpp: u / k };
}
async function readFile(file) {
  const n = file.name.toLowerCase();
  if (n.endsWith('.dwg')) fail('DWG закрыт для чтения в браузере. Сохраните чертёж из AutoCAD как DXF или PDF и загрузите его.');
  if (n.endsWith('.dxf')) {
    const b = await file.arrayBuffer(); if (new TextDecoder().decode(b.slice(0, 22)).startsWith('AutoCAD Binary DXF')) fail('Это двоичный DXF. Сохраните чертёж как текстовый (ASCII) DXF.');
    let s = new TextDecoder().decode(b); if (s.includes('\ufffd')) s = new TextDecoder('windows-1251').decode(b);
    const D = parseDXF(s); if (!D.lines.length) fail('В этом DXF не нашлось линий.');
    const w = D.layers.filter(l => /wall|стен|перегород|divar|duvar|a-wall/i.test(l)), on = new Set(w.length ? D.layers.filter(l => w.includes(l) || /door|двер|win|окн|qap|pəncərə/i.test(l)) : D.layers);
    return [{ ...dxfCanvas(D, on), dxf: { D, on } }];
  }
  if (n.endsWith('.pdf') || file.type === 'application/pdf') return (await pdfPages(await file.arrayBuffer())).map(c => ({ c }));
  const url = URL.createObjectURL(file); let i; try { i = await loadImg(url); } catch { fail('Не удалось открыть картинку. Подойдут PNG, JPG и WebP.'); }
  return [{ c: normalize(i, i.naturalWidth || 1600, i.naturalHeight || 1200) }];
}
function makeFloor(c, o = {}) {
  let g = grayOf(c); if (!o.mpp) { const a = skew(g, c.width, c.height); if (a) { c = rotated(c, -a); g = grayOf(c); } }
  const f = { id: Date.now() + uid++, name: o.name || `Этаж ${P.floors.length + 1}`, height: 2.8, dx: 0, dz: 0, w: c.width, h: c.height, style: 'auto', sens: 1, thr: 0, region: null, walls: [], meta: [], fileMpp: o.mpp || 0 };
  hidden(f, '_c', c); hidden(f, '_g', g); if (o.dxf) hidden(f, '_dxf', o.dxf); analyze(f); return f;
}
function hidden(f, k, v) { Object.defineProperty(f, k, { value: v, enumerable: false, configurable: true, writable: true }); }
function analyze(f) {
  const r = recognize(f._g, f.w, f.h, { style: f.style, sens: f.sens, thr: f.thr || 0, region: f.region, mpp: f.fileMpp || (f.userScale ? f.mpp : 0) });
  f.walls = r.walls.map(q => ({ ...q, id: uid++, ops: q.ops.map(o => ({ ...o, id: uid++ })) })); f.autoThr = r.thr; f.found = r.style; if (!f.userScale) { f.mpp = r.mpp; f.by = r.by; } touch(f);
}
async function addFiles(file, asNew) {
  if (/\.json$/i.test(file.name)) return openProject(file);
  await busy('Читаю чертёж и ищу стены…', async () => {
    const pages = await readFile(file); if (asNew) { P.floors = []; P.cur = 0; P.demo = false; hist = []; fut = []; }
    const first = P.floors.length; let made = 0;
    for (const p of pages) { const f = makeFloor(p.c, p); if (pages.length > 1 && !f.walls.length) continue; P.floors.push(f); made++; await new Promise(r => setTimeout(r)); }
    if (!made) P.floors.push(makeFloor(pages[0].c, pages[0]));
    for (const f of P.floors.slice(Math.max(1, first))) align(f);
    P.cur = first; sel = null; setMode('plan'); fit(); const n = F().walls.length;
    toast(n ? `Найдено стен: ${n}. Проверьте масштаб и входите в 3D.` : 'Стены не нашлись. Выберите, как они нарисованы, или обведите их инструментом «Стена».'); save();
  });
}
function align(f) { const a = P.floors[0]._R, b = f._R; if (a && b && f !== P.floors[0]) { f.dx = +((a.x0 + a.x1 - b.x0 - b.x1) / 2).toFixed(2); f.dz = +((a.y0 + a.y1 - b.y0 - b.y1) / 2).toFixed(2); } }

// ---- помещения и пересчёт ----
function touch(f) { hidden(f, '_R', rooms(f.walls, f.mpp)); stale = true; }
const metaOf = (f, r) => f.meta.find(m => f._R.at(m.x * f.mpp, m.y * f.mpp) === r.id);
const nameOf = f => r => metaOf(f, r)?.name || `Помещение ${r.id}`, matOf = f => r => metaOf(f, r)?.mat || (r.area < 6.5 ? 'tile' : 'wood');
function build() {
  if (!stale || !V) return; stale = false; let y = 0; const list = P.floors.map(f => {
    const group = buildFloor(f, f._R, matOf(f), y, y ? .25 : 0), o = { group, y, h: f.height, R: f._R, names: nameOf(f), off: { x: f.dx, z: f.dz } };
    if (P.under) { const t = new THREE.CanvasTexture(f._c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; const m = new THREE.Mesh(new THREE.PlaneGeometry(f.w * f.mpp, f.h * f.mpp), new THREE.MeshBasicMaterial({ map: t, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); m.rotation.x = -Math.PI / 2; m.position.set(f.w * f.mpp / 2, y + .006, f.h * f.mpp / 2); group.add(m); }
    y += f.height + .25; return o;
  });
  V.setWorld(list, P.cur);
}
function snap() { hist.push(state()); if (hist.length > 60) hist.shift(); fut = []; }
const state = () => JSON.stringify(P.floors.map(f => ({ id: f.id, walls: f.walls, meta: f.meta, mpp: f.mpp, userScale: f.userScale, by: f.by })));
function restore(s) { for (const q of JSON.parse(s)) { const f = P.floors.find(a => a.id === q.id); if (f) { Object.assign(f, q); touch(f); } } sel = null; changed(false); }
const undo = () => { if (hist.length) { fut.push(state()); restore(hist.pop()); } }, redo = () => { if (fut.length) { hist.push(state()); restore(fut.pop()); } };
function changed(t = true) { if (t) touch(F()); draw(); panel(); save(); }

// ---- редактор плана ----
const ICON = { select: 'M5 3l6 16 2-7 7-2z', wall: 'M3 9h18M3 15h18M9 9v6M16 9v6', door: 'M5 21V4M5 4a16 16 0 0 1 15 17M3 21h18', window: 'M3 8h18v8H3zM3 12h18', open: 'M3 8v8M21 8v8M3 12h3M18 12h3', erase: 'M4 15L14 5l6 6-9 9H8zM9 10l6 6', region: 'M7 3v14h14M3 7h14v14', scale: 'M3 17L17 3l4 4L7 21zM8 12l2 2M12 8l2 2' };
const TOOLS = { select: ['Выбор', 'Нажмите на стену, проём или комнату. Пустое место двигает лист, колесо или щипок меняет масштаб.'], wall: ['Стена', 'Проведите линию от начала до конца стены.'], door: ['Дверь', 'Нажмите на стену там, где дверь.'], window: ['Окно', 'Нажмите на стену там, где окно.'], open: ['Проём', 'Нажмите на стену там, где проход без двери.'], erase: ['Удалить', 'Нажмите или проведите по лишним стенам и проёмам.'], region: ['Область', 'Обведите рамкой нужный план, если на листе есть штамп или другие чертежи.'], scale: ['Масштаб', 'Проведите линию по известному размеру и введите его длину.'] };
for (const k in TOOLS) { const b = el('button', { onclick: () => setTool(k), title: TOOLS[k][1] }); b.dataset.tool = k; b.innerHTML = `<svg viewBox="0 0 24 24"><path d="${ICON[k]}"/></svg>`; b.append(TOOLS[k][0]); $('tools').append(b); }
function setTool(k) { tool = k; if (k !== 'scale') scaleLine = null; if (k !== 'select') sel = null; document.querySelectorAll('[data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === k)); tip(); draw(); panel(); }
const len = q => Math.hypot(q.x2 - q.x1, q.y2 - q.y1), dirOf = q => { const l = len(q) || 1; return [(q.x2 - q.x1) / l, (q.y2 - q.y1) / l]; };
const local = (q, x, y) => { const [a, b] = dirOf(q); return [(x - q.x1) * a + (y - q.y1) * b, (y - q.y1) * a - (x - q.x1) * b]; };
function hit(x, y) {
  const m = 9 / view.k, f = F(); let best = null;
  for (const q of f.walls) { const [s, v] = local(q, x, y), L = len(q), d = Math.abs(v) - q.t / 2; if (s < -m || s > L + m || d > m) continue; const o = q.ops.find(o => Math.abs(s - o.s) < o.len / 2 + m * .3); const k = d + (o ? -1 : 0); if (!best || k < best.k) best = { k, w: q, o, s }; }
  return best;
}
function snapPt(x, y, from, skip) {
  const f = F(), m = 14 / view.k; let r = null, bd = m;
  for (const q of f.walls) if (q !== skip) { const [a, b] = dirOf(q), L = len(q), [s, v] = local(q, x, y), ends = [Math.min(q.t / 2, L / 2), Math.max(L - q.t / 2, L / 2)]; if (Math.abs(v) > m + q.t / 2 || s < -m || s > L + m) continue; let k = Math.max(ends[0], Math.min(ends[1], s)); for (const e of ends) if (Math.abs(e - s) < m + q.t / 2) k = e; const d = Math.max(0, Math.abs(v) - q.t / 2) + .01 * Math.abs(s - k); if (d < bd) { bd = d; r = [q.x1 + a * k, q.y1 + b * k]; } }
  if (from) { let [px, py] = r || [x, y]; const dx = Math.abs(px - from[0]), dy = Math.abs(py - from[1]), t = Math.tan(6 * Math.PI / 180); if (dy < dx * t) py = from[1]; else if (dx < dy * t) px = from[0]; return [px, py]; }
  return r || [x, y];
}
const defT = () => { const t = F().walls.map(q => q.t).sort((a, b) => a - b); return t.length ? t[t.length >> 1] : .15 / F().mpp; };
const fromEv = e => { const b = cv.getBoundingClientRect(); return [(e.clientX - b.left - view.x) / view.k, (e.clientY - b.top - view.y) / view.k]; };
const ptr = new Map(); let pinch = null;
cv.addEventListener('pointerdown', e => {
  if (!F()) return; try { cv.setPointerCapture(e.pointerId); } catch { } ptr.set(e.pointerId, [e.clientX, e.clientY]);
  if (ptr.size === 2) { if (drag?.undo) { restore(hist.pop()); } drag = null; const [a, b] = [...ptr.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 }; return; }
  const [x, y] = fromEv(e), f = F(), pan = () => drag = { k: 'pan', x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, cx: x, cy: y };
  if (e.button === 1 || e.button === 2) return pan();
  if (tool === 'wall') { const p = snapPt(x, y); drag = { k: 'wall', a: p, b: p }; }
  else if (tool === 'scale') { drag = { k: 'scale', a: [x, y] }; scaleLine = [x, y, x, y]; }
  else if (tool === 'region') drag = { k: 'region', a: [x, y], b: [x, y] };
  else if (tool === 'erase') { drag = { k: 'erase', n: 0 }; erase(x, y); }
  else if (tool in { door: 1, window: 1, open: 1 }) {
    const h = hit(x, y); if (!h) { toast('Нажмите точно на стену.'); return pan(); } snap(); const L = len(h.w), w = Math.min((tool === 'window' ? 1.5 : .9) / f.mpp, L * .96), o = { id: uid++, type: tool, s: Math.max(w / 2, Math.min(L - w / 2, h.s)), len: w, hinge: 0, side: 1 }; h.w.ops = h.w.ops.filter(p => Math.abs(p.s - o.s) >= (p.len + w) / 2); h.w.ops.push(o); sel = { w: h.w.id, o: o.id }; changed();
  } else {
    if (sel?.w && !sel.o) { const q = f.walls.find(q => q.id === sel.w); if (q) for (const n of [1, 2]) if (Math.hypot(q['x' + n] - x, q['y' + n] - y) < 14 / view.k) { drag = { k: 'end', q, n, x, y }; return; } }
    const h = hit(x, y);
    if (h) { sel = { w: h.w.id, o: h.o?.id }; drag = { k: h.o ? 'op' : 'move', q: h.w, o: h.o, x, y, s0: JSON.parse(JSON.stringify(h.w)) }; draw(); panel(); } else pan();
  }
});
cv.addEventListener('pointermove', e => {
  if (ptr.has(e.pointerId)) ptr.set(e.pointerId, [e.clientX, e.clientY]);
  if (pinch && ptr.size === 2) { const [a, b] = [...ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; view.x += mx - pinch.x; view.y += my - pinch.y; zoom(d / pinch.d, mx, my); pinch = { d, x: mx, y: my }; return; }
  if (!drag) return; const [x, y] = fromEv(e), D = drag;
  const begin = () => { if (!D.undo) { if (Math.hypot(x - D.x, y - D.y) < 4 / view.k) return false; snap(); D.undo = 1; } return true; };
  if (D.k === 'pan') { view.x = D.vx + e.clientX - D.x; view.y = D.vy + e.clientY - D.y; D.far = D.far || Math.hypot(e.clientX - D.x, e.clientY - D.y) > 5; }
  else if (D.k === 'wall') D.b = snapPt(x, y, D.a);
  else if (D.k === 'scale') { let ex = x, ey = y; if (Math.abs(y - D.a[1]) < Math.abs(x - D.a[0]) * .06) ey = D.a[1]; else if (Math.abs(x - D.a[0]) < Math.abs(y - D.a[1]) * .06) ex = D.a[0]; scaleLine = [...D.a, ex, ey]; }
  else if (D.k === 'region') D.b = [x, y];
  else if (D.k === 'erase') erase(x, y);
  else if (D.k === 'op') { if (!begin()) return; const L = len(D.q), [s] = local(D.q, x, y); D.o.s = Math.max(D.o.len / 2, Math.min(L - D.o.len / 2, s)); }
  else if (D.k === 'move') { if (!begin()) return; const [a, b] = dirOf(D.s0), v = (y - D.y) * a - (x - D.x) * b, q = D.q, o = D.s0; q.x1 = o.x1 - b * v; q.y1 = o.y1 + a * v; q.x2 = o.x2 - b * v; q.y2 = o.y2 + a * v; }
  else if (D.k === 'end') { if (!begin()) return; const q = D.q, n = D.n, o = n === 1 ? 2 : 1, old = len(q); const p = snapPt(x, y, [q['x' + o], q['y' + o]], q); q['x' + n] = p[0]; q['y' + n] = p[1]; if (n === 1) for (const w of q.ops) w.s += len(q) - old; }
  draw();
});
const end = e => {
  ptr.delete(e.pointerId); if (pinch) { if (!ptr.size) pinch = null; return; } const D = drag; drag = null; if (!D) return; const f = F();
  if (D.k === 'pan' && !D.far && tool === 'select') { const r = f._R?.at(D.cx * f.mpp, D.cy * f.mpp); sel = r > 0 ? { r, x: D.cx, y: D.cy } : null; panel(); }
  if (D.k === 'wall') { const L = Math.hypot(D.b[0] - D.a[0], D.b[1] - D.a[1]); if (L * f.mpp > .15) { snap(); const t = defT(), a = (D.b[0] - D.a[0]) / L * t / 2, b = (D.b[1] - D.a[1]) / L * t / 2, q = { id: uid++, x1: D.a[0] - a, y1: D.a[1] - b, x2: D.b[0] + a, y2: D.b[1] + b, t, ops: [] }; f.walls.push(q); changed(); return; } }
  if (D.k === 'scale') { if (Math.hypot(scaleLine[2] - scaleLine[0], scaleLine[3] - scaleLine[1]) < 6) scaleLine = null; panel(); if (scaleLine) { $('scV').value = (Math.hypot(scaleLine[2] - scaleLine[0], scaleLine[3] - scaleLine[1]) * f.mpp).toFixed(2); $('scV').focus(); $('scV').select(); } }
  if (D.k === 'region') { const x = Math.min(D.a[0], D.b[0]), y = Math.min(D.a[1], D.b[1]), w = Math.abs(D.a[0] - D.b[0]), h = Math.abs(D.a[1] - D.b[1]); if (w > 40 && h > 40) { snap(); f.region = { x, y, w, h }; setTool('select'); rerun(); return; } if (f.region) { f.region = null; rerun(); return; } }
  if (D.undo) { D.k === 'op' || (D.q.ops = D.q.ops.filter(o => o.s > 0 && o.s < len(D.q))); changed(); return; }
  if (D.n && D.k === 'erase') { changed(); return; } draw();
};
cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end); cv.addEventListener('contextmenu', e => e.preventDefault());
function erase(x, y) { const h = hit(x, y), f = F(); if (!h) return; if (!drag.n++) snap(); if (h.o) h.w.ops = h.w.ops.filter(o => o !== h.o); else f.walls = f.walls.filter(q => q !== h.w); draw(); }
function del() { if (!sel?.w) return; snap(); const f = F(), q = f.walls.find(q => q.id === sel.w); if (sel.o) q.ops = q.ops.filter(o => o.id !== sel.o); else f.walls = f.walls.filter(w => w !== q); sel = null; changed(); }
function zoom(k, mx, my) { const b = cv.getBoundingClientRect(), n = Math.max(.05, Math.min(12, view.k * k)), r = n / view.k; view.x = mx - b.left - (mx - b.left - view.x) * r; view.y = my - b.top - (my - b.top - view.y) * r; view.k = n; draw(); }
cv.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0015)), e.clientX, e.clientY); }, { passive: false });
function fit() { const f = F(), b = stage.getBoundingClientRect(); if (!f || !b.width) return; const small = b.width < 640, l = small ? 10 : 140, t = small ? 116 : 20, w = b.width - l - 16, h = b.height - t - 60; view.k = Math.min(w / f.w, h / f.h); view.x = l + (w - f.w * view.k) / 2; view.y = t + (h - f.h * view.k) / 2; draw(); }

let q2 = 0; const draw = () => { if (!q2) q2 = requestAnimationFrame(() => { q2 = 0; paint(); }); };
const COL = { door: '#0a7d4b', window: '#0a6fd6', open: '#8a6a00' };
function paint() {
  const f = F(); if (mode !== 'plan' || !f) return; const d = devicePixelRatio || 1, b = stage.getBoundingClientRect(); if (cv.width !== Math.round(b.width * d) || cv.height !== Math.round(b.height * d)) { cv.width = Math.round(b.width * d); cv.height = Math.round(b.height * d); }
  const g = cx, k = view.k; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height); g.setTransform(d * k, 0, 0, d * k, d * view.x, d * view.y);
  g.shadowColor = '#0004'; g.shadowBlur = 16; g.fillStyle = '#fff'; g.fillRect(0, 0, f.w, f.h); g.shadowBlur = 0; g.globalAlpha = .5; g.drawImage(f._c, 0, 0); g.globalAlpha = 1;
  const R = f._R; if (sel?.r && R) { g.fillStyle = '#ff5a1f33'; const cs = R.cs / f.mpp; for (let j = 0; j < R.h; j++) for (let i = 0; i < R.w; i++) if (R.g[j * R.w + i] === sel.r) { let e = i; while (R.g[j * R.w + e] === sel.r) e++; g.fillRect(R.ox / f.mpp + i * cs, R.oy / f.mpp + j * cs, (e - i) * cs, cs * 1.02); i = e; } }
  for (const q of f.walls) {
    const L = len(q), on = sel?.w === q.id; g.save(); g.translate(q.x1, q.y1); g.rotate(Math.atan2(q.y2 - q.y1, q.x2 - q.x1)); g.fillStyle = on && !sel.o ? '#ff5a1f' : '#17181ae0'; let s = 0; const T = Math.max(q.t, 2 / k);
    for (const o of [...q.ops].sort((a, b) => a.s - b.s)) { const a = o.s - o.len / 2; if (a > s) g.fillRect(s, -T / 2, a - s, T); s = Math.max(s, a + o.len); } if (L > s) g.fillRect(s, -T / 2, L - s, T);
    for (const o of q.ops) {
      const a = o.s - o.len / 2, c = on && sel.o === o.id ? '#ff5a1f' : COL[o.type]; g.fillStyle = c + '44'; g.fillRect(a, -T / 2, o.len, T); g.strokeStyle = c; g.lineWidth = 2.2 / k; g.strokeRect(a, -T / 2, o.len, T);
      if (o.type === 'window') { g.beginPath(); g.moveTo(a, 0); g.lineTo(a + o.len, 0); g.stroke(); }
      if (o.type === 'door') { const sd = o.side || 1, leaf = (hx, dr, r) => { const y = sd * T / 2; g.beginPath(); g.moveTo(hx, y); g.lineTo(hx, y + sd * r); const A = sd * Math.PI / 2, B = dr > 0 ? 0 : Math.PI * sd; g.arc(hx, y, r, A, B, (dr > 0) === (sd > 0)); g.stroke(); }; if (o.double) { leaf(a, 1, o.len / 2); leaf(a + o.len, -1, o.len / 2); } else o.hinge ? leaf(a + o.len, -1, o.len) : leaf(a, 1, o.len); }
    }
    g.restore(); if (on && !sel.o) for (const n of [1, 2]) { g.beginPath(); g.arc(q['x' + n], q['y' + n], 8 / k, 0, 7); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 3 / k; g.strokeStyle = '#ff5a1f'; g.stroke(); }
  }
  g.textAlign = 'center'; const text = (s, x, y, z = 15, c = '#17181a') => { g.font = `600 ${z / k}px "Golos Text",sans-serif`; g.lineWidth = 4 / k; g.strokeStyle = '#fff'; g.lineJoin = 'round'; g.strokeText(s, x, y); g.fillStyle = c; g.fillText(s, x, y); };
  if (R) for (const r of R.list) if (Math.sqrt(r.area) / f.mpp * k > 55) { text(nameOf(f)(r), r.x / f.mpp, r.y / f.mpp, 14); text(num(r.area, 1) + ' м²', r.x / f.mpp, r.y / f.mpp + 17 / k, 13, '#5b5e62'); }
  const ln = (x1, y1, x2, y2) => { g.strokeStyle = '#ff5a1f'; g.lineWidth = 3 / k; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); text(num(Math.hypot(x2 - x1, y2 - y1) * f.mpp) + ' м', (x1 + x2) / 2, (y1 + y2) / 2 - 8 / k, 16, '#c23a08'); };
  if (drag?.k === 'wall') { g.globalAlpha = .4; g.strokeStyle = '#ff5a1f'; g.lineWidth = defT(); g.beginPath(); g.moveTo(...drag.a); g.lineTo(...drag.b); g.stroke(); g.globalAlpha = 1; ln(...drag.a, ...drag.b); }
  if (scaleLine) ln(...scaleLine);
  const box = drag?.k === 'region' ? [drag.a[0], drag.a[1], drag.b[0] - drag.a[0], drag.b[1] - drag.a[1]] : f.region && [f.region.x, f.region.y, f.region.w, f.region.h]; if (box) { g.setLineDash([9 / k, 6 / k]); g.lineWidth = 2 / k; g.strokeStyle = '#ff5a1f'; g.strokeRect(...box); g.setLineDash([]); }
}

// ---- панель ----
function field(l, v, step, min, fn) { const i = el('input', { type: 'number', step, min, value: v, inputMode: 'decimal' }); i.onchange = () => { const n = parseFloat(i.value); if (n >= min) { snap(); fn(n); changed(); } }; return el('label', {}, l, i); }
function choice(l, opts, v, fn) { const s = el('select'); for (const k in opts) s.append(el('option', { value: k, textContent: opts[k] })); s.value = v; s.onchange = () => { snap(); fn(s.value); changed(); }; return el('label', {}, l, s); }
function panel() {
  const f = F(); if (!f) return; const B = $('selB'), S = $('sSel'); B.replaceChildren(); S.hidden = !sel; const row = (...a) => el('div', { className: 'row', style: 'margin-bottom:10px' }, ...a);
  if (sel?.w) {
    const q = f.walls.find(q => q.id === sel.w), o = q?.ops.find(o => o.id === sel.o); if (!q) { sel = null; S.hidden = true; }
    else if (o) {
      $('selT').textContent = { door: 'Дверь', window: 'Окно', open: 'Проём' }[o.type]; B.append(choice('Тип', { door: 'Дверь', window: 'Окно', open: 'Проём без двери' }, o.type, v => { o.type = v; delete o.top; }));
      const top = field('Верх, м', o.top ?? (o.type === 'window' ? 2.2 : 2.1), .05, .5, v => o.top = v); B.append(row(field('Ширина, м', (o.len * f.mpp).toFixed(2), .05, .3, v => o.len = Math.min(v / f.mpp, len(q))), top)); if (o.type === 'window') B.append(field('Высота подоконника, м', o.sill ?? .9, .05, 0, v => o.sill = v));
      if (o.type === 'door') B.append(row(el('button', { textContent: 'Петли с другой стороны', onclick: () => { snap(); o.hinge = o.hinge ? 0 : 1; changed(); } }), el('button', { textContent: 'Открыть в другую сторону', onclick: () => { snap(); o.side = -(o.side || 1); changed(); } })), choice('Створки', { 0: 'Одна', 1: 'Две' }, o.double ? 1 : 0, v => o.double = v === '1'));
    } else {
      $('selT').textContent = 'Стена'; B.append(row(field('Толщина, м', (q.t * f.mpp).toFixed(2), .01, .03, v => q.t = v / f.mpp), field('Длина, м', (len(q) * f.mpp).toFixed(2), .01, .1, v => { const [a, b] = dirOf(q); q.x2 = q.x1 + a * v / f.mpp; q.y2 = q.y1 + b * v / f.mpp; q.ops = q.ops.filter(o => o.s + o.len / 2 <= v / f.mpp + 1); })));
    }
    if (sel) B.append(el('button', { className: 'wide', textContent: 'Удалить', onclick: del }));
  } else if (sel?.r) {
    const r = f._R?.list.find(r => r.id === sel.r); if (!r) { sel = null; S.hidden = true; } else {
      $('selT').textContent = `Комната, ${num(r.area, 1)} м²`; const m = () => metaOf(f, r) || (f.meta.push({ x: r.x / f.mpp, y: r.y / f.mpp }), f.meta[f.meta.length - 1]); const i = el('input', { type: 'text', value: nameOf(f)(r), maxLength: 40 }); i.onchange = () => { snap(); m().name = i.value.trim() || undefined; stale = true; changed(false); };
      B.append(el('label', {}, 'Название', i), choice('Пол', FLOORS, matOf(f)(r), v => m().mat = v));
    }
  }
  const src = f.userScale ? 'задан вами' : f.fileMpp ? 'взят из файла DXF' : f.by === 'door' ? 'оценён по ширине дверей, проверьте' : 'оценён примерно, обязательно проверьте', R = f._R;
  $('scT').textContent = R ? `План ${num(R.x1 - R.x0, 1)} × ${num(R.y1 - R.y0, 1)} м. Масштаб ${src}.` : 'Проведите линию по известному размеру.'; $('scIn').hidden = !scaleLine || drag; $('scGo').hidden = !!scaleLine;
  const ops = f.walls.flatMap(q => q.ops), st = $('stat'); st.replaceChildren(...[[f.walls.length, 'стен'], [ops.filter(o => o.type === 'door').length, 'дверей'], [ops.filter(o => o.type === 'window').length, 'окон'], [R?.list.length || 0, 'комнат']].map(([n, t]) => el('div', {}, el('b', { textContent: n }), el('span', { textContent: t }))));
  $('style').value = f.style; $('sens').value = f.sens; $('thr').value = f.thr || f.autoThr || 128; $('fName').value = f.name; $('fH').value = f.height; $('fX').value = f.dx; $('fZ').value = f.dz; $('lx').hidden = $('lz').hidden = P.cur === 0; $('fDel').hidden = P.floors.length < 2; $('under').checked = !!P.under; $('eye').value = P.eye; $('undo').disabled = !hist.length; $('redo').disabled = !fut.length; $('sample').hidden = !P.demo || mode !== 'orbit';
  const X = f._dxf; $('layBox').hidden = !X; if (X && $('layers').dataset.f !== String(f.id)) { $('layers').dataset.f = f.id; $('layers').replaceChildren(...X.D.layers.map(l => { const c = el('input', { type: 'checkbox', checked: X.on.has(l) }); c.onchange = () => { c.checked ? X.on.add(l) : X.on.delete(l); f._relayer = 1; }; return el('label', { className: 'ck' }, c, l); })); }
  const fl = $('floors'); fl.replaceChildren(...P.floors.map((q, i) => { const b = el('button', { textContent: q.name, onclick: () => goFloor(i) }); b.setAttribute('aria-pressed', i === P.cur); return b; }), el('button', { textContent: '+ Этаж', title: 'Загрузить план следующего этажа', onclick: () => pickFile(false) }));
}
function goFloor(i) { const w = V && { ...V.p }; P.cur = i; sel = null; scaleLine = null; if (mode === 'plan') fit(); else { build(); V?.setFloor(i); if (mode === 'walk') { V.place(w.x, w.z); mini(); } else V.frame(); } panel(); save(); }
const rerun = () => busy('Ищу стены…', async () => { const f = F(); if (f._relayer) { const d = dxfCanvas(f._dxf.D, f._dxf.on); hidden(f, '_c', d.c); hidden(f, '_g', grayOf(d.c)); f.w = d.c.width; f.h = d.c.height; f.fileMpp = d.mpp; if (!f.userScale) f.mpp = d.mpp; hidden(f, '_url', null); f._relayer = 0; } sel = null; analyze(f); changed(false); if (!f.walls.length) toast('С такими настройками стены не нашлись.'); });
$('again').onclick = () => { snap(); rerun(); };
$('style').onchange = e => { snap(); F().style = e.target.value; rerun(); }; $('sens').onchange = e => { snap(); F().sens = +e.target.value; rerun(); }; $('thr').onchange = e => { snap(); F().thr = +e.target.value; rerun(); };
$('rot').onclick = () => busy('Поворачиваю…', async () => { const f = F(), c = rotated(f._c, 90), H = f.h; hidden(f, '_c', c); hidden(f, '_g', grayOf(c)); hidden(f, '_url', null); f.w = c.width; f.h = c.height; f.walls.forEach(q => [q.x1, q.y1, q.x2, q.y2] = [H - q.y1, q.x1, H - q.y2, q.x2]); f.meta.forEach(m => [m.x, m.y] = [H - m.y, m.x]); if (f.region) f.region = { x: H - f.region.y - f.region.h, y: f.region.x, w: f.region.h, h: f.region.w }; hist = []; fut = []; sel = null; scaleLine = null; touch(f); align(f); fit(); changed(false); });
$('scGo').onclick = () => setTool('scale'); $('scV').onkeydown = e => { if (e.key === 'Enter') $('scOk').click(); };
$('scOk').onclick = () => { const v = parseFloat($('scV').value), f = F(); if (!(v > 0) || !scaleLine) return; snap(); f.mpp = v / Math.hypot(scaleLine[2] - scaleLine[0], scaleLine[3] - scaleLine[1]); f.userScale = true; scaleLine = null; touch(f); align(f); setTool('select'); changed(false); toast('Масштаб применён.'); };
$('fName').onchange = e => { F().name = e.target.value.trim() || F().name; changed(false); }; for (const [i, k, a] of [['fH', 'height', 2], ['fX', 'dx', -1e3], ['fZ', 'dz', -1e3]]) $(i).onchange = e => { const v = parseFloat(e.target.value); if (v >= a) { F()[k] = v; stale = true; save(); } };
$('fDel').onclick = e => { const b = e.target; if (b.dataset.a) { delete b.dataset.a; b.textContent = 'Удалить этаж'; P.floors.splice(P.cur, 1); P.cur = 0; stale = true; sel = null; fit(); changed(false); } else { b.dataset.a = 1; b.textContent = 'Нажмите ещё раз, чтобы удалить'; setTimeout(() => { delete b.dataset.a; b.textContent = 'Удалить этаж'; }, 3500); } };
$('under').onchange = e => { P.under = e.target.checked; stale = true; save(); }; $('eye').onchange = e => { const v = parseFloat(e.target.value); if (v >= .3) { P.eye = v; if (V) V.eye = v; save(); } };
$('undo').onclick = undo; $('redo').onclick = redo; $('fit').onclick = fit; $('build').onclick = $('enter').onclick = () => setMode('walk');

// ---- режимы ----
const touchUI = matchMedia('(pointer:coarse)').matches;
function tip() { const t = $('tip'); t.hidden = false; t.textContent = mode === 'plan' ? TOOLS[tool][1] : mode === 'orbit' ? '' : touchUI ? 'Джойстик слева двигает, палец по экрану поворачивает взгляд.' : 'W A S D или стрелки: идти. Мышь с нажатой кнопкой: смотреть. Shift: быстрее.'; if (!t.textContent) t.hidden = true; clearTimeout(tip.t); if (mode !== 'plan' || innerWidth < 820) tip.t = setTimeout(() => t.hidden = true, 7000); }
function setMode(m) {
  if (m !== 'plan' && !V) { toast('Браузер не включил 3D (WebGL). Откройте страницу в Chrome, Edge или Safari.'); m = 'plan'; }
  if (m !== 'plan' && !F()?.walls.length) { toast('Сначала нужны стены: загрузите план или обведите их инструментом «Стена».'); m = 'plan'; }
  const was = mode; mode = m; const M = $('main'); M.className = (m === 'plan' ? '' : 'full ') + m; $('side').hidden = m !== 'plan'; cv.hidden = m !== 'plan'; $('gl').style.visibility = m === 'plan' ? 'hidden' : ''; document.querySelectorAll('[data-in]').forEach(e => e.hidden = e.dataset.in !== m); document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-selected', b.dataset.mode === m));
  if (V) V.on = m !== 'plan';
  if (m === 'plan') { if (was !== 'plan') fit(); draw(); } else { V.size(); build(); V.eye = P.eye; V.setMode(m); V.setFloor(P.cur); if (m === 'walk') { if (!setMode.at || setMode.f !== F().id) start(); mini(); } }
  tip(); panel();
}
document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { setMode.at = false; setMode(b.dataset.mode); });
function start() { // самая большая комната, взгляд вдоль самого длинного луча
  const f = F(), R = f._R, r = [...R.list].sort((a, b) => b.area - a.area)[0]; let x = r ? r.x : (R.x0 + R.x1) / 2, z = r ? r.y : (R.y0 + R.y1) / 2, best = 0, yaw = 0; const ray = [];
  if (r) for (let i = 0; i < 48; i++) { const a = i / 48 * 2 * Math.PI, s = -Math.sin(a), c = -Math.cos(a); let d = 0; while (d < 30 && R.at(x + s * d, z + c * d) === r.id) d += .1; ray.push(d); }
  for (let i = 0; i < ray.length; i++) { let s = 0; for (let k = -5; k <= 5; k++) s += ray[(i + k + 48) % 48] / 11; if (s > best) { best = s; yaw = i / 48 * 2 * Math.PI; } }
  if (r) { const back = Math.min(1.6, best * .3), bx = x + Math.sin(yaw) * back, bz = z + Math.cos(yaw) * back; if (R.at(bx, bz) === r.id) { x = bx; z = bz; } }
  V.place(x + f.dx, z + f.dz, yaw); setMode.f = f.id;
}
if (V) {
  V.calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  V.onDrop = (x, z) => { V.place(x, z); setMode.at = true; setMode.f = F().id; setMode('walk'); setMode.at = false; };
  V.onMove = mini;
}
$('top').onclick = () => V.frame(true); $('lab').onclick = e => { const o = V.showLabels === false; V.showLabels = o; e.target.setAttribute('aria-pressed', o); V.show(); }; $('exit').onclick = () => setMode('orbit');
const lk = $('lock'); if (touchUI || !HTMLElement.prototype.requestPointerLock) lk.style.display = 'none'; lk.onclick = async () => { try { await $('gl').requestPointerLock(); toast('Двигайте мышью. Esc возвращает курсор.'); } catch { toast('Здесь захват мыши недоступен. Смотрите, удерживая кнопку мыши.'); } };
function mini() {
  const f = F(), R = f?._R; if (!R || mode !== 'walk') return; const c = $('map'), W = R.x1 - R.x0, H = R.y1 - R.y0, small = innerWidth < 640, k = (small ? 118 : 200) / Math.max(W, H), d = devicePixelRatio || 1, w = W * k + 20, h = H * k + 20;
  if (c._k !== k + f.id) { c._k = k + f.id; c.width = w * d; c.height = h * d; c.style.width = w + 'px'; c.style.height = h + 'px'; } const g = c.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h); const X = x => 10 + (x - R.x0) * k, Y = y => 10 + (y - R.y0) * k; g.strokeStyle = '#17181a';
  for (const q of f.walls) { const L = len(q), [a, b] = dirOf(q); g.lineWidth = Math.max(1.5, q.t * f.mpp * k); let s = 0; const seg = (p, e) => { if (e - p < .5) return; g.beginPath(); g.moveTo(X((q.x1 + a * p) * f.mpp), Y((q.y1 + b * p) * f.mpp)); g.lineTo(X((q.x1 + a * e) * f.mpp), Y((q.y1 + b * e) * f.mpp)); g.stroke(); }; for (const o of [...q.ops].sort((m, n) => m.s - n.s)) if (o.type !== 'window') { seg(s, o.s - o.len / 2); s = o.s + o.len / 2; } seg(s, L); }
  const px = V.p.x - f.dx, pz = V.p.z - f.dz, x = X(px), y = Y(pz); g.save(); g.translate(x, y); g.rotate(-V.p.yaw); g.fillStyle = '#ff5a1f55'; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 30, -Math.PI / 2 - .6, -Math.PI / 2 + .6); g.fill(); g.fillStyle = '#ff5a1f'; g.beginPath(); g.arc(0, 0, 5, 0, 7); g.fill(); g.restore();
  const id = R.at(px, pz), r = R.list.find(r => r.id === id); if (r) $('where').textContent = nameOf(f)(r); else if (id === -2) $('where').textContent = 'Снаружи'; else if (!$('where').textContent) $('where').textContent = f.name; c._m = { k, R };
}
$('map').onpointerdown = e => { const { k, R } = $('map')._m || {}, f = F(); if (R) V.place(R.x0 + (e.offsetX - 10) / k + f.dx, R.y0 + (e.offsetY - 10) / k + f.dz); };
{ const j = $('joy'), n = j.firstElementChild; let id = null; const mv = e => { const b = j.getBoundingClientRect(); let x = (e.clientX - b.left - b.width / 2) / 46, y = (e.clientY - b.top - b.height / 2) / 46; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } V.stick.x = x; V.stick.y = y; n.style.transform = `translate(${x * 38}px,${y * 38}px)`; }; j.onpointerdown = e => { id = e.pointerId; try { j.setPointerCapture(id); } catch { } mv(e); }; j.onpointermove = e => { if (e.pointerId === id) mv(e); }; j.onpointerup = j.onpointercancel = () => { id = null; V.stick.x = V.stick.y = 0; n.style.transform = ''; }; }

// ---- файлы ----
let asNew = true; const pickFile = n => { asNew = n; $('file').value = ''; $('file').click(); };
$('load').onclick = $('load2').onclick = () => pickFile(true); $('file').onchange = e => { const f = e.target.files[0]; if (f) addFiles(f, asNew); };
let dn = 0; addEventListener('dragenter', e => { e.preventDefault(); dn++; $('drop').hidden = false; }); addEventListener('dragleave', () => { if (--dn <= 0) { dn = 0; $('drop').hidden = true; } }); addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => { e.preventDefault(); dn = 0; $('drop').hidden = true; const f = e.dataTransfer.files[0]; if (f) addFiles(f, true); });
addEventListener('paste', e => { const f = [...e.clipboardData?.files || []][0]; if (f) addFiles(f, true); });
const pack = () => { const o = { ...P, floors: P.floors.map(f => { if (!f._url) hidden(f, '_url', f._c.toDataURL('image/jpeg', .88)); return { ...f, img: f._url }; }) }; return o; };
async function unpack(o) {
  if (!Array.isArray(o?.floors) || !o.floors.length) fail('Это не файл проекта.'); const fl = [];
  for (const q of o.floors) { const { img, ...f } = q; if (!/^data:image\//.test(img) || !Array.isArray(f.walls)) fail('Файл проекта повреждён.'); const i = await loadImg(img), [c, g] = canvasOf(f.w, f.h); g.drawImage(i, 0, 0, c.width, c.height); hidden(f, '_c', c); hidden(f, '_g', grayOf(c)); hidden(f, '_url', img); for (const w of f.walls) { uid = Math.max(uid, w.id + 1, ...w.ops.map(p => p.id + 1)); } touch(f); fl.push(f); }
  P = { ...o, floors: fl, cur: Math.min(o.cur || 0, fl.length - 1) }; hist = []; fut = []; sel = null; stale = true;
}
const openProject = file => busy('Открываю проект…', async () => { let o; try { o = JSON.parse(await file.text()); } catch { fail('Это не файл проекта.'); } await unpack(o); setMode('orbit'); save(); });
$('proj').onchange = e => { const f = e.target.files[0]; if (f) openProject(f); e.target.value = ''; };
const dl = async (name, data) => { const u = URL.createObjectURL(data), a = el('a', { href: u, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); };
const menu = o => { $('menu').hidden = !o; $('more').setAttribute('aria-expanded', o); }; $('more').onclick = e => { e.stopPropagation(); menu($('menu').hidden); }; addEventListener('click', () => menu(false));
$('mSave').onclick = () => dl('plan-3d-project.json', new Blob([JSON.stringify(pack())], { type: 'application/json' })); $('mOpen').onclick = () => $('proj').click();
$('mGlb').onclick = () => busy('Готовлю модель…', async () => { if (!V) fail('3D недоступно в этом браузере.'); build(); await dl('plan-3d.glb', await V.glb()); }); $('mPng').onclick = async () => { if (mode === 'plan') setMode('orbit'); if (mode !== 'plan') dl('plan-3d.png', await V.shot()); };
$('mDemo').onclick = async () => { await busy('Строю пример…', demo); setMode('orbit'); };

// автосохранение в этом браузере
const DB = new Promise(r => { try { const q = indexedDB.open('plan3d', 1); q.onupgradeneeded = () => q.result.createObjectStore('p'); q.onsuccess = () => r(q.result); q.onerror = () => r(null); } catch { r(null); } });
let st; const save = () => { clearTimeout(st); st = setTimeout(async () => { if (P.demo) return; const d = await DB; try { d?.transaction('p', 'readwrite').objectStore('p').put(pack(), 'cur'); } catch (e) { console.warn(e); } }, 700); };
const loadSaved = async () => { const d = await DB; if (!d) return null; return new Promise(r => { try { const q = d.transaction('p').objectStore('p').get('cur'); q.onsuccess = () => r(q.result); q.onerror = () => r(null); } catch { r(null); } }); };
function demo() { P = { v: 1, floors: [], cur: 0, eye: P.eye, demo: true }; hist = []; fut = []; sel = null; const f = makeFloor(demoPlan(), { name: 'Этаж 1' }); f.meta = DEMO_ROOMS.map(r => ({ ...r })); P.floors.push(f); stale = true; }

addEventListener('keydown', e => { if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return; const c = e.ctrlKey || e.metaKey; if (mode === 'plan') { if (c && e.code === 'KeyZ') { e.preventDefault(); e.shiftKey ? redo() : undo(); } else if (c && e.code === 'KeyY') { e.preventDefault(); redo(); } else if (e.code === 'Delete' || e.code === 'Backspace') { if (sel?.w) { e.preventDefault(); del(); } } else if (e.code === 'Escape') { scaleLine = null; sel = null; setTool('select'); } } });
new ResizeObserver(() => { if (mode === 'plan') draw(); else V?.size(); }).observe(stage);

(async () => {
  try { await document.fonts?.load('600 40px "Golos Text"', 'Кухня'); } catch { }
  let ok = false; try { const s = await loadSaved(); if (s) { await unpack(s); ok = true; } } catch (e) { console.warn(e); }
  if (!ok) demo(); setTool('select'); setMode('orbit'); if (mode === 'plan') fit(); $('busy').hidden = true;
})();
if (window.__test) window.__t = { P: () => P, V, setMode, recognize, demoPlan, grayOf, addFiles, F, skew, rotated, setTool, goFloor };
