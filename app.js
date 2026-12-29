import { toGray, skew, recognize, rooms, parseDXF } from './recognize.js?v=53f4ff01';
import { textLines, parse, scaleFrom } from './text.js?v=53f4ff01';
import { findObjects } from './objects.js?v=53f4ff01';
import { demoPlan, DEMO_ROOMS } from './demo.js?v=53f4ff01';
import * as THREE from 'three';
import { Viewer, buildFloor, buildWalls, buildObjs, canTint, FLOORS } from './scene.js?v=53f4ff01';
import { ITEM, ITEMS, OPS, GROUPS, itemFrame, itemH, itemZ, wallH, pick, aimOp, fitOp, aimItem, sizes, attached, shift, resize, halfAt, addWall, joint, stairsOf, isCam, fovPoly } from './items.js?v=53f4ff01';
import { t, setLang, getLang, apply } from './i18n.js?v=53f4ff01';
import { embedded, startEmbed, exportModel } from './embed.js?v=53f4ff01';

const $ = i => document.getElementById(i), num = (v, d = 2) => (+v).toFixed(d).replace('.', ',');
const el = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e; };
let P = { v: 1, floors: [], cur: 0, eye: 1.65, demo: false }, mode = 'home', open = false, tool = 'select', sel = null, view = { x: 0, y: 0, k: 1 }, drag = null, scaleLine = null, hist = [], fut = [], stale = true, uid = 1, chain = null, hand = null, cat = false;
const OCR = window.__OCR ?? new URL('vendor/ocr/', document.baseURI).href; let lastItem = 'table';
const F = () => P.floors[P.cur], stage = $('stage'), cv = $('cv'), cx = cv.getContext('2d');
let V;
try { V = new Viewer($('gl')); } catch (e) { console.error(e); }

// ---- сообщения ----
let toastT; const toast = m => { $('toast').textContent = m; $('toast').hidden = false; clearTimeout(toastT); toastT = setTimeout(() => $('toast').hidden = true, 5000); };
const busy = async (m, fn) => { $('busy').textContent = m; $('busy').hidden = false; await new Promise(r => setTimeout(r, 40)); try { return await fn(); } catch (e) { console.error(e); toast(e.user || t('eFile')); } finally { $('busy').hidden = true; } };
const fail = m => { throw Object.assign(new Error(m), { user: m }); };

