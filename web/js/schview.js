'use strict';
// Schematic view (2.x): the same circuit as the breadboard, drawn and edited as a schematic.
//
// Model (in the project):
//  - part.sch = { x, y, rot }: where a part's symbol sits (symbols: WB.Schematic.symbol);
//  - project.schWires = [{ id, pts: [[x, y], …] }]: wires are polylines; they connect by
//    geometry, as in KiCad: a wire's end or corner on a pin or a ground symbol joins them (a
//    wire passing over a pin doesn't), and a wire's end or corner on another wire (its corner
//    or its line) joins the two wires (crossing lines don't);
//  - project.schSyms = [{ id, kind: 'gnd', x, y }]: ground symbols (joined to the circuit's GND).
// The simulation uses every connection from both views (circuit.js calls SchView.groups).
// A connection that exists in only one view shows in the other as a dashed "ratsnest" line
// (click one in the schematic to turn it into a wire).
(function (WB) {
  const G = 10; // grid
  const snap = (v) => Math.round(v / G) * G;
  const PARTS = WB.PARTS;
  const esc = (s) => WB.esc(String(s));
  const WIRE = '#0a7a3d', SEL = '#2563eb', RAT = '#e8590c';

  // ---------------------------------------------------------------- geometry
  function symPins(part) {
    const sym = WB.Schematic.symbol(part);
    if (!sym || !part.sch) return [];
    return sym.pins.map((q) => { const [x, y] = WB.rotPt(q.x, q.y, part.sch.rot || 0); return { id: q.id, key: part.id + ':' + q.id, x: part.sch.x + x, y: part.sch.y + y, dir: q.dir }; });
  }
  const onSeg = (p, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    if (!L2) return p[0] === a[0] && p[1] === a[1];
    const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2;
    if (t < -1e-9 || t > 1 + 1e-9) return false;
    return Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / Math.sqrt(L2) < 0.5;
  };
  const touches = (w, p) => { for (let i = 1; i < w.pts.length; i++) if (onSeg(p, w.pts[i - 1], w.pts[i])) return true; return false; };
  // a pin or ground symbol connects only where a wire ends or turns (a wire passing over a pin
  // does not connect to it, as in KiCad)
  const atVertex = (w, p) => w.pts.some((q) => q[0] === p[0] && q[1] === p[1]);

  // Groups of connected terminals (pin keys and 'GND0') made by the schematic's wires and
  // ground symbols. Used by circuit.js (the simulation) and for the ratsnest.
  function groups(project) {
    const wires = project.schWires || [], gnds = project.schSyms || [];
    const parent = new Map();
    const find = (k) => { let r = k; while (parent.get(r) !== r) r = parent.get(r); while (parent.get(k) !== r) { const n = parent.get(k); parent.set(k, r); k = n; } return r; };
    const add = (k) => { if (!parent.has(k)) parent.set(k, k); };
    const union = (a, b) => { add(a); add(b); const x = find(a), y = find(b); if (x !== y) parent.set(x, y); };
    wires.forEach((w) => add('W:' + w.id));
    // wire to wire: a corner / end of one on the other
    for (const w of wires) for (const p of w.pts) for (const o of wires) if (o !== w && touches(o, p)) union('W:' + w.id, 'W:' + o.id);
    // pins: on a wire, or on another pin
    const pinAt = new Map();
    for (const part of project.parts) for (const q of symPins(part)) {
      add(q.key);
      const k = q.x + ',' + q.y;
      if (pinAt.has(k)) union(q.key, pinAt.get(k)); else pinAt.set(k, q.key);
      for (const w of wires) if (atVertex(w, [q.x, q.y])) union(q.key, 'W:' + w.id);
    }
    for (const g of gnds) {
      add('GND0');
      for (const w of wires) if (atVertex(w, [g.x, g.y])) union('GND0', 'W:' + w.id);
      const k = pinAt.get(g.x + ',' + g.y);
      if (k) union('GND0', k);
    }
    const byRoot = new Map();
    for (const k of parent.keys()) {
      if (k.startsWith('W:')) continue;
      const r = find(k);
      if (!byRoot.has(r)) byRoot.set(r, []);
      byRoot.get(r).push(k);
    }
    return [...byRoot.values()].filter((g) => g.length > 1);
  }

  // Ratsnest: for each net of the whole circuit, the pieces it falls into in one view
  // (`pieces`: key -> piece id), joined by the shortest lines (Prim). pos(key) -> [x, y] or null.
  function ratsnest(nets, pieceOf, pos) {
    const lines = [];
    for (const keys of nets) {
      const byPiece = new Map();
      for (const k of keys) {
        const p = pos(k);
        if (!p) continue;
        const id = pieceOf(k);
        if (!byPiece.has(id)) byPiece.set(id, []);
        byPiece.get(id).push(p);
      }
      if (byPiece.size < 2) continue;
      const pieces = [...byPiece.values()];
      const inTree = [pieces[0]], rest = pieces.slice(1);
      while (rest.length) {
        let best = null;
        for (let i = 0; i < rest.length; i++) for (const a of rest[i]) for (const t of inTree) for (const b of t) {
          const d = Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
          if (!best || d < best.d) best = { d, i, a, b };
        }
        lines.push([best.b, best.a]);
        inTree.push(rest.splice(best.i, 1)[0]);
      }
    }
    return lines;
  }

  // ---------------------------------------------------------------- the view
  const S = (WB.SchView = {
    app: null, on: false, view: { x: 40, y: 40, z: 1 }, sel: null, mode: null, hover: null,
    groups,
    init(app) {
      this.app = app;
      const st = document.getElementById('stage');
      const wrap = document.createElement('div');
      wrap.id = 'sch-wrap';
      wrap.hidden = true;
      wrap.innerHTML = `<svg id="sch-svg" xmlns="http://www.w3.org/2000/svg"><defs><pattern id="schGrid" width="10" height="10" patternUnits="userSpaceOnUse"><circle cx="0" cy="0" r="0.6" fill="#c9ced6"/></pattern></defs>
        <rect class="sch-bg" width="100%" height="100%" fill="#fff"/><g class="sch-root"><rect class="sch-grid" x="-5000" y="-5000" width="10000" height="10000" fill="url(#schGrid)"/>
        <g class="sch-wires"></g><g class="sch-parts"></g><g class="sch-syms"></g><g class="sch-dots"></g><g class="sch-rats"></g><g class="sch-over"></g></g></svg>
        <div class="sch-tools">
          <button data-sch="wire" title="Draw a wire (W): click a pin or a wire, click for corners, click a pin / wire / ground to finish (Esc cancels)">✎ Wire</button>
          <button data-sch="gnd" title="Place a ground symbol (G)">⏚ Ground</button>
          <button data-sch="rot" title="Rotate the selected part (R)">↻ Rotate</button>
          <button data-sch="rats" title="Turn every dashed ratsnest line into a wire">⇢ Wire all</button>
          <button data-sch="auto" title="Lay out the whole schematic again (parts and wires)">Auto-arrange</button>
          <button data-sch="fit" title="Fit to the window">Fit</button>
        </div><div class="sch-tip"></div>`;
      st.appendChild(wrap);
      this.wrap = wrap;
      this.svg = wrap.querySelector('#sch-svg');
      this.root = wrap.querySelector('.sch-root');
      this.bind();
    },
    show(on) {
      const app = this.app;
      this.on = on;
      document.getElementById('canvas').style.display = on ? 'none' : '';
      const zb = document.getElementById('zoombar'); if (zb) zb.style.display = on ? 'none' : '';
      this.wrap.hidden = !on;
      document.querySelectorAll('[data-cmd="view:bb"],[data-cmd="view:sch"]').forEach((b) => b.classList.toggle('on', b.dataset.cmd === (on ? 'view:sch' : 'view:bb')));
      if (!on) { app.editor.render(); this.renderBB(); return; }
      const need = app.project.parts.filter((p) => !p.sch && WB.Schematic.symbol(p));
      if (need.length && need.length === app.project.parts.filter((p) => WB.Schematic.symbol(p)).length && !(app.project.schWires || []).length) {
        // first time: lay the schematic out from the breadboard's connections
        this.autoArrange(true);
      } else if (need.length) this.placeNew(need);
      this.render();
      if (need.length) this.fit();
    },
    // parts without a schematic place: to the right of the others, one under the other
    placeNew(list) {
      const placed = this.app.project.parts.filter((p) => p.sch);
      let x = 0, y = 0;
      if (placed.length) { const b = this.extent(); x = snap(b[2] + 60); y = snap(b[1]); }
      for (const p of list) {
        const sym = WB.Schematic.symbol(p);
        p.sch = { x: snap(x - sym.box[0]), y: snap(y - sym.box[1]), rot: 0 };
        y += sym.box[3] - sym.box[1] + 40;
      }
      this.app.saveLocal();
    },
    autoArrange(first) {
      const app = this.app;
      if (app.locked()) return app.lockedToast();
      if (!first && !confirm('Lay out the whole schematic again? Every symbol is moved and the schematic wires are drawn anew (the breadboard stays as it is).')) return;
      const lay = WB.Schematic.autoLayout(app);
      const doIt = () => {
        for (const p of app.project.parts) { const q = lay.pos.get(p.id); if (q) p.sch = q; }
        app.project.schWires = lay.wires.map((pts) => ({ id: WB.uid('sw'), pts }));
        app.project.schSyms = lay.gnds.map((g) => ({ id: WB.uid('gs'), kind: 'gnd', x: g.x, y: g.y }));
        const left = app.project.parts.filter((p) => !p.sch && WB.Schematic.symbol(p));
        if (left.length) this.placeNew(left);
      };
      if (first) { doIt(); app.topo = null; app.saveLocal(); } else app.mutate(doIt);
      this.render();
      this.fit();
    },

    // ---------------------------------------------------------------- drawing
    extent() {
      let b = null;
      const grow = (x0, y0, x1, y1) => { b = b ? [Math.min(b[0], x0), Math.min(b[1], y0), Math.max(b[2], x1), Math.max(b[3], y1)] : [x0, y0, x1, y1]; };
      for (const p of this.app.project.parts) {
        if (!p.sch) continue;
        const sym = WB.Schematic.symbol(p);
        if (!sym) continue;
        const c = [[sym.box[0], sym.box[1]], [sym.box[2], sym.box[3]], [sym.box[0], sym.box[3]], [sym.box[2], sym.box[1]]].map(([x, y]) => WB.rotPt(x, y, p.sch.rot || 0));
        grow(p.sch.x + Math.min(...c.map((q) => q[0])), p.sch.y + Math.min(...c.map((q) => q[1])), p.sch.x + Math.max(...c.map((q) => q[0])), p.sch.y + Math.max(...c.map((q) => q[1])));
      }
      for (const w of this.app.project.schWires || []) for (const [x, y] of w.pts) grow(x, y, x, y);
      return b || [0, 0, 400, 300];
    },
    fit() {
      const b = this.extent(), r = this.svg.getBoundingClientRect();
      const W = Math.max(100, r.width), H = Math.max(100, r.height) - 40;
      const z = WB.clamp(Math.min(W / (b[2] - b[0] + 80), H / (b[3] - b[1] + 80)), 0.2, 2.5);
      this.view = { z, x: (W - (b[2] - b[0]) * z) / 2 - b[0] * z, y: 40 + (H - (b[3] - b[1]) * z) / 2 - b[1] * z };
      this.applyView();
    },
    applyView() { this.root.setAttribute('transform', `translate(${this.view.x},${this.view.y}) scale(${this.view.z})`); },
    render() {
      if (!this.on) return;
      const app = this.app, P = app.project, R = app.sim ? app.results : null;
      // a part added while this view is open: at the middle of the view
      const fresh = P.parts.filter((p) => !p.sch && WB.Schematic.symbol(p));
      if (fresh.length) {
        const r = this.svg.getBoundingClientRect();
        let cx = snap((r.width / 2 - this.view.x) / this.view.z), cy = snap((r.height / 2 - this.view.y) / this.view.z);
        for (const p of fresh) { const sym = WB.Schematic.symbol(p); p.sch = { x: snap(cx - (sym.box[0] + sym.box[2]) / 2), y: snap(cy - (sym.box[1] + sym.box[3]) / 2), rot: 0 }; cx += snap(sym.box[2] - sym.box[0] + 40); }
        app.topo = null;
      }
      const q = (s) => this.root.querySelector(s);
      // parts
      let h = '';
      for (const p of P.parts) {
        if (!p.sch) continue;
        const sym = WB.Schematic.symbol(p);
        if (!sym) continue;
        const sel = this.sel && this.sel.kind === 'part' && this.sel.id === p.id;
        // simple live state: a lit LED / lamp gets a glow
        const v = R && R.vis && R.vis[p.id];
        const lc = p.type === 'led' && WB.LEDC[p.props.color] ? WB.LEDC[p.props.color].on : '#ff3b30';
        const glow = v && (v.b > 0.05 || (p.type === 'logicout' && v.on)) ? `<circle cx="${(sym.box[0] + sym.box[2]) / 2}" cy="${(sym.box[1] + sym.box[3]) / 2}" r="${Math.max(14, (sym.box[2] - sym.box[0]) / 3)}" fill="${lc}" opacity="${0.15 + 0.25 * Math.min(1, v.b || 1)}" stroke="${lc}" stroke-opacity=".6"/>` : '';
        h += `<g class="sch-part${sel ? ' sel' : ''}" data-id="${esc(p.id)}" transform="translate(${p.sch.x},${p.sch.y}) rotate(${p.sch.rot || 0})">${glow}<rect class="sch-hit" x="${sym.box[0]}" y="${sym.box[1]}" width="${sym.box[2] - sym.box[0]}" height="${sym.box[3] - sym.box[1]}" fill="transparent"/>${sym.svg}</g>`;
      }
      q('.sch-parts').innerHTML = h;
      // wires
      h = '';
      const ends = new Map(); // point -> number of wire ends / pins there (for junction dots)
      const cnt = (x, y) => { const k = x + ',' + y; ends.set(k, (ends.get(k) || 0) + 1); };
      for (const w of P.schWires || []) {
        const sel = this.sel && this.sel.kind === 'wire' && this.sel.id === w.id;
        const d = 'M' + w.pts.map((p) => p.join(',')).join(' L');
        h += `<g class="sch-wire${sel ? ' sel' : ''}" data-id="${esc(w.id)}"><path class="sch-hit" d="${d}" stroke="transparent" stroke-width="9" fill="none"/><path d="${d}" stroke="${sel ? SEL : WIRE}" stroke-width="${sel ? 2.4 : 1.8}" fill="none" stroke-linejoin="round" stroke-linecap="round"/></g>`;
        cnt(...w.pts[0]); cnt(...w.pts[w.pts.length - 1]);
        for (let i = 1; i < w.pts.length - 1; i++) { cnt(...w.pts[i]); cnt(...w.pts[i]); }
      }
      q('.sch-wires').innerHTML = h;
      // junction dots: three or more wire ends at a point, or a wire end on another wire's line
      h = '';
      const wires = P.schWires || [];
      // every point where wires join gets a dot: three or more wire ends / corners, or a wire's
      // end or corner on another wire's line (that joins them, so it must be visible)
      const dotAt = new Set();
      for (const w of wires) for (const p of w.pts) {
        const k = p[0] + ',' + p[1];
        if (dotAt.has(k)) continue;
        const onLine = wires.some((o) => o !== w && touches(o, p) && !o.pts.some((r) => r[0] === p[0] && r[1] === p[1]));
        if (onLine || (ends.get(k) || 0) >= 3) { dotAt.add(k); h += `<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="${WIRE}"/>`; }
      }
      q('.sch-dots').innerHTML = h;
      // ground symbols
      h = '';
      for (const g of P.schSyms || []) {
        const sel = this.sel && this.sel.kind === 'gnd' && this.sel.id === g.id;
        const c = sel ? SEL : '#000';
        h += `<g class="sch-gnd" data-id="${esc(g.id)}"><rect x="${g.x - 11}" y="${g.y - 2}" width="22" height="20" fill="transparent"/><path d="M${g.x},${g.y} V${g.y + 7} M${g.x - 10},${g.y + 7} H${g.x + 10} M${g.x - 6.5},${g.y + 11} H${g.x + 6.5} M${g.x - 3},${g.y + 15} H${g.x + 3}" stroke="${c}" stroke-width="1.6" fill="none"/></g>`;
      }
      q('.sch-syms').innerHTML = h;
      this.renderRats();
      this.applyView();
    },
    // dashed lines for connections the schematic doesn't show yet
    ratLines() {
      const app = this.app, P = app.project, topo = app.getTopo();
      const pinPos = new Map();
      for (const p of P.parts) for (const q of symPins(p)) pinPos.set(q.key, [q.x, q.y]);
      const piece = new Map();
      groups(P).forEach((g, i) => g.forEach((k) => piece.set(k, 'g' + i)));
      const gndPiece = piece.get('GND0');
      return ratsnest(topo.nets.map((keys, n) => (n === 0 ? keys.concat(gndPiece ? ['GND0'] : []) : keys)), (k) => piece.get(k) || k, (k) => (k === 'GND0' ? this.gndPos() : pinPos.get(k) || null));
    },
    gndPos() { const g = (this.app.project.schSyms || [])[0]; return g ? [g.x, g.y] : null; },
    renderRats() {
      const lines = this.ratLines();
      this.rats = lines;
      this.root.querySelector('.sch-rats').innerHTML = lines.map(([a, b], i) => `<g class="sch-rat" data-i="${i}"><path d="M${a[0]},${a[1]} L${b[0]},${b[1]}" stroke="transparent" stroke-width="9"/><path d="M${a[0]},${a[1]} L${b[0]},${b[1]}" stroke="${RAT}" stroke-width="1.2" stroke-dasharray="4 3"/></g>`).join('');
      const tip = this.wrap.querySelector('.sch-tip');
      tip.textContent = lines.length ? `${lines.length} connection${lines.length > 1 ? 's' : ''} not drawn yet (dashed): click one to wire it, or ⇢ Wire all.` : '';
    },

    // ---------------------------------------------------------------- editing
    toWorld(e) { const r = this.svg.getBoundingClientRect(); return [(e.clientX - r.left - this.view.x) / this.view.z, (e.clientY - r.top - this.view.y) / this.view.z]; },
    // what is under the pointer: a pin end, a wire, a ground symbol, a part, a ratsnest line
    hit(e) {
      const [x, y] = this.toWorld(e), r = 6 / Math.min(1, this.view.z);
      for (const p of this.app.project.parts) for (const q of symPins(p)) if (Math.abs(q.x - x) <= r && Math.abs(q.y - y) <= r) return { kind: 'pin', x: q.x, y: q.y, key: q.key };
      const el = e.target.closest('.sch-part, .sch-wire, .sch-gnd, .sch-rat');
      if (!el) return { kind: 'none', x, y };
      if (el.classList.contains('sch-rat')) return { kind: 'rat', i: +el.dataset.i };
      if (el.classList.contains('sch-wire')) {
        const w = (this.app.project.schWires || []).find((o) => o.id === el.dataset.id);
        // a wire's corner or end: a place a new wire can start from
        const v = w && w.pts.find((p) => Math.abs(p[0] - x) <= r && Math.abs(p[1] - y) <= r);
        return { kind: 'wire', id: el.dataset.id, x: v ? v[0] : snap(x), y: v ? v[1] : snap(y), vertex: !!v };
      }
      return { kind: el.classList.contains('sch-gnd') ? 'gnd' : 'part', id: el.dataset.id, x, y };
    },
    bind() {
      const svg = this.svg, app = this.app;
      let drag = null;
      svg.addEventListener('wheel', (e) => {
        e.preventDefault();
        const r = svg.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
        const f = e.deltaY > 0 ? 0.9 : 1.1, z = WB.clamp(this.view.z * f, 0.15, 4);
        this.view.x = mx - ((mx - this.view.x) * z) / this.view.z; this.view.y = my - ((my - this.view.y) * z) / this.view.z; this.view.z = z;
        this.applyView();
      }, { passive: false });
      svg.addEventListener('pointerdown', (e) => {
        if (e.button === 1 || (e.button === 0 && e.altKey)) { drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: this.view.x, vy: this.view.y }; try { svg.setPointerCapture(e.pointerId); } catch (err) { /* fine without */ } return; }
        if (e.button !== 0) { if (this.mode) { this.cancel(); e.preventDefault(); } return; }
        const h = this.hit(e), locked = app.locked();
        // placing a ground symbol
        if (this.mode && this.mode.kind === 'gnd') {
          const x = h.kind === 'pin' || h.kind === 'wire' ? h.x : snap(h.x), y = h.kind === 'pin' || h.kind === 'wire' ? h.y : snap(h.y);
          app.mutate(() => { (app.project.schSyms = app.project.schSyms || []).push({ id: WB.uid('gs'), kind: 'gnd', x, y }); });
          this.mode = null; this.render(); return;
        }
        // drawing a wire: add a corner, or finish on a pin / wire / ground
        if (this.mode && this.mode.kind === 'wire') {
          const pt = h.kind === 'pin' || (h.kind === 'wire') ? [h.x, h.y] : this.mode.cursor || [snap(h.x), snap(h.y)];
          const first = !this.mode.pts;
          this.addCorner(pt);
          if (first) return; // that was the start of the wire
          const g = (app.project.schSyms || []).find((s) => s.x === pt[0] && s.y === pt[1]);
          if (h.kind === 'pin' || h.kind === 'wire' || g) this.finishWire();
          return;
        }
        if (h.kind === 'rat' && !locked) { this.wireRat(h.i); return; }
        if (!locked && (h.kind === 'pin' || (h.kind === 'wire' && h.vertex))) { this.startWire([h.x, h.y]); return; }
        if (h.kind === 'part' || h.kind === 'gnd' || h.kind === 'wire') {
          this.sel = { kind: h.kind, id: h.id };
          if (h.kind === 'part') { app.selection = new Set([h.id]); app.refreshInspector(); }
          this.render();
          if (!locked && (h.kind === 'part' || h.kind === 'gnd')) {
            const obj = h.kind === 'part' ? app.part(h.id).sch : app.project.schSyms.find((g) => g.id === h.id);
            drag = { kind: 'move', obj, sx: h.x, sy: h.y, ox: obj.x, oy: obj.y, snap: app.snapshot(), moved: false, att: this.attached(h.kind === 'part' ? symPins(app.part(h.id)).map((q) => [q.x, q.y]) : [[obj.x, obj.y]]) };
            try { svg.setPointerCapture(e.pointerId); } catch (err) { /* fine without */ }
          }
          return;
        }
        this.sel = null; app.selection = new Set(); app.refreshInspector(); this.render();
        drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: this.view.x, vy: this.view.y };
        try { svg.setPointerCapture(e.pointerId); } catch (err) { /* fine without */ }
      });
      svg.addEventListener('pointermove', (e) => {
        if (drag && drag.kind === 'pan') { this.view.x = drag.vx + e.clientX - drag.sx; this.view.y = drag.vy + e.clientY - drag.sy; this.applyView(); return; }
        if (drag && drag.kind === 'move') {
          const [x, y] = this.toWorld(e), nx = snap(drag.ox + x - drag.sx), ny = snap(drag.oy + y - drag.sy);
          if (nx !== drag.obj.x || ny !== drag.obj.y) { drag.obj.x = nx; drag.obj.y = ny; drag.moved = true; this.follow(drag.att, nx - drag.ox, ny - drag.oy); this.render(); }
          return;
        }
        if (this.mode && this.mode.kind === 'wire') {
          const h = this.hit(e);
          this.mode.cursor = h.kind === 'pin' || h.kind === 'wire' ? [h.x, h.y] : [snap(h.x), snap(h.y)];
          this.drawRubber();
        }
        // while running: the voltage of a wire under the pointer
        if (app.sim && app.results) {
          const el = e.target.closest('.sch-wire');
          const tip = this.wrap.querySelector('.sch-tip');
          if (el) { const v = this.wireVolts(el.dataset.id); if (v !== null) tip.textContent = `${v.toFixed(3)} V`; }
        }
      });
      const up = () => {
        if (drag && drag.kind === 'move' && drag.moved) { app.pushUndo(drag.snap); app.changed(); this.render(); }
        drag = null;
      };
      svg.addEventListener('pointerup', up);
      svg.addEventListener('pointercancel', up);
      svg.addEventListener('dblclick', (e) => { if (this.mode && this.mode.kind === 'wire') { this.finishWire(); e.preventDefault(); } });
      this.wrap.querySelector('.sch-tools').addEventListener('click', (e) => {
        const b = e.target.closest('[data-sch]');
        if (b) this.tool(b.dataset.sch);
      });
      document.addEventListener('keydown', (e) => {
        if (!this.on || (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]'))) return;
        const k = e.key.toLowerCase();
        if (k === 'escape') { if (this.mode) this.cancel(); else { this.sel = null; this.render(); } }
        else if ((k === 'delete' || k === 'backspace') && this.sel) { this.del(); e.preventDefault(); e.stopPropagation(); }
        else if (k === 'r' && !e.ctrlKey && !e.metaKey) { this.tool('rot'); e.stopPropagation(); }
        else if (k === 'w' && !e.ctrlKey && !e.metaKey) { this.tool('wire'); e.stopPropagation(); }
        else if (k === 'g' && !e.ctrlKey && !e.metaKey) { this.tool('gnd'); e.stopPropagation(); }
        else if (k === 'f' && !e.ctrlKey && !e.metaKey) { this.fit(); e.stopPropagation(); }
      }, true);
    },
    tool(t) {
      const app = this.app;
      if (t === 'fit') return this.fit();
      if (app.locked() && t !== 'fit') return app.lockedToast();
      if (t === 'auto') return this.autoArrange(false);
      if (t === 'rats') return this.wireAllRats();
      if (t === 'gnd') { this.mode = { kind: 'gnd' }; app.toast('Click where the ground symbol goes'); return; }
      if (t === 'wire') { this.mode = { kind: 'wire', pts: null }; app.toast('Click a pin or a wire to start the wire'); return; }
      if (t === 'rot') {
        if (!this.sel || this.sel.kind !== 'part') return app.toast('Select a part first');
        const p = app.part(this.sel.id);
        app.mutate(() => { p.sch.rot = ((p.sch.rot || 0) + 90) % 360; });
        this.render();
      }
    },
    del() {
      const app = this.app, s = this.sel;
      if (app.locked()) return app.lockedToast();
      if (s.kind === 'wire') app.mutate(() => { app.project.schWires = app.project.schWires.filter((w) => w.id !== s.id); });
      else if (s.kind === 'gnd') app.mutate(() => { app.project.schSyms = app.project.schSyms.filter((g) => g.id !== s.id); });
      else if (s.kind === 'part') { app.selection = new Set([s.id]); app.deleteSelection(); }
      this.sel = null;
      this.render();
    },
    // ---------------- wires that follow a moved symbol
    // The wires with an end on one of `points` (a symbol's pins, or a ground symbol): their
    // original corners, and which ends are attached.
    attached(points) {
      const at = (p) => points.some((q) => q[0] === p[0] && q[1] === p[1]);
      const out = [];
      for (const w of this.app.project.schWires || []) {
        const a = at(w.pts[0]), b = at(w.pts[w.pts.length - 1]);
        if (a || b) out.push({ w, a, b, orig: w.pts.map((q) => q.slice()) });
      }
      return out;
    },
    // move the attached ends by (dx, dy), keeping every run horizontal or vertical: the corner
    // next to a moved end slides along with it (a straight wire gets a Z bend first)
    follow(att, dx, dy) {
      for (const it of att) {
        let pts = it.orig.map((q) => q.slice());
        if (it.a && it.b) { it.w.pts = pts.map(([x, y]) => [x + dx, y + dy]); continue; }
        if (!it.a) pts.reverse();
        if (pts.length === 2) {
          const [p0, p1] = pts;
          if (p0[1] === p1[1]) { const mx = snap((p0[0] + p1[0]) / 2); pts = [p0, [mx, p0[1]], [mx, p1[1]], p1]; }
          else if (p0[0] === p1[0]) { const my = snap((p0[1] + p1[1]) / 2); pts = [p0, [p0[0], my], [p1[0], my], p1]; }
        }
        const horiz = pts[0][1] === pts[1][1];
        pts[0] = [pts[0][0] + dx, pts[0][1] + dy];
        if (pts.length > 2) { if (horiz) pts[1] = [pts[1][0], pts[0][1]]; else pts[1] = [pts[0][0], pts[1][1]]; }
        // drop repeated points (a corner in a straight line may be a junction: it stays)
        const clean = [];
        for (const q of pts) if (!clean.length || clean[clean.length - 1][0] !== q[0] || clean[clean.length - 1][1] !== q[1]) clean.push(q);
        if (!it.a) clean.reverse();
        it.w.pts = clean.length >= 2 ? clean : [clean[0], clean[0]];
      }
    },

    // ---------------- wires
    startWire(p) { this.mode = { kind: 'wire', pts: [p], cursor: p }; this.drawRubber(); },
    // the next corner: an L from the last point (horizontal first) unless already in line
    addCorner(p) {
      const m = this.mode;
      if (!m.pts) { m.pts = [p]; return; }
      const last = m.pts[m.pts.length - 1];
      if (last[0] !== p[0] && last[1] !== p[1]) m.pts.push([p[0], last[1]]);
      if (last[0] !== p[0] || last[1] !== p[1]) m.pts.push(p);
      this.drawRubber();
    },
    finishWire() {
      const m = this.mode, app = this.app;
      this.mode = null;
      this.root.querySelector('.sch-over').innerHTML = '';
      if (!m || !m.pts || m.pts.length < 2) return;
      app.mutate(() => { (app.project.schWires = app.project.schWires || []).push({ id: WB.uid('sw'), pts: m.pts }); });
      this.render();
    },
    cancel() { this.mode = null; this.root.querySelector('.sch-over').innerHTML = ''; },
    drawRubber() {
      const m = this.mode, o = this.root.querySelector('.sch-over');
      if (!m || !m.pts || !m.cursor) { o.innerHTML = ''; return; }
      const last = m.pts[m.pts.length - 1], c = m.cursor;
      const pts = m.pts.concat(last[0] !== c[0] && last[1] !== c[1] ? [[c[0], last[1]], c] : [c]);
      o.innerHTML = `<path d="M${pts.map((p) => p.join(',')).join(' L')}" stroke="${SEL}" stroke-width="1.6" fill="none" stroke-dasharray="5 3"/>`;
    },
    lPath(a, b) { return a[0] === b[0] || a[1] === b[1] ? [a, b] : [a, [b[0], a[1]], b]; },
    // A wire from a to b that doesn't touch anything else: L shapes first, then Z shapes with
    // the middle run moved out step by step; the shortest clean one (else the plain L).
    route(a, b, extra) {
      const P = this.app.project, wires = (P.schWires || []).concat(extra || []);
      const pts = [];
      for (const part of P.parts) for (const q of symPins(part)) pts.push([q.x, q.y]);
      for (const g of P.schSyms || []) pts.push([g.x, g.y]);
      for (const w of wires) for (const q of w.pts) pts.push(q);
      const same = (p, q) => p[0] === q[0] && p[1] === q[1];
      const clean = (path) => {
        for (let i = 1; i < path.length; i++) {
          const s0 = path[i - 1], s1 = path[i];
          // nothing else on this run (its own two ends a and b may sit on their pins)
          for (const q of pts) if (onSeg(q, s0, s1) && !(same(q, a) || same(q, b))) return false;
        }
        // its corners must not land on another wire
        for (let i = 1; i < path.length - 1; i++) if (wires.some((w) => touches(w, path[i]))) return false;
        return true;
      };
      const len = (path) => path.reduce((t, q, i) => (i ? t + Math.abs(q[0] - path[i - 1][0]) + Math.abs(q[1] - path[i - 1][1]) : 0), 0);
      const simplify = (path) => path.filter((q, i) => i === 0 || !same(q, path[i - 1]));
      const cands = [this.lPath(a, b), a[0] === b[0] || a[1] === b[1] ? null : [a, [a[0], b[1]], b]].filter(Boolean);
      for (let d = 10; d <= 300; d += 10) for (const sg of [1, -1]) {
        const ym = (sg > 0 ? Math.max(a[1], b[1]) : Math.min(a[1], b[1])) + sg * d, xm = (sg > 0 ? Math.max(a[0], b[0]) : Math.min(a[0], b[0])) + sg * d;
        cands.push([a, [a[0], ym], [b[0], ym], b], [a, [xm, a[1]], [xm, b[1]], b]);
        const my = snap((a[1] + b[1]) / 2) + sg * d, mx = snap((a[0] + b[0]) / 2) + sg * d;
        cands.push([a, [a[0], my], [b[0], my], b], [a, [mx, a[1]], [mx, b[1]], b]);
      }
      let best = null;
      for (const c of cands.map(simplify)) if (clean(c) && (!best || len(c) < len(best))) best = c;
      return best || this.lPath(a, b);
    },
    wireRat(i) {
      const r = this.rats && this.rats[i];
      if (!r) return;
      this.app.mutate(() => { (this.app.project.schWires = this.app.project.schWires || []).push({ id: WB.uid('sw'), pts: this.route(r[0], r[1]) }); });
      this.render();
    },
    wireAllRats() {
      const r = this.rats || [];
      if (!r.length) return this.app.toast('Every connection is already drawn.');
      this.app.mutate(() => { for (const [a, b] of r) this.app.project.schWires.push({ id: WB.uid('sw'), pts: this.route(a, b) }); });
      this.render();
      this.app.toast(`${r.length} wire${r.length > 1 ? 's' : ''} added — drag the symbols or use Auto-arrange for a tidier drawing.`);
    },
    // voltage of the net a schematic wire belongs to (while running)
    wireVolts(id) {
      const app = this.app, w = (app.project.schWires || []).find((o) => o.id === id);
      if (!w || !app.results) return null;
      const g = groups(app.project).find((gr) => gr.some((k) => k === 'GND0' || symPins(app.part(k.split(':')[0]) || {}).some((q) => q.key === k && atVertex(w, [q.x, q.y]))));
      if (!g) return null;
      if (g.includes('GND0')) return 0;
      const node = app.getTopo().nodeOf.get(g.find((k) => k !== 'GND0'));
      return node === undefined ? null : node === 0 ? 0 : app.results.V[node] || 0;
    },

    // ---------------------------------------------------------------- breadboard ratsnest
    // Connections made only in the schematic, drawn on the breadboard as dashed lines.
    bbRatLines() {
      const app = this.app, P = app.project;
      if (!(P.schWires || []).length && !(P.schSyms || []).length) return [];
      const full = app.getTopo(), bb = WB.Circuit.build(P, { noSchematic: true, noPcb: true });
      const pos = new Map();
      for (const p of P.parts) { const def = PARTS[p.type]; if (!def || def.holes) continue; for (const q of WB.worldPins(p)) pos.set(p.id + ':' + q.id, [q.x, q.y]); }
      return ratsnest(full.nets, (k) => 'n' + bb.nodeOf.get(k), (k) => pos.get(k) || null);
    },
    renderBB() {
      const layer = document.getElementById('layer-rats');
      if (!layer) return;
      const lines = this.app && !this.on ? this.bbRatLines() : [];
      layer.innerHTML = lines.map(([a, b]) => `<path d="M${a[0]},${a[1]} L${b[0]},${b[1]}"/>`).join('');
    },
  });
})(window.WB);
