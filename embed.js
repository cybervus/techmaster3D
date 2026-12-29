// Работа внутри app.techmaster.az/project: проект открывает и сохраняет родительская страница, здесь только 3D.
// Сообщения: ready → open → save(rev) → saved | failed; export → exported; flush → flushed.
import { itemH, itemZ, isCam } from './items.js?v=53f4ff01';
const LOCAL = /^(localhost|127\.0\.0\.1)$/;
export const embedded = () => window.parent !== window && new URLSearchParams(location.search).has('embed');
const allowed = o => { if (o === 'https://app.techmaster.az') return true; try { return LOCAL.test(location.hostname) && LOCAL.test(new URL(o).hostname); } catch { return false; } };

// контур помещения: обход границы клеток, самая длинная петля, упрощение до 12 см
export function outline(R, id) {
  const { g, w, h, cs, ox, oy } = R, next = new Map(), K = (x, y) => y * (w + 1) + x, add = (a, b) => { const l = next.get(a); if (l) l.push(b); else next.set(a, [b]); };
  for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) { const p = j * w + i; if (g[p] !== id) continue; if (g[p - w] !== id) add(K(i, j), K(i + 1, j)); if (g[p + 1] !== id) add(K(i + 1, j), K(i + 1, j + 1)); if (g[p + w] !== id) add(K(i + 1, j + 1), K(i, j + 1)); if (g[p - 1] !== id) add(K(i, j + 1), K(i, j)); }
  let best = [], ba = 0;
  while (next.size) {
    const s = next.keys().next().value, L = []; let c = s; do { const l = next.get(c), n = l.pop(); if (!l.length) next.delete(c); L.push(c); c = n; } while (c !== s && next.has(c));
    const P = L.map(k => [k % (w + 1), (k / (w + 1)) | 0]); let a = 0; P.forEach((p, i) => { const q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; }); if (Math.abs(a) > ba) { ba = Math.abs(a); best = P; }
  }
  const P = best.map(([x, y]) => [ox + x * cs, oy + y * cs]); if (P.length < 4) return [];
  const rdp = (a, b) => { let m = 0, k = -1; const [x, y] = P[a], [u, v] = P[b % P.length], l = Math.hypot(u - x, v - y); for (let i = a + 1; i < b; i++) { const d = l ? Math.abs((P[i][0] - x) * (v - y) - (P[i][1] - y) * (u - x)) / l : Math.hypot(P[i][0] - x, P[i][1] - y); if (d > m) { m = d; k = i; } } return m > .12 ? [...rdp(a, k), ...rdp(k, b)] : [P[a]]; };
  let far = 0, fd = 0; P.forEach((p, i) => { const d = Math.hypot(p[0] - P[0][0], p[1] - P[0][1]); if (d > fd) { fd = d; far = i; } });
  return [...rdp(0, far), ...rdp(far, P.length)].map(p => p.map(v => Math.round(v * 100) / 100));
}

const KIND = o => isCam(o) ? 'camera' : o.type === 'sensor' ? 'motion' : o.type === 'intercom' ? 'intercom' : '';
export function exportModel(P, { metaOf, roomName, floorName, newId, unnamed }) {
  const r2 = v => Math.round(v * 100) / 100, below = P.floors.filter(f => f.below).length; let changed = false;
  const floors = P.floors.map((f, i) => {
    const R = f._R, dx = +f.dx || 0, dz = +f.dz || 0, m = f.mpp, rooms = [];
    for (const r of R?.list || []) {
      let q = metaOf(f, r); if (!q) { q = { x: r.x / m, y: r.y / m, name: '' }; f.meta.push(q); changed = true; } if (!q.id) { q.id = 'r' + newId(); changed = true; }
      const O = outline(R, r.id); if (O.length < 4) continue; const X = O.map(p => p[0]), Y = O.map(p => p[1]);
      rooms.push({ id: q.id, rid: r.id, name: roomName(q) || unnamed(r), area: r2(r.area), open: !!R.low?.has(r.id), box: [Math.min(...X) + dx, Math.min(...Y) + dz, Math.max(...X) + dx, Math.max(...Y) + dz].map(r2), outline: O.flatMap(p => [r2(p[0] + dx), r2(p[1] + dz)]) });
    }
    const key = new Map(rooms.map(r => [r.rid, r.id])), items = [];
    for (const o of f.objs || []) {
      const kind = KIND(o); if (!kind) continue; const x = o.x * m, y = o.y * m, a = o.rot * Math.PI / 2, n = [-Math.sin(a), Math.cos(a)]; let rid = 0;
      for (const d of [0, .2, .4]) { rid = R ? R.at(x + n[0] * d, y + n[1] * d) : 0; if (rid > 0) break; }
      items.push({ id: String(o.id), kind, x: r2(x + dx), y: r2(y + dz), h: r2(itemZ(o, f.height) + itemH(o, f.height) / 2), room: key.get(rid) || '', ...(isCam(o) ? { fov: o.fov || 100, dir: r2((o.rot * 90 + 90) % 360) } : {}) });
    }
    return { id: String(f.id), name: floorName(f, i), level: i - below + 1, below: !!f.below, height: r2(f.height), rooms: rooms.map(({ rid, ...r }) => r), items };
  });
  return { data: { storey: r2((P.floors[0]?.height || 3) + .25), floors }, changed };
}