// ---- загрузка чертежа ----
const canvasOf = (w, h) => { const c = el('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; return [c, g]; };
function normalize(src, w, h) { const m = Math.max(w, h), k = m > 1900 ? 1900 / m : m < 1200 ? Math.min(3, 1200 / m) : 1, [c, g] = canvasOf(w * k, h * k); g.drawImage(src, 0, 0, c.width, c.height); return c; }
function rotated(c, deg) { const a = deg * Math.PI / 180, s = Math.abs(Math.sin(a)), q = Math.abs(Math.cos(a)), [o, g] = canvasOf(c.width * q + c.height * s, c.width * s + c.height * q); g.translate(o.width / 2, o.height / 2); g.rotate(a); g.drawImage(c, -c.width / 2, -c.height / 2); return o; }
const grayOf = c => toGray(c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data, c.width, c.height);
const loadImg = url => new Promise((r, j) => { const i = new Image(); i.onload = () => r(i); i.onerror = j; i.src = url; });
const script = src => new Promise((r, j) => document.head.append(el('script', { src, onload: r, onerror: () => j(Object.assign(new Error(src), { user: t('ePdf') })) })));

// ---- слои чертежа (PDF из AutoCAD и DXF): по названию понятно, где стены, окна и колонны ----
const LAYER = {
  wall: /d[iu]v[ae]r|duvar|wall|стен|перегород|кладк|кирпич|muro|parti/i, win: /pen[cç][eə]r|window|wind|окн|глаз|glaz|finest|vitr|витраж/i,
  col: /k[oa]l+on|column|колон|пилон|ж\/?б|s-cols|beton|sutun/i, door: /kap[ıi](?!t)|qap[ıi](?!t)|door|двер|porta/i
};
const layerKind = n => { if (/hatch|штрих|tarama|text|текст|dim|размер|axe|axis|ось|оси|piskolon|sukolon|radyat|elektr|t-/i.test(n)) return null; for (const k in LAYER) if (LAYER[k].test(n)) return k; return null; };
const bin = (c, thr = 200) => { const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data, o = new Uint8Array(c.width * c.height); for (let i = 0, p = 0; i < o.length; i++, p += 4) o[i] = Math.min(d[p], d[p + 1], d[p + 2]) < thr ? 1 : 0; return o; };
const bboxOf = (m, w, h) => { let x0 = w, x1 = 0, y0 = h, y1 = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (m[y * w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return x1 > x0 ? { x0, x1, y0, y1 } : null; };
async function pdfLayers(d, p) { // {c, layers, view} или null
  const oc = await d.getOptionalContentConfig(), G = oc.getGroups(); if (!G) return null; const by = {}; for (const id in G) { const k = layerKind(G[id].name || ''); if (k && oc.isVisible(G[id])) (by[k] ||= []).push(id); } if (!by.wall) return null;
  const draw = async (vp, w, h, ids) => { const cfg = await d.getOptionalContentConfig(); if (ids) for (const id in G) cfg.setVisibility(id, ids.includes(id)); const [c, g] = canvasOf(w, h); await p.render({ canvasContext: g, viewport: vp, optionalContentConfigPromise: Promise.resolve(cfg) }).promise; return c; };
  const v0 = p.getViewport({ scale: 1 }), k0 = 900 / Math.max(v0.width, v0.height), vs = p.getViewport({ scale: k0 }), none = bin(await draw(vs, vs.width, vs.height, [])), all = await draw(vs, vs.width, vs.height, [...by.wall, ...(by.col || []), ...(by.win || [])]), m = bin(all); let n = 0; for (let i = 0; i < m.length; i++) { if (none[i]) m[i] = 0; n += m[i]; }
  const b = n > 300 && bboxOf(m, all.width, all.height); if (!b) return null; const bw = b.x1 - b.x0, bh = b.y1 - b.y0; if (bw < 60 || bh < 60) return null; const px = bw * .09 + 6, py = bh * .09 + 6, X0 = Math.max(0, b.x0 - px), Y0 = Math.max(0, b.y0 - py), X1 = Math.min(all.width, b.x1 + px), Y1 = Math.min(all.height, b.y1 + py);
  const s = Math.min(2300 / Math.max(X1 - X0, Y1 - Y0), 12), vp = p.getViewport({ scale: k0 * s, offsetX: -X0 * s, offsetY: -Y0 * s }), w = Math.round((X1 - X0) * s), h = Math.round((Y1 - Y0) * s), base = bin(await draw(vp, w, h, [])), layers = {};
  for (const k in by) { const q = bin(await draw(vp, w, h, by[k])); for (let i = 0; i < q.length; i++) if (base[i]) q[i] = 0; layers[k] = q; }
  return { c: await draw(vp, w, h, null), layers, vp };
}
async function pdfPages(buf) {
  const base = 'vendor/pdf/';
  if (!window.pdfjsLib) { await script(base + 'pdf.min.js'); await script(base + 'pdf.worker.min.js'); }
  const d = await pdfjsLib.getDocument({ data: buf, isEvalSupported: false }).promise, out = [];
  for (let i = 1; i <= Math.min(d.numPages, 12); i++) { const p = await d.getPage(i); let L = null; try { L = await pdfLayers(d, p); } catch (e) { console.warn('layers', e); } if (L) { let tx = []; try { tx = pdfText(await p.getTextContent(), L.vp).filter(q => q.x > 0 && q.y > 0 && q.x < L.c.width && q.y < L.c.height); } catch (e) { console.warn(e); } out.push({ c: L.c, layers: L.layers, texts: tx }); continue; } const v = p.getViewport({ scale: 1 }), k = 1900 / Math.max(v.width, v.height), vp = p.getViewport({ scale: k }), [c, g] = canvasOf(vp.width, vp.height); await p.render({ canvasContext: g, viewport: vp }).promise; let tx = []; try { tx = pdfText(await p.getTextContent(), vp); } catch (e) { console.warn(e); } out.push({ c, texts: tx }); }
  return out;
}
// надписи из PDF точнее любого распознавания: собираем куски в строки
function pdfText(tc, vp) {
  const it = tc.items.filter(i => i.str && i.str.trim()).map(i => { const m = pdfjsLib.Util.transform(vp.transform, i.transform), a = Math.atan2(m[1], m[0]), size = Math.hypot(m[2], m[3]), len = i.width * vp.scale; return { s: i.str, a, size, len, x: m[4], y: m[5] }; }).filter(i => i.size > 4 && Math.min(Math.abs(Math.sin(i.a)), Math.abs(Math.cos(i.a))) < .05), out = [];
  for (const i of it) { const v = Math.abs(Math.sin(i.a)) > .5, along = v ? -i.y : i.x, off = v ? i.x : i.y, l = out.find(q => q.v === v && Math.abs(q.off - off) < i.size * .35 && Math.abs(along - q.end) < i.size * .9 && Math.abs(q.size - i.size) < i.size * .3); if (l) { l.s += (along - l.end > i.size * .18 ? ' ' : '') + i.s; l.end = along + i.len; } else out.push({ s: i.s, v, off, size: i.size, st: along, end: along + i.len }); }
  return out.map(q => { const mid = (q.st + q.end) / 2; return { s: q.s.trim(), c: 99, vert: q.v, len: q.end - q.st, size: q.size, x: q.v ? q.off - q.size * .35 : mid, y: q.v ? -mid : q.off - q.size * .35 }; });
}
function dxfCanvas(D, layers) {
  const L = D.lines.filter(l => layers.has(l.layer)); if (!L.length) fail(t('eLayers'));
  let x0 = 1e18, x1 = -1e18, y0 = 1e18, y1 = -1e18; for (const l of L) for (const [x, y] of l.pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const m = Math.max(x1 - x0, y1 - y0) || 1, u = D.unit || (m > 2000 ? .001 : m > 200 ? .01 : 1), k = 1760 / m, [c, g] = canvasOf((x1 - x0) * k + 80, (y1 - y0) * k + 80);
  g.lineWidth = 2; g.strokeStyle = '#000'; g.beginPath(); for (const l of L) l.pts.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](40 + (x - x0) * k, 40 + (y1 - y) * k)); g.stroke();
  // слои по названиям: отдельные маски стен, окон, колонн и дверей
  const masks = {}; if (L.some(l => layerKind(l.layer) === 'wall')) for (const kd of ['wall', 'win', 'col', 'door']) { const M = L.filter(l => layerKind(l.layer) === kd); if (!M.length) continue; const [q, z] = canvasOf(c.width, c.height); z.lineWidth = 1.6; z.beginPath(); for (const l of M) l.pts.forEach(([x, y], i) => z[i ? 'lineTo' : 'moveTo'](40 + (x - x0) * k, 40 + (y1 - y) * k)); z.stroke(); masks[kd] = bin(q); }
  return { c, layers: masks.wall ? masks : null, mpp: u / k, texts: D.texts.map(q => ({ s: q.s, c: 99, vert: false, x: 40 + (q.x - x0) * k, y: 40 + (y1 - q.y) * k, len: q.len * k, size: q.size * k })) };
}
async function readFile(file) {
  const n = file.name.toLowerCase();
  if (n.endsWith('.dwg')) fail(t('eDwg'));
  if (n.endsWith('.dxf')) {
    const b = await file.arrayBuffer(); if (new TextDecoder().decode(b.slice(0, 22)).startsWith('AutoCAD Binary DXF')) fail(t('eBin'));
    let s = new TextDecoder().decode(b); if (s.includes('\ufffd')) s = new TextDecoder('windows-1251').decode(b);
    const D = parseDXF(s); if (!D.lines.length) fail(t('eDxf'));
    const w = D.layers.filter(l => /wall|стен|перегород|divar|duvar|a-wall/i.test(l)), on = new Set(w.length ? D.layers.filter(l => w.includes(l) || /door|двер|win|окн|qap|pəncərə/i.test(l)) : D.layers);
    return [{ ...dxfCanvas(D, on), dxf: { D, on } }];
  }
  if (n.endsWith('.pdf') || file.type === 'application/pdf') return pdfPages(await file.arrayBuffer());
  const url = URL.createObjectURL(file); let i; try { i = await loadImg(url); } catch { fail(t('eImg')); }
  return [{ c: normalize(i, i.naturalWidth || 1600, i.naturalHeight || 1200) }];
}
function makeFloor(c, o = {}) {
  let g = grayOf(c); let texts = o.texts || []; if (!o.mpp && !o.layers) { const a = skew(g, c.width, c.height); if (a) { c = rotated(c, -a); g = grayOf(c); texts = []; } }
  const f = { id: Date.now() + uid++, name: '', height: 2.8, dx: 0, dz: 0, w: c.width, h: c.height, style: 'auto', sens: 1, thr: 0, region: null, walls: [], meta: [], objs: [], fileMpp: o.mpp || 0 };
  hidden(f, '_c', c); hidden(f, '_g', g); if (o.dxf) hidden(f, '_dxf', o.dxf); hidden(f, '_tx', texts.length > 5 ? texts : null); if (o.layers) { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, m = new Uint8Array(c.width * c.height); for (let i = 0, p = 0; i < m.length; i++, p += 4) m[i] = Math.max(d[p], d[p + 1], d[p + 2]) - Math.min(d[p], d[p + 1], d[p + 2]) > 34 ? 1 : 0; o.layers.color = m; } hidden(f, '_lay', o.layers || null); analyze(f); return f;
}
function hidden(f, k, v) { Object.defineProperty(f, k, { value: v, enumerable: false, configurable: true, writable: true }); }
function analyze(f) {
  const r = recognize(f._g, f.w, f.h, { lay: f._lay && f.style === 'auto' ? f._lay : null, style: f.style, sens: f.sens, thr: f.thr || 0, region: f.region, mpp: f.fileMpp || (f.userScale ? f.mpp : 0) });
  f.walls = r.walls.map(q => ({ ...q, id: uid++, ops: q.ops.map(o => ({ ...o, id: uid++ })) })); f.autoThr = r.thr; f.found = r.style; hidden(f, '_r', r); f.objs = []; f.read = null; f.meta = f.meta.filter(m => !m.auto); if (!f.userScale) { f.mpp = r.mpp; f.by = r.by; } touch(f);
}
// Второй этап, в фоне: надписи и размеры, точный масштаб, названия комнат, мебель.
let ocrW = null; const ocr = () => ocrW ||= (async () => { if (!window.Tesseract) await script(OCR + 'tesseract.min.js'); const mk = async l => { const w = await Tesseract.createWorker(l, 1, { workerPath: OCR + 'worker.min.js', corePath: OCR.replace(/\/$/, ''), langPath: OCR.replace(/\/$/, ''), workerBlobURL: false }); await w.setParameters({ tessedit_pageseg_mode: '7', user_defined_dpi: '200' }); return w; }; return { eng: await mk('eng'), mk, loc: null }; })().catch(e => { ocrW = null; throw e; });
// частые названия помещений: исправляют одну-две неверно прочитанные буквы
const NAMES = 'Qonaq otağı,Yataq otağı,Uşaq otağı,Mətbəx,Sanuzel,Hamam,Tualet,Vanna otağı,Dəhliz,Hol,Zal,Balkon,Eyvan,Kabinet,Anbar,Qarderob,Qaraj,Teras,Pilləkən,İş otağı,Yemək otağı,Giriş,Гостиная,Спальня,Детская,Кухня,Кухня-гостиная,Кухня-столовая,Столовая,Санузел,Ванная,Туалет,Душевая,Холл,Коридор,Прихожая,Кабинет,Балкон,Лоджия,Гардероб,Гардеробная,Кладовая,Терраса,Гараж,Тамбур,Котельная,Прачечная,Зал,Комната,Living Room,Sitting Room,Reception Room,Dining Room,Bedroom,Master Bedroom,Bathroom,Kitchen,Hall,Entry,Closet,Laundry,Garage,Balcony,Terrace,Office,Study,Toilet,Lounge,Landing'.split(',').map(n => [n, n.toLowerCase()]);
function known(s) {
  const q = s.replace(/[^\p{L}\- ]+/gu, '').trim().toLowerCase(), tail = (s.match(/\s(\d{1,2})\s*$/) || [])[1]; if (q.length < 3) return ''; let best = '', bd = 9;
  for (const [n, l] of NAMES) { const lim = l.length < 5 ? 0 : l.length < 8 ? 1 : 2; if (Math.abs(l.length - q.length) > lim) continue; let p = [...Array(l.length + 1).keys()]; for (let i = 1; i <= q.length; i++) { const c = [i]; for (let j = 1; j <= l.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (q[i - 1] === l[j - 1] ? 0 : 1)); p = c; } const d = p[l.length]; if (d <= lim && d < bd) { bd = d; best = n; } }
  return best && tail ? `${best} ${tail}` : best;
}
async function readTexts(f, r, alive) {
  const both = L => L.flatMap(q => { const m = q.p && /pair|area/.test(q.p.k) && q.s.match(/^\s*(\p{L}[\p{L} .\-]{2,}?)[\s,:-]*\d/u); return m ? [q, { ...q, c: 90, p: { k: 'name', s: m[1].trim() } }] : [q]; }); // «гардероб 28 м2» - и название, и площадь
  if (f._tx) return both(f._tx.map(q => ({ ...q, p: parse(q.s) })));
  const L = textLines(f._g, r.all || r.fine, r.M, f.w, f.h); if (!L.length || !OCR) return []; const W = await ocr(), out = [], cv2 = el('canvas');
  const pic = im => { cv2.width = im.w; cv2.height = im.h; const g = cv2.getContext('2d'), d = g.createImageData(im.w, im.h); for (let i = 0; i < im.g.length; i++) { d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = im.g[i]; d.data[i * 4 + 3] = 255; } g.putImageData(d, 0, 0); return cv2; };
  const words = []; for (const l of L) { if (!alive()) return null; const { data } = await W.eng.recognize(pic(l.img)), s = data.text.trim(), p = s && data.confidence > 30 ? parse(s) : null, q = { ...l, s, c: data.confidence, p }; if (l.vert && (!p || p.k !== 'num')) continue; if (p && p.k !== 'name') out.push(q); else if (!l.vert && l.n > 2 && !/\d{3}/.test(s)) words.push(q); else if (s) out.push(q); }
  if (words.length) { // язык надписей: читаем на трёх, берём тот, что увереннее на всём листе
    W.loc ||= { aze: await W.mk('aze'), rus: await W.mk('rus') }; const R = { eng: words.map(q => ({ s: q.s, c: q.c })), aze: [], rus: [] };
    for (const l of ['aze', 'rus']) for (const q of words) { if (!alive()) return null; const { data } = await W.loc[l].recognize(pic(q.img)); R[l].push({ s: data.text.trim(), c: data.confidence }); }
    const score = l => R[l].reduce((a, r) => a + r.c * (known(r.s) ? 1.6 : 1), 0), best = ['eng', 'aze', 'rus'].sort((a, b) => score(b) - score(a))[0];
    words.forEach((q, i) => { let r = R[best][i]; for (const l in R) if (known(R[l][i].s) && !known(r.s)) r = R[l][i]; const k = known(r.s); q.s = k || r.s; q.c = k ? Math.max(90, r.c) : r.c; q.p = k ? { k: 'name', s: k } : parse(q.s); out.push(q); });
  }
  return both(out.map(({ img, ...q }) => q));
}
async function enrich(f) {
  const r = f._r; if (!r || !f.walls.length) return; const alive = () => f._r === r && P.floors.includes(f); hidden(f, '_busy', true); panel();
  try {
    let T = []; try { T = await readTexts(f, r, alive); } catch (e) { console.warn('ocr', e); } if (!alive()) return; T ||= [];
    const R0 = rooms(r.walls, r.mpp); let mpp = r.mpp; const exact = f.fileMpp && !(f._dxf && !f._dxf.D.unit), sc = R0 && scaleFrom(T, R0, r.mpp, r.all || r.fine, f.w, f.h, r.walls.flatMap(q => q.ops).filter(o => o.arc).length > 2);
    if (sc && !exact) mpp = sc.mpp; if (!f.userScale && mpp !== f.mpp) { f.mpp = mpp; f.by = 'text'; touch(f); } else if (sc && !exact && !f.userScale) f.by = 'text';
    const R = rooms(r.walls, mpp), names = {}, NO = /floor|area|approx|scale|этаж|площад|масштаб|м[əe]rt[əe]b[əe]|sah[əe]|miqyas|total|plan\b|план\b/i;
    if (R) {
      for (const q of T.filter(q => q.p?.k === 'name' && (q.c > 72 || known(q.s) || (q.c > 58 && q.p.s.length > 5)) && !NO.test(q.p.s) && (new Set(q.p.s.toLowerCase()).size > 2 || q.p.s.length < 5)).sort((a, b) => a.y - b.y)) { const id = R.at(q.x * mpp, q.y * mpp); if (id > 0) (names[id] ||= []).push(q); }
      R.names = {}; for (const id in names) { const L = names[id], pow = q => q.size * q.c * (known(q.s) ? 1.3 : 1) * (T.some(z => z.p && /pair|area/.test(z.p.k) && Math.abs(z.x - q.x) < q.len && z.y - q.y > 0 && z.y - q.y < q.size * 4) ? 1.6 : 1), a = L.sort((p, q) => pow(q) - pow(p))[0], near = L.filter(q => q === a || (Math.abs(q.y - a.y) < a.size * 2.2 && Math.abs(q.x - a.x) < Math.max(a.len, q.len) * .6 && Math.abs(q.size - a.size) < a.size * .4)).sort((p, q) => p.y - q.y).slice(0, 2); const s = near.map(q => q.p.s).join(' '); R.names[id] = s; if (!f.meta.some(m => f._R.at(m.x * f.mpp, m.y * f.mpp) === f._R.at(a.x * f.mpp, a.y * f.mpp))) f.meta.push({ x: a.x, y: a.y, name: s.length > 40 ? s.slice(0, 40) : s === s.toUpperCase() && s.length > 3 ? s[0] + s.slice(1).toLocaleLowerCase(/[əığ]/i.test(s) ? 'az' : undefined) : s, auto: 1 }); }
      if (!f.objs.length) f.objs = findObjects(r, R, T, mpp, f.w, f.h).map(o => ({ ...o, id: uid++ }));
    }
    f.read = { dims: T.filter(q => q.p && q.p.k !== 'name').length, names: Object.keys(names).length, used: sc && !exact ? sc.used.length : 0 };
    for (const g of P.floors.slice(1)) if (g === f || f === P.floors[0]) align(g);
  } finally { hidden(f, '_busy', false); if (alive()) { hidden(f, '_r', null); stale = true; if (mode !== 'plan' && mode !== 'home') build(); draw(); panel(); save(); } }
}
const enrichAll = async () => { for (const f of P.floors.slice()) if (f._r) await enrich(f); };
async function addFiles(file, asNew) {
  if (/\.json$/i.test(file.name)) return openProject(file);
  await busy(t('reading'), async () => {
    const pages = await readFile(file); if (asNew || P.demo) { await flush(); P = fresh(); P.name = file.name.replace(/\.[^.]+$/, '').slice(0, 60); hist = []; fut = []; }
    const first = P.floors.length; let made = 0;
    for (const p of pages) { const f = makeFloor(p.c, p); if (pages.length > 1 && !f.walls.length) continue; P.floors.push(f); made++; await new Promise(r => setTimeout(r)); }
    if (!made) P.floors.push(makeFloor(pages[0].c, pages[0]));
    for (const f of P.floors.slice(Math.max(1, first))) align(f);
    P.cur = first; sel = null; open = !F().walls.length; setTool('select'); setMode('plan'); fit(); if (open) toast(t('eNone')); save(); enrichAll();
  });
}
function align(f) { if (f.blank) return; const a = P.floors[0]._R, b = f._R; if (a && b && f !== P.floors[0]) { f.dx = +((a.x0 + a.x1 - b.x0 - b.x1) / 2).toFixed(2); f.dz = +((a.y0 + a.y1 - b.y0 - b.y1) / 2).toFixed(2); } }

// ---- помещения и пересчёт ----
function touch(f) { const R = rooms(f.walls, f.mpp); if (R) { R.low = new Set(); for (const q of f.walls) if (q.low) { const L = len(q) || 1, a = -(q.y2 - q.y1) / L, b = (q.x2 - q.x1) / L, d = q.t / 2 + .3 / f.mpp; for (const s of [d, -d]) { const id = R.at(((q.x1 + q.x2) / 2 + a * s) * f.mpp, ((q.y1 + q.y2) / 2 + b * s) * f.mpp); if (id > 0) R.low.add(id); } } } hidden(f, '_R', R); stale = true; }
const metaOf = (f, r) => f.meta.find(m => f._R.at(m.x * f.mpp, m.y * f.mpp) === r.id);
const roomName = m => m?.name || (m?.demo != null ? t('demo')[m.demo] : '');
const floorName = (f, i = P.floors.indexOf(f)) => f.name || autoName(f, i), autoName = (f, i) => f.below ? t('basement') : `${t('floor')} ${i + 1 - P.floors.filter(q => q.below).length}`;
const nameOf = f => r => roomName(metaOf(f, r)) || (f._R.low?.has(r.id) ? t('terrace') : `${t('room')} ${r.id}`), OUT = /terr?as|terrace|balcon|balkon|eyvan|veranda|террас|балкон|веранд/i, TILE = /bath|shower|wc|toilet|kitch|sanuz|vanna|hamam|tualet|m[əe]tb[əe]x|санузел|ванн|туал|душ|кухн|с\/у/i, matOf = f => r => { const m = metaOf(f, r), n = m && roomName(m); return m?.mat || (f._R.low?.has(r.id) || (n && OUT.test(n)) ? 'stone' : n ? TILE.test(n) || r.area < 3 ? 'tile' : 'wood' : r.area < 6.5 ? 'tile' : 'wood'); };
const tintOf = f => id => { const r = id > 0 && f._R.list.find(r => r.id === id), c = r ? metaOf(f, r)?.wall || (f._R.low?.has(id) || f._R.sky?.has(id) ? f.ext : 0) : id === -2 ? f.ext : 0; return c ? '~' + c : 'wall'; };
function build() {
  if (!stale || !V) return; stale = false; let y = -P.floors.reduce((s, f) => s + (f.below ? f.height + .25 : 0), 0); if (y > -.01) y = 0; const list = P.floors.map((f, i) => {
    if (f._R) f._R.sky = new Set(f._R.list.filter(r => f._R.low?.has(r.id) || OUT.test(roomName(metaOf(f, r)))).map(r => r.id));
    const pre = P.noObjs ? null : P.floors[i - 1]; hidden(f, 'noFov', !!P.noFov); const group = buildFloor(f, f._R, matOf(f), y, i ? .25 : 0, P.noObjs ? [] : f.objs || [], tintOf(f), pre ? stairsOf(pre).map(S => ({ ...S, F: { ...S.F, x: S.F.x + pre.dx - f.dx, y: S.F.y + pre.dz - f.dz } })) : []), o = { group, y, st: P.noObjs ? [] : stairsOf(f), h: f.height, R: f._R, names: nameOf(f), off: { x: f.dx, z: f.dz } };
    if (P.under && (!f.blank || f.u)) { const u = f.u || { w: f.w, h: f.h, k: 1, x: 0, y: 0 }; const tx = new THREE.CanvasTexture(f._c); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8; const m = new THREE.Mesh(new THREE.PlaneGeometry(u.w * u.k * f.mpp, u.h * u.k * f.mpp), new THREE.MeshBasicMaterial({ map: tx, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); m.rotation.x = -Math.PI / 2; m.position.set((u.x + u.w * u.k / 2) * f.mpp, y + .006, (u.y + u.h * u.k / 2) * f.mpp); group.add(m); }
    y += f.height + .25; if (Math.abs(y) < 1e-6) y = 0; return o;
  });
  V.unit = t('m') + '²'; V.setWorld(list, P.cur); mark();
}
function snap() { hist.push(state()); if (hist.length > 60) hist.shift(); fut = []; }
const state = () => JSON.stringify(P.floors.map(f => ({ id: f.id, walls: f.walls, meta: f.meta, objs: f.objs, mpp: f.mpp, userScale: f.userScale, by: f.by, ext: f.ext, height: f.height })));
function restore(s) { for (const q of JSON.parse(s)) { const f = P.floors.find(a => a.id === q.id); if (f) { Object.assign(f, q); touch(f); } } sel = null; changed(false); }
const undo = () => { if (hist.length) { if (chain) { chain.pts.pop(); chain = chain.pts.length ? { ...chain, a: chain.pts[chain.pts.length - 1], b: null } : null; } fut.push(state()); restore(hist.pop()); } }, redo = () => { if (fut.length) { hist.push(state()); restore(fut.pop()); } };
const in3d = () => mode === 'orbit' || mode === 'walk';
function changed(t = true) { if (t) touch(F()); if (in3d()) { stale = true; build(); if (mode === 'walk') mini(); } draw(); panel(); save(); }

// ---- редактор плана ----
const ICON = { select: 'M5 3l6 16 2-7 7-2z', wall: 'M3 9h18M3 15h18M9 9v6M16 9v6', rect: 'M4 5h16v14H4zM8 9h8v6H8z', door: 'M5 21V4M5 4a16 16 0 0 1 15 17M3 21h18', window: 'M3 8h18v8H3zM3 12h18', open: 'M3 8v8M21 8v8M3 12h3M18 12h3', item: 'M4 11V7a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v4M4 11a2 2 0 0 1 2 2v2h12v-2a2 2 0 0 1 4 0v6H2v-6a2 2 0 0 1 2-2M5 19v2M19 19v2', erase: 'M4 15L14 5l6 6-9 9H8zM9 10l6 6', region: 'M7 3v14h14M3 7h14v14', scale: 'M3 17L17 3l4 4L7 21zM8 12l2 2M12 8l2 2' };
const TOOLS = ['select', 'wall', 'rect', 'door', 'window', 'open', 'item', 'erase'], TIP = { select: 'tSelect', wall: 'tWall', rect: 'tRect', door: 'tDoor', window: 'tWindow', open: 'tOpen', item: 'tItem', erase: 'tErase', region: 'tRegion', scale: 'tScale', umove: 'tUmove' };
for (const k of TOOLS) { const b = el('button', { onclick: () => setTool(k) }), s = el('span'); s.dataset.t = k; b.dataset.tool = k; b.innerHTML = `<svg viewBox="0 0 24 24"><path d="${ICON[k]}"/></svg>`; b.append(s); $('tools').append(b); }
function setTool(k) { tool = k; chain = null; if (k !== 'wall' && k !== 'rect') drag = null; if (k !== 'scale') scaleLine = null; if (k !== 'select') { sel = null; open = false; } document.querySelectorAll('[data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === k)); $('scGo').setAttribute('aria-pressed', k === 'scale'); hud(); tip(); draw(); panel(); }
const len = q => Math.hypot(q.x2 - q.x1, q.y2 - q.y1), dirOf = q => { const l = len(q) || 1; return [(q.x2 - q.x1) / l, (q.y2 - q.y1) / l]; };
const local = (q, x, y) => { const [a, b] = dirOf(q); return [(x - q.x1) * a + (y - q.y1) * b, (y - q.y1) * a - (x - q.x1) * b]; };
function hit(x, y) {
  const m = 9 / view.k, f = F(); let best = null;
  for (const q of f.walls) { const [s, v] = local(q, x, y), L = len(q), d = Math.abs(v) - q.t / 2; if (s < -m || s > L + m || d > m) continue; const o = q.ops.find(o => Math.abs(s - o.s) < o.len / 2 + m * .3); const k = d + (o ? -1 : 0); if (!best || k < best.k) best = { k, w: q, o, s }; }
  return best;
}
const inObj = (o, x, y) => { const a = o.rot * Math.PI / 2, c = Math.cos(a), s = Math.sin(a), p = x - o.x, q = y - o.y, m = 5 / view.k; return Math.abs(p * c + q * s) <= o.w / 2 + m && Math.abs(q * c - p * s) <= o.d / 2 + m; };
const hitObj = (x, y) => { let r = null; for (const o of F().objs || []) if (inObj(o, x, y) && (!r || o.w * o.d < r.w * r.d)) r = o; return r; };
function snapPt(x, y, from, skip) {
  const f = F(), m = 14 / view.k; let r = null, bd = m;
  for (const q of f.walls) if (q !== skip) { const [a, b] = dirOf(q), L = len(q), [s, v] = local(q, x, y), ends = [Math.min(q.t / 2, L / 2), Math.max(L - q.t / 2, L / 2)]; if (Math.abs(v) > m + q.t / 2 || s < -m || s > L + m) continue; let k = Math.max(ends[0], Math.min(ends[1], s)); for (const e of ends) if (Math.abs(e - s) < m + q.t / 2) k = e; const d = Math.max(0, Math.abs(v) - q.t / 2) + .01 * Math.abs(s - k); if (d < bd) { bd = d; r = [q.x1 + a * k, q.y1 + b * k]; } }
  if (from) { let [px, py] = r || [x, y]; const dx = Math.abs(px - from[0]), dy = Math.abs(py - from[1]), t = Math.tan(6 * Math.PI / 180); if (dy < dx * t) py = from[1]; else if (dx < dy * t) px = from[0]; return [px, py]; }
  return r || [x, y];
}
const defT = () => { const W = [...F().walls].sort((a, b) => a.t - b.t), S = W.reduce((s, q) => s + len(q), 0) / 2; let s = 0; for (const q of W) if ((s += len(q)) >= S) return q.t; return .15 / F().mpp; };
const fromEv = e => { const b = cv.getBoundingClientRect(); return [(e.clientX - b.left - view.x) / view.k, (e.clientY - b.top - view.y) / view.k]; };
const ptr = new Map(); let pinch = null;
cv.addEventListener('pointerdown', e => {
  if (!F()) return; try { cv.setPointerCapture(e.pointerId); } catch { } ptr.set(e.pointerId, [e.clientX, e.clientY]);
  if (ptr.size === 2) { if (drag?.k === 'wall' && drag.nw) chain = null; if (drag?.undo) { restore(hist.pop()); } drag = null; const [a, b] = [...ptr.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 }; return; }
  $('hud').contains(document.activeElement) && document.activeElement.blur(); const [x, y] = fromEv(e), f = F(), pan = () => drag = { k: 'pan', x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, cx: x, cy: y };
  if (e.button === 2 && chain) { stopChain(); return; } if (e.button === 1 || e.button === 2) return pan();
  if (tool === 'wall') { const nw = !chain; if (nw) { const p = startPt(x, y); chain = { a: p, b: null, pts: [p] }; } else chain.b = nextPt(x, y, e.shiftKey); drag = { k: 'wall', nw, px: e.clientX, py: e.clientY }; }
  else if (tool === 'rect') { const p = startPt(x, y); drag = { k: 'rect', a: p, b: null, px: e.clientX, py: e.clientY }; }
  else if (tool === 'scale') { drag = { k: 'scale', a: [x, y] }; scaleLine = [x, y, x, y]; }
  else if (tool === 'umove') { if (F().u) drag = { k: 'umove', x, y, ux: F().u.x, uy: F().u.y }; }
  else if (tool === 'region') drag = { k: 'region', a: [x, y], b: [x, y] };
  else if (tool === 'item') { snap(); const k = lastItem, { w, d } = ITEM[k], o = { id: uid++, type: k, x, y, w: w / f.mpp, d: d / f.mpp, rot: 0 }; f.objs.push(o); sel = { b: o.id }; setTool('select'); sel = { b: o.id }; changed(false); stale = true; }
  else if (tool === 'erase') { drag = { k: 'erase', n: 0 }; erase(x, y); }
  else if (tool in { door: 1, window: 1, open: 1 }) {
    const h = hit(x, y); if (!h) { toast(t('eWall')); return pan(); } snap(); const L = len(h.w), w = Math.min((tool === 'window' ? 1.5 : .9) / f.mpp, L * .96), o = { id: uid++, type: tool, s: Math.max(w / 2, Math.min(L - w / 2, h.s)), len: w, hinge: 0, side: 1 }; h.w.ops = h.w.ops.filter(p => Math.abs(p.s - o.s) >= (p.len + w) / 2); h.w.ops.push(o); sel = { w: h.w.id, o: o.id }; changed();
  } else {
    if (sel?.w && !sel.o) { const q = f.walls.find(q => q.id === sel.w); if (q) for (const n of [1, 2]) if (Math.hypot(q['x' + n] - x, q['y' + n] - y) < 14 / view.k) { drag = { k: 'end', q, n, x, y }; return; } }
    const h = hit(x, y);
    if (h) { sel = { w: h.w.id, o: h.o?.id }; drag = { k: h.o ? 'op' : 'move', q: h.w, o: h.o, x, y, s0: JSON.parse(JSON.stringify(h.w)) }; draw(); panel(); return; }
    const ob = hitObj(x, y); if (ob) { sel = { b: ob.id }; drag = { k: 'obj', o: ob, x, y, ox: ob.x, oy: ob.y }; draw(); panel(); } else pan();
  }
});
cv.addEventListener('pointermove', e => {
  if (ptr.has(e.pointerId)) ptr.set(e.pointerId, [e.clientX, e.clientY]);
  if (pinch && ptr.size === 2) { const [a, b] = [...ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; view.x += mx - pinch.x; view.y += my - pinch.y; zoom(d / pinch.d, mx, my); pinch = { d, x: mx, y: my }; return; }
  if (!drag && chain) { chain.b = nextPt(...fromEv(e), e.shiftKey); hudLive(); return draw(); }
  if (!drag) return; const [x, y] = fromEv(e), D = drag;
  const begin = () => { if (!D.undo) { if (Math.hypot(x - D.x, y - D.y) < 4 / view.k) return false; snap(); D.undo = 1; } return true; };
  if (D.k === 'pan') { view.x = D.vx + e.clientX - D.x; view.y = D.vy + e.clientY - D.y; D.far = D.far || Math.hypot(e.clientX - D.x, e.clientY - D.y) > 5; }
  else if (D.k === 'wall') { if (Math.hypot(e.clientX - D.px, e.clientY - D.py) > 6) D.far = 1; if (!D.nw || D.far) chain.b = nextPt(x, y, e.shiftKey); hudLive(); }
  else if (D.k === 'rect') { if (Math.hypot(e.clientX - D.px, e.clientY - D.py) > 8) D.b = rectPt(D.a, x, y, e.shiftKey); hudLive(); }
  else if (D.k === 'scale') { let ex = x, ey = y; if (Math.abs(y - D.a[1]) < Math.abs(x - D.a[0]) * .06) ey = D.a[1]; else if (Math.abs(x - D.a[0]) < Math.abs(y - D.a[1]) * .06) ex = D.a[0]; scaleLine = [...D.a, ex, ey]; }
  else if (D.k === 'umove') { F().u.x = D.ux + x - D.x; F().u.y = D.uy + y - D.y; }
  else if (D.k === 'region') D.b = [x, y];
  else if (D.k === 'erase') erase(x, y);
  else if (D.k === 'op') { if (!begin()) return; const L = len(D.q), [s] = local(D.q, x, y); D.o.s = Math.max(D.o.len / 2, Math.min(L - D.o.len / 2, s)); }
  else if (D.k === 'obj') { if (!begin()) return; D.o.x = D.ox + x - D.x; D.o.y = D.oy + y - D.y; }
  else if (D.k === 'move') { if (!begin()) return; const f = F(), [a, b] = dirOf(D.s0), st = .05 / f.mpp, v = Math.round(((y - D.y) * a - (x - D.x) * b) / st) * st; if (!D.att) { D.att = attached(f.walls, D.q); D.v = 0; } shift(f.walls, D.q, -b * (v - D.v), a * (v - D.v), D.att); D.v = v; }
  else if (D.k === 'end') { if (!begin()) return; const q = D.q, n = D.n, o = n === 1 ? 2 : 1, old = len(q); const p = snapPt(x, y, [q['x' + o], q['y' + o]], q); q['x' + n] = p[0]; q['y' + n] = p[1]; if (n === 1) for (const w of q.ops) w.s += len(q) - old; }
  draw();
});
const end = e => {
  ptr.delete(e.pointerId); if (pinch) { if (!ptr.size) pinch = null; return; } const D = drag; drag = null; if (!D) return; if (e.type === 'pointercancel' && (D.k === 'wall' || D.k === 'rect')) return draw(); const f = F();
  if (D.k === 'pan' && !D.far && tool === 'select') { const r = f._R?.at(D.cx * f.mpp, D.cy * f.mpp); sel = r > 0 ? { r, x: D.cx, y: D.cy } : null; panel(); }
  if (D.k === 'wall') { if (D.nw && !D.far) { hudLive(); return draw(); } if (chain?.b) commit(chain.b); return; }
  if (D.k === 'rect') { const R = D.b ? [D.a, D.b] : rectAt(D.a); if (R) putRect(...R); return; }
  if (D.k === 'scale') { if (Math.hypot(scaleLine[2] - scaleLine[0], scaleLine[3] - scaleLine[1]) < 6) scaleLine = null; panel(); if (scaleLine) { $('scV').value = (Math.hypot(scaleLine[2] - scaleLine[0], scaleLine[3] - scaleLine[1]) * f.mpp).toFixed(2); $('scV').focus(); $('scV').select(); } }
  if (D.k === 'region') { const x = Math.min(D.a[0], D.b[0]), y = Math.min(D.a[1], D.b[1]), w = Math.abs(D.a[0] - D.b[0]), h = Math.abs(D.a[1] - D.b[1]); if (w > 40 && h > 40) { snap(); f.region = { x, y, w, h }; setTool('select'); rerun(); return; } if (f.region) { f.region = null; rerun(); return; } }
  if (D.k === 'umove') { save(); return draw(); }
  if (D.undo && D.k === 'obj') { stale = true; changed(false); return; }
  if (D.undo) { D.k === 'op' || (D.q.ops = D.q.ops.filter(o => o.s > 0 && o.s < len(D.q))); changed(); return; }
  if (D.n && D.k === 'erase') { changed(); return; } draw();
};
cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end); cv.addEventListener('contextmenu', e => e.preventDefault());
function erase(x, y) { const h = hit(x, y), f = F(); if (!h) { const o = hitObj(x, y); if (o) { if (!drag.n++) snap(); f.objs = f.objs.filter(q => q !== o); draw(); } return; } if (!drag.n++) snap(); if (h.o) h.w.ops = h.w.ops.filter(o => o !== h.o); else f.walls = f.walls.filter(q => q !== h.w); draw(); }
function del() { if (sel?.b) { snap(); F().objs = F().objs.filter(o => o.id !== sel.b); sel = null; stale = true; changed(false); return; } if (!sel?.w) return; snap(); const f = F(), q = f.walls.find(q => q.id === sel.w); if (sel.o) q.ops = q.ops.filter(o => o.id !== sel.o); else f.walls = f.walls.filter(w => w !== q); sel = null; changed(); }
function zoom(k, mx, my) { const b = cv.getBoundingClientRect(), n = Math.max(.05, Math.min(12, view.k * k)), r = n / view.k; view.x = mx - b.left - (mx - b.left - view.x) * r; view.y = my - b.top - (my - b.top - view.y) * r; view.k = n; draw(); }
cv.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0015)), e.clientX, e.clientY); }, { passive: false });
function extent(f) { if (!f.blank) return [0, 0, f.w, f.h]; const w = below(f), W = f.walls.length ? f.walls : w && !f.u ? w.walls.map(w.map) : [], u = uOn(f) && f.u, m = u ? 0 : 1 / f.mpp; if (!W.length && !u) return [0, 0, f.w, f.h]; const X = W.flatMap(q => [q.x1, q.x2]), Y = W.flatMap(q => [q.y1, q.y2]); if (u) { X.push(u.x, u.x + u.w * u.k); Y.push(u.y, u.y + u.h * u.k); } const x = Math.min(...X) - m, y = Math.min(...Y) - m; return [x, y, Math.max(...X) + m - x, Math.max(...Y) + m - y]; }
function fit() { const f = F(), b = stage.getBoundingClientRect(); if (!f || !b.width) return; const [ex, ey, fw, fh] = extent(f); const small = b.width < 700, l = 12, up = small ? 172 : 88, w = b.width - 24, h = Math.max(120, b.height - up - ($('hud').hidden ? 92 : small ? 250 : 176)); view.k = Math.min(w / fw, h / fh, f.blank ? 1.6 : 99); view.x = l + (w - fw * view.k) / 2 - ex * view.k; view.y = up + (h - fh * view.k) / 2 - ey * view.k; draw(); }

// ---- черчение с нуля ----
// чистый лист: 1 единица = 1 см
function blank(from) { const f = { id: Date.now() + uid++, name: '', height: from?.height || 2.8, dx: from?.dx || 0, dz: from?.dz || 0, w: 1400, h: 1000, blank: 1, mpp: .01, userScale: true, by: 'user', style: 'auto', sens: 1, thr: 0, region: null, walls: [], meta: [], objs: [], fileMpp: 0, dims: true }; const [c] = canvasOf(f.w, f.h); hidden(f, '_c', c); hidden(f, '_g', null); touch(f); return f; }
function copyFloor(a) { const f = { ...JSON.parse(JSON.stringify(a)), id: Date.now() + uid++, name: '' }; if (f.u) f.u.on = false; for (const k of ['_c', '_g', '_url']) hidden(f, k, a[k]); for (const q of f.walls) { q.id = uid++; for (const o of q.ops) o.id = uid++; } f.objs = []; touch(f); return f; }
function addFloor(f) { P.floors.push(f); hist = []; fut = []; P.cur = P.floors.length - 1; sel = null; stale = true; if (mode !== 'plan') setMode('plan'); else fit(); setTool(f.walls.length ? 'select' : 'rect'); fit(); save(); }
function floorMenu(b) { const m = $('fmenu'); if (!m.hidden) { m.hidden = true; return; } m.replaceChildren(el('button', { textContent: t('fDraw'), onclick: () => addFloor(blank(F())) }), el('button', { textContent: t('fCopy'), onclick: () => addFloor(copyFloor(F())) }), el('button', { textContent: t('fFile'), onclick: () => pickFile(false) })); const r = b.getBoundingClientRect(), s = stage.getBoundingClientRect(); m.style.left = Math.max(8, Math.min(r.left - s.left, s.width - 250)) + 'px'; m.style.top = r.bottom - s.top + 6 + 'px'; m.hidden = false; setTimeout(() => addEventListener('click', () => m.hidden = true, { once: true })); }
const below = f => { const i = P.floors.indexOf(f); if (i < 1) return null; const u = P.floors[i - 1], k = u.mpp / f.mpp, a = (u.dx - f.dx) / f.mpp, b = (u.dz - f.dz) / f.mpp; return { walls: u.walls, map: q => ({ x1: q.x1 * k + a, y1: q.y1 * k + b, x2: q.x2 * k + a, y2: q.y2 * k + b, t: q.t * k }) }; };
const dimsOn = f => f.dims ?? false;
function grid(g, f, k, b) { const U = uOn(f); // клетка 1 м, при увеличении 10 см, каждые 5 м линия темнее
  const x0 = -view.x / k, y0 = -view.y / k, x1 = x0 + b.width / k, y1 = y0 + b.height / k; g.fillStyle = '#fff'; g.fillRect(x0, y0, x1 - x0, y1 - y0);
  for (const [st, c, w] of [[.1, '#f1f3f4', 1], [1, '#dfe4e6', 1], [5, '#bcc5c9', 1.2]]) { const s = st / f.mpp; if (s * k < (U ? 22 : 9) || (U && st < 1)) continue; g.strokeStyle = c; g.lineWidth = w / k; g.beginPath(); for (let x = Math.floor(x0 / s) * s; x < x1; x += s) { g.moveTo(x, y0); g.lineTo(x, y1); } for (let y = Math.floor(y0 / s) * s; y < y1; y += s) { g.moveTo(x0, y); g.lineTo(x1, y); } g.stroke(); }
  if (U) { const u = f.u; g.globalCompositeOperation = 'multiply'; g.globalAlpha = u.op; g.drawImage(f._c, u.x, u.y, u.w * u.k, u.h * u.k); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; }
  const u = below(f); if (u) { g.strokeStyle = '#9fb0b866'; for (const q of u.walls.map(u.map)) { g.lineWidth = q.t; g.beginPath(); g.moveTo(q.x1, q.y1); g.lineTo(q.x2, q.y2); g.stroke(); } }
}
const mtr = v => num(v, 2);
function tag(g, k, s, x, y, a = 0, col = '#17181a', bg = '#ffffffe6') { while (a > 1.6) a -= Math.PI; while (a < -1.58) a += Math.PI; g.save(); g.translate(x, y); g.rotate(a); g.font = `600 ${12.5 / k}px "Onest",sans-serif`; g.textAlign = 'center'; const w = g.measureText(s).width + 8 / k; g.fillStyle = bg; g.fillRect(-w / 2, -8 / k, w, 16 / k); g.fillStyle = col; g.fillText(s, 0, 4.5 / k); g.restore(); }
function dims(g, f, k) { // чистая длина каждой стены, подпись со стороны комнаты
  for (const q of f.walls) { const S = sizes(f.walls, q), v = S.in; if (v * k < 34) continue; const [a, b] = dirOf(q), s = (S.a + S.b) / 2, off = q.t / 2 + 11 / k; let d = 1; if (f._R) { const at = z => f._R.at((q.x1 + a * s - b * z) * f.mpp, (q.y1 + b * s + a * z) * f.mpp) > 0; if (!at(off) && at(-off)) d = -1; } const on = sel?.w === q.id; tag(g, k, mtr(v * f.mpp), q.x1 + a * s - b * off * d, q.y1 + b * s + a * off * d, Math.atan2(b, a), on ? '#c23a08' : '#4a5157'); }
}
// стена из углов: ось проходит через углы
const T0 = () => { const v = val($('hT')); return (v > .02 && v < 2 ? v : .2) / F().mpp; }, val = i => parseFloat(String(i.value).replace(',', '.'));
const how = () => $('hM').value;
const pad = (a, b, c, d) => { const f = F(), t = T0() / 2, m = how(); if (m === 'ax') return 0; const s = halfAt(f.walls, a[0], a[1], c, d, t) + (b ? halfAt(f.walls, b[0], b[1], c, d, t) : t); return m === 'in' ? s : -s; };
const guides = f => { const X = [], Y = []; for (const q of f.walls) { const [a, b] = dirOf(q), h = q.t / 2; for (const [x, y] of [[q.x1 + a * h, q.y1 + b * h], [q.x2 - a * h, q.y2 - b * h]]) { X.push([x, y]); Y.push([x, y]); } } if (chain) for (const p of chain.pts) { X.push(p); Y.push(p); } if (f.blank) for (const p of underPts(f)) { X.push(p); Y.push(p); } return { X, Y }; };
const underPts = f => (below(f)?.walls.map(below(f).map) || []).flatMap(q => { const [a, b] = dirOf(q), h = q.t / 2; return [[q.x1 + a * h, q.y1 + b * h], [q.x2 - a * h, q.y2 - b * h]]; });
let gl2 = [];
function onWall(x, y) { const f = F(), n = f.walls.length ? snapPt(x, y) : [x, y]; return n[0] !== x || n[1] !== y ? n : null; }
function align2(x, y, free) { const G = guides(F()), m = 10 / view.k; gl2 = []; let bx = m, by = m, r = [x, y]; if (free !== 'y') for (const p of G.X) if (Math.abs(p[0] - x) < bx) { bx = Math.abs(p[0] - x); r[0] = p[0]; gl2[0] = p; } if (free !== 'x') for (const p of G.Y) if (Math.abs(p[1] - y) < by) { by = Math.abs(p[1] - y); r[1] = p[1]; gl2[1] = p; }
  for (const [i, ax, no] of [[0, 'x', 'y'], [1, 'y', 'x']]) if (!gl2[i] && free !== no) { const b = band(F(), x, y, ax); if (b) { r[i] = b.p; gl2[i] = i ? [r[0], b.p] : [b.p, r[1]]; } } return r; }
function startPt(x, y) { const w = onWall(x, y); if (w) { gl2 = []; return w; } const p = align2(x, y), s = .1 / F().mpp; return [gl2[0] ? p[0] : Math.round(p[0] / s) * s, gl2[1] ? p[1] : Math.round(p[1] / s) * s]; }
function nextPt(x, y, free) { // угол кратен 45°, длина кратна 5 см, прилипание к стенам и к линиям других углов
  const f = F(), a = chain.a, m = 12 / view.k; gl2 = []; if (Math.hypot(x - chain.pts[0][0], y - chain.pts[0][1]) < m * 1.3 && chain.pts.length > 2) return chain.pts[0].slice();
  let dx = x - a[0], dy = y - a[1], L = Math.hypot(dx, dy); if (L < 1e-6) return a.slice(); let an = Math.atan2(dy, dx), q = Math.PI / 4, n = Math.round(an / q) * q; if (!free && Math.abs(n - an) < .16) an = n; const c = Math.cos(an), s = Math.sin(an), ax = Math.abs(s) < 1e-6 ? 'x' : Math.abs(c) < 1e-6 ? 'y' : null; let l = dx * c + dy * s;
  const w = onWall(x, y); if (w) { const lw = (w[0] - a[0]) * c + (w[1] - a[1]) * s; if (Math.abs((w[1] - a[1]) * c - (w[0] - a[0]) * s) < m) return [a[0] + c * lw, a[1] + s * lw]; if (!ax || free) return w; }
  if (ax) { const p = align2(a[0] + c * l, a[1] + s * l, ax); if (gl2[ax === 'x' ? 0 : 1]) return ax === 'x' ? [p[0], a[1]] : [a[0], p[1]]; gl2 = []; }
  const h = pad(a, null, c, s), st = .05 / f.mpp; l = Math.max(0, Math.round((l - h) / st) * st + h); return [a[0] + c * l, a[1] + s * l];
}
const shown = (a, b) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), c = (b[0] - a[0]) / (L || 1), d = (b[1] - a[1]) / (L || 1); return Math.max(0, L - pad(a, b, c, d)); };
function commit(b) {
  const f = F(), a = chain.a, L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L * f.mpp < .1) { if (chain.pts.length > 1) stopChain(); else { chain.b = null; draw(); } return; }
  snap(); const h = val($('hH')), hits = halfAt(f.walls, b[0], b[1], (b[0] - a[0]) / L, (b[1] - a[1]) / L, 0) > 0, tw = traced(a, b, T0()), N = addWall(f.walls, a, b, tw, q => ({ id: uid++, ...q })); f.walls.push(...N); const st = chain.pts[0], close = chain.pts.length > 2 && Math.hypot(b[0] - st[0], b[1] - st[1]) < 2;
  if (h >= 2 && h <= 12) f.height = h; const ids = [...(chain.ids || []), ...N.map(q => q.id)]; if (close || hits) { const c = { pts: [...chain.pts, b], ids }; chain = null; if (!close) trim(c); } else { chain.ids = ids; chain.pts.push(b); chain.a = b; chain.b = null; } $('hL').value = ''; changed(); hudLive(); tip();
}
// у свободного конца стены нет соседки, поэтому убираем запас на её толщину
function trim(c) { const f = F(), k = { in: 1, ax: .5, out: 0 }[how()]; if (!k || !c?.ids?.length) return; for (const [id, i] of [[c.ids[0], 0], [c.ids[c.ids.length - 1], c.pts.length - 1]]) { const q = f.walls.find(q => q.id === id); if (!q) continue; const p = c.pts[i], n = Math.hypot(q.x1 - p[0], q.y1 - p[1]) < Math.hypot(q.x2 - p[0], q.y2 - p[1]) ? 1 : 2; if (joint(f.walls, q, n) || len(q) < q.t * 2.5) continue; const [a, b] = dirOf(q), s = (n === 1 ? 1 : -1) * q.t * k; q['x' + n] += a * s; q['y' + n] += b * s; } changed(); }
function stopChain() { trim(chain); chain = null; gl2 = []; $('hL').value = ''; hudLive(); tip(); draw(); }
function go(dx, dy) { // длина с клавиатуры и направление стрелкой
  const f = F(), v = val($('hL')); if (!(v > 0)) { $('hL').focus(); return; }
  if (!chain) { const q = f.walls[f.walls.length - 1], [a, b] = q ? dirOf(q) : [0, 0], p = q ? [q.x2 - a * q.t / 2, q.y2 - b * q.t / 2] : [f.w * .3, f.h * .3]; chain = { a: p, b: null, pts: [p] }; }
  const a = chain.a, L = v / f.mpp; let l = L + pad(a, null, dx, dy); const e = [a[0] + dx * l, a[1] + dy * l], w = pad(a, e, dx, dy); l = L + w; commit([a[0] + dx * l, a[1] + dy * l]); seen(); if (!touchUI) $('hL').focus();
}
function seen() { const p = chain?.a; if (!p) return; const b = stage.getBoundingClientRect(), x = p[0] * view.k + view.x, y = p[1] * view.k + view.y; if (x < 60 || y < 130 || x > b.width - 60 || y > b.height - 200) fit(); }
// комната прямоугольником: углы - оси стен, размеры - по выбранному способу
function rectPt(a, x, y, free) { const f = F(), p = onWall(x, y) || align2(x, y), st = .05 / f.mpp, r = [...p]; for (const i of [0, 1]) if (!free && r[i] === [x, y][i]) { const d = r[i] - a[i], sg = Math.sign(d) || 1, h = pad(a, null, i ? 0 : 1, i ? 1 : 0); r[i] = a[i] + sg * Math.max(st, Math.round((Math.abs(d) - h) / st) * st + h); } return r; }
function rectAt(a) { const f = F(), w = val($('hW')), d = val($('hD')); if (!(w > .2 && d > .2)) { toast(t('eSize')); return null; } const X = pad(a, null, 1, 0), Y = pad(a, null, 0, 1); return [a, [a[0] + w / f.mpp + X, a[1] + d / f.mpp + Y]]; }
function putRect(a, b) { const f = F(), x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]); if ((x1 - x0) * f.mpp < .3 || (y1 - y0) * f.mpp < .3) return draw(); snap(); const h = val($('hH')); if (h >= 2 && h <= 12) f.height = h; const t = T0(), W = f.walls.slice(), N = []; for (const [p, q] of [[[x0, y0], [x1, y0]], [[x1, y0], [x1, y1]], [[x1, y1], [x0, y1]], [[x0, y1], [x0, y0]]]) N.push(...addWall(W, p, q, traced(p, q, t), o => ({ id: uid++, ...o }))); f.walls.push(...N); gl2 = []; changed(); hudLive(); }
function drafts(g, f, k, text) {
  const t0 = T0(), band = (a, b) => { g.globalAlpha = .45; g.strokeStyle = '#ff5a1f'; g.lineWidth = Math.max(t0, 2 / k); g.lineCap = 'square'; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); g.lineCap = 'butt'; g.globalAlpha = 1; };
  const dot = p => { g.beginPath(); g.arc(p[0], p[1], 6 / k, 0, 7); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 3 / k; g.strokeStyle = '#ff5a1f'; g.stroke(); }, lab = (a, b) => { const an = Math.atan2(b[1] - a[1], b[0] - a[0]), o = t0 / 2 + 15 / k; tag(g, k * .85, mtr(shown(a, b) * f.mpp) + ' ' + t('m'), (a[0] + b[0]) / 2 + Math.sin(an) * o, (a[1] + b[1]) / 2 - Math.cos(an) * o, an, '#fff', '#c23a08'); };
  const end = chain?.b || (drag?.k === 'rect' && drag.b); if (end) for (const p of gl2) if (p) { g.setLineDash([6 / k, 5 / k]); g.strokeStyle = '#0a6fd6'; g.lineWidth = 1.2 / k; g.beginPath(); g.moveTo(...p); g.lineTo(...end); g.stroke(); g.setLineDash([]); }
  if (chain) { if (chain.b) { band(chain.a, chain.b); if (shown(chain.a, chain.b) * k > 20) lab(chain.a, chain.b); } dot(chain.a); if (chain.pts.length > 2) dot(chain.pts[0]); }
  if (drag?.k === 'rect' && drag.b) { const [x0, y0] = drag.a, [x1, y1] = drag.b, C = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; for (let i = 0; i < 4; i++) band(C[i], C[(i + 1) % 4]); lab(y1 > y0 ? C[0] : C[3], y1 > y0 ? C[1] : C[2]); lab(x1 > x0 ? C[3] : C[2], x1 > x0 ? C[0] : C[1]); }
  if (sel?.w && !sel.o && mode === 'plan') { const q = f.walls.find(q => q.id === sel.w), n = sel.end || 2; if (q) { const [a, b] = dirOf(q), s = n === 1 ? -1 : 1, x = q['x' + n] + a * s * 16 / k, y = q['y' + n] + b * s * 16 / k; g.save(); g.translate(x, y); g.rotate(Math.atan2(b * s, a * s)); g.fillStyle = '#ff5a1f'; g.beginPath(); g.moveTo(10 / k, 0); g.lineTo(-4 / k, -8 / k); g.lineTo(-4 / k, 8 / k); g.fill(); g.restore(); } }
}
function hud() { const w = tool === 'wall', r = tool === 'rect', on = mode === 'plan' && (w || r); $('hud').hidden = !on; document.body.classList.toggle('hudon', on); for (const e of $('hud').querySelectorAll('[data-h]')) e.hidden = e.dataset.h !== (w ? 'w' : 'r'); if (on) { $('hH').value = String(F().height).replace('.', ','); if (hud.f !== F().id) { hud.f = F().id; $('hT').value = mtr(F().blank && !F().walls.length ? .2 : defT() * F().mpp); } hudLive(); } }
function hudLive() { if ($('hud').hidden) return; const f = F(); $('hEnd').disabled = !chain; if (tool === 'wall') $('hL').placeholder = chain?.b ? mtr(shown(chain.a, chain.b) * f.mpp) : '0,00'; if (drag?.k === 'rect' && drag.b) { const [a, b] = [drag.a, drag.b]; $('hW').value = mtr(shown(a, [b[0], a[1]]) * f.mpp); $('hD').value = mtr(shown(a, [a[0], b[1]]) * f.mpp); } }
for (const [i, x, y] of [['hR', 1, 0], ['hLf', -1, 0], ['hU', 0, -1], ['hDn', 0, 1]]) $(i).onclick = () => go(x, y);
$('hL').onkeydown = e => { const D = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (D && val($('hL')) > 0) { e.preventDefault(); go(...D); } else if (e.key === 'Enter') { e.preventDefault(); if (!(val($('hL')) > 0)) return stopChain(); let d = [1, 0]; if (chain?.b) { const l = Math.hypot(chain.b[0] - chain.a[0], chain.b[1] - chain.a[1]); if (l > 1) d = [(chain.b[0] - chain.a[0]) / l, (chain.b[1] - chain.a[1]) / l]; } go(...d); } else if (e.key === 'Escape') { $('hL').blur(); stopChain(); } };
$('hEnd').onclick = stopChain; $('hM').onchange = () => { hudLive(); draw(); }; $('hH').onchange = () => { const v = val($('hH')); if (v >= 2 && v <= 12) { snap(); F().height = v; rebuild(); changed(false); } };
$('hPut').onclick = () => { const f = F(), e = extent(f); let a = [e[0] + (f.walls.length ? e[2] + 1 : f.w * .25), e[1] + (f.walls.length ? 1 / f.mpp : f.h * .22)]; const U = f.walls.length ? [] : underPts(f), R = rectAt(U.length ? U.reduce((p, q) => q[0] + q[1] < p[0] + p[1] ? q : p) : startPt(...a)); if (R) { putRect(...R); fit(); } };
function keysDraw(e) { if (tool !== 'wall') return false; if (/^[0-9.,]$/.test(e.key)) { $('hL').value = ''; $('hL').focus(); return true; } if (e.code === 'Escape' || e.code === 'Enter') { if (chain) { stopChain(); return true; } } return false; }

