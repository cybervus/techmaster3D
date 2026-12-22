// Пример чертежа: рисуется как обычная картинка и проходит то же распознавание, что и загруженный план.
export function demoPlan(style = 'solid') {
  const K = 118, OX = 150, OY = 140, c = document.createElement('canvas'); c.width = 1720; c.height = 1290;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.strokeStyle = g.fillStyle = '#111'; g.lineWidth = 2;
  const X = v => OX + v * K, Y = v => OY + v * K, line = (...p) => { g.beginPath(); g.moveTo(X(p[0]), Y(p[1])); for (let i = 2; i < p.length; i += 2) g.lineTo(X(p[i]), Y(p[i + 1])); g.stroke(); }, box = (x, y, w, h) => g.strokeRect(X(x), Y(y), w * K, h * K);
  const E = .3, I = .12;
  // [вертикальная?, ось, от, до, толщина, проёмы [тип, от, до, петля, сторона]]
  const W = [
    [0, .15, 0, 12, E, [['w', 1.5, 3.9], ['w', 6.1, 7.6], ['w', 9.4, 11.2]]], [0, 8.25, 0, 12, E, [['d', 6.3, 7.3, 0, -1]]],
    [1, .15, 0, 8.4, E, [['w', 1.5, 3.3], ['w', 6, 7.5]]], [1, 11.85, 0, 8.4, E, [['w', 6.9, 7.9]]],
    [1, 5.2, .3, 8.1, I, [['d', 3.7, 4.6, 0, -1], ['d', 5.5, 6.4, 1, -1]]], [1, 8.4, .3, 8.1, I, [['d', 3.4, 4.2, 0, 1], ['d', 4.9, 5.7, 1, 1], ['d', 6.8, 7.6, 1, 1]]],
    [0, 5, .3, 5.2, I, []], [0, 3.2, 5.2, 8.4, I, [['d', 5.8, 6.7, 0, -1]]], [0, 4.4, 8.4, 11.7, I, []], [0, 6.4, 8.4, 11.7, I, []]];
  for (const [v, a, s, e, t, ops] of W) {
    const P = (q, o) => v ? [o, q] : [q, o]; let p = s;
    const part = (q0, q1) => { const [x0, y0] = P(q0, a - t / 2), [x1, y1] = P(q1, a + t / 2); if (style === 'solid') g.fillRect(X(x0), Y(y0), (x1 - x0) * K, (y1 - y0) * K); else { box(x0, y0, x1 - x0, y1 - y0); if (style === 'hatch') { g.save(); g.beginPath(); g.rect(X(x0), Y(y0), (x1 - x0) * K, (y1 - y0) * K); g.clip(); g.lineWidth = 1; for (let d = -9; d < 22; d += .07) line(d, 0, d + 8.4, 8.4); g.restore(); g.lineWidth = 2; } } };
    for (const [k, q0, q1, hg, sd] of ops) {
      part(p, q0); p = q1; const w = q1 - q0;
      if (k === 'w') for (const o of [-t / 2, -t / 7, t / 7, t / 2]) line(...P(q0, a + o), ...P(q1, a + o));
      else { const h = hg ? q1 : q0, o = a + sd * t / 2, [hx, hy] = P(h, o), [tx, ty] = P(h, o + sd * w), [ex, ey] = P(hg ? q0 : q1, o); line(hx, hy, tx, ty); let A = Math.atan2(ty - hy, tx - hx), B = Math.atan2(ey - hy, ex - hx), d = B - A; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; g.lineWidth = 1.5; g.beginPath(); g.arc(X(hx), Y(hy), w * K, A, B, d < 0); g.stroke(); g.lineWidth = 2; }
    }
    part(p, e);
  }
  if (style !== 'solid') { g.fillStyle = '#fff'; for (const [v, a, s, e, t] of W) for (const [u, b, s2, e2, t2] of W) if (v && !u && b >= s - .2 && b <= e + .2 && a >= s2 - .2 && a <= e2 + .2 && style === 'hollow') g.fillRect(X(Math.max(a - t / 2, .012)), Y(Math.max(b - t2 / 2, .012)), (Math.min(a + t / 2, 11.988) - Math.max(a - t / 2, .012)) * K, (Math.min(b + t2 / 2, 8.388) - Math.max(b - t2 / 2, .012)) * K); g.fillStyle = '#111'; }
  // мебель и подписи
  g.lineWidth = 1.5;
  box(.6, 3.9, 2.4, .9); box(.6, 4.6, 2.4, .2); box(1.2, 2.4, 1.2, .7); box(3.7, 1, .5, 1.8); box(5.5, .4, 2.7, .6); box(6.3, 1.7, 1.2, .8); box(9.4, 1.4, 1.8, 2.1); box(9.5, 3, .7, .4); box(10.4, 3, .7, .4); box(.8, 5.4, 1, 2); box(10.9, 4.6, .75, 1.7); box(10.7, 7, .8, .9);
  g.beginPath(); g.arc(X(9.2), Y(6), 24, 0, 7); g.stroke();
  g.textAlign = 'center'; g.font = '30px Arial, sans-serif'; for (const [t, x, y] of [['Гостиная', 2.6, 1.5], ['Кухня', 6.9, 1.4], ['Спальня', 10.3, .9], ['Детская', 3.2, 6.9], ['Холл', 6.8, 5.6], ['Санузел', 9.8, 5.3], ['Кабинет', 9.7, 7.3]]) g.fillText(t, X(x), Y(y));
  line(0, -.65, 12, -.65); line(0, -.8, 0, -.1); line(12, -.8, 12, -.1); g.fillText('12000', X(6), Y(-.73)); line(-.65, 0, -.65, 8.4); line(-.8, 0, -.1, 0); line(-.8, 8.4, -.1, 8.4);
  return c;
}
export const DEMO_ROOMS = [['Гостиная', 2.6, 1.5], ['Кухня', 6.9, 1.4], ['Спальня', 10.3, .9], ['Детская', 3.2, 6.9], ['Холл', 6.8, 5.6], ['Санузел', 9.8, 5.3], ['Кабинет', 9.7, 7.3]].map(([n, x, y]) => ({ name: n, x: 150 + x * 118, y: 140 + y * 118 }));
