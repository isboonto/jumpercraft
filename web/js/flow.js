'use strict';
// Current flow (2.x): while the simulation runs, dots move along every wire that carries
// current — in the direction of conventional current (from + to −), faster for larger
// currents (logarithmic: 1 µA barely moves, 1 mA ≈ 120 px/s, 100 mA ≈ 200 px/s).
//
// Wires are ideal conductors, so the solver knows the voltage of each net but not the current
// in each wire of it. It is worked out here, net by net:
//  1. every part pin injects current into its net: the currents of the part's circuit
//     elements at that node (split evenly when several pins of one part share the node);
//  2. inside a net, the pins are joined by wires, by the part's own connections (breadboard
//     strips and rails, in hole order) and by legs plugged into holes; all of these are taken
//     as equal small resistances, and the node equations of this little network give the
//     current in each connection — exact when the net is a tree (the usual case), an even
//     split between parallel paths otherwise;
//  3. the virtual "GND0" point joins every board GND pin (the board's ground plane) and takes
//     any current that reaches ground through a part without a pin there.
// With PWM or AC the dots follow the average current over the last solve.
(function (WB) {
  const MIN_I = 1e-6;          // below this a wire shows no dots
  const SPACING = 12;          // px between dots

  function terminals(e) {
    // [node, current entering the element from the net] for each terminal
    const i = e.i || 0;
    if (e.t === 'Q') { const ib = e.ib || 0; return [[e.a, i], [e.p, ib], [e.b, -(i + ib)]]; }
    if (e.t === 'V') return [[e.a, -i], [e.b, i]];
    return [[e.a, i], [e.b, -i]];
  }

  // Map wire id -> current (A) from end a to end b.
  function compute(project, topo, results) {
    const out = new Map();
    if (!results || !results.elements) return out;
    const nodeOf = topo.nodeOf;
    // 1. injections at pins (current from the part into the net)
    const inj = new Map();
    const add = (k, x) => inj.set(k, (inj.get(k) || 0) + x);
    const byPart = new Map();
    for (const e of results.elements) {
      if (!e.part) continue;
      let m = byPart.get(e.part);
      if (!m) byPart.set(e.part, (m = new Map()));
      for (const [node, cur] of terminals(e)) if (node >= 0 && node < topo.nodeCount) m.set(node, (m.get(node) || 0) + cur);
    }
    for (const part of project.parts) {
      const m = byPart.get(part.id);
      if (!m) continue;
      const pinsAt = new Map();
      for (const p of WB.worldPins(part)) {
        const node = nodeOf.get(part.id + ':' + p.id);
        if (node === undefined || !m.has(node)) continue;
        let l = pinsAt.get(node);
        if (!l) pinsAt.set(node, (l = []));
        l.push(part.id + ':' + p.id);
      }
      for (const [node, cur] of m) {
        const l = pinsAt.get(node);
        if (l) for (const k of l) add(k, -cur / l.length);
        else if (node === 0) add('GND0', -cur);
      }
    }
    // 2. connections inside each net
    const edges = []; // [keyA, keyB, wireId|null]
    for (const w of project.wires) edges.push([w.a.part + ':' + w.a.pin, w.b.part + ':' + w.b.pin, w.id]);
    const byPos = new Map();
    for (const part of project.parts) {
      const def = WB.PARTS[part.type];
      if (!def) continue;
      for (const g of def.groups(part.props || {})) for (let i = 1; i < g.length; i++) edges.push([part.id + ':' + g[i - 1], part.id + ':' + g[i], null]);
      const gp = typeof def.groundPins === 'function' ? def.groundPins(part.props || {}) : def.groundPins || [];
      for (const g of gp) edges.push([part.id + ':' + g, 'GND0', null]);
      for (const p of WB.worldPins(part)) {
        const pk = Math.round(p.x) + ',' + Math.round(p.y);
        let l = byPos.get(pk);
        if (!l) byPos.set(pk, (l = []));
        l.push(part.id + ':' + p.id);
      }
    }
    for (const l of byPos.values()) for (let i = 1; i < l.length; i++) edges.push([l[0], l[i], null]);
    // group the edges by net (both ends are in the same net by construction)
    const netOf = (k) => (k === 'GND0' ? 0 : nodeOf.get(k));
    const nets = new Map();
    for (const ed of edges) {
      const n = netOf(ed[0]);
      if (n === undefined || n !== netOf(ed[1])) continue;
      let L = nets.get(n);
      if (!L) nets.set(n, (L = []));
      L.push(ed);
    }
    for (const [n, L] of nets) {
      if (!L.some((ed) => ed[2])) continue; // no wires in this net
      const idx = new Map();
      const id = (k) => { let v = idx.get(k); if (v === undefined) { v = idx.size; idx.set(k, v); } return v; };
      for (const ed of L) { id(ed[0]); id(ed[1]); }
      const K = idx.size;
      if (K < 2) continue;
      // reference vertex: GND0 in the ground net, else the first; the others get KCL rows
      const ref = idx.has('GND0') ? idx.get('GND0') : 0;
      const s = new Float64Array(K);
      let total = 0;
      for (const [k, v] of idx) { const x = inj.get(k) || 0; s[v] = x; total += x; }
      if (Math.max(...s.map(Math.abs)) < MIN_I) continue;
      s[ref] -= total; // the reference takes the imbalance (leakage, GND0 residue)
      const M = K - 1, col = (v) => (v < ref ? v : v - 1);
      const A = new Float64Array(M * M), b = new Float64Array(M);
      for (const [ka, kb] of L) {
        const u = idx.get(ka), v = idx.get(kb);
        if (u === v) continue;
        if (u !== ref) A[col(u) * M + col(u)] += 1;
        if (v !== ref) A[col(v) * M + col(v)] += 1;
        if (u !== ref && v !== ref) { A[col(u) * M + col(v)] -= 1; A[col(v) * M + col(u)] -= 1; }
      }
      for (let v = 0; v < K; v++) if (v !== ref) b[col(v)] = s[v];
      for (let i = 0; i < M; i++) A[i * M + i] += 1e-12;
      const phi = solve(A, b, M);
      const P = (v) => (v === ref ? 0 : phi[col(v)]);
      for (const [ka, kb, wid] of L) if (wid) out.set(wid, P(idx.get(ka)) - P(idx.get(kb)));
    }
    return out;
  }

  function solve(A, b, n) {
    for (let k = 0; k < n; k++) {
      let p = k;
      for (let i = k + 1; i < n; i++) if (Math.abs(A[i * n + k]) > Math.abs(A[p * n + k])) p = i;
      if (p !== k) { for (let j = 0; j < n; j++) { const t = A[k * n + j]; A[k * n + j] = A[p * n + j]; A[p * n + j] = t; } const t = b[k]; b[k] = b[p]; b[p] = t; }
      const d = A[k * n + k];
      if (Math.abs(d) < 1e-30) continue;
      for (let i = k + 1; i < n; i++) {
        const f = A[i * n + k] / d;
        if (!f) continue;
        for (let j = k; j < n; j++) A[i * n + j] -= f * A[k * n + j];
        b[i] -= f * b[k];
      }
    }
    const x = new Float64Array(n);
    for (let i = n - 1; i >= 0; i--) {
      let t = b[i];
      for (let j = i + 1; j < n; j++) t -= A[i * n + j] * x[j];
      x[i] = Math.abs(A[i * n + i]) < 1e-30 ? 0 : t / A[i * n + i];
    }
    return x;
  }

  // ---------------------------------------------------------------- drawing
  const speedOf = (i) => Math.max(0, Math.min(200, 40 * Math.log10(Math.abs(i) / MIN_I)));
  const F = (WB.Flow = {
    on: true, currents: new Map(), offsets: new Map(), last: 0, raf: 0, app: null,
    compute,
    init(app) {
      this.app = app;
      try { this.on = localStorage.getItem('wirebench.flow') !== 'off'; } catch (e) { this.on = true; }
      this.syncButton();
    },
    toggle() {
      this.on = !this.on;
      try { localStorage.setItem('wirebench.flow', this.on ? 'on' : 'off'); } catch (e) { /* storage unavailable */ }
      this.syncButton();
      if (!this.on) this.stop();
      else if (this.app.sim) { this.update(true); }
      this.app.toast(this.on ? 'Current flow: dots show the current in the wires (from + to −)' : 'Current flow hidden');
    },
    syncButton() {
      const b = document.getElementById('btn-flow');
      if (b) { b.classList.toggle('active', this.on); b.setAttribute('aria-pressed', this.on ? 'true' : 'false'); }
    },
    // after a solve (called often): recompute the wire currents a few times a second
    update(force) {
      const app = this.app;
      if (!this.on || !app || !app.sim || !app.results) return;
      const now = performance.now();
      if (!force && now - this.last < 200) return;
      this.last = now;
      this.currents = compute(app.project, app.getTopo(), app.results);
      this.build();
      if (!this.raf) { this.t = now; this.raf = requestAnimationFrame((t) => this.frame(t)); }
    },
    build() {
      const layer = document.getElementById('layer-flow');
      if (!layer) return;
      let h = '';
      for (const w of this.app.project.wires) {
        const i = this.currents.get(w.id) || 0;
        if (Math.abs(i) < MIN_I) continue;
        const pts = this.app.editor.wirePoints(w);
        if (!pts) continue;
        h += `<path data-w="${w.id}" d="${WB.wirePathD(pts, w.curve)}"/>`;
      }
      layer.innerHTML = h;
      this.paths = [...layer.children].map((el) => ({ el, id: el.dataset.w }));
      this.paint(0);
    },
    frame(t) {
      this.raf = 0;
      if (!this.on || !this.app.sim) { this.stop(); return; }
      const dt = Math.min(0.1, (t - (this.t || t)) / 1000);
      this.t = t;
      if (!this.app.sim.heldAt) this.paint(dt); // the dots stand still while the debugger holds the sketch
      this.raf = requestAnimationFrame((tt) => this.frame(tt));
    },
    paint(dt) {
      for (const { el, id } of this.paths || []) {
        const i = this.currents.get(id) || 0;
        // dash offset decreasing = dots moving from the path's start (end a) to its end (b)
        const o = ((this.offsets.get(id) || 0) - Math.sign(i) * speedOf(i) * dt) % SPACING;
        this.offsets.set(id, o);
        el.setAttribute('stroke-dashoffset', o.toFixed(2));
      }
    },
    stop() {
      if (this.raf) cancelAnimationFrame(this.raf);
      this.raf = 0;
      const layer = document.getElementById('layer-flow');
      if (layer) layer.innerHTML = '';
      this.paths = [];
      this.currents = new Map();
    },
  });
  F.SPACING = SPACING;
})(window.WB);