// ---- чертёж-подложка для обводки: f.u = {w, h, k (единиц плана в точке), x, y, op, on, mag, by} ----
const uOn = f => f.blank && f.u && f.u.on !== false;
async function loadUnder(file) {
  await busy(t('uRead'), async () => {
    const pages = await readFile(file); if (!F()?.blank) return; hidden(F(), '_pages', pages.length > 1 ? pages : null); setUnder(F(), pages[0]);
  });
}
function setUnder(f, page) {
  const g = makeFloor(page.c, page), c = g._c, box = f.walls.length ? extent(f) : null, k = g.mpp / f.mpp; f.u = { w: g.w, h: g.h, k, x: box ? box[0] + (box[2] - g.w * k) / 2 : 0, y: box ? box[1] + (box[3] - g.h * k) / 2 : 0, op: .55, on: true, mag: true, by: g.fileMpp ? 'file' : 'guess' };
  hidden(f, '_c', c); hidden(f, '_g', g._g); hidden(f, '_url', null); sel = null; open = false; P.name = P.name || t('drawn'); const quick = g._tx || g.fileMpp; setTool(quick ? 'wall' : 'scale'); fit(); changed(false); if (g.fileMpp) toast(t('uFile')); else if (g._r) readScale(f, g, f.u); else toast(t('uAsk'));
}
async function readScale(f, g, u) { // масштаб по размерам, подписанным на чертеже
  const alive = () => f.u === u && u.by === 'guess' && P.floors.includes(f); hidden(f, '_busy', true); panel(); const n0 = f.walls.length; let sc = null;
  try { const r = g._r, T = await readTexts(g, r, alive) || [], R = rooms(r.walls, r.mpp); sc = R && scaleFrom(T, R, r.mpp, r.all || r.fine, g.w, g.h, r.walls.flatMap(q => q.ops).filter(o => o.arc).length > 2); } catch (e) { console.warn(e); }
  hidden(f, '_busy', false); if (!alive()) return panel(); const free = f.walls.length === n0 && !chain && !drag && !scaleLine;
  if (sc && free) { u.k = sc.mpp / f.mpp; u.by = 'text'; if (f === F() && mode === 'plan') { if (tool === 'scale') setTool('wall'); fit(); } toast(t('uText')); save(); } else if (free) { if (f === F() && mode === 'plan') setTool('scale'); toast(t('uAsk')); } panel(); draw();
}
function scaleUnder(f, v) { const u = f.u, [x, y, X, Y] = scaleLine, q = v / (Math.hypot(X - x, Y - y) * f.mpp); u.x = x + (u.x - x) * q; u.y = y + (u.y - y) * q; u.k *= q; u.by = 'user'; }
function dropUnder(f) { delete f.u; const [c] = canvasOf(f.w, f.h); hidden(f, '_c', c); hidden(f, '_g', null); hidden(f, '_url', null); hidden(f, '_pages', null); }
function turnUnder(f) { const u = f.u, c = rotated(f._c, 90), cx = u.x + u.w * u.k / 2, cy = u.y + u.h * u.k / 2; hidden(f, '_c', c); hidden(f, '_g', grayOf(c)); hidden(f, '_url', null); u.w = c.width; u.h = c.height; u.x = cx - u.w * u.k / 2; u.y = cy - u.h * u.k / 2; }
// стена на чертеже возле точки: закрашенная полоса или две параллельные линии. ax 'x' ищет вертикальную стену
function band(f, x, y, ax, all) {
  if (!uOn(f) || !f.u.mag || !f._g) return null; const u = f.u, G = f._g, m = 1 / (u.k * f.mpp), px = (x - u.x) / u.k, py = (y - u.y) / u.k, [c, o] = ax === 'x' ? [px, py] : [py, px], [A, B] = ax === 'x' ? [u.w, u.h] : [u.h, u.w];
  const R = Math.max(6, Math.round(.62 * m)), h = Math.max(6, Math.round(.3 * m)), at = (i, j) => i < 0 || j < 0 || i >= A || j >= B ? 255 : ax === 'x' ? G[j * A + i] : G[i * B + j], C = Math.round(c), O = Math.round(o), D = [];
  for (let i = C - R; i <= C + R; i++) { const s = (a, b) => { let n = 0; for (let j = a; j < b; j++) if (at(i, j) < (all ? 212 : 175)) n++; return n / (b - a); }; D.push(Math.max(s(O - h, O), s(O, O + h), s(O - (h >> 1), O + (h >> 1))) > .86); }
  const L = []; for (let i = 0; i < D.length; i++) if (D[i]) { let e = i; while (e + 1 < D.length && D[e + 1]) e++; L.push([C - R + i, C - R + e + 1]); i = e; }
  if (all) { const r = []; L.forEach((l, i) => { for (let j = i; j < L.length; j++) { const w = (L[j][1] - l[0]) / m; if (w > .6) break; if (w > .055) r.push({ p: (l[0] + L[j][1]) / 2 * u.k + (ax === 'x' ? u.x : u.y), w }); } }); return r; }
  let best = null; const put = (a, b) => { const w = (b - a) / m; if (w < .055 || w > .6) return; const mid = (a + b) / 2, d = c >= a - 1 && c <= b + 1 ? 0 : Math.min(Math.abs(c - a), Math.abs(c - b)); if (d > .22 * m) return; const s = d * 10 + w * m; if (!best || s < best.s) best = { s, p: mid * u.k + (ax === 'x' ? u.x : u.y), w: w }; };
  L.forEach((l, i) => { put(...l); if (L[i + 1]) put(l[0], L[i + 1][1]); }); return best;
}
function traced(a, b, def) { // толщина стены с чертежа под проведённой линией
  const f = F(), v = Math.abs(a[0] - b[0]) < 1e-3, h = Math.abs(a[1] - b[1]) < 1e-3; if (!(v || h)) return def; const V = []; // ширина, которая видна в большинстве точек: окна внутри стены не мешают
  for (let i = 1; i < 16; i++) { const x = a[0] + (b[0] - a[0]) * i / 16, y = a[1] + (b[1] - a[1]) * i / 16, seen = new Set(); for (const q of band(f, x, y, v ? 'x' : 'y', true) || []) { if (Math.abs(q.p - (v ? x : y)) * f.mpp > .07) continue; let g = V.find(g => Math.abs(g.w - q.w) < .025); if (!g) V.push(g = { w: q.w, n: 0, L: [] }); if (seen.has(g)) continue; seen.add(g); g.n++; g.L.push(q.w); } }
  const g = V.sort((p, q) => q.n - p.n || q.w - p.w)[0]; if (!g || g.n < 5) return def; g.L.sort((p, q) => p - q); return Math.max(.05, Math.round(g.L[g.L.length >> 1] * 100) / 100) / f.mpp;
}
function underUI(f) {
  const has = !!f.u; $('uBtn').hidden = !f.blank; $('uBtn').textContent = t(has ? 'uSet' : 'uLoad'); $('sU').hidden = !f.blank || mode !== 'plan'; for (const e of $('sU').querySelectorAll('[data-u]')) e.hidden = !has; $('uLoad').textContent = t(has ? 'uOther' : 'uLoad'); if (!has) return;
  $('uShow').checked = f.u.on !== false; $('uMag').checked = !!f.u.mag; $('uOp').value = f.u.op; const pg = f._pages; $('uPgL').hidden = !pg; if (pg) { $('uPg').replaceChildren(...pg.map((_, i) => el('option', { value: i, textContent: i + 1 }))); $('uPg').value = pg.cur || 0; }
}
const uSet = fn => { fn(F().u); draw(); panel(); save(); };
$('uBtn').onclick = () => { if (!F().u) return $('ufile').click(); const o = open && !$('side').hidden; setTool('select'); sel = null; scaleLine = null; open = !o; panel(); }; $('uLoad').onclick = () => $('ufile').click();
$('ufile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) loadUnder(f); };
$('uShow').onchange = e => uSet(u => u.on = e.target.checked); $('uMag').onchange = e => uSet(u => u.mag = e.target.checked); $('uOp').oninput = e => { F().u.op = +e.target.value; draw(); save(); };
$('uPg').onchange = e => { const f = F(), i = +e.target.value; f._pages.cur = i; busy(t('uRead'), async () => setUnder(f, f._pages[i])); };
$('uMove').onclick = () => setTool('umove'); $('uTurn').onclick = () => { turnUnder(F()); fit(); changed(false); }; $('uScale').onclick = () => setTool('scale');
$('uDel').onclick = () => { dropUnder(F()); open = false; fit(); changed(false); };

// ---- редактор в 3D ----
const roomMeta = (f, id) => { const r = f._R.list.find(r => r.id === id); let m = metaOf(f, r); if (!m) f.meta.push(m = { x: r.x / f.mpp, y: r.y / f.mpp }); return m; }, wallCol = (f, id) => { const r = f._R?.list.find(r => r.id === id); return r && metaOf(f, r)?.wall; };
const boxObj = (o, f) => { const F = itemFrame(o, f.mpp), z = itemZ(o, f.height); return { F, a: 0, b: F.w, v0: 0, v1: F.d, y0: z, y1: z + itemH(o, f.height) }; };
const wf = (q, m) => { const [a, b] = dirOf(q); return { x: q.x1 * m, y: q.y1 * m, ux: a, uy: b }; };
const boxOp = (q, s, w, o, f) => { const H = wallH(q, f.height), e = q.t * f.mpp / 2 + .03; return { F: wf(q, f.mpp), a: s - w / 2, b: s + w / 2, v0: -e, v1: e, y0: o.type === 'window' ? Math.min(o.sill ?? .9, H - .4) : .01, y1: Math.min(H - .05, o.top ?? (o.type === 'window' ? 2.2 : 2.1)) }; };
function mark() {
  if (!V || !in3d()) return; const f = F(); if (!f) return V.mark(); if (sel?.b) { const o = f.objs.find(o => o.id === sel.b); return V.mark(o && boxObj(o, f)); }
  const q = sel?.w && f.walls.find(q => q.id === sel.w), o = q && sel.o && q.ops.find(o => o.id === sel.o); if (o) return V.mark(boxOp(q, o.s * f.mpp, o.len * f.mpp, o, f)); if (q) return V.mark({ F: wf(q, f.mpp), a: 0, b: len(q) * f.mpp, v0: -q.t * f.mpp / 2 - .01, v1: q.t * f.mpp / 2 + .01, y0: 0, y1: wallH(q, f.height) + .01 }); V.mark();
}
const group = gr => gr === 'ops' ? Object.keys(OPS) : ITEMS.filter(k => ITEM[k].g === gr); let grp = 'ops'; const pics = {};
function catalog() {
  const S = $('catS'), B = $('catB'); S.replaceChildren(...GROUPS.map(k => { const b = el('button', { textContent: t('g_' + k), onclick: () => { grp = k; catalog(); } }); b.setAttribute('aria-pressed', k === grp); return b; }));
  B.replaceChildren(...group(grp).map(k => { const c = pics[k] || (pics[k] = el('canvas', { width: 184, height: 138 })), b = el('button', { onclick: () => take(k) }, c, el('span', { textContent: t(k) })); b.setAttribute('aria-pressed', !!hand && !hand.src && (hand.k || hand.type) === k); return b; }));
  if (!catalog.done && V) { catalog.done = 1; V.thumbs([...Object.keys(OPS), ...ITEMS], 184, 138, (k, src) => { const c = pics[k] ||= el('canvas', { width: 184, height: 138 }); c.getContext('2d').drawImage(src, 0, 0); }).catch(e => console.warn(e)); }
}
function take(k, src) { sel = null; const f = F(); hand = OPS[k] ? { k, ...OPS[k] } : { ...(src || { type: k, w: ITEM[k].w / f.mpp, d: ITEM[k].d / f.mpp, rot: 0 }), src: !!src }; if (k === 'stairs') hand.n ||= 14; if (k === 'cstairs' || k === 'lstairs') hand.n ||= 28; V.mark(); if (innerWidth <= 760) cat = false; tip(); panel(); }
function drop3() { hand = null; V?.mark(); tip(); }
const dup = o => { if (mode === 'plan') { snap(); const { id, ...c } = o, n = { ...c, id: uid++, x: o.x + .4 / F().mpp, y: o.y + .4 / F().mpp }; F().objs.push(n); sel = { b: n.id }; stale = true; changed(false); } else { const { id, ...c } = o; cat = true; take(o.type, c); } };
function putOp(q, k, s) { const f = F(), d = OPS[k], a = fitOp(f, q, s ?? len(q) * f.mpp / 2, d); if (!a || a.bad) return toast(t('eBusy')); addOp(a, d); }
function addOp(a, d) { const f = F(); snap(); const o = { id: uid++, type: d.type, s: a.s / f.mpp, len: a.w / f.mpp, hinge: 0, side: 1 }; for (const k of ['sill', 'top', 'double']) if (d[k] != null) o[k] = d[k]; a.q.ops.push(o); hand = null; sel = { w: a.q.id, o: o.id }; stale = true; changed(false); tip(); }
function aim(e) { const f = F(), r = V.ray(e.clientX, e.clientY); return hand.k ? aimOp(f, r, hand) : aimItem(f, r, hand); }
const posed = (o, a) => ({ ...o, x: a.x, y: a.y, rot: a.rot, ...(a.h != null && mode === 'walk' ? { z: +Math.max(0, Math.min(F().height - itemH(o, F().height), a.h - itemH(o, F().height) / 2)).toFixed(2) } : {}) });
function ghost(e) { const a = aim(e), f = F(); if (!a) return V.mark(); if (hand.k) return V.mark(boxOp(a.q, a.s, a.w, hand, f), null, a.bad); const o = posed(hand, a); V.mark(boxObj(o, f), buildObjs(f, 0, [o]).g); }
function place(e) {
  const a = aim(e), f = F(); if (!a) return toast(t('eAim')); if (hand.k) return a.bad ? toast(t('eBusy')) : addOp(a, hand);
  snap(); const { src, ...h } = posed(hand, a), o = { ...h, id: uid++ }; f.objs.push(o); P.noObjs = false; hand = null; sel = { b: o.id }; stale = true; changed(false); tip();
}
const isSel = h => h && ((h.k === 'obj' && sel?.b === h.b.id) || (h.k === 'op' && sel?.o === h.o.id));
if (V) {
  const G = $('gl'); let g3 = null, n3 = 0, raf = 0, last = null; const later = fn => { last = fn; if (!raf) raf = requestAnimationFrame(() => { raf = 0; last?.(); }); };
  stage.addEventListener('pointerdown', e => {
    if (e.target !== G || !in3d()) return; n3++; if (n3 > 1 || e.button) { g3 = null; return; } g3 = { x: e.clientX, y: e.clientY, id: e.pointerId }; if (hand || !(sel?.b || sel?.o)) return; const f = F(), r = V.ray(e.clientX, e.clientY), h = pick(f, r, P.noObjs); if (!isSel(h)) return;
    e.stopPropagation(); try { G.setPointerCapture(e.pointerId); } catch { } g3.h = h; g3.o = h.k === 'obj' ? h.b : h.o; g3.q = h.w; if (h.k === 'obj') { const F = pick(f, { o: r.o, d: r.d }, true); g3.g = F?.k === 'floor' ? [h.b.x * f.mpp - F.x, h.b.y * f.mpp - F.z] : null; } else g3.g = h.o.s * f.mpp - h.s;
  }, true);
  addEventListener('pointermove', e => {
    if (!in3d()) return; if (g3?.o && g3.id === e.pointerId) { const f = F(), o = g3.o; if (!g3.mv) { if (Math.hypot(e.clientX - g3.x, e.clientY - g3.y) < 5) return; g3.mv = 1; snap(); } const X = e.clientX, Y = e.clientY, D = g3;
      return later(() => { const r = V.ray(X, Y); if (D.h.k === 'obj') { const a = aimItem(f, r, o, D.g); if (!a) return; Object.assign(o, posed(o, a)); V.part('objs', buildObjs(f, V.floors[V.cur].y)); } else { const h = pick({ ...f, walls: [D.q] }, r, true), F = wf(D.q, f.mpp); const s = h?.w ? h.s : h?.k === 'floor' ? (h.x - F.x) * F.ux + (h.z - F.y) * F.uy : null; if (s == null) return; const a = fitOp(f, D.q, s + D.g, { w: o.len * f.mpp }, o); if (!a || a.bad) return; o.s = a.s / f.mpp; V.part('walls', buildWalls(f, f._R, V.floors[V.cur].y, V.cur ? .25 : 0, tintOf(f))); } mark(); }); }
    if (hand && !n3 && e.pointerType === 'mouse' && (e.target === G || document.pointerLockElement === G)) { const ev = { clientX: e.clientX, clientY: e.clientY }; later(() => hand && ghost(ev)); }
  });
  const up = e => { if (e.type === 'pointerup' || e.type === 'pointercancel') n3 = Math.max(0, n3 - 1); if (!g3 || g3.id !== e.pointerId) return; const D = g3; g3 = null; if (D.mv) { stale = true; changed(false); return; } if (e.type === 'pointercancel' || !in3d() || Math.hypot(e.clientX - D.x, e.clientY - D.y) > 6) return; if (hand) return place(e);
    const f = F(), h = pick(f, V.ray(e.clientX, e.clientY), P.noObjs); if (h?.k === 'obj') sel = { b: h.b.id }; else if (h?.k === 'op') sel = { w: h.w.id, o: h.o.id }; else if (h?.k === 'wall') { const F = wf(h.w, f.mpp), d = h.side * (h.w.t * f.mpp / 2 + .15); sel = { w: h.w.id, s: h.s, rid: f._R ? f._R.at(F.x + F.ux * h.s - F.uy * d, F.y + F.uy * h.s + F.ux * d) : 0 }; } else sel = h?.r > 0 ? { r: h.r } : null; mark(); panel(); };
  addEventListener('pointerup', up); addEventListener('pointercancel', up); addEventListener('blur', () => n3 = 0);
}
function keys3(e, c) {
  if (!in3d()) return false; if (c && e.code === 'KeyZ') { e.preventDefault(); e.shiftKey ? redo() : undo(); return true; } if (c && e.code === 'KeyY') { e.preventDefault(); redo(); return true; }
  if (e.code === 'Escape' && hand) { drop3(); panel(); return true; } if ((e.code === 'Delete' || e.code === 'Backspace') && (sel?.w || sel?.b)) { e.preventDefault(); del(); return true; }
  if (e.code === 'KeyR' && !c) { if (hand && !hand.k) { hand.rot = (hand.rot + 1) % 4; return true; } const o = sel?.b && F().objs.find(o => o.id === sel.b); if (o) { snap(); o.rot = (o.rot + 1) % 4; stale = true; changed(false); return true; } } return false;
}
$('add').onclick = $('add2').onclick = () => { if (hand) drop3(); const o = $('side').hidden || $('sCat').hidden; sel = null; open = false; cat = o; mark(); panel(); };


let q2 = 0; const draw = () => { if (!q2) q2 = requestAnimationFrame(() => { q2 = 0; paint(); }); };
const COL = { door: '#0a7d4b', window: '#0a6fd6', open: '#8a6a00' };
function paint() {
  const f = F(); if (mode !== 'plan' || !f) return; const d = devicePixelRatio || 1, b = stage.getBoundingClientRect(); if (cv.width !== Math.round(b.width * d) || cv.height !== Math.round(b.height * d)) { cv.width = Math.round(b.width * d); cv.height = Math.round(b.height * d); }
  const g = cx, k = view.k; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height); g.setTransform(d * k, 0, 0, d * k, d * view.x, d * view.y);
  g.shadowColor = '#0004'; g.shadowBlur = 16; g.fillStyle = '#fff'; g.fillRect(0, 0, f.w, f.h); g.shadowBlur = 0; if (f.blank) grid(g, f, k, b); else { g.globalAlpha = .5; g.drawImage(f._c, 0, 0); g.globalAlpha = 1; }
  const R = f._R; if (sel?.r && R) { g.fillStyle = '#ff5a1f33'; const cs = R.cs / f.mpp; for (let j = 0; j < R.h; j++) for (let i = 0; i < R.w; i++) if (R.g[j * R.w + i] === sel.r) { let e = i; while (R.g[j * R.w + e] === sel.r) e++; g.fillRect(R.ox / f.mpp + i * cs, R.oy / f.mpp + j * cs, (e - i) * cs, cs * 1.02); i = e; } }
  for (const q of f.walls) {
    const L = len(q), on = sel?.w === q.id; g.save(); g.translate(q.x1, q.y1); g.rotate(Math.atan2(q.y2 - q.y1, q.x2 - q.x1)); g.fillStyle = on && !sel.o ? '#ff5a1f' : q.low ? '#5b5e62c0' : uOn(f) ? '#17181a9c' : '#17181ae0'; let s = 0; const T = Math.max(q.t, 2 / k);
    for (const o of [...q.ops].sort((a, b) => a.s - b.s)) { const a = o.s - o.len / 2; if (a > s) g.fillRect(s, -T / 2, a - s, T); s = Math.max(s, a + o.len); } if (L > s) g.fillRect(s, -T / 2, L - s, T);
    for (const o of q.ops) {
      const a = o.s - o.len / 2, c = on && sel.o === o.id ? '#ff5a1f' : COL[o.type]; g.fillStyle = c + '44'; g.fillRect(a, -T / 2, o.len, T); g.strokeStyle = c; g.lineWidth = 2.2 / k; g.strokeRect(a, -T / 2, o.len, T);
      if (o.type === 'window') { g.beginPath(); g.moveTo(a, 0); g.lineTo(a + o.len, 0); g.stroke(); }
      if (o.type === 'door') { const sd = o.side || 1, leaf = (hx, dr, r) => { const y = sd * T / 2; g.beginPath(); g.moveTo(hx, y); g.lineTo(hx, y + sd * r); const A = sd * Math.PI / 2, B = dr > 0 ? 0 : Math.PI * sd; g.arc(hx, y, r, A, B, (dr > 0) === (sd > 0)); g.stroke(); }; if (o.double) { leaf(a, 1, o.len / 2); leaf(a + o.len, -1, o.len / 2); } else o.hinge ? leaf(a + o.len, -1, o.len) : leaf(a, 1, o.len); }
    }
    g.restore(); if (on && !sel.o) for (const n of [1, 2]) { g.beginPath(); g.arc(q['x' + n], q['y' + n], 8 / k, 0, 7); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 3 / k; g.strokeStyle = '#ff5a1f'; g.stroke(); }
  }
  if (!P.noObjs && !P.noFov) for (const o of f.objs || []) if (isCam(o)) { const Z = fovPoly(f, o); g.beginPath(); g.moveTo(o.x, o.y); for (const [a, b] of Z) g.lineTo(a / f.mpp, b / f.mpp); g.closePath(); g.fillStyle = '#e5261f26'; g.fill(); g.strokeStyle = '#e5261f99'; g.lineWidth = 1.2 / k; g.stroke(); g.beginPath(); g.arc(o.x, o.y, 6 / k, 0, 7); g.fillStyle = '#e5261f'; g.fill(); }
  if (!P.noObjs) for (const o of f.objs || []) {
    const w = o.w, h = o.d, on = sel?.b === o.id, c = on ? '#ff5a1f' : '#7a3fd0'; g.fillStyle = c + (on ? '40' : '26'); g.strokeStyle = c; g.lineWidth = 1.8 / k;
    g.save(); g.translate(o.x, o.y); g.rotate(o.rot * Math.PI / 2); g.fillRect(-w / 2, -h / 2, w, h); g.strokeRect(-w / 2, -h / 2, w, h); g.beginPath(); const W = o.w, H = o.d; if (o.type === 'cstairs') { const r = H / 2, q = r - 1.5 / f.mpp, A = W - r, n = o.n || 28; for (const k of [r, q]) { g.moveTo(W / 2, -k); g.lineTo(-W / 2 + r, -k); g.arc(-W / 2 + r, 0, k, -Math.PI / 2, Math.PI / 2, true); g.lineTo(W / 2, k); } for (let i = 1; i < 16; i++) { const a = -Math.PI / 2 - Math.PI * i / 16; g.moveTo(-W / 2 + r + q * Math.cos(a), q * Math.sin(a)); g.lineTo(-W / 2 + r + r * Math.cos(a), r * Math.sin(a)); } } else if (o.type === 'lstairs') { const q = 1 / f.mpp, x = W / 2 - q, y = H / 2 - q; g.moveTo(-W / 2, y); g.lineTo(x, y); g.lineTo(x, -H / 2); g.moveTo(x, y); g.lineTo(x, H / 2); g.moveTo(x, y); g.lineTo(W / 2, y); for (let s = -W / 2 + .3 * q; s < x; s += .3 * q) { g.moveTo(s, y); g.lineTo(s, H / 2); } for (let s = y - .3 * q; s > -H / 2; s -= .3 * q) { g.moveTo(x, s); g.lineTo(W / 2, s); } } else if (o.type === 'stairs') { const n = o.n || 8; for (let i = 1; i < n; i++) { g.moveTo(-W / 2, -H / 2 + H * i / n); g.lineTo(W / 2, -H / 2 + H * i / n); } } else { g.moveTo(-W / 2, -H / 2 + H * .14); g.lineTo(W / 2, -H / 2 + H * .14); } g.stroke(); g.restore();
    if (Math.max(w, h) * k > 62 && Math.min(w, h) * k > 14) { g.font = `500 ${12 / k}px "Onest",sans-serif`; g.textAlign = 'center'; g.fillStyle = on ? '#b23200' : '#5a22b0'; g.save(); g.translate(o.x, o.y); { let a = o.rot * Math.PI / 2 + (h > w * 1.3 ? -Math.PI / 2 : 0); while (a > 1.6) a -= Math.PI; while (a < -1.6) a += Math.PI; g.rotate(a); } g.fillText(t(o.type), 0, 4 / k); g.restore(); }
  }
  g.textAlign = 'center'; const text = (s, x, y, z = 15, c = '#17181a') => { g.font = `600 ${z / k}px "Onest",sans-serif`; g.lineWidth = 4 / k; g.strokeStyle = '#fff'; g.lineJoin = 'round'; g.strokeText(s, x, y); g.fillStyle = c; g.fillText(s, x, y); };
  if (R) for (const r of R.list) if (Math.sqrt(r.area) / f.mpp * k > 55) { text(nameOf(f)(r), r.x / f.mpp, r.y / f.mpp, 14); text(num(r.area, 1) + ' ' + t('m') + '²', r.x / f.mpp, r.y / f.mpp + 17 / k, 13, '#5b5e62'); }
  const ln = (x1, y1, x2, y2) => { g.strokeStyle = '#ff5a1f'; g.lineWidth = 3 / k; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); text(num(Math.hypot(x2 - x1, y2 - y1) * f.mpp) + ' ' + t('m'), (x1 + x2) / 2, (y1 + y2) / 2 - 8 / k, 16, '#c23a08'); };
  if (dimsOn(f)) dims(g, f, k); drafts(g, f, k, text);
  if (scaleLine) ln(...scaleLine);
  const box = drag?.k === 'region' ? [drag.a[0], drag.a[1], drag.b[0] - drag.a[0], drag.b[1] - drag.a[1]] : f.region && [f.region.x, f.region.y, f.region.w, f.region.h]; if (box) { g.setLineDash([9 / k, 6 / k]); g.lineWidth = 2 / k; g.strokeStyle = '#ff5a1f'; g.strokeRect(...box); g.setLineDash([]); }
}

