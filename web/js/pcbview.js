'use strict';
// PCB view (2.x): the circuit as a printed circuit board — footprints, board outline, traces on
// the top (red) and bottom (blue) copper, vias, ratsnest (connections still to route), the
// autorouter, the design rule check and Gerber export. Model and algorithms: pcb.js.
(function (WB) {
  const PCB = WB.PCB;
  const GRID = 0.635; // 25 mil
  const snap = (v) => Math.round(v / GRID) * GRID;
  const r3 = (v) => Math.round(v * 1000) / 1000;
  const esc = (s) => WB.esc(String(s));
  const COL = { F: '#e5484d', B: '#3b82f6', pad: '#d4a84a', silk: '#f4f4f0', rat: '#ffd43b', board: '#1e5a36', edge: '#e8d36a', sel: '#7dd3fc' };

  const V = (WB.PcbView = {
    app: null, on: false, view: { x: 30, y: 30, z: 8 }, layer: 'F', width: 0.5, sel: null, mode: null, marks: [],
    init(app) {
      this.app = app;
      const wrap = document.createElement('div');
      wrap.id = 'pcb-wrap';
      wrap.hidden = true;
      wrap.innerHTML = `<svg id="pcb-svg" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#14181d"/><g class="pcb-root">
          <g class="pcb-board"></g><g class="pcb-L pcb-LB"></g><g class="pcb-L pcb-LF"></g><g class="pcb-pads"></g><g class="pcb-silk"></g><g class="pcb-vias"></g><g class="pcb-rats"></g><g class="pcb-marks"></g><g class="pcb-over"></g></g></svg>
        <div class="pcb-tools">
          <button data-pcb="trace" title="Draw a trace (T): click a pad, click for corners, click a pad / trace / via to finish; L switches layer (adds a via); Esc cancels">✎ Trace</button>
          <span class="pcb-seg"><button data-pcb="layerF" title="Top copper (L switches)">Top</button><button data-pcb="layerB" title="Bottom copper (L switches)">Bottom</button></span>
          <select data-pcb="width" title="Trace width">${[0.25, 0.3, 0.4, 0.5, 0.8, 1.2, 2].map((w) => `<option value="${w}"${w === 0.5 ? ' selected' : ''}>${w} mm</option>`).join('')}</select>
          <button data-pcb="via" title="Place a via (V)">◎ Via</button>
          <button data-pcb="rot" title="Rotate the selected part (R)">↻</button>
          <button data-pcb="route" title="Route every dashed connection automatically (two layers, vias)">Autoroute</button>
          <button data-pcb="unroute" title="Remove every trace and via">Unroute</button>
          <button data-pcb="drc" title="Design rule check: clearances, board edge, parts off the board, unrouted connections">DRC</button>
          <button data-pcb="gerber" title="Save Gerber + drill files (ZIP) for a PCB maker">Gerber…</button>
          <label class="pcb-size">Board <input data-pcb="w" type="number" min="10" max="500" step="1"> × <input data-pcb="h" type="number" min="10" max="500" step="1"> mm</label>
          <button data-pcb="fit" title="Fit (F)">Fit</button>
        </div><div class="pcb-tip"></div><div class="pcb-drc" hidden></div>`;
      document.getElementById('canvas').after(wrap); // below the zoom bar, messages and dialogs
      this.wrap = wrap;
      this.svg = wrap.querySelector('#pcb-svg');
      this.root = wrap.querySelector('.pcb-root');
      this.bind();
    },
    show(on) {
      const app = this.app;
      this.on = on;
      this.wrap.hidden = !on;
      WB.SchView.markTab();
      if (!on) return;
      document.getElementById('canvas').style.display = 'none';
      const zb = document.getElementById('zoombar'); if (zb) zb.style.display = 'none';
      const P = app.project;
      const first = !P.pcb;
      const need = P.parts.some((p) => !p.pcb && PCB.footprint(p));
      if (first || need) { PCB.place(P); app.topo = null; app.saveLocal(); }
      this.render();
      if (first || need) this.fit();
    },
    // ---------------------------------------------------------------- drawing
    fit() {
      const P = this.app.project, pcb = P.pcb || { w: 80, h: 60 };
      const r = this.svg.getBoundingClientRect(), W = Math.max(100, r.width), H = Math.max(100, r.height) - 44;
      const z = Math.min(W / (pcb.w + 16), H / (pcb.h + 16));
      this.view = { z, x: (W - pcb.w * z) / 2, y: 44 + (H - pcb.h * z) / 2 };
      this.applyView();
    },
    applyView() { this.root.setAttribute('transform', `translate(${this.view.x},${this.view.y}) scale(${this.view.z})`); },
    render() {
      if (!this.on) return;
      const app = this.app, P = app.project, pcb = P.pcb;
      if (!pcb) return;
      const q = (s) => this.root.querySelector(s);
      const sh = PCB.shieldOf(P), shield = sh && sh.s;
      q('.pcb-board').innerHTML = `<rect x="0" y="0" width="${pcb.w}" height="${pcb.h}" rx="${shield ? 0 : 1}" fill="${COL.board}" stroke="${COL.edge}" stroke-width="0.2"/>`
        + (shield ? shield.holes.map(([x, y]) => `<circle cx="${x}" cy="${pcb.h - y}" r="1.6" fill="#14181d" stroke="#888" stroke-width="0.1"/>`).join('') : '');
      // copper: the active layer on top, the other dimmed
      const tr = (L) => (pcb.traces || []).filter((t) => t.layer === L).map((t) => {
        const sel = this.sel && this.sel.kind === 'trace' && this.sel.id === t.id;
        const d = 'M' + t.pts.map((p) => p.join(',')).join(' L');
        return `<g class="pcb-trace" data-id="${esc(t.id)}"><path d="${d}" stroke="${sel ? COL.sel : COL[L]}" stroke-width="${t.w || 0.5}" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>`;
      }).join('');
      q('.pcb-LF').innerHTML = tr('F'); q('.pcb-LB').innerHTML = tr('B');
      q('.pcb-LF').setAttribute('opacity', this.layer === 'F' ? 1 : 0.45);
      q('.pcb-LB').setAttribute('opacity', this.layer === 'B' ? 1 : 0.45);
      // move the active layer's group to the top of the copper
      const lf = q('.pcb-LF'), lb = q('.pcb-LB');
      if (this.layer === 'B') lf.after(lb); else lb.after(lf);
      // footprints: pads and silkscreen
      let pads = '', silk = '';
      for (const p of P.parts) {
        const fp = PCB.footprint(p);
        if (!fp || !p.pcb) continue;
        const sel = this.sel && this.sel.kind === 'part' && this.sel.id === p.id;
        const tf = `translate(${p.pcb.x},${p.pcb.y}) rotate(${p.pcb.rot || 0})`;
        silk += `<g class="pcb-part${sel ? ' sel' : ''}" data-id="${esc(p.id)}" transform="${tf}">${fp.shield ? '' : `<rect class="pcb-hit" x="${fp.box[0]}" y="${fp.box[1]}" width="${fp.box[2] - fp.box[0]}" height="${fp.box[3] - fp.box[1]}" fill="${sel ? 'rgba(125,211,252,.12)' : 'transparent'}" stroke="${sel ? COL.sel : 'none'}" stroke-width="0.15"/>`}`
          + fp.silk.map((d) => `<path d="${d}" stroke="${COL.silk}" stroke-width="0.15" fill="none"/>`).join('')
          + (fp.shield ? '' : `<text x="${fp.ref[0]}" y="${fp.ref[1]}" font-size="1.2" text-anchor="middle" fill="${COL.silk}" font-family="Arial">${esc(p.name)}</text>`) + '</g>';
        for (const pd of PCB.pads(p)) pads += pd.sq ? `<rect x="${pd.x - pd.d / 2}" y="${pd.y - pd.d / 2}" width="${pd.d}" height="${pd.d}" fill="${COL.pad}"/><circle cx="${pd.x}" cy="${pd.y}" r="${pd.drill / 2}" fill="#14181d"/>`
          : `<circle cx="${pd.x}" cy="${pd.y}" r="${pd.d / 2}" fill="${COL.pad}"/><circle cx="${pd.x}" cy="${pd.y}" r="${pd.drill / 2}" fill="#14181d"/>`;
        if (fp.shield) for (const pd of PCB.pads(p)) silk += `<text x="${pd.x}" y="${pd.y + (pd.y < pcb.h / 2 ? 2.4 : -1.4)}" font-size="0.9" text-anchor="middle" fill="${COL.silk}" font-family="Arial">${esc(pd.pin)}</text>`;
      }
      q('.pcb-pads').innerHTML = pads;
      q('.pcb-silk').innerHTML = silk;
      q('.pcb-vias').innerHTML = (pcb.vias || []).map((v) => { const sel = this.sel && this.sel.kind === 'via' && this.sel.id === v.id; return `<g class="pcb-via" data-id="${esc(v.id)}"><circle cx="${v.x}" cy="${v.y}" r="${PCB.RULES.via / 2}" fill="${sel ? COL.sel : COL.pad}"/><circle cx="${v.x}" cy="${v.y}" r="${PCB.RULES.viaDrill / 2}" fill="#14181d"/></g>`; }).join('');
      this.rats = PCB.ratsnest(app);
      q('.pcb-rats').innerHTML = this.rats.map(([a, b], i) => `<g class="pcb-rat" data-i="${i}"><path d="M${a[0]},${a[1]} L${b[0]},${b[1]}" stroke="transparent" stroke-width="1.2"/><path d="M${a[0]},${a[1]} L${b[0]},${b[1]}" stroke="${COL.rat}" stroke-width="0.15" stroke-dasharray="0.6 0.4"/></g>`).join('');
      q('.pcb-marks').innerHTML = this.marks.map((m) => `<circle cx="${m.at[0]}" cy="${m.at[1]}" r="1.4" fill="none" stroke="#ff2d55" stroke-width="0.3"/>`).join('');
      const tip = this.wrap.querySelector('.pcb-tip');
      tip.textContent = `${this.rats.length ? this.rats.length + ' connection' + (this.rats.length > 1 ? 's' : '') + ' to route (dashed) — click one to route it, or Autoroute. ' : 'All connections routed. '}Layer: ${this.layer === 'F' ? 'top' : 'bottom'}.`;
      const w = this.wrap.querySelector('[data-pcb="w"]'), h = this.wrap.querySelector('[data-pcb="h"]');
      w.value = r3(pcb.w); h.value = r3(pcb.h); w.disabled = h.disabled = !!shield;
      this.wrap.querySelector('.pcb-size').title = shield ? 'An Arduino shield: the board has the Arduino\'s size' : 'Board size';
      this.wrap.querySelectorAll('[data-pcb="layerF"],[data-pcb="layerB"]').forEach((b) => b.classList.toggle('on', b.dataset.pcb === 'layer' + this.layer));
      this.applyView();
    },
    // ---------------------------------------------------------------- input
    toWorld(e) { const r = this.svg.getBoundingClientRect(); return [(e.clientX - r.left - this.view.x) / this.view.z, (e.clientY - r.top - this.view.y) / this.view.z]; },
    hit(e) {
      const [x, y] = this.toWorld(e), P = this.app.project;
      for (const pd of PCB.allPads(P)) if ((pd.x - x) ** 2 + (pd.y - y) ** 2 <= (pd.d / 2) ** 2) return { kind: 'pad', x: pd.x, y: pd.y, key: pd.key, part: pd.key.split(':')[0] };
      for (const v of (P.pcb && P.pcb.vias) || []) if ((v.x - x) ** 2 + (v.y - y) ** 2 <= (PCB.RULES.via / 2) ** 2) return { kind: 'via', id: v.id, x: v.x, y: v.y };
      const el = e.target.closest('.pcb-trace, .pcb-rat, .pcb-part');
      if (el && el.classList.contains('pcb-rat')) return { kind: 'rat', i: +el.dataset.i };
      if (el && el.classList.contains('pcb-trace')) {
        const t = P.pcb.traces.find((o) => o.id === el.dataset.id);
        // the nearest point on the trace (to join a new trace to it)
        let best = null;
        for (let i = 1; i < t.pts.length; i++) {
          const a = t.pts[i - 1], b = t.pts[i], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
          const s = L2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L2)) : 0;
          const px = a[0] + s * dx, py = a[1] + s * dy, d = (px - x) ** 2 + (py - y) ** 2;
          if (!best || d < best.d) best = { d, x: r3(px), y: r3(py) };
        }
        return { kind: 'trace', id: t.id, layer: t.layer, x: best.x, y: best.y };
      }
      if (el && el.classList.contains('pcb-part')) return { kind: 'part', id: el.dataset.id, x, y };
      return { kind: 'none', x, y };
    },
    bind() {
      const svg = this.svg, app = this.app;
      let drag = null;
      svg.addEventListener('wheel', (e) => {
        e.preventDefault();
        const r = svg.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
        const z = WB.clamp(this.view.z * (e.deltaY > 0 ? 0.9 : 1.1), 1, 80);
        this.view.x = mx - ((mx - this.view.x) * z) / this.view.z; this.view.y = my - ((my - this.view.y) * z) / this.view.z; this.view.z = z;
        this.applyView();
      }, { passive: false });
      svg.addEventListener('pointerdown', (e) => {
        const space = app.editor.space; // held down: drag to pan
        if (space) app.editor.spacePanned = true;
        if (e.button === 1 || (e.button === 0 && (e.altKey || space))) { drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: this.view.x, vy: this.view.y }; try { svg.setPointerCapture(e.pointerId); } catch (er) { /* fine */ } return; }
        if (e.button !== 0) { if (this.mode) this.cancel(); return; }
        const h = this.hit(e), locked = app.locked(), P = app.project;
        if (this.mode && this.mode.kind === 'via') {
          if (locked) return app.lockedToast();
          app.mutate(() => { P.pcb.vias.push({ id: WB.uid('via'), x: r3(h.kind === 'trace' ? h.x : snap(h.x)), y: r3(h.kind === 'trace' ? h.y : snap(h.y)) }); });
          this.mode = null; this.render(); return;
        }
        if (this.mode && this.mode.kind === 'trace') {
          const on = h.kind === 'pad' || h.kind === 'via' || (h.kind === 'trace' && h.layer === this.layer);
          const pt = on ? [h.x, h.y] : this.mode.cursor || [snap(h.x), snap(h.y)];
          if (!this.mode.pts) { if (on) { this.mode.pts = [pt]; this.drawRubber(); } else app.toast('Start the trace on a pad, a via or a trace'); return; }
          this.addPoint(pt);
          if (on) this.finishTrace();
          return;
        }
        if (h.kind === 'rat' && !locked) { this.routeOne(h.i); return; }
        if (h.kind === 'pad' || h.kind === 'part') {
          const id = h.kind === 'pad' ? h.part : h.id, p = app.part(id);
          this.sel = { kind: 'part', id }; app.selection = new Set([id]); app.refreshInspector(); this.render();
          const fp = PCB.footprint(p);
          if (!locked && fp && !fp.shield) {
            drag = { kind: 'move', p, sx: h.x, sy: h.y, ox: p.pcb.x, oy: p.pcb.y, snap: app.snapshot(), moved: false, att: this.attached(p) };
            try { svg.setPointerCapture(e.pointerId); } catch (er) { /* fine */ }
          }
          return;
        }
        if (h.kind === 'trace' || h.kind === 'via') { this.sel = { kind: h.kind, id: h.id }; this.render(); return; }
        this.sel = null; this.render();
        drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: this.view.x, vy: this.view.y };
        try { svg.setPointerCapture(e.pointerId); } catch (er) { /* fine */ }
      });
      svg.addEventListener('pointermove', (e) => {
        if (drag && drag.kind === 'pan') { this.view.x = drag.vx + e.clientX - drag.sx; this.view.y = drag.vy + e.clientY - drag.sy; this.applyView(); return; }
        if (drag && drag.kind === 'move') {
          const [x, y] = this.toWorld(e), nx = r3(snap(drag.ox + x - drag.sx)), ny = r3(snap(drag.oy + y - drag.sy));
          if (nx !== drag.p.pcb.x || ny !== drag.p.pcb.y) {
            const dx = nx - drag.ox, dy = ny - drag.oy;
            drag.p.pcb.x = nx; drag.p.pcb.y = ny; drag.moved = true;
            for (const a of drag.att) { a.t.pts[a.i] = [r3(a.orig[0] + dx), r3(a.orig[1] + dy)]; }
            app.topo = null; this.render();
          }
          return;
        }
        if (this.mode && this.mode.kind === 'trace' && this.mode.pts) {
          const h = this.hit(e);
          const on = h.kind === 'pad' || h.kind === 'via' || (h.kind === 'trace' && h.layer === this.layer);
          this.mode.cursor = on ? [h.x, h.y] : this.angle(this.mode.pts[this.mode.pts.length - 1], [snap(h.x), snap(h.y)]);
          this.drawRubber();
        }
      });
      const up = () => { if (drag && drag.kind === 'move' && drag.moved) { app.pushUndo(drag.snap); app.changed(); } drag = null; };
      svg.addEventListener('pointerup', up);
      svg.addEventListener('pointercancel', up);
      svg.addEventListener('dblclick', (e) => { if (this.mode && this.mode.kind === 'trace' && this.mode.pts && this.mode.pts.length > 1) { this.finishTrace(); e.preventDefault(); } });
      WB.SchView.keepClear(this.wrap.querySelector('.pcb-tools'));
      this.wrap.querySelector('.pcb-tools').addEventListener('click', (e) => { const b = e.target.closest('button[data-pcb]'); if (b) this.tool(b.dataset.pcb); });
      this.wrap.querySelector('[data-pcb="width"]').addEventListener('change', (e) => { this.width = +e.target.value; if (this.sel && this.sel.kind === 'trace' && !app.locked()) { const t = app.project.pcb.traces.find((o) => o.id === this.sel.id); if (t) app.mutate(() => { t.w = this.width; }); this.render(); } });
      for (const k of ['w', 'h']) this.wrap.querySelector(`[data-pcb="${k}"]`).addEventListener('change', (e) => {
        const v = WB.clamp(+e.target.value || 0, 10, 500);
        if (app.locked()) return app.lockedToast();
        app.mutate(() => { app.project.pcb[k] = v; });
        this.render();
      });
      this.wrap.querySelector('.pcb-drc').addEventListener('click', (e) => {
        const it = e.target.closest('[data-i]');
        if (e.target.closest('[data-close]')) { this.wrap.querySelector('.pcb-drc').hidden = true; this.marks = []; this.render(); return; }
        if (!it) return;
        const m = this.marks[+it.dataset.i];
        if (m) { const r = this.svg.getBoundingClientRect(); this.view.x = r.width / 2 - m.at[0] * this.view.z; this.view.y = r.height / 2 - m.at[1] * this.view.z; this.applyView(); }
      });
      document.addEventListener('keydown', (e) => {
        if (!this.on || (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]'))) return;
        const k = e.key.toLowerCase();
        if (e.ctrlKey || e.metaKey) return;
        if (k === 'escape') { if (this.mode) this.cancel(); else { this.sel = null; this.render(); } }
        else if ((k === 'delete' || k === 'backspace') && this.sel) { this.del(); e.preventDefault(); e.stopPropagation(); }
        else if (k === 't') { this.tool('trace'); e.stopPropagation(); }
        else if (k === 'v') { this.tool('via'); e.stopPropagation(); }
        else if (k === 'l') { this.switchLayer(); e.stopPropagation(); }
        else if (k === 'r') { this.tool('rot'); e.stopPropagation(); }
        else if (k === 'f') { this.fit(); e.stopPropagation(); }
      }, true);
    },
    // a new corner: straight, or at 45° from the last one
    angle(a, b) {
      const dx = b[0] - a[0], dy = b[1] - a[1], adx = Math.abs(dx), ady = Math.abs(dy);
      if (adx > 2 * ady) return [b[0], a[1]];
      if (ady > 2 * adx) return [a[0], b[1]];
      const m = Math.min(adx, ady);
      return [r3(a[0] + Math.sign(dx) * m), r3(a[1] + Math.sign(dy) * m)];
    },
    // trace ends on the part's pads (they follow when the part moves)
    attached(p) {
      const pads = PCB.pads(p), out = [];
      for (const t of this.app.project.pcb.traces || []) t.pts.forEach((q, i) => { if ((i === 0 || i === t.pts.length - 1) && pads.some((pd) => Math.abs(pd.x - q[0]) < 1e-3 && Math.abs(pd.y - q[1]) < 1e-3)) out.push({ t, i, orig: q.slice() }); });
      return out;
    },
    tool(t) {
      const app = this.app;
      if (t === 'fit') return this.fit();
      if (t === 'layerF' || t === 'layerB') { this.layer = t.slice(5); this.render(); return; }
      if (t === 'drc') return this.drc();
      if (t === 'gerber') return this.gerber();
      if (app.locked()) return app.lockedToast();
      if (t === 'trace') { this.mode = { kind: 'trace', pts: null }; app.toast(`Click a pad to start a trace on the ${this.layer === 'F' ? 'top' : 'bottom'} copper (L switches layer)`); return; }
      if (t === 'via') { this.mode = { kind: 'via' }; app.toast('Click where the via goes'); return; }
      if (t === 'route') {
        const before = this.rats ? this.rats.length : 0;
        if (!before) return app.toast('Every connection is already routed.');
        app.toast('Routing…');
        setTimeout(() => { const r = PCB.autoroute(app, { width: this.width }); this.render(); app.toast(r.failed ? `Routed ${r.routed} connection${r.routed === 1 ? '' : 's'}; ${r.failed} could not be routed (dashed) — ${this.width > 0.3 ? 'Unroute and try 0.3 mm traces (they fit between header pins), ' : ''}move parts apart, make the board larger or draw them by hand.` : `Routed all ${r.routed} connection${r.routed === 1 ? '' : 's'}.`); }, 30);
        return;
      }
      if (t === 'unroute') { if (!confirm('Remove every trace and via from the board?')) return; app.mutate(() => { app.project.pcb.traces = []; app.project.pcb.vias = []; }); this.render(); return; }
      if (t === 'rot') {
        if (!this.sel || this.sel.kind !== 'part') return app.toast('Select a part first');
        const p = app.part(this.sel.id), fp = PCB.footprint(p);
        if (!fp || fp.shield) return;
        app.mutate(() => { p.pcb.rot = ((p.pcb.rot || 0) + 90) % 360; });
        this.render();
      }
    },
    del() {
      const app = this.app, s = this.sel, pcb = app.project.pcb;
      if (app.locked()) return app.lockedToast();
      if (s.kind === 'trace') app.mutate(() => { pcb.traces = pcb.traces.filter((t) => t.id !== s.id); });
      else if (s.kind === 'via') app.mutate(() => { pcb.vias = pcb.vias.filter((v) => v.id !== s.id); });
      else if (s.kind === 'part') { app.selection = new Set([s.id]); app.deleteSelection(); }
      this.sel = null;
      this.render();
    },
    // ---------------- traces
    addPoint(p) {
      const m = this.mode, last = m.pts[m.pts.length - 1];
      if (Math.abs(last[0] - p[0]) < 1e-6 && Math.abs(last[1] - p[1]) < 1e-6) return;
      m.pts.push(p);
      this.drawRubber();
    },
    switchLayer() {
      const m = this.mode, app = this.app;
      if (m && m.kind === 'trace' && m.pts && m.pts.length >= 2) {
        // finish this layer's part of the trace with a via, and go on on the other layer
        const at = m.pts[m.pts.length - 1], pts = m.pts.slice(), layer = this.layer;
        app.mutate(() => { app.project.pcb.traces.push({ id: WB.uid('tr'), layer, w: this.width, pts }); app.project.pcb.vias.push({ id: WB.uid('via'), x: at[0], y: at[1] }); });
        m.pts = [at];
      }
      this.layer = this.layer === 'F' ? 'B' : 'F';
      this.render();
      this.drawRubber();
    },
    finishTrace() {
      const m = this.mode, app = this.app;
      this.mode = null;
      this.root.querySelector('.pcb-over').innerHTML = '';
      if (!m || !m.pts || m.pts.length < 2) return;
      app.mutate(() => { app.project.pcb.traces.push({ id: WB.uid('tr'), layer: this.layer, w: this.width, pts: m.pts }); });
      this.render();
    },
    cancel() { this.mode = null; this.root.querySelector('.pcb-over').innerHTML = ''; },
    drawRubber() {
      const m = this.mode, o = this.root.querySelector('.pcb-over');
      if (!m || !m.pts) { o.innerHTML = ''; return; }
      const pts = m.pts.concat(m.cursor ? [m.cursor] : []);
      o.innerHTML = `<path d="M${pts.map((p) => p.join(',')).join(' L')}" stroke="${COL[this.layer]}" stroke-width="${this.width}" stroke-opacity=".7" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
    },
    routeOne(i) {
      const r = this.rats && this.rats[i];
      if (!r) return;
      const res = PCB.autoroute(this.app, { width: this.width, only: r });
      this.render();
      if (!res.routed) this.app.toast('No way found for that connection — move parts or draw it by hand (T).');
    },
    // ---------------- checks and export
    drc() {
      const list = PCB.drc(this.app);
      this.marks = list;
      const box = this.wrap.querySelector('.pcb-drc');
      box.hidden = false;
      box.innerHTML = `<div class="pcb-drc-head"><b>Design rule check</b> — ${list.length ? list.length + ' problem' + (list.length > 1 ? 's' : '') : 'no problems'}<span class="grow"></span><button data-close title="Close">✕</button></div>`
        + `<div class="pcb-drc-note">Rules: trace ${PCB.RULES.trace} mm, clearance ${PCB.RULES.clearance} mm, ${PCB.RULES.edge} mm from the edge.</div>`
        + list.map((m, i) => `<div class="pcb-drc-item k-${m.kind}" data-i="${i}">${esc(m.text)}</div>`).join('');
      this.render();
    },
    gerber() {
      const app = this.app;
      const open = PCB.ratsnest(app).length, errs = PCB.drc(app).filter((m) => m.kind !== 'open').length;
      if ((open || errs) && !confirm(`${open ? open + ' connection(s) are not routed' : ''}${open && errs ? ' and ' : ''}${errs ? errs + ' design rule problem(s)' : ''}. Save the Gerber files anyway?`)) return;
      const files = PCB.gerber(app);
      const base = (app.docName || 'board').replace(/[\\/:*?"<>|]+/g, '_');
      app.saveAs(base + ' - gerber.zip', PCB.zip(files), 'ZIP (Gerber + drill)', ['zip']);
    },
  });
})(window.WB);
