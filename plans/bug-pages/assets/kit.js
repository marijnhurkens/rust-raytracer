/* Shared helpers for the bug pages. Classic script, no modules, so pages open from file://.
   Everything lives on the global `kit`. */
const kit = (() => {
  const BUGS = [
    [1, '01-sphere-light-distance', 'Sphere lights ignore distance', 'Lights'],
    [2, '02-environment-pdf', 'Environment light pdf is wrong', 'Lights'],
    [3, '03-double-counted-mirrors', 'Lights in mirrors are counted twice', 'BSDFs'],
    [4, '04-specular-pdf', 'Smooth materials lose most of their diffuse light', 'BSDFs'],
    [5, '05-rough-glass-light-sampling', 'Light sampling through rough glass is always zero', 'BSDFs'],
    [6, '06-xyz-multiplication', 'Colours are multiplied in XYZ', 'Colour'],
    [7, '07-distant-light-sky', 'Distant light makes the whole sky glow', 'Lights'],
    [8, '08-skewed-area-light', 'Skewed area lights are hit in the wrong place', 'Lights'],
    [9, '09-shadow-terminator', 'Shadow terminator fix is inverted for OBJ meshes', 'Geometry and camera'],
    [10, '10-radiance-scaling', 'Smooth and rough glass scale radiance differently', 'BSDFs'],
    [11, '11-sin2theta-nan', 'Rounding can produce NaN in the microfacet code', 'BSDFs'],
    [12, '12-aspect-ratio', 'Non-square images are stretched', 'Geometry and camera'],
    [13, '13-lobe-index', 'Wrong lobe is sampled when some are filtered out', 'BSDFs'],
    [14, '14-oren-nayar-degrees', 'Oren-Nayar takes degrees as radians', 'BSDFs'],
  ];
  const $ = s => typeof s === 'string' ? document.querySelector(s) : s;
  const el = (tag, attrs = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) k in e && k !== 'list' ? (e[k] = v) : e.setAttribute(k, v);
    e.append(...kids); return e;
  };
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;

  /* ---------- vectors: plain [x,y,z] arrays ---------- */
  const V = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    had: (a, b) => [a[0] * b[0], a[1] * b[1], a[2] * b[2]],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    len: a => Math.hypot(a[0], a[1], a[2]),
    norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  };
  /* seeded rng in [0,1): same picture on every load */
  const rng = (seed = 1) => () => {
    seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  /* ---------- colours: theme tokens for canvas ---------- */
  const NAMES = ['page', 'surface', 'sunken', 'ink', 'ink-2', 'rule', 'grid', 'got', 'want', 'third', 'light', 'solid'];
  const colors = () => {
    const s = getComputedStyle(document.documentElement), c = {};
    for (const n of NAMES) c[n.replace('-', '')] = s.getPropertyValue('--' + n).trim();
    return c; // page surface sunken ink ink2 rule grid got want third light solid
  };

  /* ---------- drawing canvas. draw(ctx, w, h, c) in CSS pixels. Returns redraw(). ---------- */
  const canvas = (sel, height, draw) => {
    const cv = $(sel), ctx = cv.getContext('2d'); let queued = false;
    const paint = () => {
      queued = false;
      const w = cv.clientWidth, h = typeof height === 'function' ? height(w) : height, d = window.devicePixelRatio || 1;
      if (!w) return;
      cv.style.height = h + 'px';
      if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
      ctx.setTransform(d, 0, 0, d, 0, 0); ctx.clearRect(0, 0, w, h);
      ctx.font = '14px system-ui, sans-serif'; ctx.lineWidth = 2; ctx.lineCap = ctx.lineJoin = 'round';
      ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.globalAlpha = 1; ctx.setLineDash([]);
      draw(ctx, w, h, colors());
    };
    const redraw = () => { if (!queued) { queued = true; requestAnimationFrame(paint); } };
    new ResizeObserver(redraw).observe(cv);
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', redraw);
    redraw(); return redraw;
  };
  /* primitives */
  const line = (ctx, x1, y1, x2, y2, col, width = 2, dash = []) => {
    ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = width; ctx.setLineDash(dash);
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.restore();
  };
  const arrow = (ctx, x1, y1, x2, y2, col, width = 2, dash = []) => {
    const a = Math.atan2(y2 - y1, x2 - x1), L = Math.hypot(x2 - x1, y2 - y1); if (L < 1) return;
    const s = Math.min(5 + width * 2, L);
    line(ctx, x1, y1, x2 - Math.cos(a) * s * 0.7, y2 - Math.sin(a) * s * 0.7, col, width, dash);
    ctx.save(); ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - s * Math.cos(a - 0.42), y2 - s * Math.sin(a - 0.42));
    ctx.lineTo(x2 - s * Math.cos(a + 0.42), y2 - s * Math.sin(a + 0.42)); ctx.closePath(); ctx.fill(); ctx.restore();
  };
  const dot = (ctx, x, y, r, col, ring) => {
    ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = col; ctx.fill();
    if (ring) { ctx.strokeStyle = ring; ctx.lineWidth = 2; ctx.stroke(); } ctx.restore();
  };
  /* text with a halo in `halo` so it stays legible over lines; kept inside the canvas horizontally */
  const text = (ctx, s, x, y, col, { align = 'left', size = 14, weight = 400, halo } = {}) => {
    ctx.save(); ctx.font = `${weight} ${size}px system-ui, sans-serif`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    const w = ctx.measureText(s).width, W = ctx.canvas.clientWidth;
    x = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
    x = Math.max(2, Math.min(W - w - 2, x));
    if (halo) { ctx.strokeStyle = halo; ctx.lineWidth = 4; ctx.strokeText(s, x, y); }
    ctx.fillStyle = col; ctx.fillText(s, x, y); ctx.restore();
  };

  /* ---------- pixel image. shade(px, py, w, h) -> LINEAR rgb [r,g,b]. Returns render(). ----------
     Renders in time slices, so sliders stay responsive; a new render() cancels the old one. */
  const toSRGB = x => { x = clamp(x); return x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055; };
  const toLinear = x => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  const css = rgb => `rgb(${rgb.map(v => Math.round(255 * toSRGB(v))).join(' ')})`; // linear -> css colour
  const image = (sel, w, h, shade, { pixelated = false } = {}) => {
    const cv = $(sel); cv.width = w; cv.height = h; cv.style.aspectRatio = `${w} / ${h}`; cv.style.borderRadius = '6px';
    if (pixelated) cv.style.imageRendering = 'pixelated';
    const ctx = cv.getContext('2d'), img = ctx.createImageData(w, h); let run = 0;
    const render = () => {
      const id = ++run; let y = 0;
      const step = () => {
        if (id !== run) return;
        const t0 = performance.now(), y0 = y;
        while (y < h && performance.now() - t0 < 12) {
          for (let x = 0; x < w; x++) {
            const p = shade(x, y, w, h), o = 4 * (y * w + x);
            img.data[o] = 255 * toSRGB(p[0]) + .5; img.data[o + 1] = 255 * toSRGB(p[1]) + .5; img.data[o + 2] = 255 * toSRGB(p[2]) + .5; img.data[o + 3] = 255;
          }
          y++;
        }
        ctx.putImageData(img, 0, 0, 0, y0, w, y - y0);
        if (y < h) requestAnimationFrame(step);
      };
      step();
    };
    render(); return render;
  };

  /* ---------- controls ---------- */
  /* slider('#ctl', {label,min,max,step,value,fmt,on}) -> {get value, set(v)}. `on` fires on input, not on creation. */
  const slider = (mount, { label, min, max, step = 'any', value, fmt = v => v, on = () => { } }) => {
    const out = el('output', {}, String(fmt(value)));
    const inp = el('input', { type: 'range' }); inp.min = min; inp.max = max; inp.step = step; inp.value = value;
    inp.setAttribute('aria-label', label);
    const sync = () => { out.textContent = fmt(+inp.value); inp.setAttribute('aria-valuetext', out.textContent); };
    sync(); inp.addEventListener('input', () => { sync(); on(+inp.value); });
    $(mount).append(el('label', { className: 'ctl' }, el('span', { className: 'row' }, el('span', {}, label), out), inp));
    return { get value() { return +inp.value; }, set(v) { inp.value = v; sync(); on(+inp.value); } };
  };
  /* choice('#ctl', {label, options:[[value,text],...], value, on}) -> {get value, set(v)} */
  const choice = (mount, { label, options, value, on = () => { } }) => {
    const seg = el('div', { className: 'seg' }); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', label);
    const btns = options.map(([v, t]) => { const b = el('button', { type: 'button' }, t); b.onclick = () => set(v); seg.append(b); return [v, b]; });
    const paint = () => btns.forEach(([v, b]) => b.setAttribute('aria-pressed', v === value));
    const set = v => { value = v; paint(); on(v); };
    paint(); $(mount).append(seg); return { get value() { return value; }, set };
  };
  const button = (mount, label, on) => { const b = el('button', { type: 'button', className: 'act' }, label); b.onclick = on; $(mount).append(b); return b; };
  /* readout('#reads', 'Label', 'got'|'want'|'third'|'light'|null) -> set(text) */
  const readout = (mount, label, key) => {
    const v = el('span', { className: 'v' }), k = el('span', { className: 'k' });
    if (key) k.append(el('i', { className: 'key ' + key })); k.append(label);
    $(mount).append(el('div', { className: 'read' }, k, v)); return s => { v.textContent = s; };
  };
  /* drag('#cv', (x, y, phase) => ...): pointer position in CSS px while dragging; phase 'down' | 'move' */
  const drag = (sel, on) => {
    const cv = $(sel); cv.classList.add('draggable'); let live = false;
    const at = (e, p) => { const r = cv.getBoundingClientRect(); on(e.clientX - r.left, e.clientY - r.top, p); };
    cv.addEventListener('pointerdown', e => { live = true; cv.setPointerCapture(e.pointerId); at(e, 'down'); });
    cv.addEventListener('pointermove', e => live && at(e, 'move'));
    for (const n of ['pointerup', 'pointercancel']) cv.addEventListener(n, () => { live = false; });
  };

  /* ---------- line chart with crosshair tooltip ----------
     lineChart('#cv', () => ({ x:[min,max], y:[min,max], xLabel, yLabel, xTicks:[..], yTicks:[..], xLog, yLog,
       xFmt, yFmt, series:[{name, key:'got'|'want'|'third', f:x=>y} or {name,key,pts:[[x,y],..]}],
       marker: x (optional vertical marker, e.g. the slider value) })) -> redraw()
     Put a .legend with .key swatches above the canvas for 2+ series. */
  let tip;
  const lineChart = (sel, get, height = 260) => {
    const cv = $(sel); let hover = null;
    const M = { l: 58, r: 16, t: 26, b: 44 };
    const scale = (v, [a, b], log) => log ? Math.log(v / a) / Math.log(b / a) : (v - a) / (b - a);
    const unscale = (t, [a, b], log) => log ? a * (b / a) ** t : a + (b - a) * t;
    const val = (s, x) => {
      if (s.f) return s.f(x); const p = s.pts;
      if (x <= p[0][0]) return p[0][1];
      for (let i = 1; i < p.length; i++) if (x <= p[i][0]) return lerp(p[i - 1][1], p[i][1], (x - p[i - 1][0]) / (p[i][0] - p[i - 1][0] || 1));
      return p[p.length - 1][1];
    };
    const redraw = canvas(cv, height, (ctx, w, h, c) => {
      const o = get(), pw = w - M.l - M.r, ph = h - M.t - M.b, xF = o.xFmt || String, yF = o.yFmt || String;
      const X = v => M.l + pw * scale(v, o.x, o.xLog), Y = v => M.t + ph * (1 - scale(v, o.y, o.yLog));
      for (const t of o.yTicks) { line(ctx, M.l, Y(t), w - M.r, Y(t), c.grid, 1); text(ctx, yF(t), M.l - 8, Y(t), c.ink2, { align: 'right', size: 13 }); }
      for (const t of o.xTicks) text(ctx, xF(t), X(t), h - M.b + 14, c.ink2, { align: 'center', size: 13 });
      line(ctx, M.l, M.t + ph, w - M.r, M.t + ph, c.rule, 1);
      text(ctx, o.yLabel, 2, 9, c.ink2, { size: 13 }); text(ctx, o.xLabel, M.l + pw / 2, h - 9, c.ink2, { align: 'center', size: 13 });
      if (o.marker != null) line(ctx, X(o.marker), M.t, X(o.marker), M.t + ph, c.ink2, 1.5, [6, 4]);
      ctx.save(); ctx.beginPath(); ctx.rect(M.l, M.t - 3, pw + 3, ph + 6); ctx.clip();
      for (const s of o.series) {
        ctx.strokeStyle = c[s.key]; ctx.lineWidth = 2; ctx.beginPath(); let pen = false;
        for (let i = 0; i <= 200; i++) {
          const x = unscale(i / 200, o.x, o.xLog), y = val(s, x);
          if (!isFinite(y)) { pen = false; continue; }
          pen ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y)); pen = true;
        }
        ctx.stroke();
      }
      ctx.restore();
      const at = hover ? unscale(clamp((hover.x - M.l) / pw), o.x, o.xLog) : o.marker;
      if (hover) line(ctx, X(at), M.t, X(at), M.t + ph, c.ink2, 1);
      if (at != null) for (const s of o.series) { const y = val(s, at), py = Y(y); if (isFinite(py) && py >= M.t - 1 && py <= M.t + ph + 1) dot(ctx, X(at), py, 4.5, c[s.key], c.surface); }
      if (hover) {
        tip ||= document.body.appendChild(el('div', { className: 'tip', hidden: true }));
        tip.replaceChildren(el('div', {}, `${o.xLabel}: ${xF(at)}`), ...o.series.map(s => { const d = el('div', {}, el('i', { className: 'key ' + s.key }), ` ${s.name}: ${yF(val(s, at))}`); return d; }));
        tip.hidden = false; const r = tip.getBoundingClientRect();
        tip.style.left = Math.min(innerWidth - r.width - 8, hover.cx + 14) + 'px'; tip.style.top = Math.max(8, hover.cy - r.height - 12) + 'px';
      }
    });
    cv.addEventListener('pointermove', e => { const r = cv.getBoundingClientRect(); hover = { x: e.clientX - r.left, cx: e.clientX, cy: e.clientY }; redraw(); });
    cv.addEventListener('pointerleave', () => { hover = null; if (tip) tip.hidden = true; redraw(); });
    return redraw;
  };

  /* ---------- page(n): top and bottom navigation; call once, first ---------- */
  const page = n => {
    const i = BUGS.findIndex(b => b[0] === n), link = (b, t) => el('a', { href: b[1] + '.html' }, t);
    const top = el('nav', { className: 'nav' }, el('a', { href: 'index.html' }, 'All bugs'), el('span', { className: 'where' }, `Bug ${n} of ${BUGS.length}`));
    const foot = el('nav', { className: 'nav foot' });
    if (i > 0) foot.append(link(BUGS[i - 1], '← ' + BUGS[i - 1][2]));
    foot.append(el('span', { className: 'grow' }));
    if (i < BUGS.length - 1) foot.append(link(BUGS[i + 1], BUGS[i + 1][2] + ' →'));
    const m = document.querySelector('main'); m.prepend(top); m.append(foot);
  };
  const f = (x, d = 3) => Number(x).toFixed(d);
  return { BUGS, $, el, clamp, lerp, V, rng, colors, canvas, line, arrow, dot, text, toSRGB, toLinear, css, image, slider, choice, button, readout, drag, lineChart, page, f };
})();