// ---- панель: открывается только по делу ----
function field(l, v, step, min, fn) { const i = el('input', { type: 'number', step, min, value: v, inputMode: 'decimal' }); i.onchange = () => { const n = parseFloat(i.value); if (n >= min) { snap(); fn(n); changed(); } }; return el('label', {}, l, i); }
function choice(l, opts, v, fn) { const s = el('select'); for (const k in opts) s.append(el('option', { value: k, textContent: opts[k] })); s.value = v; s.onchange = () => { snap(); fn(s.value); changed(); }; return el('label', {}, l, s); }
function panel() {
  const f = F(); if (!f) return; const B = $('selB'); B.replaceChildren(); const row = (...a) => el('div', { className: 'row', style: 'margin-bottom:10px' }, ...a);
  const D3 = in3d(), swatch = (l, v, fn) => { const C = ['#f6f5f2', '#e8dfd0', '#d9c7a8', '#c9d3cd', '#9fb3a5', '#b9c8d6', '#6f8aa3', '#d8b4a4', '#b5654a', '#8d8f94', '#3c4046'], w = el('div', { className: 'sw' }), set = c => { snap(); fn(c); stale = true; changed(false); }; for (const c of C) { const b = el('button', { title: c, onclick: () => set(c) }); b.style.background = c; b.setAttribute('aria-label', c); b.setAttribute('aria-pressed', v === c); w.append(b); } const i = el('input', { type: 'color', value: v || C[0], title: t('ownCol') }); i.onchange = () => set(i.value); w.append(i, el('button', { textContent: '✕', title: t('noCol'), onclick: () => set(undefined) })); return el('div', { className: 'swl' }, l, w); };
  if (mode !== 'home' && sel?.w) {
    const q = f.walls.find(q => q.id === sel.w), o = q?.ops.find(o => o.id === sel.o);
    if (!q) sel = null;
    else if (o) {
      $('selT').textContent = t(o.type); B.append(choice(t('type'), { door: t('door'), window: t('window'), open: t('openT') }, o.type, v => { o.type = v; delete o.top; }));
      B.append(row(field(t('width'), (o.len * f.mpp).toFixed(2), .05, .3, v => o.len = Math.min(v / f.mpp, len(q))), field(t('topM'), o.top ?? (o.type === 'window' ? 2.2 : 2.1), .05, .5, v => o.top = v))); if (o.type === 'window') B.append(field(t('sill'), o.sill ?? .9, .05, 0, v => o.sill = v));
      if (o.type === 'door') B.append(row(el('button', { textContent: t('hinge'), onclick: () => { snap(); o.hinge = o.hinge ? 0 : 1; changed(); } }), el('button', { textContent: t('side'), onclick: () => { snap(); o.side = -(o.side || 1); changed(); } })), choice(t('leaves'), { 0: t('one'), 1: t('two') }, o.double ? 1 : 0, v => o.double = v === '1'));
    } else {
      $('selT').textContent = t('wall'); const S = sizes(f.walls, q), n = sel.end || 2;
      if (D3) B.append(el('div', { className: 'row plus' }, ...['window', 'door', 'open'].map(k => el('button', { textContent: '+ ' + t(k), onclick: () => putOp(q, k, sel.s) }))), swatch(t(sel.rid > 0 ? 'colRoom' : 'colOut'), sel.rid > 0 ? wallCol(f, sel.rid) : f.ext, c => { if (sel.rid > 0) roomMeta(f, sel.rid).wall = c; else f.ext = c; }));
      B.append(row(field(t('lenIn'), (S.in * f.mpp).toFixed(2), .01, .1, v => resize(f.walls, q, v / f.mpp, 'in', n)), field(t('lenOut'), (S.out * f.mpp).toFixed(2), .01, .1, v => resize(f.walls, q, v / f.mpp, 'out', n))));
      if (!D3) B.append(el('button', { className: 'wide', style: 'margin:0 0 10px', textContent: t('otherEnd'), onclick: () => { sel.end = 3 - n; draw(); panel(); } }));
      B.append(row(field(t('thick'), (q.t * f.mpp).toFixed(2), .01, .03, v => q.t = v / f.mpp), field(t('height'), wallH(q, f.height).toFixed(2), .05, .1, v => { q.h = v >= f.height ? undefined : v; if (q.h) delete q.low; })));
    }
    if (sel) B.append(el('button', { className: 'wide', textContent: t('del'), onclick: del }));
  } else if (mode !== 'home' && sel?.b) {
    const o = f.objs.find(o => o.id === sel.b); if (!o) sel = null; else {
      const redo3 = fn => v => { fn(v); stale = true; };
      $('selT').textContent = t(o.type); B.append(choice(t('type'), Object.fromEntries(ITEMS.map(k => [k, t(k)])), o.type, redo3(v => { o.type = v; lastItem = v; delete o.h; delete o.z; if (v === 'stairs') o.n ||= 10; })), row(field(t('width'), (o.w * f.mpp).toFixed(2), .05, .1, redo3(v => o.w = v / f.mpp)), field(t('depth'), (o.d * f.mpp).toFixed(2), .05, .1, redo3(v => o.d = v / f.mpp))), row(field(t('height'), itemH(o, f.height).toFixed(2), .05, .01, redo3(v => o.h = v)), ITEM[o.type].m === 'c' ? field(t('angle'), Math.round(o.rot * 90) % 360, 5, -360, redo3(v => o.rot = (v / 90 + 4) % 4)) : field(t('lift'), itemZ(o, f.height).toFixed(2), .05, 0, redo3(v => o.z = v)))); if (canTint(o.type)) B.append(swatch(t('color'), o.color, c => o.color = c));
      if (isCam(o)) B.append(row(field(t('fov'), o.fov || 100, 5, 10, redo3(v => o.fov = Math.min(360, v))), field(t('range'), o.range || 8, .5, 1, redo3(v => o.range = v))), field(t('angle'), Math.round(o.rot * 90) % 360, 5, -360, redo3(v => o.rot = (v / 90 + 4) % 4)));
      if (/stairs$/.test(o.type)) B.append(field(t('steps'), o.n || (o.type === 'stairs' ? 10 : 28), 1, 2, redo3(v => o.n = Math.min(40, Math.round(v)))));
      B.append(el('button', { className: 'wide', textContent: t('turn'), onclick: () => { snap(); o.rot = (o.rot + 1) % 4; stale = true; changed(false); } }), el('button', { className: 'wide', textContent: t('dup'), onclick: () => dup(o) }), el('button', { className: 'wide', textContent: t('del'), onclick: del }));
    }
  } else if (mode !== 'home' && sel?.r) {
    const r = f._R?.list.find(r => r.id === sel.r); if (!r) sel = null; else {
      $('selT').textContent = `${t('room')}, ${num(r.area, 1)} ${t('m')}²`; const m = () => metaOf(f, r) || (f.meta.push({ x: r.x / f.mpp, y: r.y / f.mpp }), f.meta[f.meta.length - 1]); const i = el('input', { type: 'text', value: nameOf(f)(r), maxLength: 40 }); i.onchange = () => { snap(); m().name = i.value.trim() || undefined; stale = true; changed(false); };
      B.append(el('label', {}, t('name'), i), choice(t('surface'), Object.fromEntries(FLOORS.map(k => [k, t(k)])), matOf(f)(r), v => { m().mat = v; stale = true; }), swatch(t('colRoom'), metaOf(f, r)?.wall, c => m().wall = c));
    }
  }
  const sc = mode === 'plan' && !!scaleLine && !drag, se = mode !== 'home' && !!sel && !sc, ct = D3 && cat && !se, st = open && !sc && !se && !ct && mode !== 'home', on = sc || se || st || ct;
  $('sScale').hidden = !sc; $('sSel').hidden = !se; $('sSet').hidden = !st; $('sCat').hidden = !ct; if (ct) catalog(); $('add').setAttribute('aria-pressed', ct); $('sRec').hidden = mode !== 'plan' || f.blank; $('scGo').hidden = !!f.blank && !f.u; $('underL').hidden = !!f.blank && !f.u; underUI(f); $('dimL').hidden = mode !== 'plan'; $('dimC').checked = dimsOn(f); $('build').textContent = t(f.blank ? 'to3d' : 'go3d'); $('side').hidden = !on; document.body.classList.toggle('panel', on); $('gear').setAttribute('aria-expanded', st);
  const R = f._R, ops = f.walls.flatMap(q => q.ops), cnt = k => ops.filter(o => o.type === k).length;
  $('dim').textContent = R ? `${num(R.x1 - R.x0, 1)} × ${num(R.y1 - R.y0, 1)} ${t('m')}` : t(f.blank ? f.u ? 'uTrace' : 'emptyS' : 'noWalls'); $('src').textContent = R || f.u ? f._busy ? t('sReading') : t(f.blank ? f.u && !f.walls.length ? { file: 'sFile', text: 'sText', user: 'sUser', guess: 'sGuess' }[f.u.by] : 'sDrawn' : f.userScale ? 'sUser' : f.by === 'text' ? 'sText' : f.fileMpp ? 'sFile' : 'sGuess') : ''; $('cnt').textContent = R ? '· ' + t('counts', f.walls.length, cnt('door'), cnt('window'), R.list.length) : ''; $('readT').textContent = f._busy ? t('sReading') : f.read ? t('readN', f.read.dims, f.read.names, (f.objs || []).length) : ''; $('objs').checked = !P.noObjs; $('build').disabled = !R;
  $('fovC').checked = !P.noFov; $('objs').checked = !P.noObjs; $('style').value = f.style; $('sens').value = f.sens; $('thr').value = f.thr || f.autoThr || 128; $('fName').value = floorName(f); $('fB').checked = !!f.below; $('fH').value = f.height; $('fX').value = f.dx; $('fZ').value = f.dz; $('lx').hidden = P.cur === 0; $('fDel').hidden = P.floors.length < 2; $('under').checked = !!P.under; $('eye').value = P.eye; $('undo').disabled = !hist.length; $('redo').disabled = !fut.length;
  const X = f._dxf; $('layBox').hidden = !X; if (X && $('layers').dataset.f !== String(f.id)) { $('layers').dataset.f = f.id; $('layers').replaceChildren(...X.D.layers.map(l => { const c = el('input', { type: 'checkbox', checked: X.on.has(l) }); c.onchange = () => { c.checked ? X.on.add(l) : X.on.delete(l); f._relayer = 1; }; return el('label', { className: 'ck' }, c, l); })); }
  const many = P.floors.length > 1; $('floors').hidden = mode === 'home' || P.demo || (mode === 'walk' && !many);
  $('floors').replaceChildren(...(many ? P.floors.map((q, i) => { const b = el('button', { textContent: floorName(q, i), onclick: () => goFloor(i) }); b.setAttribute('aria-pressed', i === P.cur); return b; }) : []), ...(mode === 'walk' ? [] : [el('button', { textContent: '+ ' + t('floor'), title: t('addFloor'), onclick: e => floorMenu(e.target) })]));
}
function closePanel() { open = false; cat = false; sel = null; mark(); if (scaleLine || tool === 'scale') setTool('select'); else { draw(); panel(); } }
$('close').onclick = closePanel; $('gear').onclick = () => { const o = !$('sSet').hidden && !$('side').hidden; if (tool !== 'select') setTool('select'); cat = false; drop3(); sel = null; mark(); scaleLine = null; open = !o; draw(); panel(); };
function goFloor(i) { const w = V && { ...V.p }; P.cur = i; sel = null; scaleLine = null; if (mode === 'plan') fit(); else { build(); V?.setFloor(i); if (mode === 'walk') { V.place(w.x, w.z); mini(); } else V.frame(); } panel(); save(); }
const rebuild = () => { stale = true; if (mode !== 'plan') build(); };
const rerun = () => busy(t('finding'), async () => { const f = F(); if (f._relayer) { const d = dxfCanvas(f._dxf.D, f._dxf.on); hidden(f, '_c', d.c); hidden(f, '_g', grayOf(d.c)); hidden(f, '_lay', d.layers); f.w = d.c.width; f.h = d.c.height; f.fileMpp = d.mpp; if (!f.userScale) f.mpp = d.mpp; hidden(f, '_url', null); f._relayer = 0; } sel = null; analyze(f); changed(false); if (!f.walls.length) toast(t('eNone2')); else setTimeout(() => enrich(f)); });
$('again').onclick = () => { snap(); rerun(); }; $('reg').onclick = () => setTool('region');
$('style').onchange = e => { snap(); F().style = e.target.value; rerun(); }; $('sens').onchange = e => { snap(); F().sens = +e.target.value; rerun(); }; $('thr').onchange = e => { snap(); F().thr = +e.target.value; rerun(); };
$('rot').onclick = () => busy(t('rotating'), async () => { const f = F(), c = rotated(f._c, 90), H = f.h; hidden(f, '_c', c); hidden(f, '_g', grayOf(c)); hidden(f, '_url', null); f.w = c.width; f.h = c.height; f.walls.forEach(q => [q.x1, q.y1, q.x2, q.y2] = [H - q.y1, q.x1, H - q.y2, q.x2]); f.meta.forEach(m => [m.x, m.y] = [H - m.y, m.x]); (f.objs || []).forEach(o => { [o.x, o.y] = [H - o.y, o.x]; o.rot = (o.rot + 1) % 4; }); hidden(f, '_r', null); hidden(f, '_tx', null); hidden(f, '_lay', null); if (f.region) f.region = { x: H - f.region.y - f.region.h, y: f.region.x, w: f.region.h, h: f.region.w }; hist = []; fut = []; sel = null; scaleLine = null; touch(f); align(f); fit(); changed(false); });
$('scGo').onclick = () => setTool(tool === 'scale' ? 'select' : 'scale'); $('scV').onkeydown = e => { if (e.key === 'Enter') $('scOk').click(); };
$('scOk').onclick = () => { const v = parseFloat($('scV').value), f = F(); if (!(v > 0) || !scaleLine) return; if (f.u) { scaleUnder(f, v); scaleLine = null; setTool(f.walls.length ? 'select' : 'wall'); fit(); changed(false); return toast(t('scaled')); } snap(); f.mpp = v / Math.hypot(scaleLine[2] - scaleLine[0], scaleLine[3] - scaleLine[1]); f.userScale = true; scaleLine = null; touch(f); align(f); setTool('select'); changed(false); toast(t('scaled')); };
$('fName').onchange = e => { const f = F(), v = e.target.value.trim(); f.name = v === autoName(f, P.cur) ? '' : v; changed(false); }; for (const [i, k, a] of [['fH', 'height', 2], ['fX', 'dx', -1e3], ['fZ', 'dz', -1e3]]) $(i).onchange = e => { const v = parseFloat(e.target.value); if (v >= a) { F()[k] = v; rebuild(); save(); } };
$('fB').onchange = e => { const f = F(); f.below = e.target.checked ? 1 : undefined; P.floors.splice(P.cur, 1); P.cur = f.below ? 0 : P.floors.filter(q => q.below).length; P.floors.splice(P.cur, 0, f); hist = []; fut = []; sel = null; stale = true; if (mode === 'plan') fit(); changed(false); };
$('fDel').onclick = e => { const b = e.target, off = () => { delete b.dataset.a; b.textContent = t('fDel'); }; if (b.dataset.a) { off(); P.floors.splice(P.cur, 1); P.cur = 0; hist = []; fut = []; sel = null; rebuild(); if (mode === 'plan') fit(); changed(false); } else { b.dataset.a = 1; b.textContent = t('fDel2'); setTimeout(off, 3500); } };
$('objs').onchange = e => { P.noObjs = !e.target.checked; rebuild(); draw(); save(); }; $('fovC').onchange = e => { P.noFov = !e.target.checked; rebuild(); draw(); save(); }; $('under').onchange = e => { P.under = e.target.checked; rebuild(); save(); }; $('eye').onchange = e => { const v = parseFloat(e.target.value); if (v >= .3) { P.eye = v; if (V) { V.eye = v; V.dirty = 1; } save(); } };
$('undo').onclick = undo; $('redo').onclick = redo; $('fit').onclick = () => mode === 'plan' ? fit() : V.frame(); $('build').onclick = () => { setMode.at = false; if (F().blank) { setMode('orbit'); if (mode === 'orbit') { cat = true; panel(); } } else setMode('walk'); }; $('enter').onclick = () => { setMode.at = false; setMode('walk'); };
$('dimC').onchange = e => { F().dims = e.target.checked; draw(); save(); };

