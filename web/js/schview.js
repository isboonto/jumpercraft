'use strict';
// Schematic view: the same circuit as the breadboard, drawn and edited as a schematic.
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
  const CONTROL = new Set(['press', 'toggle', 'knob', 'cycle']); // parts a symbol can stand in for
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

  // can the schematic connect anything? Two pins placed on each other do so without any wire
  const hasJoints = (P) => !!((P.schWires || []).length || (P.schSyms || []).length || P.parts.some((p) => p.sch));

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
    groups, hasJoints,
    init(app) {
      this.app = app;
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
        </div><div class="sch-tip"></div>`;
      document.getElementById('canvas').after(wrap); // below the zoom bar, messages and dialogs
      this.wrap = wrap;
      this.svg = wrap.querySelector('#sch-svg');
      this.root = wrap.querySelector('.sch-root');
      this.bind();
    },
    show(on) {
      const app = this.app, was = this.on;
      this.on = on;
      document.getElementById('canvas').style.display = on ? 'none' : '';
      const zb = document.getElementById('zoombar'); if (zb) zb.style.display = '';
      this.wrap.hidden = !on;
      this.cancel();
      this.sel = null;
      app.closePropDialog();
      this.markTab();
      if (!on) {
        if (was) {
          const n = this.autoWire();
          if (n) { app.topo = null; app.saveLocal(); app.updateModified(); app.toast(n === 1 ? 'Added 1 wire for a connection from the Schematic tab' : `Added ${n} wires for the connections from the Schematic tab`); }
        }
        app.editor.render(); app.editor.applyView(); this.renderBB();
        // parts added in another tab may be out of sight there
        if (this.newOnBB && !(WB.PcbView && WB.PcbView.on)) { this.newOnBB = false; app.editor.fit(); }
        return;
      }
      app.selection = new Set([...app.selection].filter((id) => app.part(id))); // no jumper wires here
      this.adoptWires();
      app.refreshInspector();
      const need = app.project.parts.filter((p) => !p.sch && WB.Schematic.symbol(p));
      if (need.length && need.length === app.project.parts.filter((p) => WB.Schematic.symbol(p)).length && !(app.project.schWires || []).length) {
        // first time: lay the schematic out from the breadboard's connections
        this.autoArrange(true);
      } else if (need.length) this.placeNew(need);
      this.render();
      if (need.length) this.fit();
    },
    // circuit warnings stay below a view's buttons, also when those wrap to more rows
    keepClear(tools) {
      if (!tools || typeof ResizeObserver === 'undefined') return;
      new ResizeObserver(() => { if (tools.offsetHeight) document.getElementById('stage').style.setProperty('--tools-end', 34 + tools.offsetTop + tools.offsetHeight + 'px'); }).observe(tools);
    },
    // the tab of the view that is open
    markTab() {
      const v = WB.PcbView && WB.PcbView.on ? 'pcb' : this.on ? 'sch' : 'bb';
      document.querySelectorAll('#view-switch button').forEach((b) => { const on = b.dataset.cmd === 'view:' + v; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
      if (v !== this.tab) { this.tab = v; this.app.showParts(v === 'sch' ? 'sym' : 'dev'); }
      document.body.classList.toggle('view-sch', v === 'sch');
      document.body.classList.toggle('view-pcb', v === 'pcb');
    },

    // ---------------------------------------------------------------- where symbols go
    // A placed symbol's box on the sheet: [x0, y0, x1, y1]
    // (kind 'bodyBox': without its name and value)
    boxOf(p, at, kind) {
      const sym = WB.Schematic.symbol(p), q = at || p.sch;
      if (!sym || !q) return null;
      const c = [[0, 1], [2, 3], [0, 3], [2, 1]].map(([i, j]) => WB.rotPt(sym[kind || 'box'][i], sym[kind || 'box'][j], q.rot || 0));
      const xs = c.map((v) => v[0]), ys = c.map((v) => v[1]);
      return [q.x + Math.min(...xs), q.y + Math.min(...ys), q.x + Math.max(...xs), q.y + Math.max(...ys)];
    },
    // A new part's place: where it was dropped (at), or the free place nearest to the middle of the
    // view. null for a part without a symbol.
    placeFor(p, at) {
      const sym = WB.Schematic.symbol(p);
      if (!sym) return null;
      const r = this.svg.getBoundingClientRect();
      const m = at || { x: (r.width / 2 - this.view.x) / this.view.z, y: (r.height / 2 - this.view.y) / this.view.z };
      const c = { x: snap(m.x - (sym.box[0] + sym.box[2]) / 2), y: snap(m.y - (sym.box[1] + sym.box[3]) / 2), rot: 0 };
      if (at) return c;
      const boxes = this.app.project.parts.filter((q) => q !== p && q.sch).map((q) => this.boxOf(q)).filter(Boolean);
      const wires = this.app.project.schWires || [];
      const free = (q) => {
        const b = this.boxOf(p, q), g = 2 * G;
        if (boxes.some((o) => b[0] - g < o[2] && b[2] + g > o[0] && b[1] - g < o[3] && b[3] + g > o[1])) return false;
        return !wires.some((w) => w.pts.some((v, i) => i && Math.min(v[0], w.pts[i - 1][0]) < b[2] + G && Math.max(v[0], w.pts[i - 1][0]) > b[0] - G && Math.min(v[1], w.pts[i - 1][1]) < b[3] + G && Math.max(v[1], w.pts[i - 1][1]) > b[1] - G));
      };
      for (let ring = 0; ring < 120; ring++) {
        let best = null;
        for (let i = -ring; i <= ring; i++) for (const [dx, dy] of [[i, -ring], [i, ring], [-ring, i], [ring, i]]) {
          const q = { x: c.x + dx * 2 * G, y: c.y + dy * 2 * G, rot: 0 }, d = dx * dx + dy * dy;
          if ((!best || d < best.d) && free(q)) best = { q, d };
        }
        if (best) return best.q;
      }
      return c;
    },
    // The wires and ground symbols that belong to these parts alone (they go along with a copy)
    inside(ids) {
      const P = this.app.project, at = new Set();
      for (const p of P.parts) if (ids.has(p.id)) for (const q of symPins(p)) at.add(q.x + ',' + q.y);
      const gnds = (P.schSyms || []).filter((g) => at.has(g.x + ',' + g.y));
      const wires = (P.schWires || []).filter((w) => at.has(w.pts[0].join()) && at.has(w.pts[w.pts.length - 1].join()));
      return WB.clone({ wires, gnds });
    },
    // Copies (already in the project, still on top of the originals): to the pointer, or a step away
    placeCopies(parts, sch, n, step) {
      const P = this.app.project, bs = parts.map((p) => this.boxOf(p)).filter(Boolean);
      if (!bs.length) return;
      const x0 = Math.min(...bs.map((b) => b[0])), y0 = Math.min(...bs.map((b) => b[1]));
      const m = !step && this.mouse;
      const dx = m ? snap(m.x - x0) : 40 * n, dy = m ? snap(m.y - y0) : 40 * n;
      for (const p of parts) if (p.sch) p.sch = { ...p.sch, x: p.sch.x + dx, y: p.sch.y + dy };
      for (const w of (sch && sch.wires) || []) (P.schWires = P.schWires || []).push({ id: WB.uid('sw'), pts: w.pts.map(([x, y]) => [x + dx, y + dy]) });
      for (const g of (sch && sch.gnds) || []) (P.schSyms = P.schSyms || []).push({ ...g, id: WB.uid('gs'), x: g.x + dx, y: g.y + dy });
    },
    // Before parts are deleted: returns what to do afterwards, namely remove the wires and ground
    // symbols that only led to them. One that still joins other parts stays.
    beforeDelete(ids) {
      const P = this.app.project, at = new Set();
      for (const p of P.parts) if (ids.has(p.id)) for (const q of symPins(p)) at.add(q.x + ',' + q.y);
      return () => {
        if (!at.size) return;
        const sig = () => groups(P).map((g) => g.slice().sort().join()).sort().join('|');
        const base = sig();
        const drop = (key, bad) => { for (const o of (P[key] || []).filter(bad)) { const was = P[key]; P[key] = was.filter((q) => q !== o); if (sig() !== base) P[key] = was; else if (o.pts) for (const v of [o.pts[0], o.pts[o.pts.length - 1]]) at.add(v.join()); } };
        drop('schWires', (w) => at.has(w.pts[0].join()) || at.has(w.pts[w.pts.length - 1].join()));
        drop('schSyms', (g) => at.has(g.x + ',' + g.y));
      };
    },
    // Moving or turning a symbol must not cut a connection (for example where another wire joined
    // the middle of one that moved). before: groups() from before; draws what is missing now.
    keepJoined(was) {
      const before = was.groups, P = this.app.project, piece = new Map(), pos = new Map();
      // a wire whose two ends came together has no length left: what it joined is joined again below
      P.schWires = (P.schWires || []).filter((w) => w.pts.some((q) => q[0] !== w.pts[0][0] || q[1] !== w.pts[0][1]));
      groups(P).forEach((g, i) => g.forEach((k) => piece.set(k, i)));
      for (const p of P.parts) for (const q of symPins(p)) pos.set(q.key, [q.x, q.y]);
      const id = (k) => (piece.has(k) ? piece.get(k) : k);
      for (const g of before) {
        if (!g.includes('GND0')) continue;
        const done = new Set([id('GND0')]);
        for (const k of g) if (pos.has(k) && !done.has(id(k))) { done.add(id(k)); const [x, y] = pos.get(k); (P.schSyms = P.schSyms || []).push({ id: WB.uid('gs'), kind: 'gnd', x, y }); }
      }
      for (const [a, b] of ratsnest(before.filter((g) => !g.includes('GND0')), id, (k) => pos.get(k) || null)) (P.schWires = P.schWires || []).push({ id: WB.uid('sw'), pts: this.route(a, b) });
      // a piece that lost its hold and joins nothing any more goes
      const sig = () => groups(P).map((g) => g.slice().sort().join()).sort().join('|'), base = sig();
      for (const w of this.loose()) if (!was.loose.has(w)) { const all = P.schWires; P.schWires = all.filter((o) => o !== w); if (sig() !== base) P.schWires = all; }
    },
    joined() { return { groups: groups(this.app.project), loose: this.loose() }; },
    // wires with an end that touches nothing
    loose() {
      const P = this.app.project, at = new Set((P.schSyms || []).map((g) => g.x + ',' + g.y)), wires = P.schWires || [];
      for (const p of P.parts) for (const q of symPins(p)) at.add(q.x + ',' + q.y);
      return new Set(wires.filter((w) => [w.pts[0], w.pts[w.pts.length - 1]].some((e) => !at.has(e.join()) && !wires.some((o) => o !== w && touches(o, e)))));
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
        const b1 = this.boxOf(p);
        if (b1) grow(...b1);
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
    applyView() {
      this.root.setAttribute('transform', `translate(${this.view.x},${this.view.y}) scale(${this.view.z})`);
      const zl = document.getElementById('zoom-label');
      if (zl) zl.textContent = Math.round(this.view.z * 100) + '%';
    },
    zoomAt(mx, my, f) {
      const v = this.view, z = WB.clamp(v.z * f, 0.15, 4);
      v.x = mx - ((mx - v.x) * z) / v.z; v.y = my - ((my - v.y) * z) / v.z; v.z = z;
      this.applyView();
    },
    zoom(f) { const r = this.svg.getBoundingClientRect(); this.zoomAt(r.width / 2, r.height / 2, f); },
    setZoom(z) { this.zoom(z / this.view.z); },
    render() {
      if (!this.on) return;
      const app = this.app, P = app.project, R = app.sim ? app.results : null;
      // a part added while this view is open: at the middle of the view
      const fresh = P.parts.filter((p) => !p.sch && WB.Schematic.symbol(p));
      if (fresh.length) {
        for (const p of fresh) p.sch = this.placeFor(p);
        app.topo = null;
      }
      const q = (s) => this.root.querySelector(s);
      // parts
      let h = '';
      for (const p of P.parts) {
        if (!p.sch) continue;
        const sym = WB.Schematic.symbol(p);
        if (!sym) continue;
        const sel = app.selection.has(p.id), rot = p.sch.rot || 0;
        const tr = app.sim && app.transient[p.id];
        const pressed = tr && tr.pressed === true ? `<rect x="${sym.bodyBox[0]}" y="${sym.bodyBox[1]}" width="${sym.bodyBox[2] - sym.bodyBox[0]}" height="${sym.bodyBox[3] - sym.bodyBox[1]}" rx="4" fill="${SEL}" opacity=".22"/>` : '';
        // simple live state: a lit LED / lamp gets a glow
        const v = R && R.vis && R.vis[p.id];
        const lc = p.type === 'led' && WB.LEDC[p.props.color] ? WB.LEDC[p.props.color].on : '#ff3b30';
        const glow = v && (v.b > 0.05 || (p.type === 'logicout' && v.on)) ? `<circle cx="${(sym.box[0] + sym.box[2]) / 2}" cy="${(sym.box[1] + sym.box[3]) / 2}" r="${Math.max(14, (sym.box[2] - sym.box[0]) / 3)}" fill="${lc}" opacity="${0.15 + 0.25 * Math.min(1, v.b || 1)}" stroke="${lc}" stroke-opacity=".6"/>` : '';
        // burned out: a red cross over the symbol until the run ends
        const [bx, by] = [(sym.bodyBox[0] + sym.bodyBox[2]) / 2, (sym.bodyBox[1] + sym.bodyBox[3]) / 2];
        const burnt = v && v.burnt ? `<path class="sch-burnt" d="M${bx - 13},${by - 13} l26,26 m0,-26 l-26,26" stroke="#d92d20" stroke-width="3" stroke-linecap="round" fill="none" pointer-events="none"/>` : '';
        h += `<g class="sch-part${sel ? ' sel' : ''}" data-id="${esc(p.id)}" transform="translate(${p.sch.x},${p.sch.y}) rotate(${rot})">${glow}<rect class="sch-hit" x="${sym.box[0]}" y="${sym.box[1]}" width="${sym.box[2] - sym.box[0]}" height="${sym.box[3] - sym.box[1]}" fill="transparent"/>${pressed}${rot ? sym.body : sym.svg}${burnt}</g>${this.labels(p, sym, rot)}${this.reading(p, v)}`;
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
    // name and value of a turned symbol: upright, beside it (or above it when it is upside down)
    labels(p, sym, rot) {
      if (!rot) return '';
      const T = WB.Schematic.text, [x0, y0, x1, y1] = sym.bodyBox;
      const c = [[x0, y0], [x1, y1]].map(([x, y]) => WB.rotPt(x, y, rot));
      const l = p.sch.x + Math.min(c[0][0], c[1][0]), r = p.sch.x + Math.max(c[0][0], c[1][0]), t = p.sch.y + Math.min(c[0][1], c[1][1]), b = p.sch.y + Math.max(c[0][1], c[1][1]);
      if (rot === 180) return T((l + r) / 2, t - 16, sym.ref, { anchor: 'middle', bold: true }) + T((l + r) / 2, t - 4, sym.val, { fs: 9, anchor: 'middle' });
      return T(r + 6, (t + b) / 2 - 2, sym.ref, { bold: true }) + T(r + 6, (t + b) / 2 + 11, sym.val, { fs: 9 });
    },
    // what a multimeter shows, under its symbol
    reading(p, v) {
      if (!v || p.type !== 'multimeter' || !('reading' in v)) return '';
      const b = this.boxOf(p);
      return WB.Schematic.text((b[0] + b[2]) / 2, b[3] + 14, WB.fmtMeter(p.props.mode || 'V', v.reading), { anchor: 'middle', bold: true, fill: SEL });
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
      const tip = this.wrap.querySelector('.sch-tip'), n = lines.length;
      const text = n ? `${n} connection${n > 1 ? 's' : ''} not drawn yet (dashed): click one to wire it, or ⇢ Wire all.`
        : this.app.sim ? '' : 'Drag symbols in from the left · Click a pin to start a wire, click another pin to finish · Double-click a symbol to change its value';
      tip.classList.toggle('info', !n);
      if (tip.textContent !== text) tip.textContent = text;
    },

    // ---------------------------------------------------------------- editing
    world(e) { const [x, y] = this.toWorld(e); return { x, y }; },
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
    // the pointer to show: a finger where a click starts or ends a wire, a cross while one is drawn
    pointer(h) {
      if (this.mode) return h.kind === 'pin' || h.kind === 'wire' || (h.kind === 'gnd' && this.mode.pts) ? 'on-pin' : 'wiring';
      return !this.app.locked() && (h.kind === 'pin' || (h.kind === 'wire' && h.vertex)) ? 'on-pin' : '';
    },
    bind() {
      const svg = this.svg, app = this.app;
      let drag = null;
      svg.addEventListener('wheel', (e) => {
        e.preventDefault();
        const r = svg.getBoundingClientRect();
        this.zoomAt(e.clientX - r.left, e.clientY - r.top, e.deltaY > 0 ? 0.9 : 1.1);
      }, { passive: false });
      // two fingers: zoom and move
      const touches = new Map();
      const pinch = () => { const [a, b] = [...touches.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 }; };
      const lift = (e) => { touches.delete(e.pointerId); };
      window.addEventListener('pointerup', lift, true);
      window.addEventListener('pointercancel', lift, true);
      svg.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'touch') {
          touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (touches.size === 2) { if (drag && drag.kind === 'move') { this.moveTo(drag, 0, 0); this.render(); } this.root.querySelector('.sch-over').innerHTML = ''; drag = { kind: 'pinch', at: pinch() }; return; }
        }
        const space = app.editor.space; // held down: drag to pan
        if (space) app.editor.spacePanned = true;
        if (e.button === 1 || (e.button === 0 && (e.altKey || space))) { drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: this.view.x, vy: this.view.y }; try { svg.setPointerCapture(e.pointerId); } catch (err) { /* fine without */ } return; }
        if (e.button !== 0) { if (this.mode) { this.cancel(); e.preventDefault(); } return; }
        const h = this.hit(e), locked = app.locked();
        // placing a ground symbol
        if (this.mode && this.mode.kind === 'gnd') {
          const [x, y] = h.kind === 'pin' || h.kind === 'wire' ? [h.x, h.y] : this.toWorld(e).map(snap);
          app.mutate(() => { (app.project.schSyms = app.project.schSyms || []).push({ id: WB.uid('gs'), kind: 'gnd', x, y }); });
          this.mode = null; this.render(); return;
        }
        // drawing a wire: add a corner, or finish on a pin / wire / ground
        if (this.mode && this.mode.kind === 'wire') {
          const pt = h.kind === 'pin' || (h.kind === 'wire') ? [h.x, h.y] : this.toWorld(e).map(snap); // where it was clicked (a tap has no movement before it)
          const first = !this.mode.pts;
          const g = (app.project.schSyms || []).find((s) => s.x === pt[0] && s.y === pt[1]);
          if (!first && (h.kind === 'pin' || h.kind === 'wire' || g)) this.finishAt(pt);
          else this.addCorner(pt);
          return;
        }
        if (h.kind === 'rat' && !locked) { this.wireRat(h.i); return; }
        if (!locked && (h.kind === 'pin' || (h.kind === 'wire' && h.vertex))) { this.startWire([h.x, h.y]); return; }
        // while running: press buttons, flip switches and turn knobs on their symbols
        if (h.kind === 'part' && app.sim && this.operate(app.part(h.id), e)) { e.preventDefault(); return; }
        // a second click on the same symbol opens its values (the first one drew it again, so the
        // browser's own dblclick is not sent)
        const t = performance.now(), twice = h.kind === 'part' && this.tap && this.tap.id === h.id && t - this.tap.t < 450;
        this.tap = h.kind === 'part' && !twice && !e.shiftKey ? { id: h.id, t } : null;
        if (twice) {
          e.preventDefault();
          const p = app.part(h.id), def = PARTS[p.type];
          if (def.dblclick) def.dblclick(p, app); else app.openPropDialog(p.id, e.clientX, e.clientY);
          return;
        }
        if (h.kind === 'part' || h.kind === 'gnd' || h.kind === 'wire') {
          if (h.kind === 'part') {
            this.sel = null;
            if (e.shiftKey) { app.select(h.id, true); return; }
            if (!app.selection.has(h.id)) app.select(h.id, false); else this.render();
          } else {
            this.sel = { kind: h.kind, id: h.id };
            if (app.selection.size) app.clearSelection(); else this.render();
          }
          if (!locked && (h.kind === 'part' || h.kind === 'gnd')) {
            drag = { kind: 'move', sx: h.x, sy: h.y, dx: 0, dy: 0, id: h.id, snap: app.snapshot(), before: this.joined(), ...this.grab(h.kind === 'part' ? app.selection : new Set(), h.kind === 'gnd' ? h.id : null) };
            try { svg.setPointerCapture(e.pointerId); } catch (err) { /* fine without */ }
          }
          return;
        }
        // Shift + drag over an empty place selects every symbol in the box
        if (e.shiftKey && h.kind === 'none') { drag = { kind: 'box', x: h.x, y: h.y }; try { svg.setPointerCapture(e.pointerId); } catch (err) { /* fine without */ } return; }
        this.sel = null;
        if (app.selection.size) app.clearSelection(); else this.render();
        drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: this.view.x, vy: this.view.y };
        try { svg.setPointerCapture(e.pointerId); } catch (err) { /* fine without */ }
      });
      svg.addEventListener('pointerleave', () => { this.mouse = null; app.mouse.over = false; });
      svg.addEventListener('pointermove', (e) => {
        this.mouse = this.world(e);
        app.mouse = { x: e.clientX, y: e.clientY, over: true }; // typing a part name works here too
        if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (drag && drag.kind === 'pinch') {
          if (touches.size < 2) return;
          const a = drag.at, b = pinch(), r = svg.getBoundingClientRect();
          this.view.x += b.x - a.x; this.view.y += b.y - a.y;
          this.zoomAt(b.x - r.left, b.y - r.top, b.d / a.d);
          drag.at = b;
          return;
        }
        if (drag && drag.kind === 'box') {
          const m = this.mouse, x = Math.min(m.x, drag.x), y = Math.min(m.y, drag.y);
          drag.box = [x, y, Math.max(m.x, drag.x), Math.max(m.y, drag.y)];
          this.root.querySelector('.sch-over').innerHTML = `<rect x="${x}" y="${y}" width="${drag.box[2] - x}" height="${drag.box[3] - y}" fill="#2563eb" fill-opacity=".08" stroke="${SEL}" stroke-dasharray="4 3"/>`;
          return;
        }
        if (drag && drag.kind === 'pan') { this.view.x = drag.vx + e.clientX - drag.sx; this.view.y = drag.vy + e.clientY - drag.sy; this.applyView(); return; }
        if (drag && drag.kind === 'move') {
          const [x, y] = this.toWorld(e), dx = snap(x - drag.sx), dy = snap(y - drag.sy);
          if (dx !== drag.dx || dy !== drag.dy) { this.moveTo(drag, dx, dy); this.render(); }
          return;
        }
        const h = this.hit(e), look = this.pointer(h);
        svg.classList.toggle('on-pin', look === 'on-pin');
        svg.classList.toggle('wiring', look === 'wiring');
        if (this.mode && this.mode.kind === 'wire') {
          this.mode.end = h.kind === 'pin' || h.kind === 'wire' || h.kind === 'gnd';
          this.mode.cursor = h.kind === 'pin' || h.kind === 'wire' ? [h.x, h.y] : this.toWorld(e).map(snap);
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
        const d = drag;
        if (d && d.kind === 'move' && (d.dx || d.dy)) { this.keepJoined(d.before); app.pushUndo(d.snap); app.changed(); this.render(); }
        if (d && d.kind === 'box') {
          this.root.querySelector('.sch-over').innerHTML = '';
          if (d.box) {
            for (const p of app.project.parts) { const b = p.sch && this.boxOf(p); if (b && b[0] >= d.box[0] && b[1] >= d.box[1] && b[2] <= d.box[2] && b[3] <= d.box[3]) app.selection.add(p.id); }
            app.selectionChanged();
          }
        }
        drag = null;
      };
      svg.addEventListener('pointerup', up);
      svg.addEventListener('pointercancel', up);
      svg.addEventListener('dblclick', (e) => { e.preventDefault(); if (this.mode && this.mode.kind === 'wire') this.finishWire(); });
      svg.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const h = this.hit(e), g = e.target.closest('.sch-part');
        const id = g ? g.dataset.id : null;
        this.mouse = this.world(e);
        if (id && !app.selection.has(id)) { this.sel = null; app.select(id, false); }
        else if (!id && (h.kind === 'wire' || h.kind === 'gnd')) { this.sel = { kind: h.kind, id: h.id }; app.clearSelection(); this.render(); }
        const at = this.mouse;
        app.editor.showMenu(e, null);
        document.querySelector('#ctx-menu [data-ctx="delete"]').disabled = app.locked() || !(this.sel || app.selection.size);
        this.menuAt = at;
      });
      window.addEventListener('pointerup', () => { if (this.on && app.sim) this.render(); });
      this.keepClear(this.wrap.querySelector('.sch-tools'));
      this.wrap.querySelector('.sch-tools').addEventListener('click', (e) => {
        const b = e.target.closest('[data-sch]');
        if (b) this.tool(b.dataset.sch);
      });
      document.addEventListener('keydown', (e) => {
        if (!this.on || (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]'))) return;
        const k = e.key.toLowerCase();
        if (k === 'escape') { if (this.mode) this.cancel(); else if (this.sel) { this.sel = null; this.render(); } else return; e.stopPropagation(); }
        else if ((k === 'delete' || k === 'backspace') && (this.sel || app.selection.size)) { this.del(); e.preventDefault(); e.stopPropagation(); }
        else if (k === 'w' && !e.ctrlKey && !e.metaKey) { this.tool('wire'); e.stopPropagation(); }
        else if (k === 'g' && !e.ctrlKey && !e.metaKey) { this.tool('gnd'); e.stopPropagation(); }
        else if (k === 'f' && !e.ctrlKey && !e.metaKey) { this.fit(); e.stopPropagation(); }
      }, true);
    },
    tool(t) {
      const app = this.app;
      if (app.locked()) return app.lockedToast();
      if (t === 'auto') return this.autoArrange(false);
      if (t === 'rats') return this.wireAllRats();
      if (t === 'gnd') { this.mode = { kind: 'gnd' }; app.toast('Click where the ground symbol goes'); return; }
      if (t === 'wire') { this.mode = { kind: 'wire', pts: null }; app.toast('Click a pin or a wire to start the wire'); return; }
      if (t === 'rot') { if (app.selection.size) this.rotate(90); else app.toast('Select a part first'); }
    },
    // Turn the selected symbols; their wires are drawn to the pins' new places.
    rotate(dir) {
      const app = this.app, P = app.project, parts = [...app.selection].map((id) => app.part(id)).filter((p) => p && p.sch);
      if (!parts.length) return;
      app.mutate(() => {
        const before = this.joined();
        for (const p of parts) {
          const old = symPins(p);
          p.sch = { ...p.sch, rot: ((p.sch.rot || 0) + dir + 360) % 360 };
          const now = new Map(symPins(p).map((q, i) => [old[i].x + ',' + old[i].y, [q.x, q.y]]));
          for (const g of P.schSyms || []) { const q = now.get(g.x + ',' + g.y); if (q) [g.x, g.y] = q; }
          for (const w of (P.schWires || []).slice()) {
            const a = w.pts[0], b = w.pts[w.pts.length - 1], a1 = now.get(a.join()) || a, b1 = now.get(b.join()) || b;
            if (a1.join() === a.join() && b1.join() === b.join()) continue;
            P.schWires = P.schWires.filter((o) => o !== w);
            w.pts = this.route(a1, b1);
            P.schWires = P.schWires.concat([w]);
          }
        }
        this.keepJoined(before);
      });
    },
    // While running: operate the part under the pointer (the breadboard's own code does the work).
    // false: nothing to operate, so the click selects it.
    operate(p, e) {
      const def = p && PARTS[p.type];
      if (!def || !def.interact) return false;
      if (CONTROL.has(def.interact)) { this.app.editor.interact(p, def, e); this.render(); return true; }
      if (def.interact === 'buttons' || def.interact === 'touch') this.app.toast('Press its buttons on the Breadboard tab: a symbol has none.');
      return false;
    },
    del() {
      const app = this.app, s = this.sel;
      if (!s) return app.deleteSelection();
      if (app.locked()) return app.lockedToast();
      if (s.kind === 'wire') app.mutate(() => { app.project.schWires = app.project.schWires.filter((w) => w.id !== s.id); });
      else if (s.kind === 'gnd') app.mutate(() => { app.project.schSyms = app.project.schSyms.filter((g) => g.id !== s.id); });
      this.sel = null;
      this.render();
    },
    // What a drag moves: the symbols, the ground symbols on their pins, and the ends of their wires
    grab(ids, gnd) {
      const P = this.app.project, objs = [], at = [];
      for (const p of P.parts) if (ids.has(p.id) && p.sch) { objs.push(p.sch); for (const q of symPins(p)) at.push([q.x, q.y]); }
      for (const g of P.schSyms || []) if (g.id === gnd || at.some((q) => q[0] === g.x && q[1] === g.y)) { objs.push(g); at.push([g.x, g.y]); }
      return { objs: objs.map((o) => ({ o, x: o.x, y: o.y })), att: this.attached(at) };
    },
    moveTo(d, dx, dy) {
      d.dx = dx; d.dy = dy;
      for (const it of d.objs) { it.o.x = it.x + dx; it.o.y = it.y + dy; }
      this.follow(d.att, dx, dy);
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
    // The last leg, onto a pin, a wire or a ground: round the symbols, and not over another pin or
    // corner on its way (straight back through an LED it would join both its pins).
    lastLeg(p) { const m = this.mode; return this.route(m.pts[m.pts.length - 1], p, m.pts.length > 1 ? [{ pts: m.pts }] : null).slice(1); },
    finishAt(p) {
      const m = this.mode, last = m.pts[m.pts.length - 1];
      if (last[0] === p[0] && last[1] === p[1]) { if (m.pts.length > 1) this.finishWire(); return; }
      m.pts = m.pts.concat(this.lastLeg(p));
      this.finishWire();
    },
    finishWire() {
      const m = this.mode, app = this.app;
      this.mode = null;
      this.root.querySelector('.sch-over').innerHTML = '';
      if (!m || !m.pts || m.pts.length < 2) return;
      app.mutate(() => { (app.project.schWires = app.project.schWires || []).push({ id: WB.uid('sw'), pts: m.pts }); });
      this.render();
    },
    cancel() { if (!this.root) return; this.mode = null; this.root.querySelector('.sch-over').innerHTML = ''; },
    drawRubber() {
      const m = this.mode, o = this.root.querySelector('.sch-over');
      if (!m || !m.pts || !m.cursor) { o.innerHTML = ''; return; }
      const last = m.pts[m.pts.length - 1], c = m.cursor;
      const pts = m.pts.concat(m.end ? this.lastLeg(c) : last[0] !== c[0] && last[1] !== c[1] ? [[c[0], last[1]], c] : [c]);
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
      // a run through a symbol counts as 500 longer, so wires go round the symbols where they can
      const boxes = P.parts.map((p) => p.sch && this.boxOf(p, null, 'bodyBox')).filter(Boolean);
      const through = (path) => boxes.reduce((n, o) => n + path.filter((q, i) => i && Math.min(q[0], path[i - 1][0]) < o[2] - 1 && Math.max(q[0], path[i - 1][0]) > o[0] + 1 && Math.min(q[1], path[i - 1][1]) < o[3] - 1 && Math.max(q[1], path[i - 1][1]) > o[1] + 1).length, 0);
      const len = (path) => 500 * through(path) + path.reduce((t, q, i) => (i ? t + Math.abs(q[0] - path[i - 1][0]) + Math.abs(q[1] - path[i - 1][1]) : 0), 0);
      const simplify = (path) => path.filter((q, i) => i === 0 || !same(q, path[i - 1]));
      const cands = [this.lPath(a, b), a[0] === b[0] || a[1] === b[1] ? null : [a, [a[0], b[1]], b]].filter(Boolean);
      for (let d = 10; d <= 300; d += 10) for (const sg of [1, -1]) {
        const ym = (sg > 0 ? Math.max(a[1], b[1]) : Math.min(a[1], b[1])) + sg * d, xm = (sg > 0 ? Math.max(a[0], b[0]) : Math.min(a[0], b[0])) + sg * d;
        cands.push([a, [a[0], ym], [b[0], ym], b], [a, [xm, a[1]], [xm, b[1]], b]);
        const my = snap((a[1] + b[1]) / 2) + sg * d, mx = snap((a[0] + b[0]) / 2) + sg * d;
        cands.push([a, [a[0], my], [b[0], my], b], [a, [mx, a[1]], [mx, b[1]], b]);
      }
      // from a pin away from its symbol first, then round it
      for (const [p, q, back] of [[a, b, false], [b, a, true]]) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const d of [20, 40, 70]) {
        const o = [p[0] + dx * d, p[1] + dy * d];
        for (const m of [30, 60, 100, -30, -60, -100]) {
          const path = dx ? [p, o, [o[0], q[1] + m], [q[0], q[1] + m], q] : [p, o, [q[0] + m, o[1]], [q[0] + m, q[1]], q];
          cands.push(back ? path.reverse() : path);
        }
      }
      let best = null;
      let bl = Infinity;
      for (const c of cands.map(simplify)) { const l = len(c); if (l < bl && clean(c)) { best = c; bl = l; } }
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
      if (!hasJoints(P)) return [];
      const full = app.getTopo(), bb = WB.Circuit.build(P, { noSchematic: true, noPcb: true });
      const pos = new Map();
      for (const p of P.parts) { const def = PARTS[p.type]; if (!def || def.holes) continue; for (const q of WB.worldPins(p)) pos.set(p.id + ':' + q.id, [q.x, q.y]); }
      return ratsnest(full.nets, (k) => 'n' + bb.nodeOf.get(k), (k) => pos.get(k) || null);
    },
    // Jumper wires for those connections (when the Breadboard tab opens): right-angle routes round
    // the parts, from pins or, for a plugged-in leg, from a free hole of its row. They are marked
    // w.sch: they follow the schematic (pruneWires) until the user re-plugs them (adoptWires).
    // It joins nothing that isn't joined already, so it is safe while the simulation runs.
    // Returns the number of wires added.
    autoWire() {
      const app = this.app, P = app.project;
      if (!hasJoints(P)) return 0;
      const full = WB.Circuit.build(P, { noPcb: true }), bb = WB.Circuit.build(P, { noSchematic: true, noPcb: true });
      const at = new Map(), holes = new Set(), boxes = [], xy = (q) => Math.round(q.x) + ',' + Math.round(q.y);
      for (const p of P.parts) {
        const def = PARTS[p.type];
        if (!def || def.annotation) continue;
        for (const q of WB.worldPins(p)) { at.set(p.id + ':' + q.id, { x: q.x, y: q.y, kind: q.kind, hidden: q.hidden, hole: !!def.holes, part: p.id, pin: q.id }); if (def.holes) holes.add(xy(q)); }
        if (!def.holes) boxes.push(WB.worldBBox(p));
      }
      const used = new Map(), use = (k) => used.set(k, (used.get(k) || 0) + 1);
      for (const w of P.wires) { use(w.a.part + ':' + w.a.pin); use(w.b.part + ':' + w.b.pin); }
      const covered = (q) => boxes.some((b) => q.x > b.x && q.x < b.x + b.w && q.y > b.y && q.y < b.y + b.h);
      // where a wire can start, with what speaks against it (px of detour)
      const ends = (keys) => {
        const all = keys.filter((k) => at.has(k));
        const good = all.filter((k) => { const q = at.get(k); return !q.hidden && (q.hole ? !bb.occupied.has(k) : !holes.has(xy(q))); });
        return (good.length ? good : all.filter((k) => !at.get(k).hole)).map((k) => { const q = at.get(k); return { k, q, cost: q.hole && covered(q) ? 200 : 0 }; });
      };
      const cost = (e) => e.cost + (used.get(e.k) || 0) * (e.q.hole ? 1000 : 40);
      const palette = WB.WIRE_COLORS.slice(2, 7), fresh = [];
      full.nets.forEach((keys, net) => {
        const pieces = new Map();
        for (const k of keys) { const id = bb.nodeOf.get(k); if (!pieces.has(id)) pieces.set(id, []); pieces.get(id).push(k); }
        if (pieces.size < 2) return;
        const rest = [...pieces.values()].map(ends).filter((e) => e.length);
        if (rest.length < 2) return;
        const kinds = new Set(keys.map((k) => at.has(k) && at.get(k).kind));
        const color = net === 0 || kinds.has('gnd') ? '#1f1f1f' : kinds.has('pwr') ? '#d62828' : palette[(P.wires.length + fresh.length) % palette.length];
        const tree = rest.shift();
        while (rest.length) {
          let best = null;
          for (let i = 0; i < rest.length; i++) for (const a of rest[i]) for (const b of tree) {
            const c = Math.abs(a.q.x - b.q.x) + Math.abs(a.q.y - b.q.y) + cost(a) + cost(b);
            if (!best || c < best.c) best = { c, i, a, b };
          }
          use(best.a.k); use(best.b.k);
          fresh.push({ id: WB.uid('w'), a: { part: best.b.q.part, pin: best.b.q.pin }, b: { part: best.a.q.part, pin: best.a.q.pin }, pts: [], color, auto: true, sch: true });
          tree.push(...rest.splice(best.i, 1)[0]);
        }
      });
      if (!fresh.length) return 0;
      P.wires.push(...fresh);
      WB.Router.routeMany(app, fresh);
      for (const w of fresh) if (!w.pts.length && WB.Router.slanted(app, w)) w.pts = WB.orthoPath(app.editor.pinPos(w.a), [], app.editor.pinPos(w.b)); // no way round the parts
      return fresh.length;
    },
    // The autoWire wires that connect something the rest of the circuit doesn't
    needed() {
      const P = this.app.project;
      if (!P.wires.some((w) => w.sch)) return [];
      const { nodeOf } = WB.Circuit.build(P, { noAuto: true });
      return P.wires.filter((w) => w.sch && nodeOf.get(w.a.part + ':' + w.a.pin) !== nodeOf.get(w.b.part + ':' + w.b.pin));
    },
    // After a change in the schematic: such a wire has lost its connection there, so it goes too
    pruneWires() { const gone = new Set(this.needed()); if (gone.size) this.app.project.wires = this.app.project.wires.filter((w) => !gone.has(w)); },
    // Before the schematic is edited: such a wire was re-plugged on the breadboard, so it is the user's now
    adoptWires() { for (const w of this.needed()) delete w.sch; },
    renderBB() {
      const layer = document.getElementById('layer-rats');
      if (!layer) return;
      layer.innerHTML = this.app && !this.on ? this.ratMarkup() : '';
    },
    // styled here, not in the stylesheet: exported pictures and prints don't have that
    ratMarkup() {
      return this.bbRatLines().map(([a, b]) => `<path d="M${a[0]},${a[1]} L${b[0]},${b[1]}" fill="none" stroke="#e8590c" stroke-width="1.4" stroke-dasharray="5 4"/>`).join('');
    },
  });
})(window.WB);