// doc_id всегда < 1 МБ: большую подложку пережимаем
async function shrink(url, max = 900000) {
  if (url.length <= max) return url; const im = new Image(); await new Promise((r, j) => { im.onload = r; im.onerror = j; im.src = url; });
  for (const [k, q] of [[1, .8], [.8, .75], [.65, .7], [.5, .65], [.35, .6], [.2, .6]]) { const c = document.createElement('canvas'); c.width = Math.max(1, im.width * k); c.height = Math.max(1, im.height * k); const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height); const u = c.toDataURL('image/jpeg', q); if (u.length <= max) return u; }
  throw new Error('image too large');
}

export function startEmbed(app) {
  let peer = null, rev = 0, last = '', sent = new Map(), timer = 0, busy = false, again = false, opened = false;
  const post = m => { if (peer) window.parent.postMessage({ tm3d: 1, ...m }, peer); };
  const snapshot = () => { const o = app.pack(), { floors, at, cur, eye, pid, ...head } = o; return { cur: o.cur, head, floors: floors.map(({ img, ...f }) => ({ id: String(f.id), json: JSON.stringify(f), img })) }; };
  const sig = s => JSON.stringify([s.head, s.floors.map(f => [f.id, f.json, f.img.length])]);
  async function save(force) {
    if (!opened || !peer) return; const P = app.P(); if (P.demo || !P.floors.length) return; if (busy) { again = true; return; }
    const s = snapshot(), k = sig(s); if (k === last && !force) return post({ type: 'clean' }); busy = true; rev++;
    try { const out = []; for (const f of s.floors) out.push({ id: f.id, json: f.json, ...(sent.get(f.id) === f.img ? {} : { img: await shrink(f.img) }) }); save.wait = { rev, k, imgs: s.floors.map(f => [f.id, f.img]) }; post({ type: 'save', rev, head: JSON.stringify({ ...s.head, cur: s.cur }), floors: out }); }
    catch (e) { console.warn(e); busy = false; post({ type: 'failed', error: String(e?.message || e) }); }
  }
  const done = () => { busy = false; if (again) { again = false; save(); } };
  addEventListener('message', async e => {
    const d = e.data; if (e.source !== window.parent || !allowed(e.origin) || d?.tm3d !== 1) return;
    if (d.type === 'open') {
      peer = e.origin; clearTimeout(timer); opened = false; busy = again = false; last = ''; sent = new Map();
      try {
        if (d.lang) app.lang(d.lang);
        if (d.project) { await app.open(d.project); if (!d.fresh) { const s = snapshot(); last = sig(s); for (const f of s.floors) sent.set(f.id, f.img); } }
        else { app.empty(d.name || ''); }
        document.documentElement.classList.toggle('filled', !!d.project); opened = true; post({ type: 'opened', empty: !d.project });
      } catch (x) { console.warn(x); post({ type: 'failed', stage: 'open', error: String(x?.message || x) }); }
    } else if (d.type === 'saved' && save.wait?.rev === d.rev) { last = save.wait.k; sent = new Map(save.wait.imgs); document.documentElement.classList.add('filled'); done(); }
    else if (d.type === 'unsaved') { busy = false; again = false; }
    else if (d.type === 'retry') save(true);
    else if (d.type === 'export') { const P = app.P(); if (P.demo || !P.floors.length) return post({ type: 'exported', req: d.req, data: null }); const { data, changed } = app.exportModel(); post({ type: 'exported', req: d.req, data }); if (changed) save(); }
    else if (d.type === 'flush') { clearTimeout(timer); await save(); post({ type: 'flushed', pending: busy }); }
  });
  document.documentElement.classList.add('embed');
  window.parent.postMessage({ tm3d: 1, type: 'ready' }, '*'); // без данных: только «загрузился»
  return { save() { if (opened && !app.P().demo) post({ type: 'dirty' }); clearTimeout(timer); timer = setTimeout(save, 1200); }, now() { clearTimeout(timer); save(); } };
}
