/* lesson.js — runs an HTML lesson deck. See PLAN.md.
   Stage 1: fixed 1600×1000 stage, scaling, slide navigation.
   Stage 2: toolbar, pen, first-contact-only, ink per slide with undo/redo.
   Stage 3: ink saved to the laptop (IndexedDB) per lesson, ⋯ menu, clear slide / clear all, save as picture.
   Stage 4: highlighter, eraser, select/lasso, Group mode, text boxes.
   Stage 5: whiteboard slides — infinite canvas, Hand, zoom, Home, Fit all, templates, pop-up New whiteboard.
   Stage 7: step reveal (.step), reveal buttons (data-reveal), jump links (data-goto), lesson:slide event. See DECK-SPEC.md.
   Later: eraser sizes and Clear page in the eraser pop-up; countdown timer (⋯ menu), shown in the top corner away from the toolbar.
   Shapes tool: lines, arrows, shapes, callouts and flowchart boxes, drawn by dragging; callouts and boxes open a text box inside.
   Tidy shapes: a switch that turns shapes sketched with the pen into neat ones. */
(function () {
  'use strict';
  var W = 1600, H = 1000;
  var WHEEL_GAP = 400;   // ms the wheel must be still before it can change slide again
  var LONG_PRESS = 500;  // ms holding Undo before it does Redo
  var MIN_STEP = 3;      // screen-stage px; closer touch points are dropped to remove jitter. Raise for smoother, lower for more detail.
  var SAVE_DELAY = 500;  // ms after the last change before ink is written to storage
  var ERASE_SIZES = [16, 32, 56]; // eraser radius, stage px: medium, large, extra large
  var TIMER_PRESETS = [1, 2, 3, 5, 10]; // minutes
  var GRAB = 40;         // how close (stage px) a touch must be to a handle
  var HL_SIZE = 30, HL_ALPHA = 0.4;
  var TEXT_SIZE = 64;    // default text size, stage px
  var ZOOM_STEP = 1.25, ZOOM_MIN = 0.1, ZOOM_MAX = 8;
  var GRID = 50;         // grid template square size
  var LINE_SET = 180;    // handwriting-lines template: one set of lines every 180px
  var LINE_GAP = 100;    // lines template: plain ruled lines this far apart
  var ZOOM_MS = 300;     // how long zoom, Home and Fit all take to glide
  var BTN = 48;          // toolbar button size, px (chosen on the board; the plan first said 64)
  var COLOURS = ['#000000', '#1f5fd6', '#d62828', '#2a9d3a', '#f08c00', '#7b2cbf', '#ffffff'];
  var BOARDS = [['#ffffff', 'White'], ['#fbf6e9', 'Cream'], ['#eaf3fb', 'Pale blue'], ['#edf7ec', 'Pale green'],
                ['#2f4f3a', 'Chalkboard'], ['#1f2328', 'Blackboard']];
  var DARK_BOARDS = ['#2f4f3a', '#1f2328']; // on these, lines turn pale and black pen switches to white
  var SIZES = [4, 8, 16]; // pen thickness in stage pixels
  var HL_COLOURS = ['#ffe600', '#4be04b', '#ff5fc8'];
  var SHAPE_TAP = 20;       // screen px: a drag shorter than this is a tap, which places a shape at its usual size
  var SHAPE_BOX = [260, 170]; // that usual size, screen px (circles, triangles and stars are square)
  var SNAP = 6;             // degrees: lines this close to flat, upright or 45° snap to it
  var FONTS = {
    sans: '"Segoe UI", Arial, sans-serif',
    serif: 'Georgia, "Times New Roman", serif',
    rounded: '"Arial Rounded MT Bold", "Comic Sans MS", sans-serif'
  };
  // Template objects, placed once and movable. Drawn in their own units, then scaled by the item's s,
  // in the stroke/fill colour drawObj sets (dark, or pale on a dark board).
  var OBJECTS = {
    'ten-frame': { w: 600, h: 240, draw: function (c) {
      c.lineWidth = 6;
      for (var r = 0; r < 2; r++) for (var k = 0; k < 5; k++) c.strokeRect(k * 120, r * 120, 120, 120);
    } },
    'number-line': { w: 1300, h: 150, draw: function (c) {
      c.lineWidth = 5;
      c.beginPath();
      c.moveTo(20, 50); c.lineTo(1280, 50);
      c.moveTo(42, 34); c.lineTo(20, 50); c.lineTo(42, 66);
      c.moveTo(1258, 34); c.lineTo(1280, 50); c.lineTo(1258, 66);
      for (var i = 0; i <= 10; i++) { c.moveTo(50 + i * 120, 28); c.lineTo(50 + i * 120, 72); }
      c.stroke();
      c.font = '44px ' + FONTS.sans; c.textAlign = 'center'; c.textBaseline = 'top';
      for (i = 0; i <= 10; i++) c.fillText(i, 50 + i * 120, 84);
    } },
    'hundred-chart': { w: 700, h: 700, draw: function (c) {
      c.lineWidth = 3;
      c.font = '30px ' + FONTS.sans; c.textAlign = 'center'; c.textBaseline = 'middle';
      for (var n = 0; n < 100; n++) {
        var x = n % 10 * 70, y = Math.floor(n / 10) * 70;
        c.strokeRect(x, y, 70, 70);
        c.fillText(n + 1, x + 35, y + 37);
      }
    } }
  };
  var LESSON = document.documentElement.getAttribute('data-lesson') || location.pathname;

  var css = document.createElement('style');
  css.textContent =
    'html,body{margin:0;height:100%;overflow:hidden;background:#000}' +
    '.lj-stage{position:absolute;left:0;top:0;width:' + W + 'px;height:' + H + 'px;transform-origin:0 0;overflow:hidden;background:#fff}' +
    '.lj-stage>.slide{position:absolute;inset:0;width:' + W + 'px;height:' + H + 'px;box-sizing:border-box;margin:0}' +
    '.lj-stage>.slide:not(.lj-current){display:none!important}' +
    '.lj-stage .step:not(.lj-shown){visibility:hidden}' +
    '.lj-stage.lj-inking{touch-action:none;user-select:none;-webkit-user-select:none}' +
    '.lj-ink,.lj-texts{position:absolute;left:0;top:0;width:' + W + 'px;height:' + H + 'px;pointer-events:none;z-index:2147483000;transform-origin:0 0}' +
    '.lj-text{position:absolute;white-space:pre;line-height:1.2;margin:0;padding:0;outline:none;min-width:8px;user-select:text;-webkit-user-select:text}' +
    '.lj-text.lj-editing{pointer-events:auto;outline:3px dashed #2f6fe0;outline-offset:6px}' +
    '.lj-stage.lj-texting{cursor:text}' +
    '.lj-stage.lj-panning{cursor:grab}' +
    // Toolbar: white capsules with a soft shadow ("design C" from ui-options.html).
    '.lj-bar{position:fixed;left:16px;bottom:16px;display:flex;flex-direction:column;align-items:flex-start;gap:10px;z-index:2147483001;' +
    'pointer-events:none;--b:' + BTN + 'px;font-family:"Segoe UI",system-ui,sans-serif;color:#1c1c1e}' +
    '.lj-bar *{box-sizing:border-box}' +
    '.lj-bar.lj-right{left:auto;right:16px;align-items:flex-end}' +
    '.lj-bar:not(.lj-board) [data-wb],.lj-bar:not(.lj-popup) [data-popup]{display:none!important}' +
    '.lj-cap,.lj-pop,.lj-timer{pointer-events:auto;background:#fff;box-shadow:0 8px 28px rgba(0,0,0,.18),0 0 0 1px rgba(0,0,0,.05)}' +
    '.lj-cap{display:flex;flex-direction:column;gap:2px;padding:6px;border-radius:calc(var(--b) / 2 + 6px)}' +
    '.lj-tools{display:none}.lj-open .lj-tools{display:flex}' +
    '.lj-nav{flex-direction:row}.lj-bar:not(.lj-open) .lj-nav [data-wb]{display:none!important}' +
    '.lj-btn{position:relative;width:var(--b);height:var(--b);border:0;border-radius:50%;padding:0;background:transparent;color:inherit;' +
    'display:flex;align-items:center;justify-content:center;cursor:pointer;touch-action:manipulation;transition:background .15s,color .15s}' +
    '.lj-btn svg{width:calc(var(--b) * .5);height:calc(var(--b) * .5)}' +
    '.lj-btn:disabled{opacity:.3;cursor:default}' +
    '.lj-btn.lj-on{background:#dceaff;color:#0a64d8}' +
    '.lj-fab{width:calc(var(--b) + 12px);height:calc(var(--b) + 12px)}' +
    '.lj-fab.lj-on{background:#0a64d8;color:#fff}' +
    '.lj-badge{position:absolute;right:16%;bottom:16%;width:22%;height:22%;border-radius:50%;box-shadow:0 0 0 2px #fff,0 0 0 3px rgba(0,0,0,.15)}' +
    '.lj-sep{align-self:stretch;height:1px;margin:4px 10px;background:currentColor;opacity:.14}' +
    '.lj-nav .lj-sep{width:1px;height:auto;margin:10px 4px}' +
    '.lj-wrap{position:relative;display:flex}' +
    // Pop-up cards open beside the column (or on its left when flipped), bottom-aligned with their button.
    '.lj-pop{display:none;position:absolute;z-index:1;left:calc(100% + 20px);bottom:-6px;padding:14px;gap:10px;border-radius:22px}' +
    '.lj-right .lj-pop{left:auto;right:calc(100% + 20px)}' +
    '.lj-pop.lj-show{display:grid}' +
    '.lj-pop h4{grid-column:1/-1;margin:0 4px;font-size:12px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:#6e6e73}' +
    '.lj-opts{grid-template-columns:repeat(7,40px)}' +
    '.lj-hlopts{grid-template-columns:repeat(3,40px)}' +
    '.lj-fonts{grid-template-columns:repeat(3,auto)}' +
    // The shapes pop-up is tall, so it opens downwards from the top of its button.
    '.lj-shapes{grid-template-columns:repeat(7,56px);bottom:auto;top:-6px}' +
    '.lj-shapes .lj-chip{width:56px;height:56px;min-width:0;padding:0}' +
    '.lj-shapes .lj-chip svg{width:32px;height:32px}' +
    '.lj-sw{width:40px;height:40px;border-radius:50%;border:0;padding:0;cursor:pointer;box-shadow:inset 0 0 0 1px rgba(0,0,0,.15)}' +
    '.lj-sw.lj-on{box-shadow:0 0 0 3px #fff,0 0 0 6px #0a64d8}' +
    '.lj-row{grid-column:1/-1;display:flex;gap:8px}' +
    '.lj-chip{height:44px;min-width:56px;border:0;border-radius:12px;background:#eef1f5;color:inherit;cursor:pointer;' +
    'display:flex;align-items:center;justify-content:center;font-size:20px;padding:0 12px}' +
    '.lj-chip i{display:block;border-radius:50%;background:currentColor}' +
    '.lj-chip.lj-on{background:#0a64d8;color:#fff}' +
    '.lj-menu{width:340px;padding:8px;gap:0}' +
    '.lj-mi{display:flex;align-items:center;gap:14px;width:100%;height:48px;padding:0 14px;border:0;border-radius:12px;background:transparent;' +
    'color:inherit;font-size:19px;cursor:pointer;text-align:left;white-space:nowrap}' +
    '.lj-mi svg{width:22px;height:22px;flex:none}' +
    '.lj-mi:hover{background:#f2f4f7}' +
    '.lj-mi.lj-on{background:#dceaff;color:#0a64d8}' +
    '.lj-mi.lj-danger{color:#d70015}' +
    '.lj-menu hr{border:0;height:1px;background:#e5e5ea;margin:6px 10px}' +
    '.lj-sub{display:grid;gap:10px;padding:6px 8px 8px}' +
    // Short screens (a laptop, or a scaled panel): the tools go in two columns, so the column never runs off the top.
    // A pop-up from the column further from the slide opens past the other column.
    '@media (max-height:819px){.lj-open .lj-tools{display:grid;grid-template-columns:auto auto}.lj-tools>.lj-sep{grid-column:1/-1}' +
    '.lj-bar:not(.lj-right) .lj-tools>.lj-far>.lj-pop{left:calc(200% + 22px)}.lj-right .lj-tools>.lj-wrap:not(.lj-far)>.lj-pop{right:calc(200% + 22px)}' +
    '.lj-more{bottom:-150px!important;max-height:calc(100vh - 16px);overflow-y:auto}}' + // the ⋯ menu is tall: start it near the bottom of the screen
    '.lj-seg{display:flex;padding:3px;border-radius:12px;background:#eef1f5}' +
    '.lj-seg button{flex:1;height:38px;border:0;border-radius:9px;background:transparent;color:inherit;font-size:15px;cursor:pointer}' +
    '.lj-seg button.lj-on{background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.2);font-weight:600}' +
    '.lj-boards{display:grid;grid-template-columns:repeat(6,1fr);gap:8px}' +
    '.lj-boards .lj-sw{width:100%;height:auto;aspect-ratio:1;border-radius:12px}' +
    '.lj-sub .lj-row .lj-chip{flex:1;font-size:14px;padding:0 6px}' +
    '.lj-tlen{flex:1.3;display:flex;align-items:center;justify-content:center;font-size:24px;font-weight:600;font-variant-numeric:tabular-nums}' +
    '.lj-sub .lj-row .lj-tgo{flex:1.6;background:#0a64d8;color:#fff;font-size:16px;font-weight:600}' +
    // Countdown timer: top corner, away from the toolbar (top-right, or top-left when the toolbar is flipped right).
    '.lj-timer{position:fixed;top:16px;right:16px;display:none;align-items:center;padding:4px 6px 4px 14px;border-radius:999px}' +
    '.lj-right .lj-timer{right:auto;left:16px}' +
    '.lj-timer.lj-show{display:flex}' +
    '.lj-tt{border:0;background:none;color:inherit;cursor:pointer;padding:0 6px;font:700 64px/1.15 "Segoe UI",system-ui,sans-serif;font-variant-numeric:tabular-nums}' +
    '.lj-timer .lj-btn{width:40px;height:40px;opacity:.55}' +
    '.lj-timer.lj-paused .lj-tt{opacity:.4}' +
    '.lj-timer.lj-done{background:#d70015;color:#fff;animation:lj-flash 1s steps(1) infinite}' +
    '@keyframes lj-flash{50%{background:#fff;color:#d70015}}';
  document.head.appendChild(css);

  // ---------- Stage ----------
  var stage = document.createElement('div');
  stage.className = 'lj-stage';
  var slides = Array.prototype.slice.call(document.querySelectorAll('section.slide'));
  slides.forEach(function (s, i) { s.ljKey = 'd' + i; stage.appendChild(s); }); // storage key; pop-up boards get 'p…'
  document.body.insertBefore(stage, document.body.firstChild);
  function isBoard(s) { return s.hasAttribute('data-whiteboard'); }
  function boardColour(s) { return s.ljColour || BOARDS[0][0]; }
  function isDark(s) { return !!s && isBoard(s) && DARK_BOARDS.indexOf(boardColour(s)) >= 0; }
  function byKey(k) { for (var i = 0; i < slides.length; i++) if (slides[i].ljKey === k) return slides[i]; return null; }

  function layer() {
    var c = document.createElement('canvas');
    c.className = 'lj-ink';
    stage.appendChild(c);
    return c.getContext('2d');
  }
  // Layers, bottom to top: finished ink (and the whiteboard background), text boxes, the live layer
  // (strokes being drawn, lasso, selection box).
  var baseCtx = layer();
  var textLayer = document.createElement('div');
  textLayer.className = 'lj-texts';
  stage.appendChild(textLayer);
  var liveCtx = layer();
  var measure = document.createElement('canvas').getContext('2d');

  function sizeCanvas(ctx, px) {
    ctx.canvas.width = Math.round(W * px);
    ctx.canvas.height = Math.round(H * px);
    ctx.lineCap = ctx.lineJoin = 'round';
  }
  function fit() {
    var k = Math.min(innerWidth / W, innerHeight / H);
    var x = (innerWidth - W * k) / 2, y = (innerHeight - H * k) / 2;
    stage.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + k + ')';
    sizeCanvas(baseCtx, k * (devicePixelRatio || 1));
    sizeCanvas(liveCtx, k * (devicePixelRatio || 1));
    redraw();
    drawLive();
  }

  // ---------- Views ----------
  // Ordinary slides use stage coordinates. A whiteboard slide has a view onto an infinite board:
  // stage point = (board point − (x, y)) × z. Home is { x: 0, y: 0, z: 1 }.
  var HOME = { x: 0, y: 0, z: 1 };
  var views = new Map();
  function viewOf(s) {
    if (!s || !isBoard(s)) return HOME;
    if (!views.has(s)) views.set(s, { x: 0, y: 0, z: 1 });
    return views.get(s);
  }
  function applyView(ctx, v) {
    var px = ctx.canvas.width / W;
    ctx.setTransform(px * v.z, 0, 0, px * v.z, -v.x * v.z * px, -v.y * v.z * px);
  }
  function wipe(ctx) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  }
  function zoomBy(v, f) {
    var z = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, v.z * f));
    var cx = v.x + W / 2 / v.z, cy = v.y + H / 2 / v.z; // keep the middle of the screen still
    return { x: cx - W / 2 / z, y: cy - H / 2 / z, z: z };
  }
  // Glide a board's view to `to`, easing in and out. The middle of the screen moves in a straight line and
  // the zoom changes evenly (geometrically), so nothing seems to swing sideways.
  var anim = null;
  function animateView(s, to) {
    var from = viewOf(s), t0 = performance.now(), me = anim = { s: s, to: to };
    var c0 = [from.x + W / 2 / from.z, from.y + H / 2 / from.z], c1 = [to.x + W / 2 / to.z, to.y + H / 2 / to.z];
    (function frame(now) {
      if (anim !== me) return; // replaced by a newer zoom, or stopped by a touch
      var t = Math.min(1, (now - t0) / ZOOM_MS), e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      var z = from.z * Math.pow(to.z / from.z, e);
      var cx = c0[0] + (c1[0] - c0[0]) * e, cy = c0[1] + (c1[1] - c0[1]) * e;
      views.set(s, t < 1 ? { x: cx - W / 2 / z, y: cy - H / 2 / z, z: z } : to);
      if (s === slides[cur]) { redraw(); drawLive(); }
      if (t < 1) requestAnimationFrame(frame); else anim = null;
    })(t0);
  }
  function fitView(s) { // shows everything on the board, never magnified
    var items = inkOf(s).items;
    if (!items.length) return { x: 0, y: 0, z: 1 };
    var b = items.map(bbox).reduce(function (a, c) {
      return [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[2], c[2]), Math.max(a[3], c[3])];
    });
    var z = Math.max(ZOOM_MIN, Math.min(1, W / (b[2] - b[0] + 80), H / (b[3] - b[1] + 80)));
    return { x: (b[0] + b[2]) / 2 - W / 2 / z, y: (b[1] + b[3]) / 2 - H / 2 / z, z: z };
  }
  function zoomCmd(c) {
    finishEdit();
    var s = slides[cur], v = anim && anim.s === s ? anim.to : viewOf(s); // quick taps build on where it's heading
    if (c === 'in') animateView(s, zoomBy(v, ZOOM_STEP));
    if (c === 'out') animateView(s, zoomBy(v, 1 / ZOOM_STEP));
    if (c === 'home') animateView(s, { x: 0, y: 0, z: 1 });
    if (c === 'fit') animateView(s, fitView(s));
  }

  // ---------- Ink data ----------
  // Per slide: { items: [], undo: [], redo: [] }. Items (whiteboard slides: in board coordinates):
  //   stroke { t: 'pen' | 'hl', c: colour, w: width, p: [x, y, x, y, …] }   (stage 2–3 strokes have no t: treated as pen)
  //          st: 1 marks a straight-edged stroke from the Shapes tool, drawn point to point with no smoothing
  //   text   { t: 'text', x, y, s: size, f: font, c: colour, v: text }
  //   object { t: 'obj', k: 'ten-frame' | 'number-line' | 'hundred-chart', x, y, s: scale }
  // Rule: ink.items is never changed in place — every change makes a new array, so undo just keeps the old arrays.
  var inks = new Map();
  function inkOf(slide) {
    if (!inks.has(slide)) {
      var k = slide.getAttribute('data-whiteboard'); // a planned ten frame etc. starts at Home
      inks.set(slide, { items: OBJECTS[k] ? [newObj(k, HOME)] : [], undo: [], redo: [] });
    }
    return inks.get(slide);
  }
  function newObj(k, v) { // centred in view v, at the size it looks at 100%
    var o = OBJECTS[k], s = 1 / v.z;
    return { t: 'obj', k: k, s: s, x: Math.round(v.x + (W / v.z - o.w * s) / 2), y: Math.round(v.y + (H / v.z - o.h * s) / 2) };
  }
  function commit(ink, items) {
    ink.undo.push(ink.items);
    ink.redo = [];
    ink.items = items;
    changed();
  }
  function changed() { sel = null; redraw(); drawLive(); queueSave(); }

  // ---------- Geometry ----------
  function textLines(it) { return it.v.split('\n'); }
  function bbox(it) {
    if (it.t === 'obj') {
      var ob = OBJECTS[it.k];
      return [it.x, it.y, it.x + ob.w * it.s, it.y + ob.h * it.s];
    }
    if (it.t === 'text') {
      measure.font = it.s + 'px ' + FONTS[it.f];
      var lines = textLines(it), w = 0;
      lines.forEach(function (l) { w = Math.max(w, measure.measureText(l).width); });
      return [it.x, it.y, it.x + w, it.y + lines.length * it.s * 1.2];
    }
    var p = it.p, b = [Infinity, Infinity, -Infinity, -Infinity], h = it.w / 2;
    for (var i = 0; i < p.length; i += 2) {
      b[0] = Math.min(b[0], p[i] - h); b[1] = Math.min(b[1], p[i + 1] - h);
      b[2] = Math.max(b[2], p[i] + h); b[3] = Math.max(b[3], p[i + 1] + h);
    }
    return b;
  }
  function segDist(px, py, ax, ay, bx, by) {
    var dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
    var t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }
  function hits(it, x, y, r) {
    if (!it.p) {
      var b = bbox(it);
      return x > b[0] - r && x < b[2] + r && y > b[1] - r && y < b[3] + r;
    }
    var p = it.p, n = p.length, lim = r + it.w / 2;
    if (n === 2) return Math.hypot(x - p[0], y - p[1]) <= lim;
    for (var i = 0; i < n - 2; i += 2) if (segDist(x, y, p[i], p[i + 1], p[i + 2], p[i + 3]) <= lim) return true;
    return false;
  }
  function inPoly(x, y, poly) { // ray casting; poly is [x, y, x, y, …]
    var inside = false;
    for (var i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) {
      if ((poly[i + 1] > y) !== (poly[j + 1] > y) &&
          x < (poly[j] - poly[i]) * (y - poly[i + 1]) / (poly[j + 1] - poly[i + 1]) + poly[i]) inside = !inside;
    }
    return inside;
  }
  // Scale by k around (ox, oy), then shift by (dx, dy). Returns a new item.
  function transform(it, ox, oy, k, dx, dy) {
    var o = {}, key;
    for (key in it) o[key] = it[key];
    if (it.p) {
      o.w = it.w * k;
      o.p = it.p.map(function (v, i) { return i % 2 ? oy + (v - oy) * k + dy : ox + (v - ox) * k + dx; });
    } else {
      o.x = ox + (it.x - ox) * k + dx; o.y = oy + (it.y - oy) * k + dy; o.s = it.s * k;
    }
    return o;
  }

  // ---------- Drawing ----------
  function drawStroke(ctx, s) {
    var p = s.p, n = p.length, i;
    ctx.globalAlpha = s.t === 'hl' ? HL_ALPHA : 1;
    ctx.strokeStyle = s.c;
    ctx.lineWidth = s.w;
    ctx.beginPath();
    ctx.moveTo(p[0], p[1]);
    if (s.st) { // shapes: sharp corners
      for (i = 2; i < n; i += 2) ctx.lineTo(p[i], p[i + 1]);
      if (n === 2) ctx.lineTo(p[0], p[1]);
      ctx.stroke();
      return;
    }
    // Quadratic curves through the midpoints between points.
    for (i = 2; i < n - 2; i += 2) ctx.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2);
    ctx.lineTo(p[n - 2], p[n - 1]); // a single point becomes a dot (round cap)
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  function drawText(ctx, it) { // for export; on screen, text boxes are DOM elements
    ctx.font = it.s + 'px ' + FONTS[it.f];
    ctx.fillStyle = it.c;
    ctx.textBaseline = 'top';
    textLines(it).forEach(function (l, i) { ctx.fillText(l, it.x, it.y + it.s * (0.1 + 1.2 * i)); });
  }
  function drawObj(ctx, it, fg) {
    ctx.save();
    ctx.translate(it.x, it.y);
    ctx.scale(it.s, it.s);
    ctx.strokeStyle = ctx.fillStyle = fg;
    OBJECTS[it.k].draw(ctx);
    ctx.restore();
  }
  // Objects at the back, then highlighter, then pen ink. fg is the template objects' colour.
  function drawItems(ctx, items, fg) {
    items.forEach(function (it) { if (it.t === 'obj') drawObj(ctx, it, fg); });
    items.forEach(function (it) { if (it.t === 'hl') drawStroke(ctx, it); });
    items.forEach(function (it) { if (it.p && it.t !== 'hl') drawStroke(ctx, it); });
  }
  // Whiteboard paper: lines and grid repeat across the whole board, drawn only where the view can see.
  function drawBg(ctx, s, v) {
    if (!isBoard(s)) return;
    var x0 = v.x, y0 = v.y, x1 = v.x + W / v.z, y1 = v.y + H / v.z, t = s.getAttribute('data-whiteboard'), i;
    var lw = Math.max(2, 1 / v.z); // never thinner than a screen pixel
    var dark = isDark(s), light = dark ? 'rgba(255,255,255,.28)' : '#9cc3ea', strong = dark ? 'rgba(255,255,255,.55)' : '#3d6fb6';
    function line(ax, ay, bx, by, colour, width, dash) {
      ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.setLineDash(dash);
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
    }
    ctx.fillStyle = boardColour(s);
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    if (t === 'grid') {
      var g = dark ? 'rgba(255,255,255,.18)' : '#d3dbe6';
      for (i = Math.floor(x0 / GRID) * GRID; i <= x1; i += GRID) line(i, y0, i, y1, g, lw, []);
      for (i = Math.floor(y0 / GRID) * GRID; i <= y1; i += GRID) line(x0, i, x1, i, g, lw, []);
    }
    if (t === 'lines') {
      for (i = Math.floor(y0 / LINE_GAP) * LINE_GAP; i <= y1; i += LINE_GAP) line(x0, i, x1, i, light, lw, []);
    }
    if (t === 'handwriting-lines') {
      for (i = Math.floor(y0 / LINE_SET) * LINE_SET; i <= y1; i += LINE_SET) {
        line(x0, i + 40, x1, i + 40, light, lw, []);           // top line
        line(x0, i + 85, x1, i + 85, light, lw, [14, 12]);     // dashed middle line
        line(x0, i + 130, x1, i + 130, strong, lw * 1.5, []);  // baseline
      }
    }
    ctx.setLineDash([]);
  }
  function redraw() {
    wipe(baseCtx);
    var s = slides[cur];
    if (!s) return;
    var v = viewOf(s), items = inkOf(s).items;
    applyView(baseCtx, v);
    drawBg(baseCtx, s, v);
    drawItems(baseCtx, items, isDark(s) ? '#f2f2f2' : '#222');
    textLayer.style.transform = 'scale(' + v.z + ') translate(' + -v.x + 'px,' + -v.y + 'px)';
    renderTexts(items);
  }
  function renderTexts(items) {
    Array.prototype.slice.call(textLayer.children).forEach(function (el) { if (!editing || el !== editing.el) el.remove(); });
    items.forEach(function (it) {
      if (it.t !== 'text' || (editing && editing.old === it)) return;
      textLayer.appendChild(textEl(it));
    });
  }
  function textEl(it) {
    var el = document.createElement('div');
    el.className = 'lj-text';
    el.style.left = it.x + 'px';
    el.style.top = it.y + 'px';
    el.style.font = it.s + 'px/1.2 ' + FONTS[it.f];
    el.style.color = it.c;
    el.textContent = it.v;
    return el;
  }

  function selBox(z) {
    var items = inkOf(sel.slide).items, b = [Infinity, Infinity, -Infinity, -Infinity], pad = 12 / z;
    sel.ids.forEach(function (i) {
      var c = bbox(items[i]);
      b = [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[2]), Math.max(b[3], c[3])];
    });
    return [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad];
  }
  function delAt(b, z) { return [b[2], b[1] - 44 / z]; } // kept well away from the resize handle, even on a thin selection
  function drawLive() {
    wipe(liveCtx);
    var slide = slides[cur], v = viewOf(slide), z = v.z, c = liveCtx;
    applyView(c, v);
    function dashed(colour) { c.setLineDash([12 / z, 10 / z]); c.strokeStyle = colour; c.lineWidth = 3 / z; }
    function dot(x, y, r, colour) { c.fillStyle = colour; c.beginPath(); c.arc(x, y, r / z, 0, 7); c.fill(); }
    lives.forEach(function (g) {
      if (g.slide !== slide) return;
      if (g.s) drawStroke(c, g.s);
      if (g.geom) g.geom.strokes.forEach(function (pts) { drawStroke(c, { c: g.c, w: g.w, st: 1, p: flat(pts) }); });
      if (g.kind === 'lasso') {
        dashed('#2f6fe0');
        c.beginPath();
        for (var i = 0; i < g.path.length; i += 2) c.lineTo(g.path[i], g.path[i + 1]);
        c.stroke(); c.setLineDash([]);
      }
      if (g.at) {
        c.strokeStyle = '#888'; c.lineWidth = 2 / z;
        c.beginPath(); c.arc(g.at[0], g.at[1], g.r, 0, 7); c.stroke();
      }
    });
    if (editing && editing.slide === slide) { // resize dot on the box being typed in
      var t = textHandle();
      dot(t[0], t[1], 16, '#2f6fe0');
    }
    if (sel && sel.slide === slide) {
      var b = selBox(z);
      dashed('#2f6fe0');
      c.strokeRect(b[0], b[1], b[2] - b[0], b[3] - b[1]);
      c.setLineDash([]);
      dot(b[2], b[3], 20, '#2f6fe0'); // resize handle, bottom-right
      var d = delAt(b, z);              // delete, above the top-right corner
      dot(d[0], d[1], 24, '#d62828');
      var x = 9 / z;
      c.strokeStyle = '#fff'; c.lineWidth = 5 / z;
      c.beginPath();
      c.moveTo(d[0] - x, d[1] - x); c.lineTo(d[0] + x, d[1] + x);
      c.moveTo(d[0] + x, d[1] - x); c.lineTo(d[0] - x, d[1] + x);
      c.stroke();
    }
  }

  function undo() {
    finishEdit();
    var ink = inkOf(slides[cur]);
    if (ink.undo.length) { ink.redo.push(ink.items); ink.items = ink.undo.pop(); changed(); }
  }
  function redo() {
    finishEdit();
    var ink = inkOf(slides[cur]);
    if (ink.redo.length) { ink.undo.push(ink.items); ink.items = ink.redo.pop(); changed(); }
  }
  function clearSlide() { // keeps template objects; can be undone
    finishEdit();
    var ink = inkOf(slides[cur]), keep = ink.items.filter(function (it) { return it.t === 'obj'; });
    if (keep.length !== ink.items.length) commit(ink, keep);
  }
  function clearAll() {
    finishEdit();
    if (!confirm('Clear all the ink on every slide of this lesson?\nThis can\'t be undone.')) return;
    inks.clear();
    changed();
  }

  // ---------- Pop-up whiteboards ----------
  var popups = []; // [{ id, after: key of the slide it follows }], in the order they were made
  function makeBoard(id) {
    var s = document.createElement('section');
    s.className = 'slide';
    s.setAttribute('data-whiteboard', 'blank');
    s.ljKey = id;
    s.ljPopup = true;
    return s;
  }
  function insertAfter(s, afterKey) {
    var here = slides[cur], a = byKey(afterKey), i = a ? slides.indexOf(a) : slides.length - 1;
    slides[i].after(s);
    slides.splice(i + 1, 0, s);
    if (here) cur = slides.indexOf(here);
    navState();
  }
  function newBoard() {
    finishEdit();
    var id = 'p' + Date.now().toString(36), after = slides[cur].ljKey;
    popups.push({ id: id, after: after });
    insertAfter(makeBoard(id), after);
    go(cur + 1);
    queueSave();
  }
  function deleteBoard() {
    var s = slides[cur];
    if (!s.ljPopup || !confirm('Delete this whiteboard and everything on it?')) return;
    finishEdit();
    var gone = popups.filter(function (p) { return p.id === s.ljKey; })[0];
    popups = popups.filter(function (p) { return p !== gone; });
    popups.forEach(function (p) { if (p.after === gone.id) p.after = gone.after; });
    var i = cur;
    slides.splice(i, 1);
    s.remove();
    inks.delete(s);
    views.delete(s);
    cur = -1;
    go(i - 1);
    queueSave();
  }
  function setBackground(t) {
    slides[cur].setAttribute('data-whiteboard', t);
    redraw();
    showChoices();
    queueSave();
  }
  function setBoardColour(c) {
    slides[cur].ljColour = c;
    matchPen();
    redraw();
    showChoices();
    queueSave();
  }
  // Moving between a light and a dark board swaps a black pen for white (and back). Any other colour is left alone.
  var wasDark = false;
  function matchPen() {
    var d = isDark(slides[cur]);
    if (d === wasDark) return;
    wasDark = d;
    if (d && colour === '#000000') colour = '#ffffff';
    else if (!d && colour === '#ffffff') colour = '#000000';
  }

  // ---------- Storage (IndexedDB on this laptop, one record per lesson) ----------
  // Record: { slides: { key: [item, …] }, bg: { key: template }, colour: { key: board colour }, popups: [{ id, after }] }.
  // Keys: 'd<n>' for the deck's own slides, 'p…' for pop-up boards. (Stage 3–4 records used plain numbers.)
  // Undo history isn't stored.
  var db = new Promise(function (ok, fail) {
    var r = indexedDB.open('lesson.js', 1);
    r.onupgradeneeded = function () { r.result.createObjectStore('ink'); };
    r.onsuccess = function () { ok(r.result); };
    r.onerror = function () { fail(r.error); };
  });
  function idb(mode, fn) {
    return db.then(function (d) {
      return new Promise(function (ok, fail) {
        var tx = d.transaction('ink', mode), req = fn(tx.objectStore('ink'));
        tx.oncomplete = function () { ok(req.result); };
        tx.onerror = tx.onabort = function () { fail(tx.error); };
      });
    });
  }
  var saveTimer = 0, warned = false;
  function storageFailed(e) {
    console.error('lesson.js storage:', e);
    if (!warned) { warned = true; alert('lesson.js: the ink could not be saved on this computer.\n' + e); }
  }
  function save() {
    clearTimeout(saveTimer);
    saveTimer = 0;
    var rec = { slides: {}, bg: {}, colour: {}, popups: popups };
    slides.forEach(function (s) {
      var ink = inks.get(s);
      // Whiteboards are saved even when empty, so a deleted ten frame etc. stays deleted.
      if (ink && (ink.items.length || isBoard(s))) rec.slides[s.ljKey] = ink.items;
      if (isBoard(s)) rec.bg[s.ljKey] = s.getAttribute('data-whiteboard');
      if (s.ljColour) rec.colour[s.ljKey] = s.ljColour;
    });
    idb('readwrite', function (st) { return st.put(rec, LESSON); }).catch(storageFailed);
  }
  function queueSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, SAVE_DELAY);
  }
  // Don't lose the last change if the tab is closed straight after it.
  addEventListener('pagehide', function () { if (saveTimer) save(); });
  document.addEventListener('visibilitychange', function () { if (document.hidden && saveTimer) save(); });

  idb('readonly', function (st) { return st.get(LESSON); }).then(function (rec) {
    if (!rec) return;
    (rec.popups || []).forEach(function (p) { popups.push(p); insertAfter(makeBoard(p.id), p.after); });
    Object.keys(rec.bg || {}).forEach(function (k) { var s = byKey(k); if (s) s.setAttribute('data-whiteboard', rec.bg[k]); });
    Object.keys(rec.colour || {}).forEach(function (k) { var s = byKey(k); if (s) s.ljColour = rec.colour[k]; });
    matchPen();
    Object.keys(rec.slides).forEach(function (k) {
      var s = byKey(/^\d+$/.test(k) ? 'd' + k : k);
      if (!s) return;
      var ink = inkOf(s);
      // The saved items replace the starting template object; keep anything drawn while loading.
      ink.items = rec.slides[k].concat(ink.items.filter(function (it) { return it.t !== 'obj'; }));
    });
    redraw();
    showChoices();
  }).catch(storageFailed);

  // ---------- Save as picture ----------
  // Ordinary slide: the slide is copied with every element's computed style written inline, put in an SVG
  // <foreignObject>, drawn onto a canvas, and the ink and text drawn on top.
  // Whiteboard slide: the Fit-all view of the board.
  // ponytail: a slide's pictures appear only if the browser allows reading them (embedded data: images, or same
  // web address as the deck). Videos, <canvas> and web fonts don't come through.
  function inlineStyles(src, dst) {
    var cs = getComputedStyle(src), t = '';
    for (var i = 0; i < cs.length; i++) t += cs[i] + ':' + cs.getPropertyValue(cs[i]) + ';';
    dst.setAttribute('style', t);
    if (src.tagName === 'IMG') {
      try {
        var c = document.createElement('canvas');
        c.width = src.naturalWidth; c.height = src.naturalHeight;
        c.getContext('2d').drawImage(src, 0, 0);
        dst.setAttribute('src', c.toDataURL());
      } catch (e) { /* picture not readable: left out */ }
    }
    for (var j = 0; j < src.children.length; j++) inlineStyles(src.children[j], dst.children[j]);
  }
  function slidePicture(slide) {
    return new Promise(function (ok) {
      var clone = slide.cloneNode(true);
      inlineStyles(slide, clone);
      clone.style.position = 'absolute';
      clone.style.left = clone.style.top = '0';
      var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '"><foreignObject width="100%" height="100%">' +
        '<div xmlns="http://www.w3.org/1999/xhtml" style="position:relative;width:' + W + 'px;height:' + H + 'px;overflow:hidden;background:#fff">' +
        new XMLSerializer().serializeToString(clone) + '</div></foreignObject></svg>';
      var img = new Image();
      img.onload = function () { ok(img); };
      img.onerror = function () { ok(null); };
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    });
  }
  function savePicture() {
    finishEdit();
    var slide = slides[cur], n = cur + 1, board = isBoard(slide);
    (board ? Promise.resolve(null) : slidePicture(slide)).then(function (img) {
      var ctx = document.createElement('canvas').getContext('2d');
      sizeCanvas(ctx, 1);
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, W, H);
      if (img) ctx.drawImage(img, 0, 0);
      var v = board ? fitView(slide) : HOME, items = inkOf(slide).items;
      applyView(ctx, v);
      drawBg(ctx, slide, v);
      drawItems(ctx, items, isDark(slide) ? '#f2f2f2' : '#222');
      items.forEach(function (it) { if (it.t === 'text') drawText(ctx, it); });
      ctx.canvas.toBlob(function (blob) {
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = LESSON.replace(/[^\w-]+/g, '_') + '-slide-' + n + '.png';
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 10000);
        if (!img && !board) alert('lesson.js: the slide itself couldn\'t be captured, so the picture only has the ink.');
      });
    }).catch(function (e) { alert('lesson.js: could not save the picture.\n' + e); });
  }

  // ---------- Touch (and mouse) input ----------
  // Touch is handled while any tool is selected. The mouse never draws: it is only handled while the Text tool
  // (to place and edit text boxes) or the Hand (to move a whiteboard) is selected; otherwise it always reaches the slide.
  var tool = null, colour = COLOURS[0], size = SIZES[1], hlColour = HL_COLOURS[0], font = 'sans', group = false, eraseWhole = false, eraseR = ERASE_SIZES[0];
  var lives = new Map(); // pointerId -> gesture in progress
  var sel = null;        // { slide, ids: Set of item indexes } — the lasso selection

  function toStage(e) {
    var r = stage.getBoundingClientRect();
    return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height];
  }
  function toBoard(e) { // stage point → this slide's coordinates (the same thing on ordinary slides)
    var p = toStage(e), v = viewOf(slides[cur]);
    return [Math.round((p[0] / v.z + v.x) * 10) / 10, Math.round((p[1] / v.z + v.y) * 10) / 10];
  }
  function mouseTool() { return tool === 'text' || tool === 'hand'; }
  function ours(e) {
    if (e.pointerType === 'touch') return tool || lives.size;
    return e.pointerType === 'mouse' && (mouseTool() || lives.has(e.pointerId));
  }

  stage.addEventListener('pointerdown', function (e) {
    if (!ours(e) || e.button > 0) return;
    if (editing && editing.el.contains(e.target)) return; // inside the box being typed in: let the browser place the cursor
    e.preventDefault(); // also stops the browser making mouse events from this touch
    e.stopPropagation();
    showPop(null);
    if (!tool) return;
    anim = null; // a touch stops a zoom glide where it is
    var drawing = tool === 'pen' || tool === 'hl';
    if (lives.size && !(group && drawing)) return; // first contact wins, unless Group mode lets every contact draw
    var pt = toBoard(e), slide = slides[cur], ink = inkOf(slide), v = viewOf(slide), z = v.z;
    var g = { slide: slide, ink: ink, before: ink.items };
    if (tool === 'text') {
      var h = editing && textHandle();
      if (!h || Math.hypot(pt[0] - h[0], pt[1] - h[1]) > GRAB / z) return textTap(pt, z);
      g.kind = 'textsize'; g.start = pt; g.s0 = editing.item.s; // drag the resize dot of the box being typed in
    }
    if (tool === 'hand') {
      g.kind = 'pan'; g.start = toStage(e); g.v0 = { x: v.x, y: v.y };
    } else if (drawing) { // thickness stays the same on screen whatever the zoom
      g.s = tool === 'pen' ? { t: 'pen', c: colour, w: size / z, p: pt } : { t: 'hl', c: hlColour, w: HL_SIZE / z, p: pt };
    } else if (tool === 'eraser') {
      sel = null;
      g.r = eraseR / z;
      erase(g, pt);
    } else if (tool === 'select') {
      g.z = z;
      selectDown(g, pt);
    } else if (tool === 'shape') { // pen colour and thickness, like the pen
      finishEdit();
      g.kind = 'shape'; g.start = pt; g.z = z; g.c = colour; g.w = size / z;
    }
    stage.setPointerCapture(e.pointerId);
    lives.set(e.pointerId, g);
    drawLive();
  }, true);

  stage.addEventListener('pointermove', function (e) {
    if (!ours(e)) return;
    e.stopPropagation();
    var g = lives.get(e.pointerId);
    if (!g) return;
    var v = viewOf(g.slide);
    if (g.kind === 'pan') {
      var s = toStage(e);
      v.x = g.v0.x - (s[0] - g.start[0]) / v.z;
      v.y = g.v0.y - (s[1] - g.start[1]) / v.z;
      redraw();
      return drawLive();
    }
    var evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    (evs.length ? evs : [e]).forEach(function (ev) {
      var q = toBoard(ev), p = g.s ? g.s.p : g.path;
      if (p) {
        if (Math.hypot(q[0] - p[p.length - 2], q[1] - p[p.length - 1]) >= MIN_STEP / v.z) p.push(q[0], q[1]);
      } else if (g.at) erase(g, q);
      else if (g.kind === 'textsize') textResize(g, q);
      else if (g.kind === 'shape') shapeMove(g, q);
      else if (g.kind) selectMove(g, q);
    });
    drawLive();
  }, true);

  function lift(e) {
    if (!ours(e)) return;
    e.stopPropagation();
    var g = lives.get(e.pointerId);
    if (!g) return;
    lives.delete(e.pointerId);
    if (g.s) {
      commit(g.ink, g.ink.items.concat([g.s]));
      if (tidy && g.s.t === 'pen' && e.type === 'pointerup') tidyUp(g);
    }
    else if (g.kind === 'shape') shapeDone(g);
    else if (g.kind === 'lasso') selectLasso(g);
    else if (g.ink.items !== g.before) { // eraser, move, resize: one undo step for the whole gesture
      g.ink.undo.push(g.before);
      g.ink.redo = [];
      queueSave();
    }
    drawLive();
  }
  stage.addEventListener('pointerup', lift, true);
  stage.addEventListener('pointercancel', lift, true);

  // A tap with a tool (or a mouse click with Text or Hand) must not also press a button or reveal on the slide.
  ['click', 'contextmenu'].forEach(function (t) {
    stage.addEventListener(t, function (e) {
      if (editing && editing.el.contains(e.target)) return;
      if ((tool && e.pointerType === 'touch') || (mouseTool() && e.pointerType === 'mouse')) { e.preventDefault(); e.stopPropagation(); }
    }, true);
  });

  // ---------- Eraser: rubs out the part of a stroke it goes over, or the whole stroke (choice in its pop-up).
  // Text boxes are always removed whole. Template objects are left alone (Select can delete them). ----------
  function erase(g, pt) {
    var from = g.at || pt, steps = Math.max(1, Math.ceil(Math.hypot(pt[0] - from[0], pt[1] - from[1]) / (g.r / 2)));
    var keep = [], any = false;
    g.ink.items.forEach(function (it) {
      if (it.t === 'obj') return keep.push(it);
      var hit = false;
      for (var i = 1; i <= steps && !hit; i++) {
        hit = hits(it, from[0] + (pt[0] - from[0]) * i / steps, from[1] + (pt[1] - from[1]) * i / steps, g.r);
      }
      if (!hit) return keep.push(it);
      any = true;
      if (!eraseWhole && it.p) Array.prototype.push.apply(keep, cutStroke(it, from, pt, g.r));
    });
    g.at = pt;
    if (any) { g.ink.items = keep; redraw(); }
  }
  // The pieces of a stroke left after an eraser of radius r has moved from a to b.
  function cutStroke(it, a, b, r) {
    var lim = r + it.w / 2, p = densify(it.p, r / 2), out = [], run = [];
    function flush() {
      if (run.length >= 4) { var o = transform(it, 0, 0, 1, 0, 0); o.p = run; out.push(o); }
      run = [];
    }
    for (var i = 0; i < p.length; i += 2) {
      if (segDist(p[i], p[i + 1], a[0], a[1], b[0], b[1]) <= lim) flush();
      else run.push(p[i], p[i + 1]);
    }
    flush();
    return out;
  }
  // Adds points so no two are more than `step` apart, so a cut lands where the eraser touched.
  function densify(p, step) {
    var out = [p[0], p[1]];
    for (var i = 2; i < p.length; i += 2) {
      var n = Math.ceil(Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]) / step);
      for (var j = 1; j <= n; j++) {
        out.push(Math.round((p[i - 2] + (p[i] - p[i - 2]) * j / n) * 10) / 10, Math.round((p[i - 1] + (p[i + 1] - p[i - 1]) * j / n) * 10) / 10);
      }
    }
    return out;
  }

  // ---------- Select / lasso ----------
  function selectDown(g, pt) {
    var grab = GRAB / g.z;
    if (sel && sel.slide === g.slide) {
      var b = selBox(g.z), d = delAt(b, g.z);
      var toDel = Math.hypot(pt[0] - d[0], pt[1] - d[1]), toSize = Math.hypot(pt[0] - b[2], pt[1] - b[3]);
      if (toDel <= grab && toDel < toSize) { // delete
        var ids = sel.ids;
        commit(g.ink, g.ink.items.filter(function (it, i) { return !ids.has(i); }));
        g.before = g.ink.items; // already one undo step; lift mustn't add another
        return;
      }
      var mode = toSize <= grab ? 'resize' : (pt[0] > b[0] && pt[0] < b[2] && pt[1] > b[1] && pt[1] < b[3]) ? 'move' : null;
      if (mode) { g.kind = mode; g.start = pt; g.box = b; return; }
    }
    sel = null;
    g.kind = 'lasso';
    g.path = pt.slice();
  }
  function selectMove(g, pt) {
    var b = g.box, ox = b[0], oy = b[1], k = 1, dx = 0, dy = 0;
    if (g.kind === 'move') {
      dx = pt[0] - g.start[0]; dy = pt[1] - g.start[1];
    } else { // resize from the top-left corner, keeping the shape
      k = Math.max(0.1, Math.hypot(pt[0] - ox, pt[1] - oy) / Math.hypot(g.start[0] - ox, g.start[1] - oy));
    }
    g.ink.items = g.before.map(function (it, i) { return sel.ids.has(i) ? transform(it, ox, oy, k, dx, dy) : it; });
    redraw();
  }
  function selectLasso(g) {
    var ids = new Set();
    g.ink.items.forEach(function (it, i) {
      if (!it.p) { // text box or template object: its middle must be inside the loop
        var b = bbox(it);
        if (inPoly((b[0] + b[2]) / 2, (b[1] + b[3]) / 2, g.path)) ids.add(i);
      } else {
        var inside = 0, n = it.p.length / 2;
        for (var j = 0; j < it.p.length; j += 2) if (inPoly(it.p[j], it.p[j + 1], g.path)) inside++;
        if (inside * 2 >= n) ids.add(i); // at least half of the stroke is inside the loop
      }
    });
    sel = ids.size ? { slide: g.slide, ids: ids } : null;
  }

  // ---------- Text boxes ----------
  var editing = null; // { el, slide, old (item being edited, or null for a new box), item (the working copy) }
  function textTap(pt, z) {
    finishEdit();
    var items = inkOf(slides[cur]).items, hit = null, s = Math.round(TEXT_SIZE / z);
    for (var i = items.length - 1; i >= 0 && !hit; i--) if (items[i].t === 'text' && hits(items[i], pt[0], pt[1], 0)) hit = items[i];
    // A copy, so resizing while typing doesn't change the saved item (undo keeps the old one).
    openText(hit ? transform(hit, 0, 0, 1, 0, 0) : { t: 'text', x: pt[0], y: pt[1] - s * 0.6, s: s, f: font, c: colour, v: '' }, hit);
  }
  // Starts typing in text item `it` (a new one, or a copy of `old`). With `centre` ([x, y]), the box stays centred
  // on that point as it grows: used for the text inside a callout or flowchart box.
  function openText(it, old, centre) {
    var el = textEl(it);
    el.classList.add('lj-editing');
    el.contentEditable = 'plaintext-only';
    el.addEventListener('blur', finishEdit);
    el.addEventListener('input', function () { // keep the resize dot at the corner as the text grows
      if (editing && editing.centre) centreText(el, it, editing.centre);
      drawLive();
    });
    editing = { el: el, slide: slides[cur], old: old, item: it, centre: centre };
    textLayer.appendChild(el);
    if (centre) centreText(el, it, centre);
    redraw(); // hides the old copy of the box being edited
    drawLive();
    el.focus();
    var r = document.createRange();
    r.selectNodeContents(el);
    r.collapse(false);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
  }
  function centreText(el, it, c) {
    it.x = r1(c[0] - el.offsetWidth / 2);
    it.y = r1(c[1] - el.offsetHeight / 2);
    el.style.left = it.x + 'px';
    el.style.top = it.y + 'px';
  }
  function finishEdit() {
    if (!editing) return;
    var ed = editing, ink = inkOf(ed.slide), v = ed.el.innerText.replace(/\n$/, '');
    editing = null;
    ed.el.remove();
    var items = ink.items.filter(function (it) { return it !== ed.old; });
    var it = ed.item;
    it.v = v;
    if (ed.old && v === ed.old.v && it.s === ed.old.s) redraw(); // unchanged
    else if (v.trim()) commit(ink, ed.old ? ink.items.map(function (x) { return x === ed.old ? it : x; }) : items.concat([it]));
    else if (ed.old) commit(ink, items);                          // emptied: remove the box
    else redraw();                                                // new box left empty
    drawLive();
  }
  function textHandle() { // bottom-right corner of the box being typed in, just outside its dashed outline
    return [editing.item.x + editing.el.offsetWidth + 9, editing.item.y + editing.el.offsetHeight + 9];
  }
  function textResize(g, pt) {
    var it = editing && editing.item;
    if (!it) return;
    editing.centre = null; // resized by hand: it now grows from its top-left corner like any text box
    var k = Math.hypot(pt[0] - it.x, pt[1] - it.y) / Math.hypot(g.start[0] - it.x, g.start[1] - it.y);
    it.s = Math.max(2, Math.round(g.s0 * k));
    editing.el.style.font = it.s + 'px/1.2 ' + FONTS[it.f];
  }

  // ---------- Shapes ----------
  // Drag on the board to draw one: lines and arrows go from where the finger lands to where it lifts; other shapes
  // fill the box between those two points. Every shape is saved as ordinary pen ink (marked st: 1 for sharp corners),
  // so the eraser, Select, undo, saving and Save as picture all work on it. Callouts and flowchart boxes then open
  // a text box in their middle.
  var SHAPES = {
    line: 'Line', arrow: 'Arrow', arrow2: 'Double-headed arrow', rect: 'Rectangle', circle: 'Circle', triangle: 'Triangle', star: 'Star',
    speech: 'Speech bubble', thought: 'Thought bubble',
    fstart: 'Start or end', fstep: 'Step', fask: 'Question', farrow: 'Arrow'
  };
  var LINE_SHAPES = { line: 1, arrow: 1, arrow2: 1, farrow: 1 };
  var SQUARE_SHAPES = { circle: 1, triangle: 1, star: 1 };
  var shape = 'rect';
  function r1(v) { return Math.round(v * 10) / 10; }
  function flat(pts) { // [[x, y], …] → [x, y, x, y, …], rounded like touch points
    var out = [];
    pts.forEach(function (q) { out.push(r1(q[0]), r1(q[1])); });
    return out;
  }
  function arcPts(out, cx, cy, rx, ry, a0, a1, n) { // adds n + 1 points along an ellipse arc, angles in radians
    for (var i = 0; i <= n; i++) {
      var a = a0 + (a1 - a0) * i / n;
      out.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
    }
    return out;
  }
  // A rounded rectangle, clockwise from the top-left; `bottom` (optional) adds points along the bottom edge, right to left.
  function roundRect(x0, y0, x1, y1, r, bottom) {
    var o = [], P = Math.PI;
    r = Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2);
    arcPts(o, x1 - r, y0 + r, r, r, -P / 2, 0, 8);
    arcPts(o, x1 - r, y1 - r, r, r, 0, P / 2, 8);
    if (bottom) Array.prototype.push.apply(o, bottom);
    arcPts(o, x0 + r, y1 - r, r, r, P / 2, P, 8);
    arcPts(o, x0 + r, y0 + r, r, r, P, P * 1.5, 8);
    o.push(o[0]);
    return o;
  }
  function boxPts(x0, y0, x1, y1) { return [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]; }
  // Lines snap to flat, upright or 45° when they are within SNAP degrees of it.
  function snapEnd(a, b) {
    var dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy), ang = Math.atan2(dy, dx), q = Math.PI / 4;
    var near = Math.round(ang / q) * q;
    if (Math.abs(ang - near) > SNAP * Math.PI / 180) return b;
    return [a[0] + len * Math.cos(near), a[1] + len * Math.sin(near)];
  }
  // Points of an arrowhead at `tip`, pointing away from `from`.
  function head(from, tip, w, z) {
    var len = Math.hypot(tip[0] - from[0], tip[1] - from[1]), h = Math.min(Math.max(24 / z, w * 3.5), len * 0.45);
    var ang = Math.atan2(tip[1] - from[1], tip[0] - from[0]), spread = 0.5; // radians either side
    return [[tip[0] - h * Math.cos(ang - spread), tip[1] - h * Math.sin(ang - spread)],
            [tip[0] - h * Math.cos(ang + spread), tip[1] - h * Math.sin(ang + spread)]];
  }
  // The shape k dragged from a to b, as a list of point lists (most shapes are one stroke; a thought bubble is three),
  // plus `text`: where its text box goes ({ x, y } middle and h, the room it has), if it has one.
  function shapeGeom(k, a, b, w, z) {
    if (LINE_SHAPES[k]) {
      b = snapEnd(a, b);
      if (k === 'line') return { strokes: [[a, b]] };
      var hb = head(a, b, w, z), line = [a, b, hb[0], b, hb[1]];
      if (k === 'arrow2') {
        var ha = head(b, a, w, z);
        line = [ha[0], a, ha[1], a].concat(line.slice(1));
      }
      return { strokes: [line] };
    }
    var x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
    var wd = x1 - x0, ht = y1 - y0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, P = Math.PI, i, o;
    var mid = { x: cx, y: cy, h: ht };
    switch (k) {
      case 'rect': return { strokes: [boxPts(x0, y0, x1, y1)] };
      case 'fstep': return { strokes: [boxPts(x0, y0, x1, y1)], text: mid };
      case 'fstart': return { strokes: [roundRect(x0, y0, x1, y1, Math.min(wd, ht) / 2)], text: mid };
      case 'fask': return { strokes: [[[cx, y0], [x1, cy], [cx, y1], [x0, cy], [cx, y0]]], text: { x: cx, y: cy, h: ht / 2 } };
      case 'circle': return { strokes: [arcPts([], cx, cy, wd / 2, ht / 2, -P / 2, P * 1.5, 72)] };
      case 'triangle': return { strokes: [[[cx, y0], [x1, y1], [x0, y1], [cx, y0]]] };
      case 'star': // five points, stretched to fill the box
        o = [];
        for (i = 0; i <= 10; i++) {
          var r = i % 2 ? 0.42 : 1, ang = -P / 2 + i * P / 5;
          o.push([Math.cos(ang) * r, Math.sin(ang) * r]);
        }
        var sx = Math.cos(P / 10), sy = Math.sin(3 * P / 10); // the unit star reaches x = ±sx and y = −1 to sy
        return { strokes: [o.map(function (q) { return [x0 + (q[0] + sx) / (2 * sx) * wd, y0 + (q[1] + 1) / (sy + 1) * ht]; })] };
      case 'speech': // rounded box in the top four-fifths, tail down to the bottom-left corner of the drag
        var yb = y0 + ht * 0.78;
        return { strokes: [roundRect(x0, y0, x1, yb, Math.min(wd, yb - y0) * 0.25,
          [[x0 + wd * 0.42, yb], [x0 + wd * 0.12, y1], [x0 + wd * 0.26, yb]])], text: { x: cx, y: (y0 + yb) / 2, h: yb - y0 } };
      case 'thought': // a cloud in the top three-quarters, then two small bubbles trailing to the bottom-left
        var ey = y0 + ht * 0.37, rx = wd / 2, ry = ht * 0.37;
        o = [];
        for (i = 0; i <= 120; i++) {
          var t = -P / 2 + i * 2 * P / 120, bump = 0.9 + 0.1 * Math.abs(Math.sin(t * 5)); // ten scallops
          o.push([cx + rx * bump * Math.cos(t), ey + ry * bump * Math.sin(t)]);
        }
        var s1 = Math.min(wd, ht) * 0.07, s2 = s1 * 0.6;
        return { strokes: [o,
          arcPts([], x0 + wd * 0.22, y0 + ht * 0.82, s1, s1, 0, 2 * P, 24),
          arcPts([], x0 + wd * 0.1, y1 - s2, s2, s2, 0, 2 * P, 16)], text: { x: cx, y: ey, h: ry * 1.4 } };
    }
    return { strokes: [] };
  }
  function shapeMove(g, pt) {
    g.end = pt;
    g.geom = shapeGeom(shape, g.start, pt, g.w, g.z);
  }
  function shapeDone(g) {
    var a = g.start, b = g.end, k = shape, z = g.z;
    if (!b || Math.hypot(b[0] - a[0], b[1] - a[1]) < SHAPE_TAP / z) { // a tap
      if (LINE_SHAPES[k]) return;
      var hw = (SQUARE_SHAPES[k] ? SHAPE_BOX[1] : SHAPE_BOX[0]) / 2 / z, hh = SHAPE_BOX[1] / 2 / z;
      b = [a[0] + hw, a[1] + hh];
      a = [a[0] - hw, a[1] - hh];
    }
    var geom = shapeGeom(k, a, b, g.w, z);
    commit(g.ink, g.ink.items.concat(geom.strokes.map(function (pts) { return { t: 'pen', c: g.c, w: g.w, st: 1, p: flat(pts) }; })));
    if (geom.text) { // type straight into it; tapping anywhere else leaves it empty
      var s = Math.round(Math.max(24 / z, Math.min(TEXT_SIZE / z, geom.text.h * 0.3)));
      openText({ t: 'text', x: geom.text.x, y: geom.text.y, s: s, f: font, c: g.c, v: '' }, null, [geom.text.x, geom.text.y]);
    }
  }

  // ---------- Tidy shapes ----------
  // While this is switched on, a shape sketched with the pen turns into a neat one when the finger lifts: triangles,
  // squares, rectangles and other four-sided shapes, regular polygons with five to eight sides, circles and ovals.
  // Anything else stays as it was drawn. Undo brings the sketch back.
  // How it works: the sketch is closed up and evenly spaced, then the best straight-sided outline with 3, 4 … 8 sides
  // and the best oval are fitted to it. The closest fit wins, with a small penalty for each extra side.
  var TIDY_MIN = 70;        // stage px on screen: anything smaller is taken as writing
  var TIDY_FIT = 0.034;     // the furthest a sketch may be from its neat shape (average, as a share of its size)
  var TIDY_SIDE = 0.0012;   // the penalty for each side after the third
  var TIDY_EVEN = 0.2;      // for five sides and up, how much being regular counts towards the fit
  var TIDY_GAP = 0.13;      // the biggest gap left in the outline, as a share of its length
  var TIDY_WAIT = 3000;     // ms: strokes this close together can make one shape between them
  var tidy = false, tidyRun = []; // tidyRun: [{ s: stroke, at: time }] recent pen strokes that may be sides of one shape

  function pairs(p) { var o = []; for (var i = 0; i < p.length; i += 2) o.push([p[i], p[i + 1]]); return o; }
  function dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }
  function pathLen(q) { var l = 0; for (var i = 1; i < q.length; i++) l += dist(q[i - 1], q[i]); return l; }
  function spin(q, c, a) { // turn the point q by a radians around c
    var x = q[0] - c[0], y = q[1] - c[1];
    return [c[0] + x * Math.cos(a) - y * Math.sin(a), c[1] + x * Math.sin(a) + y * Math.cos(a)];
  }
  function near(a, step, within) { // a, moved to the nearest multiple of step if it is that close (radians)
    var n = Math.round(a / step) * step;
    return Math.abs(a - n) <= within ? n : a;
  }
  function even(q, n) { // n points evenly spaced round the closed outline q
    q = q.concat([q[0]]);
    var gap = pathLen(q) / n, out = [], left = 0;
    for (var i = 1; i < q.length && out.length < n; i++) {
      var d = dist(q[i - 1], q[i]);
      while (d > 0 && left <= d && out.length < n) {
        out.push([q[i - 1][0] + (q[i][0] - q[i - 1][0]) * left / d, q[i - 1][1] + (q[i][1] - q[i - 1][1]) * left / d]);
        left += gap;
      }
      left -= d;
    }
    while (out.length < n) out.push(q[0]);
    return out;
  }
  // Drops the ends that run past each other where the outline closes. Null if it doesn't close.
  function closeUp(q) {
    var len = pathLen(q), at = 0, ends = q.map(function (p, i) { return i ? at += dist(q[i - 1], p) : 0; });
    var best = Infinity, from = 0, to = 0;
    for (var i = 0; i < q.length && ends[i] <= len * 0.12; i++) {
      for (var j = q.length - 1; j > i && ends[j] >= len * 0.88; j--) {
        var d = dist(q[i], q[j]) + (ends[i] + len - ends[j]) * 0.15; // prefer keeping more of the sketch
        if (d < best) { best = d; from = i; to = j; }
      }
    }
    return dist(q[from], q[to]) <= len * TIDY_GAP ? q.slice(from, to + 1) : null;
  }

  // The best outline with 3 to 8 straight sides: [{ n, err, v: corners }]. Every way of splitting the points into n runs
  // is compared, each run is given its best straight line, and the corners are where neighbouring lines cross.
  function fitSides(q) {
    var N = q.length, sum = [[0, 0, 0, 0, 0]], i, n;
    for (i = 0; i < 2 * N; i++) {
      var x = q[i % N][0], y = q[i % N][1], s = sum[i];
      sum.push([s[0] + x, s[1] + y, s[2] + x * x, s[3] + y * y, s[4] + x * y]);
    }
    function run(a, b) { // the line through points a … b − 1
      var m = b - a, u = sum[a], w = sum[b], mx = (w[0] - u[0]) / m, my = (w[1] - u[1]) / m;
      var xx = (w[2] - u[2]) - m * mx * mx, yy = (w[3] - u[3]) - m * my * my, xy = (w[4] - u[4]) - m * mx * my;
      return { x: mx, y: my, a: Math.atan2(2 * xy, xx - yy) / 2,
               err: Math.max(0, (xx + yy - Math.sqrt((xx - yy) * (xx - yy) + 4 * xy * xy)) / 2) };
    }
    var cost = [], best = {};
    for (i = 0; i < N; i++) { cost.push([]); for (var m = 3; m < N; m++) cost[i][m] = run(i, i + m).err; }
    for (var s0 = 0; s0 < N / 3 + 2; s0++) { // the first corner is somewhere in the first third
      var row = [0], back = [];
      for (i = 1; i <= N; i++) row.push(Infinity);
      for (n = 1; n <= 8; n++) {
        var nxt = [], bk = [];
        for (i = 0; i <= N; i++) {
          nxt[i] = Infinity;
          for (var k = 0; k <= i - 3; k++) {
            if (row[k] === Infinity || i - k >= N) continue;
            var c = row[k] + cost[(s0 + k) % N][i - k];
            if (c < nxt[i]) { nxt[i] = c; bk[i] = k; }
          }
        }
        back.push(bk);
        row = nxt;
        if (n >= 3 && (!best[n] || row[N] < best[n].e)) {
          var cuts = [], e = N;
          for (var r = n - 1; r >= 0; r--) { e = back[r][e]; cuts.unshift(s0 + e); }
          best[n] = { e: row[N], cuts: cuts };
        }
      }
    }
    var out = [];
    for (n = 3; n <= 8; n++) {
      var cu = best[n].cuts;
      if (best[n].e === Infinity) continue;
      var lines = cu.map(function (a, i) { return run(a, i + 1 < cu.length ? cu[i + 1] : cu[0] + N); });
      var v = lines.map(function (l, i) { // where this line meets the one before
        var o = lines[(i + lines.length - 1) % lines.length], d = Math.sin(l.a - o.a);
        if (Math.abs(d) < 0.2) return null;
        var t = ((o.x - l.x) * Math.sin(o.a) - (o.y - l.y) * Math.cos(o.a)) / -d;
        return [l.x + t * Math.cos(l.a), l.y + t * Math.sin(l.a)];
      });
      if (v.indexOf(null) < 0) out.push({ n: n, err: Math.sqrt(best[n].e / N), v: v });
    }
    return out;
  }
  function fitOval(q) { // from the outline's area, middle and spread
    var A = 0, cx = 0, cy = 0, xx = 0, yy = 0, xy = 0, o = q[0];
    q.forEach(function (p, i) {
      var r = q[(i + 1) % q.length], ax = p[0] - o[0], ay = p[1] - o[1], bx = r[0] - o[0], by = r[1] - o[1], k = ax * by - bx * ay;
      A += k / 2; cx += (ax + bx) * k / 6; cy += (ay + by) * k / 6;
      xx += (ax * ax + ax * bx + bx * bx) * k / 12; yy += (ay * ay + ay * by + by * by) * k / 12;
      xy += (ax * by + 2 * ax * ay + 2 * bx * by + bx * ay) * k / 24;
    });
    if (!A) return null;
    cx /= A; cy /= A;
    xx = xx / A - cx * cx; yy = yy / A - cy * cy; xy = xy / A - cx * cy;
    var h = Math.sqrt((xx - yy) * (xx - yy) + 4 * xy * xy), a = 2 * Math.sqrt((xx + yy + h) / 2), b = 2 * Math.sqrt(Math.max(0, (xx + yy - h) / 2));
    var ang = Math.atan2(2 * xy, xx - yy) / 2, c = [cx + o[0], cy + o[1]], e = 0;
    if (!(b > 0)) return null;
    q.forEach(function (p) {
      var t = spin(p, c, -ang), m = Math.hypot((t[0] - c[0]) / a, (t[1] - c[1]) / b), d = dist(p, c);
      e += m ? Math.pow(d - d / m, 2) : a * a;
    });
    return { err: Math.sqrt(e / q.length), c: c, a: a, b: b, ang: ang };
  }

  function angleAt(v, i) { // the inside angle at corner i, degrees; past 180 where the outline turns inwards
    var n = v.length, p = v[(i + n - 1) % n], q = v[i], r = v[(i + 1) % n], turn = 0;
    v.forEach(function (a, k) { var b = v[(k + 1) % n]; turn += a[0] * b[1] - b[0] * a[1]; });
    var d = (Math.atan2(p[1] - q[1], p[0] - q[0]) - Math.atan2(r[1] - q[1], r[0] - q[0])) * 180 / Math.PI * (turn > 0 ? 1 : -1);
    return (d + 720) % 360;
  }
  function middle(v) {
    return [v.reduce(function (t, p) { return t + p[0]; }, 0) / v.length, v.reduce(function (t, p) { return t + p[1]; }, 0) / v.length];
  }
  // Neat corners for the fitted ones, or null if it isn't a shape worth tidying.
  function neatCorners(v) {
    var n = v.length, D = Math.PI / 180, c = middle(v), ang = v.map(function (p, i) { return angleAt(v, i); });
    var side = v.map(function (p, i) { return dist(p, v[(i + 1) % n]); });
    var lo = Math.min.apply(null, ang), hi = Math.max.apply(null, ang);
    if (Math.min.apply(null, side) < Math.max.apply(null, side) * 0.12) return null;
    if (n === 3) return lo < 15 || hi > 150 ? null : neatTriangle(v, c);
    if (n === 4) {
      if (lo < 64 || hi > 116) return lo < 35 || hi > 145 ? null : v; // a diamond, trapezium …: straight sides as drawn
      // Rectangle: the average direction of the sides, level or at 45° if close; square if the sides nearly match.
      var sx = 0, sy = 0;
      v.forEach(function (p, i) {
        var r = v[(i + 1) % 4], t = 4 * Math.atan2(r[1] - p[1], r[0] - p[0]);
        sx += side[i] * Math.cos(t); sy += side[i] * Math.sin(t);
      });
      var a = near(near(Math.atan2(sy, sx) / 4, Math.PI / 2, 12 * D), Math.PI / 4, 6 * D), w = 0, h = 0;
      v.forEach(function (p) { var t = spin(p, c, -a); w += Math.abs(t[0] - c[0]) / 4; h += Math.abs(t[1] - c[1]) / 4; });
      if (Math.min(w, h) / Math.max(w, h) > 0.86) w = h = (w + h) / 2;
      return [[-w, -h], [w, -h], [w, h], [-w, h]].map(function (p) { return spin([c[0] + p[0], c[1] + p[1]], c, a); });
    }
    // Five to eight sides: made regular, if it was roughly regular to begin with
    var want = 180 - 360 / n, r = 0, tx = 0, ty = 0;
    if (lo < want - 32 || hi > want + 32 || Math.min.apply(null, side) < Math.max.apply(null, side) * 0.42) return null;
    v.forEach(function (p) {
      var t = n * Math.atan2(p[1] - c[1], p[0] - c[0]);
      r += dist(p, c) / n; tx += Math.cos(t); ty += Math.sin(t);
    });
    var step = 2 * Math.PI / n, level = Math.PI / 2 - step / 2; // level: a flat side along the bottom
    var a0 = level + near(Math.atan2(ty, tx) / n - level, step, 10 * D), out = [];
    for (var i = 0; i < n; i++) out.push([c[0] + r * Math.cos(a0 + i * step), c[1] + r * Math.sin(a0 + i * step)]);
    return out;
  }
  function neatTriangle(v, c) {
    // Turn it so the side closest to level is exactly level, then even up a nearly central or upright third corner.
    var D = Math.PI / 180, best = null;
    v.forEach(function (p, i) {
      var q = v[(i + 1) % 3], a = Math.atan2(q[1] - p[1], q[0] - p[0]), off = a - Math.round(a / Math.PI) * Math.PI;
      if (!best || Math.abs(off) < Math.abs(best.off)) best = { i: i, off: off };
    });
    if (Math.abs(best.off) > 12 * D) return v;
    v = v.map(function (p) { return spin(p, c, -best.off); });
    var p = v[best.i], q = v[(best.i + 1) % 3], t = v[(best.i + 2) % 3];
    if (p[0] > q[0]) { var swap = p; p = q; q = swap; }
    var w = q[0] - p[0], y = (p[1] + q[1]) / 2, mid = (p[0] + q[0]) / 2, h = Math.abs(t[1] - y), x = t[0];
    if (Math.abs(x - mid) < w * 0.1) {
      x = mid;
      if (Math.abs(h / w - 0.866) < 0.1) h = w * 0.866; // all three sides equal
    } else if (Math.abs(x - p[0]) < w * 0.1) x = p[0];
    else if (Math.abs(x - q[0]) < w * 0.1) x = q[0];
    return [[p[0], y], [x, y + (t[1] < y ? -h : h)], [q[0], y]];
  }

  // The neat version of the sketch q ([[x, y], …]) as a list of points, or null to leave it as it is.
  function neatShape(q, z) {
    if (q.length < 8) return null;
    q = closeUp(q);
    if (!q) return null;
    q = even(q, 64);
    var xs = q.map(function (p) { return p[0]; }), ys = q.map(function (p) { return p[1]; });
    var wd = Math.max.apply(null, xs) - Math.min.apply(null, xs), ht = Math.max.apply(null, ys) - Math.min.apply(null, ys);
    var big = Math.max(wd, ht);
    if (big < TIDY_MIN / z || Math.min(wd, ht) < big * 0.12) return null;
    var oval = fitOval(q), best = oval && oval.b / oval.a > 0.3 ? { score: oval.err / big, err: oval.err / big, oval: oval } : null;
    fitSides(q).forEach(function (f) {
      var err = f.err / big, extra = TIDY_SIDE * (f.n - 3);
      if (best && err + extra >= best.score) return;
      var v = neatCorners(f.v);
      if (!v) return;
      if (f.n > 4) { // an oval can be split into six sides too, but it is nowhere near a regular hexagon
        var off = 0;
        q.forEach(function (p) {
          off += Math.pow(Math.min.apply(null, v.map(function (a, i) { var b = v[(i + 1) % f.n]; return segDist(p[0], p[1], a[0], a[1], b[0], b[1]); })), 2);
        });
        err = err * (1 - TIDY_EVEN) + Math.sqrt(off / q.length) / big * TIDY_EVEN;
      }
      var score = err + extra;
      if (!best || score < best.score) best = { score: score, err: err, v: v };
    });
    if (!best || best.err > TIDY_FIT) return null;
    if (best.v) return best.v.concat([best.v[0]]);
    var a = oval.a, b = oval.b, t = near(oval.ang, Math.PI / 2, 0.25);
    if (b / a > 0.8) { a = b = Math.sqrt(a * b); t = 0; }
    return arcPts([], 0, 0, a, b, 0, 2 * Math.PI, 72).map(function (p) { return spin([oval.c[0] + p[0], oval.c[1] + p[1]], oval.c, t); });
  }
  // Joins strokes end to end into one outline. Null if they don't meet up.
  function joinUp(strokes) {
    var parts = strokes.map(function (s) { return pairs(s.p); }), path = parts.shift();
    var gap = (pathLen(path) + parts.reduce(function (t, q) { return t + pathLen(q); }, 0)) * TIDY_GAP;
    while (parts.length) {
      var best = null;
      parts.forEach(function (q, i) {
        [[path[path.length - 1], q[0], 0, 0], [path[path.length - 1], q[q.length - 1], 0, 1],
         [path[0], q[q.length - 1], 1, 0], [path[0], q[0], 1, 1]].forEach(function (o) {
          var d = dist(o[0], o[1]);
          if (!best || d < best.d) best = { d: d, i: i, first: o[2], flip: o[3] };
        });
      });
      if (best.d > gap) return null;
      var q = parts.splice(best.i, 1)[0];
      if (best.flip) q.reverse();
      path = best.first ? q.concat(path) : path.concat(q);
    }
    return path;
  }
  // Called when a pen stroke s has just been added: swaps it, or it and the few before it, for the neat shape.
  function tidyUp(g) {
    var now = Date.now(), items = g.ink.items, last = tidyRun[tidyRun.length - 1], z = viewOf(g.slide).z;
    if (group || (last && now - last.at > TIDY_WAIT)) tidyRun = []; // with several people drawing, strokes are never joined
    tidyRun = tidyRun.filter(function (r) { return items.indexOf(r.s) >= 0; }).slice(-7);
    tidyRun.push({ s: g.s, at: now });
    for (var k = 1; k <= tidyRun.length; k++) {
      var used = tidyRun.slice(-k).map(function (r) { return r.s; }), path = joinUp(used), pts = path && neatShape(path, z);
      if (!pts) continue;
      tidyRun = [];
      commit(g.ink, items.filter(function (it) { return used.indexOf(it) < 0; }).concat([{ t: 'pen', c: g.s.c, w: g.s.w, st: 1, p: flat(pts) }]));
      return;
    }
  }

  // ---------- Toolbar ----------
  // 24×24 line icons, drawn in the button's text colour.
  var ICONS = {
    pen: '<path d="M4 20l1-4.5L15.5 5a2.1 2.1 0 0 1 3 3L8 18.5 4 20z"/><path d="M13.5 7l3 3"/>',
    hl: '<path d="M7 14.5L15.5 6l3.5 3.5L10.5 18H7v-3.5z"/><path d="M13 8.5l3.5 3.5"/><path class="lj-hlline" d="M4 21h9" stroke-width="3"/>',
    text: '<path d="M5 7V5h14v2"/><path d="M12 5v14"/><path d="M9 19h6"/>',
    select: '<path d="M12 4c4.4 0 8 2.7 8 6s-3.6 6-8 6-8-2.7-8-6 3.6-6 8-6z" stroke-dasharray="3 3"/><path d="M8 15.5c-1 2-.5 4.5 2 4.5"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    group: '<circle cx="9" cy="8" r="3"/><path d="M3.5 20c0-3.3 2.5-5.5 5.5-5.5s5.5 2.2 5.5 5.5"/><circle cx="17" cy="9" r="2.4"/><path d="M15.5 14.4c2.8.1 5 2 5 5"/>',
    hand: '<path d="M8 13V6a1.5 1.5 0 0 1 3 0v5"/><path d="M11 11V4.5a1.5 1.5 0 0 1 3 0V11"/><path d="M14 11V6a1.5 1.5 0 0 1 3 0v7.5c0 4-2.5 7-6.5 7-3 0-4.8-1.6-6-4l-1.8-3.6a1.5 1.5 0 0 1 2.6-1.4L8 14"/>',
    more: '<circle cx="5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="19" cy="12" r="1.3" fill="currentColor"/>',
    prev: '<path d="M15 5l-7 7 7 7"/>', next: '<path d="M9 5l7 7-7 7"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>',
    home: '<path d="M3 11.5L12 4l9 7.5"/><path d="M5.5 10v10h4.5v-6h4v6h4.5V10"/>',
    fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    clear: '<path d="M4 20h16"/><path d="M14.5 4.5l4 4L10 17H6v-4l8.5-8.5z"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
    newboard: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 8v8M8 12h8"/>',
    delboard: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 9l6 6M15 9l-6 6"/>',
    flip: '<path d="M7 7h12l-3-3M17 17H5l3 3"/>',
    tidy: '<path d="M10.5 9.5H21V20H10.5z"/><path d="M7 15.5c-2.5-.6-4.5-2.8-4-5.5C3.5 6 6 3.5 9.5 3c2.8-.4 5 1 6 3" stroke-dasharray="2.5 3"/>',
    // Shapes tool: one icon per shape (the button shows the one chosen).
    line: '<path d="M5 19L19 5"/>',
    arrow: '<path d="M5 19L19 5M10 5h9v9"/>',
    arrow2: '<path d="M5 19L19 5M10 5h9v9M5 10v9h9"/>',
    rect: '<rect x="3.5" y="6" width="17" height="12"/>',
    circle: '<circle cx="12" cy="12" r="8.5"/>',
    triangle: '<path d="M12 4l9 15.5H3z"/>',
    star: '<path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"/>',
    speech: '<path d="M6 4h12a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3h-7l-5 4v-4H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z"/>',
    thought: '<ellipse cx="13" cy="9.5" rx="8" ry="6"/><circle cx="6" cy="18" r="1.8"/><circle cx="3" cy="21" r="1"/>',
    fstart: '<rect x="2.5" y="7" width="19" height="10" rx="5"/>',
    fstep: '<rect x="3.5" y="6" width="17" height="12"/><path d="M8 12h8"/>',
    fask: '<path d="M12 2.5l9.5 9.5-9.5 9.5L2.5 12z"/>',
    farrow: '<path d="M3 12h17M15 7l5 5-5 5"/>'
  };
  function icon(n) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + ICONS[n] + '</svg>';
  }
  var ERASER = '<svg viewBox="0 0 24 24"><g transform="rotate(-35 12 12)"><rect x="2" y="7.5" width="20" height="9" rx="2.5" fill="#f4a3bf"/>' +
    '<path d="M12 7.5h7.5A2.5 2.5 0 0 1 22 10v4a2.5 2.5 0 0 1-2.5 2.5H12z" fill="#4a7fd6"/></g></svg>';
  function b(attrs, label, inner) { return '<button class="lj-btn" ' + attrs + ' aria-label="' + label + '">' + inner + '</button>'; }
  function sw(attr, c, label) { return '<button class="lj-sw" ' + attr + '="' + c + '" style="background:' + c + '" aria-label="' + (label || 'Colour ' + c) + '"></button>'; }
  function mi(attrs, ic, label) { return '<button class="lj-mi" ' + attrs + '>' + icon(ic) + label + '</button>'; }
  var bar = document.createElement('div');
  bar.className = 'lj-bar';
  bar.innerHTML =
    '<div class="lj-cap lj-tools">' +
      '<div class="lj-wrap">' + b('data-tool="pen"', 'Pen (tap again for colours and sizes)', icon('pen') + '<span class="lj-badge"></span>') +
        '<div class="lj-pop lj-opts"><h4>Colour</h4>' +
          COLOURS.map(function (c) { return sw('data-colour', c); }).join('') +
          '<div class="lj-row">' + SIZES.map(function (w) {
            return '<button class="lj-chip" data-size="' + w + '" aria-label="Thickness ' + w + '"><i style="width:' + (w + 4) + 'px;height:' + (w + 4) + 'px"></i></button>';
          }).join('') + '</div>' +
        '</div></div>' +
      '<div class="lj-wrap">' + b('data-tool="hl"', 'Highlighter (tap again for colours)', icon('hl')) +
        '<div class="lj-pop lj-hlopts"><h4>Highlighter</h4>' + HL_COLOURS.map(function (c) { return sw('data-hl', c); }).join('') + '</div></div>' +
      '<div class="lj-wrap">' + b('data-tool="text"', 'Text (tap again for fonts)', icon('text')) +
        '<div class="lj-pop lj-fonts"><h4>Font</h4>' +
          Object.keys(FONTS).map(function (f) {
            return '<button class="lj-chip" data-font="' + f + '" style="font-family:' + FONTS[f].replace(/"/g, '&quot;') + '" aria-label="' + f + ' font">Aa</button>';
          }).join('') +
        '</div></div>' +
      '<div class="lj-wrap">' + b('data-tool="shape"', 'Shapes: lines, arrows, callouts and flowchart', icon(shape)) +
        '<div class="lj-pop lj-shapes">' +
          [['Shapes', ['line', 'arrow', 'arrow2', 'rect', 'circle', 'triangle', 'star']], ['Callouts', ['speech', 'thought']],
           ['Flowchart', ['fstart', 'fstep', 'fask', 'farrow']]].map(function (row) {
            return '<h4>' + row[0] + '</h4>' + row[1].map(function (k) {
              return '<button class="lj-chip" data-shape="' + k + '" aria-label="' + SHAPES[k] + '" title="' + SHAPES[k] + '">' + icon(k) + '</button>';
            }).join('');
          }).join('') +
        '</div></div>' +
      b('data-act="tidy"', 'Tidy shapes: turns shapes you sketch with the pen into neat ones', icon('tidy')) +
      '<div class="lj-wrap">' + b('data-tool="eraser"', 'Eraser (tap again for part or whole stroke)', ERASER) +
        '<div class="lj-pop lj-menu" style="width:250px">' +
          '<div class="lj-sub"><h4>Size</h4><div class="lj-row">' + ERASE_SIZES.map(function (r, i) {
            return '<button class="lj-chip" data-esize="' + r + '" aria-label="' + ['Medium', 'Large', 'Extra large'][i] + ' eraser">' +
              '<i style="width:' + Math.round(r * 0.55) + 'px;height:' + Math.round(r * 0.55) + 'px"></i></button>';
          }).join('') + '</div></div><hr>' +
          '<button class="lj-mi" data-erase="part">Rub out part</button><button class="lj-mi" data-erase="whole">Whole stroke</button>' +
          '<hr><button class="lj-mi lj-danger" data-act="clear">' + icon('trash') + 'Clear page</button>' +
        '</div></div>' +
      b('data-tool="select"', 'Select (draw a loop around things)', icon('select')) +
      '<span class="lj-sep"></span>' +
      b('data-act="undo"', 'Undo (hold for redo)', icon('undo')) +
      b('data-act="group"', 'Group mode: every finger draws', icon('group')) +
      b('data-tool="hand" data-wb', 'Hand: drag the whiteboard', icon('hand')) +
      '<div class="lj-wrap">' + b('data-act="more"', 'More', icon('more')) +
        '<div class="lj-pop lj-menu lj-more">' +
          '<div class="lj-sub" data-wb><h4>Background</h4>' +
            '<div class="lj-seg">' + [['blank', 'Blank'], ['lines', 'Lines'], ['handwriting-lines', 'Handwriting'], ['grid', 'Grid']].map(function (t) {
              return '<button data-bg="' + t[0] + '">' + t[1] + '</button>';
            }).join('') + '</div>' +
            '<div class="lj-boards">' + BOARDS.map(function (c) { return sw('data-boardc', c[0], c[1] + ' board'); }).join('') + '</div>' +
            '<div class="lj-row">' + [['ten-frame', 'Ten frame'], ['number-line', 'Number line'], ['hundred-chart', 'Hundred chart']].map(function (o) {
              return '<button class="lj-chip" data-obj="' + o[0] + '">+ ' + o[1] + '</button>';
            }).join('') + '</div>' +
          '</div><hr data-wb>' +
          '<div class="lj-sub"><h4>Timer</h4>' +
            '<div class="lj-row">' + TIMER_PRESETS.map(function (m) {
              return '<button class="lj-chip" data-tpreset="' + m * 60 + '">' + m + ' min</button>';
            }).join('') + '</div>' +
            '<div class="lj-row"><button class="lj-chip" data-tadj="-1" aria-label="Shorter">−</button><span class="lj-tlen"></span>' +
              '<button class="lj-chip" data-tadj="1" aria-label="Longer">+</button><button class="lj-chip lj-tgo" data-act="timer">Start</button></div>' +
          '</div><hr>' +
          mi('data-act="clear"', 'clear', 'Clear slide') +
          mi('data-act="picture"', 'camera', 'Save as picture') +
          mi('data-act="newboard"', 'newboard', 'New whiteboard') +
          mi('data-act="delboard" data-popup', 'delboard', 'Delete this whiteboard') +
          mi('data-act="flip"', 'flip', 'Flip side') +
          '<hr><button class="lj-mi lj-danger" data-act="clearall">' + icon('trash') + 'Clear all ink…</button>' +
        '</div></div>' +
    '</div>' +
    '<div class="lj-cap"><button class="lj-btn lj-fab" data-act="toggle" aria-label="Pen tools">' + icon('pen') + '</button></div>' +
    '<div class="lj-cap lj-nav">' +
      b('data-go="-1"', 'Previous slide', icon('prev')) + b('data-go="1"', 'Next slide', icon('next')) +
      '<span class="lj-sep" data-wb></span>' +
      b('data-zoom="in" data-wb', 'Zoom in', icon('plus')) + b('data-zoom="out" data-wb', 'Zoom out', icon('minus')) +
      b('data-zoom="home" data-wb', 'Home: back to the start view', icon('home')) + b('data-zoom="fit" data-wb', 'Fit all: show everything', icon('fit')) +
    '</div>' +
    '<div class="lj-timer"><button class="lj-tt" data-act="timertap" aria-label="Timer: tap to pause or carry on"></button>' +
      b('data-act="timerclose"', 'Close the timer', icon('close')) + '</div>';
  document.body.appendChild(bar);
  function $(s) { return bar.querySelector(s); }
  ['pen', 'text'].forEach(function (t) { $('[data-tool="' + t + '"]').parentNode.classList.add('lj-far'); }); // left column when there are two
  var prev = $('[data-go="-1"]'), next = $('[data-go="1"]'), menu = $('.lj-more'), fab = $('[data-act="toggle"]');
  var pops = Array.prototype.slice.call(bar.querySelectorAll('.lj-pop'));

  function showPop(pop) { // one pop-up at a time; null closes them
    pops.forEach(function (p) { p.classList.toggle('lj-show', p === pop); });
  }
  function togglePop(pop) { showPop(pop.classList.contains('lj-show') ? null : pop); }
  function setTool(t) {
    finishEdit();
    sel = null;
    tool = t;
    stage.classList.toggle('lj-inking', !!tool);
    stage.classList.toggle('lj-texting', tool === 'text');
    stage.classList.toggle('lj-panning', tool === 'hand');
    Array.prototype.forEach.call(bar.querySelectorAll('[data-tool]'), function (x) { x.classList.toggle('lj-on', x.dataset.tool === tool); });
    fab.classList.toggle('lj-on', !!tool);
    drawLive();
  }
  function setOpen(open) {
    bar.classList.toggle('lj-open', open);
    fab.innerHTML = icon(open ? 'close' : 'pen');
    showPop(null);
    setTool(open ? 'pen' : null);
  }
  function showChoices() {
    $('.lj-badge').style.background = colour;
    $('.lj-hlline').style.stroke = hlColour;
    $('[data-tool="shape"]').innerHTML = icon(shape);
    $('.lj-tlen').textContent = clock(tLen);
    var s = slides[cur], bg = s && s.getAttribute('data-whiteboard'), bc = s && boardColour(s);
    Array.prototype.forEach.call(bar.querySelectorAll('.lj-pop button'), function (x) {
      var o = x.dataset;
      x.classList.toggle('lj-on', o.colour === colour || +o.size === size || o.hl === hlColour || o.font === font || o.shape === shape ||
        o.erase === (eraseWhole ? 'whole' : 'part') || +o.tpreset === tLen || +o.esize === eraseR || (!!o.bg && o.bg === bg) || (!!o.boardc && o.boardc === bc));
    });
  }

  // Keep focus off toolbar buttons, or a clicker's Enter/Space would "press" them as well as change slide.
  // (This also stops a mouse click on the toolbar ending a text box edit.)
  bar.addEventListener('mousedown', function (e) { e.preventDefault(); });
  bar.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  // Undo: tap = undo, hold = redo.
  var holdTimer = 0, held = false, undoBtn = $('[data-act="undo"]');
  undoBtn.addEventListener('pointerdown', function () {
    held = false;
    holdTimer = setTimeout(function () { held = true; redo(); }, LONG_PRESS);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (t) {
    undoBtn.addEventListener(t, function () { clearTimeout(holdTimer); });
  });

  bar.addEventListener('click', function (e) {
    var t = e.target.closest('button');
    if (!t) return;
    var d = t.dataset;
    if (d.go) return step(+d.go);
    if (d.zoom) return zoomCmd(d.zoom);
    if (d.tool) {
      var pop = t.parentNode.classList.contains('lj-wrap') ? t.nextElementSibling : null; // this tool's own pop-up, if it has one
      if (tool === d.tool && pop) togglePop(pop);
      else { setTool(d.tool); showPop(d.tool === 'shape' ? pop : null); } // Shapes: choose one straight away
      return;
    }
    if (d.shape) { shape = d.shape; showPop(null); return showChoices(); }
    if (d.colour) colour = d.colour;
    if (d.size) size = +d.size;
    if (d.hl) hlColour = d.hl;
    if (d.font) font = d.font;
    if (d.esize) eraseR = +d.esize;
    if (d.erase) { eraseWhole = d.erase === 'whole'; showPop(null); }
    if (d.colour || d.size || d.hl || d.font || d.erase || d.esize) return showChoices();
    if (d.tpreset) { tLen = +d.tpreset; return showChoices(); } // the menu stays open to adjust or start
    if (d.tadj) { tLen = nudge(tLen, +d.tadj); return showChoices(); }
    if (d.bg) return setBackground(d.bg);          // the menu stays open, so you can try a few
    if (d.boardc) return setBoardColour(d.boardc);
    if (d.obj) {
      showPop(null);
      finishEdit();
      var ink = inkOf(slides[cur]);
      return commit(ink, ink.items.concat([newObj(d.obj, viewOf(slides[cur]))]));
    }
    if (t.closest('.lj-menu')) showPop(null); // the ⋯ menu and the eraser's Clear page
    switch (d.act) {
      case 'toggle': return setOpen(!bar.classList.contains('lj-open'));
      case 'undo': if (held) held = false; else undo(); return;
      case 'group': group = !group; return t.classList.toggle('lj-on', group);
      case 'tidy': // it works on pen strokes, so switching it on picks up the pen
        tidy = !tidy;
        tidyRun = [];
        if (tidy && tool !== 'pen') setTool('pen');
        showPop(null);
        return t.classList.toggle('lj-on', tidy);
      case 'more': return togglePop(menu);
      case 'clear': return clearSlide();
      case 'clearall': return clearAll();
      case 'picture': return savePicture();
      case 'newboard': return newBoard();
      case 'delboard': return deleteBoard();
      case 'flip': return bar.classList.toggle('lj-right');
      case 'timer': return timerStart();
      case 'timertap': return timerTap();
      case 'timerclose': return timerStop();
    }
  });

  // ---------- Countdown timer ----------
  // Set in the ⋯ menu. Tap the time to pause or carry on; × closes it. At 0:00 it chimes and flashes until tapped.
  var timerEl = $('.lj-timer'), timeEl = $('.lj-tt');
  var tLen = 300, tState = 'off', tEnd = 0, tLeft = 0, tTick = 0, audio = null; // tLen, tLeft: seconds; tEnd: Date.now() at 0:00
  function clock(sec) { sec = Math.max(0, Math.ceil(sec)); return Math.floor(sec / 60) + ':' + ('0' + sec % 60).slice(-2); }
  function nudge(len, d) { // 15 s steps up to a minute, then whole minutes; 0:15 to 60:00
    var step = len < 60 || (len === 60 && d < 0) ? 15 : 60;
    return Math.max(15, Math.min(3600, len + d * step));
  }
  function timerSet(state) {
    tState = state;
    timerEl.className = 'lj-timer' + (state === 'off' ? '' : ' lj-show') + (state === 'pause' ? ' lj-paused' : '') + (state === 'done' ? ' lj-done' : '');
    clearInterval(tTick);
    if (state === 'run') tTick = setInterval(timerShow, 200);
    timerShow();
  }
  function timerShow() {
    var left = tState === 'run' ? (tEnd - Date.now()) / 1000 : tState === 'pause' ? tLeft : 0;
    if (tState === 'run' && left <= 0) { timerSet('done'); return chime(); }
    timeEl.textContent = clock(left);
  }
  function timerStart() {
    try { audio = audio || new AudioContext(); audio.resume(); } catch (e) { /* no sound */ } // made on a tap, so it may play later
    tEnd = Date.now() + tLen * 1000;
    timerSet('run');
  }
  function timerTap() {
    if (tState === 'run') { tLeft = (tEnd - Date.now()) / 1000; timerSet('pause'); }
    else if (tState === 'pause') { tEnd = Date.now() + tLeft * 1000; timerSet('run'); }
    else timerStop();
  }
  function timerStop() { timerSet('off'); }
  function chime() { // three soft rising bell notes
    if (!audio) return;
    [784, 988, 1319].forEach(function (f, i) {
      var o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * 0.3;
      o.type = 'sine';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.35, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
      o.connect(g).connect(audio.destination);
      o.start(t);
      o.stop(t + 1.5);
    });
  }

  // ---------- Navigation ----------
  var cur = -1;
  function navState() { // buttons that depend on which slide is showing
    var s = slides[cur];
    prev.disabled = cur === 0;
    var left = steps(s, false).length;
    next.disabled = cur === slides.length - 1 && !left;
    [].forEach.call(s.querySelectorAll('[data-reveal]'), function (b) { b.disabled = !left; });
    bar.classList.toggle('lj-board', isBoard(s));
    bar.classList.toggle('lj-popup', !!s.ljPopup);
    if (tool === 'hand' && !isBoard(s)) setTool('pen');
    matchPen();
    showChoices();
  }
  function go(i) {
    i = Math.max(0, Math.min(slides.length - 1, i));
    if (i === cur) return;
    finishEdit();
    sel = null;
    if (slides[cur]) slides[cur].classList.remove('lj-current');
    cur = i;
    slides[cur].classList.add('lj-current');
    navState();
    redraw();
    drawLive();
    document.dispatchEvent(new CustomEvent('lesson:slide', { detail: { slide: slides[cur], index: cur } }));
  }
  function steps(s, shown) {
    return [].filter.call(s.querySelectorAll('.step'), function (e) { return e.classList.contains('lj-shown') === shown; });
  }
  // Next shows the slide's next hidden step; Previous hides the last shown one. With none left, the slide changes.
  function step(d) {
    var list = steps(slides[cur], d < 0);
    if (!list.length) return go(cur + d);
    list[d > 0 ? 0 : list.length - 1].classList.toggle('lj-shown', d > 0);
    navState();
  }
  // Slide content: data-reveal buttons show the next step; data-goto="id" jumps to that slide.
  // Touch taps while a tool is selected never get here (they draw instead).
  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('.lj-current [data-reveal], .lj-current [data-goto]');
    if (!t) return;
    if (t.hasAttribute('data-reveal')) { if (steps(slides[cur], false).length) step(1); return; }
    var i = slides.indexOf(document.getElementById(t.getAttribute('data-goto')));
    if (i >= 0) go(i);
  });

  var KEYS = { ArrowRight: 1, ArrowDown: 1, PageDown: 1, ' ': 1, Enter: 1, ArrowLeft: -1, ArrowUp: -1, PageUp: -1 };
  addEventListener('keydown', function (e) {
    var t = e.target;
    if (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) { // typing in a text box: slide keys don't apply
      if (e.key === 'Escape') { if (editing && t === editing.el) finishEdit(); else t.blur(); }
      return;
    }
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === 'Escape') return setOpen(false);
    var d = KEYS[e.key];
    if (!d) return;
    e.preventDefault();
    step(d);
  });

  // One slide per wheel movement: a burst of wheel events (or trackpad momentum) counts once.
  var lastWheel = -Infinity;
  addEventListener('wheel', function (e) {
    if (e.ctrlKey || !e.deltaY || editing) return; // Ctrl+wheel is browser zoom
    var quiet = e.timeStamp - lastWheel > WHEEL_GAP;
    lastWheel = e.timeStamp;
    if (quiet) step(e.deltaY > 0 ? 1 : -1);
  }, { passive: true });

  addEventListener('resize', fit);
  go(0);
  fit();
})();