// ---- режимы ----
const touchUI = matchMedia('(pointer:coarse)').matches, calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
function tip() { const e = $('tip'); clearTimeout(tip.t); e.textContent = mode === 'plan' ? (chain ? '' : t(TIP[tool])) : hand ? t(OPS[hand.k] ? 'tHandW' : ITEM[hand.type].m === 'w' ? 'tHandW' : 'tHand') : mode === 'walk' ? t(touchUI ? 'walkTouch' : 'walkPc') : mode === 'orbit' && (tip.n = (tip.n || 0) + 1) < 3 ? t('tOrbit') : ''; if (hand && touchUI) e.textContent = e.textContent.split('. ')[0] + '.'; e.hidden = !e.textContent; if (!hand && (mode !== 'plan' || tool === 'select')) tip.t = setTimeout(() => e.hidden = true, 7000); }
function setMode(m) {
  $('toast').hidden = true;
  if ((m === 'orbit' || m === 'walk') && !V) { toast(t('eGl')); m = 'plan'; }
  if ((m === 'orbit' || m === 'walk') && !F()?.walls.length) { toast(t('eNeed')); m = 'plan'; }
  const was = mode; mode = m; hand = null; chain = null; if (was !== m || m !== 'plan') { sel = null; scaleLine = null; } if (was !== m && m !== 'plan') open = false; if (m === 'plan' || m === 'home') cat = false;
  document.body.className = m + (V ? '' : ' nogl') + (document.pointerLockElement ? ' locked' : ''); cv.hidden = m !== 'plan'; $('gl').style.visibility = m === 'plan' ? 'hidden' : ''; document.querySelectorAll('[data-in]').forEach(e => e.hidden = !e.dataset.in.split(' ').includes(m)); document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-selected', b.dataset.mode === m));
  if (V) { V.mark(); V.on = m !== 'plan'; V.orbit.autoRotate = m === 'home' && !calm; V.orbit.autoRotateSpeed = .7; V.orbit.enableZoom = m !== 'home'; }
  if (m === 'home') recent();
  if (m === 'plan') { if (was !== 'plan') fit(); draw(); }
  else if (V) { V.size(); build(); V.eye = P.eye; V.roomy = m === 'home'; V.showLabels = m !== 'home' && $('lab').getAttribute('aria-pressed') === 'true'; V.setFloor(m === 'home' ? P.floors.length - 1 : P.cur); V.setMode(m === 'walk' ? 'walk' : 'orbit'); if (m === 'walk') { if (!setMode.at || setMode.f !== F().id) start(); mini(); } }
  hud(); tip(); panel();
}
document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { setMode.at = false; setMode(b.dataset.mode); });
$('toHome').onclick = async () => { if (mode === 'home') return; await flush(); setMode('home'); };
function start() { // самая большая комната, взгляд вдоль самого длинного луча
  const f = F(), R = f._R, r = [...R.list].sort((a, b) => b.area - a.area)[0]; let x = r ? r.x : (R.x0 + R.x1) / 2, z = r ? r.y : (R.y0 + R.y1) / 2, best = 0, yaw = 0; const ray = [];
  if (r) for (let i = 0; i < 48; i++) { const a = i / 48 * 2 * Math.PI, s = -Math.sin(a), c = -Math.cos(a); let d = 0; while (d < 30 && R.at(x + s * d, z + c * d) === r.id) d += .1; ray.push(d); }
  for (let i = 0; i < ray.length; i++) { let s = 0; for (let k = -5; k <= 5; k++) s += ray[(i + k + 48) % 48] / 11; if (s > best) { best = s; yaw = i / 48 * 2 * Math.PI; } }
  if (r) { const back = Math.min(1.6, best * .3), bx = x + Math.sin(yaw) * back, bz = z + Math.cos(yaw) * back; if (R.at(bx, bz) === r.id) { x = bx; z = bz; } }
  V.place(x + f.dx, z + f.dz, yaw); setMode.f = f.id;
}
document.addEventListener('pointerlockchange', () => document.body.classList.toggle('locked', !!document.pointerLockElement));
if (V) {
  V.calm = calm;
  V.onDrop = (x, z) => { if (mode !== 'orbit' || hand || sel?.w || sel?.b) return; V.place(x, z); setMode.at = true; setMode.f = F().id; setMode('walk'); setMode.at = false; };
  V.onMove = mini; V.onShow = () => $('out').setAttribute('aria-pressed', !!V.full); V.onFloor = i => { P.cur = i; sel = null; mark(); panel(); mini(); save(); };
}
$('top').onclick = () => V.frame(true); $('out').onclick = () => { V.outside(!V.full); if (V.full) $('toast').hidden = $('tip').hidden = true; }; $('lab').onclick = e => { const o = V.showLabels === false; V.showLabels = o; e.target.setAttribute('aria-pressed', o); V.show(); };
const lk = $('lock'); if (touchUI || !HTMLElement.prototype.requestPointerLock) lk.style.display = 'none'; lk.onclick = async () => { try { await $('gl').requestPointerLock(); toast(t('lockOk')); } catch { toast(t('lockNo')); } };
function mini() {
  const f = F(), R = f?._R; if (!R || mode !== 'walk') return; const c = $('map'), W = R.x1 - R.x0, H = R.y1 - R.y0, small = innerWidth < 640, k = (small ? 118 : 200) / Math.max(W, H), d = devicePixelRatio || 1, w = W * k + 20, h = H * k + 20;
  if (c._k !== k + f.id) { c._k = k + f.id; c.width = w * d; c.height = h * d; c.style.width = w + 'px'; c.style.height = h + 'px'; } const g = c.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h); const X = x => 10 + (x - R.x0) * k, Y = y => 10 + (y - R.y0) * k; g.strokeStyle = '#17181a';
  for (const q of f.walls) { const L = len(q), [a, b] = dirOf(q); g.lineWidth = Math.max(1.5, q.t * f.mpp * k); let s = 0; const seg = (p, e) => { if (e - p < .5) return; g.beginPath(); g.moveTo(X((q.x1 + a * p) * f.mpp), Y((q.y1 + b * p) * f.mpp)); g.lineTo(X((q.x1 + a * e) * f.mpp), Y((q.y1 + b * e) * f.mpp)); g.stroke(); }; for (const o of [...q.ops].sort((m, n) => m.s - n.s)) if (o.type !== 'window') { seg(s, o.s - o.len / 2); s = o.s + o.len / 2; } seg(s, L); }
  const px = V.p.x - f.dx, pz = V.p.z - f.dz, x = X(px), y = Y(pz); g.save(); g.translate(x, y); g.rotate(-V.p.yaw); g.fillStyle = '#ff5a1f55'; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 30, -Math.PI / 2 - .6, -Math.PI / 2 + .6); g.fill(); g.fillStyle = '#ff5a1f'; g.beginPath(); g.arc(0, 0, 5, 0, 7); g.fill(); g.restore();
  const id = R.at(px, pz), r = R.list.find(r => r.id === id); if (r) $('where').textContent = nameOf(f)(r); else if (id === -2) $('where').textContent = t('outside'); else if (!$('where').textContent) $('where').textContent = floorName(f); c._m = { k, R };
}
$('map').onpointerdown = e => { const { k, R } = $('map')._m || {}, f = F(); if (R) V.place(R.x0 + (e.offsetX - 10) / k + f.dx, R.y0 + (e.offsetY - 10) / k + f.dz); };
{ const j = $('joy'), n = j.firstElementChild; let id = null; const mv = e => { const b = j.getBoundingClientRect(); let x = (e.clientX - b.left - b.width / 2) / 46, y = (e.clientY - b.top - b.height / 2) / 46; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } V.stick.x = x; V.stick.y = y; n.style.transform = `translate(${x * 38}px,${y * 38}px)`; }; j.onpointerdown = e => { id = e.pointerId; try { j.setPointerCapture(id); } catch { } mv(e); }; j.onpointermove = e => { if (e.pointerId === id) mv(e); }; j.onpointerup = j.onpointercancel = () => { id = null; V.stick.x = V.stick.y = 0; n.style.transform = ''; }; }

