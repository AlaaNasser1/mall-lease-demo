// Floor map: draws any SVG, colours the shapes that are linked to units, and puts labels on them.
const NS = 'http://www.w3.org/2000/svg';
export const ICONS = {                         // 16 x 16 paths, so a state never depends on colour alone
  leased: 'M3 8.5 6.5 12 13 4.5', ending: 'M8 3v6M8 12.2v.3', expired: 'M4 4l8 8M12 4l-8 8', upcoming: 'M4 8h8M9 5l3 3-3 3', vacant: 'M8 4v8M4 8h8',
  clear: 'M3 8.5 6.5 12 13 4.5', late: 'M8 3v6M8 12.2v.3', none: 'M4 8h8',
  held: 'M6 4v8M10 4v8', replaced: 'M6 4v8M10 4v8', approved: 'M4 8h8M9 5l3 3-3 3', future: 'M4 8h8', billed: 'M3 8.5 6.5 12 13 4.5', alarm: 'M8 2.5v7M8 13v.3',
};
const el = (n, a = {}) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); return e; };

export function cleanSvg(text) {               // keeps the drawing, removes everything that could run or load
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml'), svg = doc.documentElement;
  if (svg.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) return null;
  svg.querySelectorAll('script,foreignObject,iframe,audio,video,animate,animateTransform,animateMotion,set,a[href^="javascript"]').forEach((e) => e.remove());
  for (const e of [svg, ...svg.querySelectorAll('*')]) for (const a of [...e.attributes]) {
    const v = a.value.trim(); if (/^on/i.test(a.name) || (/href$/i.test(a.name) && !/^(#|data:image\/(png|jpe?g|webp);)/i.test(v)) || /javascript:|url\(\s*['"]?(?!#)/i.test(v)) e.removeAttribute(a.name);
  }
  svg.querySelectorAll('style').forEach((s) => { s.textContent = s.textContent.replace(/@import[^;]*;?/gi, '').replace(/url\(\s*['"]?(?!#)[^)]*\)/gi, 'none'); });
  if (!svg.getAttribute('viewBox')) { const w = parseFloat(svg.getAttribute('width')), h = parseFloat(svg.getAttribute('height')); if (w && h) svg.setAttribute('viewBox', `0 0 ${w} ${h}`); }
  svg.removeAttribute('width'); svg.removeAttribute('height');
  let n = 0; svg.querySelectorAll(SHAPES).forEach((e) => { if (!e.id) e.id = 'shape-' + ++n; });
  return svg;
}
export const SHAPES = 'rect,path,polygon,polyline,circle,ellipse';

// zoom and move a drawing: wheel, drag, buttons. The view is always in the shape of the screen area.
const CALM = matchMedia('(prefers-reduced-motion: reduce)');
export function panZoom(svg, onView = () => {}, whole = null) {
  const r0 = whole || svg.getBBox(), full = { x: r0.x - r0.width * .01, y: r0.y - r0.height * .02, w: r0.width * 1.02, h: r0.height * 1.04 }; let view = full, timer = 0, moved = false;
  const fit = (b) => { const r = svg.getBoundingClientRect(), k = (r.width || 1) / (r.height || 1), w = Math.max(b.w, b.h * k), h = w / k; return { x: b.x - (w - b.w) / 2, y: b.y - (h - b.h) / 2, w, h }; };
  const set = (v, done = true) => { view = v; svg.setAttribute('viewBox', `${v.x} ${v.y} ${v.w} ${v.h}`); onView(done); };
  const go = (b, ms = 900) => {
    const a = view, z = fit(b), t0 = performance.now(); clearTimeout(timer); if (CALM.matches || !ms) return set(z);
    const step = () => { const p = Math.min(1, (performance.now() - t0) / ms), e = p < .5 ? 4 * p ** 3 : 1 - (2 - 2 * p) ** 3 / 2, m = (i) => a[i] + (z[i] - a[i]) * e; set({ x: m('x'), y: m('y'), w: m('w'), h: m('h') }, p === 1); if (p < 1) timer = setTimeout(step, 16); }; step();
  };
  const scale = (f, cx, cy, ms) => { const w = Math.min(fit(full).w, Math.max(full.w / 30, view.w * f)), k = w / view.w, r = svg.getBoundingClientRect(), px = cx == null ? .5 : (cx - r.x) / r.width, py = cy == null ? .5 : (cy - r.y) / r.height; go({ x: view.x + view.w * px * (1 - k), y: view.y + view.h * py * (1 - k), w, h: view.h * k }, ms); };
  svg.addEventListener('wheel', (e) => { e.preventDefault(); scale(e.deltaY > 0 ? 1.18 : 1 / 1.18, e.clientX, e.clientY, 0); }, { passive: false });
  svg.addEventListener('pointerdown', (e) => {
    if (e.button) return; const x = e.clientX, y = e.clientY, a = view, r = svg.getBoundingClientRect(); moved = false; clearTimeout(timer);
    const move = (m) => { const dx = m.clientX - x, dy = m.clientY - y; if (!moved && Math.hypot(dx, dy) < 5) return; moved = true; svg.classList.add('moving'); set({ ...a, x: a.x - dx / r.width * a.w, y: a.y - dy / r.height * a.h }); };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); svg.classList.remove('moving'); }; addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  });
  svg.addEventListener('click', (e) => { if (moved) { e.stopPropagation(); moved = false; } }, true);      // the end of a drag is not a click
  set(fit(full)); return { full, go, scale, whole: (ms) => go(full, ms), refit: () => set(fit(view)) };
}

const boxIn = (svg, s) => {                    // a shape's box in the coordinates of the whole drawing
  const b = s.getBBox(), m = svg.getScreenCTM().inverse().multiply(s.getScreenCTM());
  const pts = [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]].map(([x, y]) => ({ x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f }));
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y); return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
};
const around = (svg, shapes) => { const b = shapes.map((s) => boxIn(svg, s)).filter((i) => i.w > 0), x = Math.min(...b.map((i) => i.x)), y = Math.min(...b.map((i) => i.y)); return { x, y, width: Math.max(...b.map((i) => i.x + i.w)) - x, height: Math.max(...b.map((i) => i.y + i.h)) - y }; };
const isShop = (s) => /store|shop|unit/i.test(s.id);
export const floorBox = (svg) => { const s = [...svg.querySelectorAll(SHAPES)].filter(isShop); return s.length > 1 ? around(svg, s) : null; };      // stray marks outside the floor do not count

export class FloorMap {
  constructor(host, { onPick, onHover }) { this.host = host; this.onPick = onPick; this.onHover = onHover; this.links = {}; }
  show(svg, links) {
    this.host.replaceChildren(document.importNode(svg, true)); this.svg = this.host.firstElementChild; this.links = { ...links };
    this.svg.classList.add('floor'); this.svg.setAttribute('role', 'group'); this.defs(); this.bind(); this.others = this.quiet(); this.alarms = el('g', { class: 'alarms' }); this.picked = el('g', { class: 'picked' }); this.labels = el('g', { class: 'labels' }); this.svg.append(this.alarms, this.picked, this.labels);
    this.nav = panZoom(this.svg, (done) => { this.labels.style.display = done ? '' : 'none'; if (done && this.last) this.paint(...this.last); }, floorBox(this.svg));
  }
  quiet() {                                    // the rest of the floor turns grey, and names printed inside a linked shop are hidden
    const linked = new Set(Object.values(this.links)), rest = [...this.svg.querySelectorAll(SHAPES)].filter((s) => isShop(s) && !linked.has(s.id)); rest.forEach((s) => s.classList.add('other'));
    const mine = Object.keys(this.links).map((c) => this.shape(c)).filter(Boolean);
    for (const e of this.svg.querySelectorAll('[id*="text" i] *, [id*="label" i] *, #nopointer *, text')) { if (!e.getBBox || e.children.length) continue; const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; if (mine.some((s) => s.isPointInFill(new DOMPoint(x, y).matrixTransform(s.getScreenCTM().inverse())))) e.classList.add('covered'); }
    return rest.length;
  }
  area() { const s = [...this.svg.querySelectorAll('.unit')]; if (!s.length) return this.nav.full; const b = around(this.svg, s); return { x: b.x - b.width * .08, y: b.y - b.height * .22, w: b.width * 1.16, h: b.height * 1.44 }; }
  spot(s, b, w, h) {                           // the place nearest to the middle where the label is fully inside the shape
    const k = s.getScreenCTM().inverse().multiply(this.svg.getScreenCTM()), inside = (x, y) => s.isPointInFill(new DOMPoint(x, y).matrixTransform(k)), at = [];
    for (let i = 1; i < 16; i++) for (let j = 1; j < 16; j++) at.push([b.x + b.w * i / 16, b.y + b.h * j / 16, Math.hypot(b.w * (i - 8), b.h * (j - 8))]);
    return at.sort((p, q) => p[2] - q[2]).find(([x, y]) => [[-1, -1], [1, -1], [-1, 1], [1, 1], [-1, 0], [1, 0], [0, 0]].every(([p, q]) => inside(x + p * w / 2, y + q * h / 2)));
  }
  spanAt(s, cx, cy, halfMax) {                 // horizontal clearance inside shape s at (cx, cy)
    const k = s.getScreenCTM().inverse().multiply(this.svg.getScreenCTM()), inside = (x) => s.isPointInFill(new DOMPoint(x, cy).matrixTransform(k));
    if (!inside(cx)) return halfMax * 2;
    let lo = 0, hi = halfMax; for (let n = 0; n < 7; n++) { const mid = (lo + hi) / 2; if (inside(cx - mid) && inside(cx + mid)) lo = mid; else hi = mid; }
    return lo * 2;
  }
  near(ms) { this.nav.go(this.area(), ms); }
  defs() {
    const d = el('defs'), p = el('pattern', { id: 'vacant-hatch', width: 9, height: 9, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' });
    p.append(el('rect', { width: 9, height: 9, class: 'hatch-bg' }), el('line', { x1: 0, y1: 0, x2: 0, y2: 9, class: 'hatch-line' })); d.append(p); this.svg.prepend(d);
  }
  shape(code) { const id = this.links[code]; return id ? this.svg.querySelector('#' + CSS.escape(id)) : null; }
  bind() {
    for (const code of Object.keys(this.links)) {
      const s = this.shape(code); if (!s) continue;
      s.classList.add('unit'); s.dataset.code = code; s.setAttribute('tabindex', '0'); s.setAttribute('role', 'button');
      s.addEventListener('click', () => this.onPick(code)); s.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.onPick(code); } });
      s.addEventListener('pointermove', (e) => this.onHover(code, e)); s.addEventListener('pointerleave', () => this.onHover(null)); s.addEventListener('focus', () => this.onHover(code, null, s)); s.addEventListener('blur', () => this.onHover(null));
    }
  }
  box(s) { return boxIn(this.svg, s); }
  copy(s, name, width) {                       // the same shape once more, for a frame above the neighbours
    const m = this.svg.getScreenCTM().inverse().multiply(s.getScreenCTM()), c = s.cloneNode(false); for (const a of [...c.attributes]) if (!['d', 'points', 'x', 'y', 'width', 'height', 'rx', 'ry', 'cx', 'cy', 'r'].includes(a.name)) c.removeAttribute(a.name);
    c.setAttribute('class', name); c.setAttribute('transform', `matrix(${m.a} ${m.b} ${m.c} ${m.d} ${m.e} ${m.f})`); c.style.strokeWidth = String(width); return c;
  }
  raise(s, scale, alarm) {                            // the chosen unit is drawn again above its neighbours, with a white frame and a soft shadow
    this.picked.replaceChildren(); if (!s) return;
    const b = this.box(s), minDim = Math.min(b.w, b.h) / scale, edgeW = Math.max(3.5, Math.min(7, minDim * .14)), faceW = Math.max(1.5, Math.min(3, edgeW * .42));
    for (const name of ['edge', 'face']) { const c = this.copy(s, name, name === 'edge' ? edgeW : faceW); if (name === 'edge' && alarm) c.style.stroke = '#d3191c'; if (name === 'face') c.style.fill = s.style.fill; this.picked.append(c); }
    this.picked.style.filter = `drop-shadow(0 ${1.5 * scale}px ${3.5 * scale}px rgba(11, 22, 32, .38))`;
  }
  // view(code) returns { fill, ink, icon, lines: [strong, small], label, alarm }. alarm: a red frame that pulses
  paint(view, selected, flash = new Set()) {
    this.last = [view, selected]; if (!this.labels) return; this.labels.replaceChildren(); this.alarms.replaceChildren(); const scale = 1 / (this.svg.getScreenCTM()?.a || 1);       // label sizes are in screen pixels
    let chosen = null, chosenAlarm = false;
    for (const code of Object.keys(this.links)) {
      const s = this.shape(code); if (!s) continue; const v = view(code); if (v && code === selected) { chosen = s; chosenAlarm = v.alarm; } if (!v) { s.style.fill = ''; continue; }
      s.style.fill = v.fill; s.classList.toggle('selected', code === selected); s.setAttribute('aria-label', v.label); s.setAttribute('aria-pressed', String(code === selected)); if (v.alarm) this.alarms.append(this.copy(s, 'ring', 4));
      if (flash.has(code)) { s.classList.remove('flash'); void s.getBoundingClientRect(); s.classList.add('flash'); }
      const b = this.box(s), w = b.w / scale, h = b.h / scale; if (w < 22 || h < 16) continue;
      const chars = Math.max(2, v.lines[0].length), baseSz = Math.min(17.5, Math.max(9.5, (w - 6) / (chars * .66)), h * .44), subSz = h >= 64 ? 11.5 : 10.5, step = subSz + 3;
      const useLogo = !!(v.logo && w >= 40 && h >= 44), logoH = useLogo ? Math.min(20, Math.max(14, h * .3)) : 0;
      const maxN = w >= 36 && h >= 42 ? (h >= 82 ? 2 : 1) : 0;
      let size = baseSz, small = [], mark = false, showLogo = false, tall = size, at = null;
      const tries = [];
      for (let n = maxN; n >= 0; n--) {
        if (useLogo && n >= 1) {
          if (h >= (n === 2 ? 98 : 74)) tries.push([n, true, true, baseSz]);
          tries.push([n, false, true, baseSz]);
        }
        if (h >= (n === 2 ? 96 : n === 1 ? 68 : 48)) tries.push([n, true, false, baseSz]);
        tries.push([n, false, false, baseSz]);
      }
      tries.push([0, false, false, Math.max(8.5, baseSz * .78)]);
      for (const [n, mk, lg, sz] of tries) {
        const extraH = lg ? (logoH + 4 + (n > 1 ? (n - 1) * step : 0)) : n * step;
        const tH = (mk ? 17 : 0) + sz + extraH, reqW = Math.min(w - 4, Math.max(sz * chars * .58, lg ? Math.min(w - 6, 36) : n ? Math.min(w - 6, 40) : 0));
        const p = this.spot(s, b, reqW * scale, tH * scale);
        if (p) { at = p; small = v.lines.slice(1, n + 1); mark = mk; showLogo = lg; size = sz; tall = tH; break; }
      }
      if (!at) { at = this.spot(s, b, 2 * scale, 2 * scale) || [b.x + b.w / 2, b.y + b.h / 2]; size = Math.max(8.5, baseSz * .78); tall = size; }
      const [cx, cy] = at, availW = Math.max(18, Math.min(w - 6, this.spanAt(s, cx, cy, b.w / 2) / scale - 4));
      let y = -tall / 2;
      const g = el('g', { transform: `translate(${cx} ${cy}) scale(${scale})`, fill: v.ink, stroke: 'none' }), put = (t, y, px, bold) => { const x = el('text', { y, 'text-anchor': 'middle', 'font-size': px, 'font-weight': bold ? 700 : 400 }); x.textContent = t; g.append(x); return x; };
      this.labels.append(g);
      if (mark) { g.append(el('path', { d: ICONS[v.icon], transform: `translate(-7 ${y}) scale(.85)`, fill: 'none', stroke: v.ink, 'stroke-width': 2.4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })); y += 17; }
      const title = put(v.lines[0], y += size * .82, size, true); y += size * .18;
      if (title.getComputedTextLength() > availW && size > 8.5) title.setAttribute('font-size', String(Math.max(8.5, size * availW / title.getComputedTextLength())));
      const rest = showLogo ? small.slice(1) : small;
      if (showLogo) {
        const bw = Math.min(availW, Math.max(28, logoH * 2.1)), bh = logoH, bx = -bw / 2, by = y + 3;
        g.append(el('rect', { x: bx, y: by, width: bw, height: bh, rx: 3.5, fill: '#fff', stroke: 'rgba(18,58,92,.22)', 'stroke-width': 0.8 }));
        g.append(el('image', { href: v.logo, x: bx + 2.5, y: by + 1.5, width: bw - 5, height: bh - 3, preserveAspectRatio: 'xMidYMid meet' }));
        y += bh + 5;
      }
      for (const t of rest) { const x = put(t, y += subSz + 2, subSz); y += 1; let s2 = t; while (x.getComputedTextLength() > availW && s2.length > 2) { s2 = s2.slice(0, -1); x.textContent = s2.trimEnd() + '…'; } }
    }
    this.raise(chosen, scale, chosenAlarm);
  }
}

// links shapes to units by themselves: data-unit, then an id that holds the unit number, then a number written inside the shape
export function autoLink(svg, codes) {
  const links = {}, used = new Set(), short = (c) => c.split('-').pop(), shapes = [...svg.querySelectorAll(SHAPES)].filter((s) => !s.closest('defs,clipPath,mask,pattern,symbol'));
  const take = (c, s) => { if (s && !links[c] && !used.has(s.id)) { links[c] = s.id; used.add(s.id); } };
  for (const c of codes) take(c, shapes.find((s) => s.dataset?.unit === c));
  for (const c of codes) take(c, shapes.find((s) => (s.id.match(/[A-Za-z]*\d+[A-Za-z]?/g) || []).includes(short(c)) && !/^shape-/.test(s.id)));
  const area = (r) => r.width * r.height, boxes = shapes.map((s) => ({ s, r: s.getBoundingClientRect() })).filter((x) => area(x.r) > 30).sort((a, b) => area(a.r) - area(b.r));
  for (const t of svg.querySelectorAll('text')) { const c = codes.find((x) => short(x) === t.textContent.trim()); if (!c) continue; const r = t.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; take(c, boxes.find((b) => b.r.left <= x && x <= b.r.right && b.r.top <= y && y <= b.r.bottom && area(b.r) > area(r))?.s); }
  return links;
}