// ---- язык ----
function langUI() {
  apply(); $('orT').textContent = t(touchUI ? 'orPhoto' : 'orDrop'); if (!$('busy').hidden) return;
  if (P.demo && !hist.length && !fut.length) { const w = V && { ...V.p }, m = mode; demo(); if (m !== 'plan' && V) { build(); if (m === 'walk') { V.p = w; V.dirty = 1; } } } else { stale = true; if (mode !== 'plan' && V) build(); }
  if (mode === 'home') recent(); tip(); draw(); panel(); if (mode === 'walk') { $('where').textContent = ''; mini(); }
}
document.querySelectorAll('[data-lang]').forEach(b => b.onclick = () => { setLang(b.dataset.lang); langUI(); });

// ---- файлы ----
let asNew = true; const pickFile = n => { asNew = n; $('file').value = ''; $('file').click(); };
$('load').onclick = $('mNew').onclick = () => pickFile(true); $('file').onchange = e => { const f = e.target.files[0]; if (f) addFiles(f, asNew); };
let dn = 0; addEventListener('dragenter', e => { e.preventDefault(); dn++; $('drop').hidden = false; }); addEventListener('dragleave', () => { if (--dn <= 0) { dn = 0; $('drop').hidden = true; } }); addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => { e.preventDefault(); dn = 0; $('drop').hidden = true; const f = e.dataTransfer.files[0]; if (f) dropFile(f); });
const dropFile = f => mode === 'plan' && F()?.blank && !/\.json$/i.test(f.name) ? loadUnder(f) : addFiles(f, true);
addEventListener('paste', e => { const f = [...e.clipboardData?.files || []][0]; if (f) dropFile(f); });
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
function fresh() { return { v: 1, pid: newId(), name: '', floors: [], cur: 0, eye: P.eye || 1.65, demo: false }; }
const pack = () => ({ ...P, at: Date.now(), floors: P.floors.map(f => { if (!f._url) hidden(f, '_url', f._c.toDataURL('image/jpeg', .88)); return { ...f, img: f._url }; }) });
async function unpack(o) {
  if (!Array.isArray(o?.floors) || !o.floors.length) fail(t('eProj')); const fl = [];
  for (const q of o.floors) { const { img, ...f } = q; if (!/^data:image\//.test(img) || !Array.isArray(f.walls)) fail(t('eBroken')); const i = await loadImg(img), [c, g] = canvasOf(f.u?.w || f.w, f.u?.h || f.h); g.drawImage(i, 0, 0, c.width, c.height); hidden(f, '_c', c); hidden(f, '_g', grayOf(c)); hidden(f, '_url', img); if (/^Этаж \d+$/.test(f.name)) f.name = ''; f.objs ||= []; for (const o of f.objs) uid = Math.max(uid, o.id + 1); for (const w of f.walls) { uid = Math.max(uid, w.id + 1, ...w.ops.map(p => p.id + 1)); } touch(f); fl.push(f); }
  P = { ...o, pid: o.pid || newId(), demo: false, floors: fl, cur: Math.min(o.cur || 0, fl.length - 1) }; hist = []; fut = []; sel = null; stale = true;
}
const openProject = file => busy(t('opening'), async () => { let o; try { o = JSON.parse(await file.text()); } catch { fail(t('eProj')); } await flush(); await unpack({ ...o, pid: o.demo ? null : o.pid, name: o.name || file.name.replace(/\.[^.]+$/, '') }); setTool('select'); setMode('orbit'); save(); });
$('hOpen').onclick = () => $('proj').click(); $('proj').onchange = e => { const f = e.target.files[0]; if (f) openProject(f); e.target.value = ''; };
const dl = async (name, data) => { const u = URL.createObjectURL(data), a = el('a', { href: u, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); };
const menu = o => { $('menu').hidden = !o; $('more').setAttribute('aria-expanded', o); }; $('more').onclick = e => { e.stopPropagation(); menu($('menu').hidden); }; addEventListener('click', () => menu(false));
const base = () => (P.name || 'plan-3d').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').trim() || 'plan-3d';
$('mSave').onclick = () => dl(base() + '.json', new Blob([JSON.stringify(pack())], { type: 'application/json' }));
$('mGlb').onclick = () => busy(t('exporting'), async () => { if (!V) fail(t('eGl')); build(); await dl(base() + '.glb', await V.glb()); }); $('mPng').onclick = async () => { if (mode === 'plan') setMode('orbit'); if (mode !== 'plan') dl(base() + '.png', await V.shot()); };
$('hNew').onclick = $('mDraw').onclick = async () => { await flush(); P = { ...fresh(), name: t('drawn') }; hist = []; fut = []; P.floors.push(blank()); stale = true; setMode('plan'); setTool('rect'); fit(); };
$('hDemo').onclick = async () => { await flush(); if (!P.demo) await busy(t('building'), async () => demo()); setTool('select'); setMode('orbit'); };

// ---- проекты в этом браузере ----
const DB = new Promise(r => { try { const q = indexedDB.open('plan3d', 1); q.onupgradeneeded = () => q.result.createObjectStore('p'); q.onsuccess = () => r(q.result); q.onerror = () => r(null); } catch { r(null); } });
const store = async (rw, fn) => { const d = await DB; if (!d) return null; return new Promise((r, j) => { try { const x = d.transaction('p', rw ? 'readwrite' : 'readonly'), q = fn(x.objectStore('p')); x.oncomplete = () => r(q.result); x.onerror = x.onabort = () => j(x.error); } catch (e) { j(e); } }); };
let st = 0, warned = false; let embed = null; const put = async () => { if (P.demo || !P.floors.length) return; if (embed) return embed.save(); try { const o = pack(); await store(true, s => s.put(o, o.pid)); } catch (e) { console.warn(e); if (!warned) { warned = true; toast(t('eStore')); } } };
function save() { clearTimeout(st); st = setTimeout(() => { st = 0; put(); }, 700); }
async function flush() { if (st) { clearTimeout(st); st = 0; await put(); } }
async function recent() {
  if (embed) { $('recent').hidden = true; return; }
  let L = []; try { const keys = await store(false, s => s.getAllKeys()) || [], all = await store(false, s => s.getAll()) || []; L = all.map((o, i) => ({ key: keys[i], o })).filter(e => e.o?.floors?.length && !e.o.demo).sort((a, b) => (b.o.at || 0) - (a.o.at || 0)); } catch (e) { console.warn(e); }
  $('recent').hidden = !L.length; $('recent').querySelector('ul').replaceChildren(...L.map(({ key, o }) => {
    const go = el('button', { onclick: () => busy(t('opening'), async () => { await flush(); if (P.pid !== key || P.demo) await unpack({ ...o, pid: key }); setTool('select'); setMode('orbit'); }) }, el('b', { textContent: o.name || t('plan') }), el('span', { textContent: o.at ? new Date(o.at).toLocaleDateString('ru', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '' }));
    const x = el('button', { textContent: '✕', title: t('delP') }); x.setAttribute('aria-label', t('delP')); x.onclick = async () => { if (!x.dataset.a) { x.dataset.a = 1; x.textContent = t('delP2'); setTimeout(() => { delete x.dataset.a; x.textContent = '✕'; }, 3500); return; } clearTimeout(st); st = 0; try { await store(true, s => s.delete(key)); } catch (e) { console.warn(e); } if (P.pid === key) { demo(); if (V) { build(); V.frame(); } } recent(); };
    return el('li', {}, go, x);
  }));
}
const D_NAMES = ['Living Room', 'Kitchen', 'Bedroom', 'Bedroom', 'Hall', 'Bathroom', 'Office'];
function demo() { P = { ...fresh(), demo: true, name: t('demoName') }; hist = []; fut = []; sel = null; const f = makeFloor(demoPlan('solid', t('demo'))); f.meta = DEMO_ROOMS.map((r, i) => ({ ...r, demo: i })); f.meta.forEach(m => delete m.auto); hidden(f, '_tx', []); f.objs = findObjects(f._r, (R => { R.names = {}; for (const r of R.list) { const m = f.meta.find(m => R.at(m.x * f.mpp, m.y * f.mpp) === r.id); if (m) R.names[r.id] = D_NAMES[m.demo]; } return R; })(rooms(f.walls, f.mpp)), [], f.mpp, f.w, f.h).map(o => ({ ...o, id: uid++ })); f.by = 'text'; hidden(f, '_r', null); P.floors.push(f); stale = true; }

addEventListener('keydown', e => { if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return; const c = e.ctrlKey || e.metaKey; if (keys3(e, c)) return; if (mode === 'plan') { if (!c && keysDraw(e)) return; if (c && e.code === 'KeyZ') { e.preventDefault(); e.shiftKey ? redo() : undo(); } else if (c && e.code === 'KeyY') { e.preventDefault(); redo(); } else if (e.code === 'Delete' || e.code === 'Backspace') { if (sel?.w || sel?.b) { e.preventDefault(); del(); } } else if (e.code === 'Escape') { sel = null; open = false; setTool('select'); } } else if (e.code === 'Escape' && (open || cat || sel)) closePanel(); });
addEventListener('pagehide', () => { if (st) { clearTimeout(st); st = 0; put(); } embed?.now(); });
new ResizeObserver(() => { if (mode === 'plan') draw(); else V?.size(); }).observe(stage);

(async () => {
  langUI(); try { await document.fonts?.load('600 40px "Onest"', 'Mətbəx Кухня'); } catch { }
  demo(); setTool('select'); setMode('home');
  if (embedded()) {
    embed = startEmbed({
      P: () => P, pack, lang: l => { if (l !== getLang()) { setLang(l, false); langUI(); } },
      open: async o => { await unpack(o); setTool('select'); setMode('orbit'); },
      empty: name => { demo(); setMode('home'); },
      exportModel: () => exportModel(P, { metaOf, roomName, floorName, newId, unnamed: r => `${t('room')} ${r.id}` })
    });
  }
  $('busy').hidden = true;
})();
if (window.__test) window.__t = { P: () => P, V, setMode, recognize, demoPlan, grayOf, addFiles, F, skew, rotated, setTool, goFloor, view, sel: () => sel, hand: () => hand };
