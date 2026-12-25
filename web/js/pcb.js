'use strict';
// PCB (2.x): footprints, the board's copper connectivity, an autorouter, a design rule check
// and Gerber / Excellon export. The editor is pcbview.js.
//
// Units are millimetres; x to the right, y down, origin at the board's top-left corner.
// Model (in the project):
//  - part.pcb = { x, y, rot }: where a part's footprint sits;
//  - project.pcb = { w, h, traces: [{ id, layer: 'F' | 'B', w, pts: [[x, y], …] }],
//                    vias: [{ id, x, y }] }.
// Footprints: JumperCraft's parts are drawn at breadboard scale (10 px between holes = 0.1"),
// so a part's pin positions are its through-hole pad positions (× 0.254 mm). UNO-shaped
// boards (UNO R3, R4, UNO Q) and the Mega become a shield: the board outline and their header
// positions come from SHIELD below. Instruments, breadboards, notes and the ideal logic /
// controlled-source parts have no footprint (they are not parts you solder).
// Copper connects by geometry: a trace's end or corner on a pad, on a via or on another trace
// of the same layer (through-hole pads and vias join both layers). Like the schematic view,
// PCB copper joins nets in the simulation too (circuit.js calls PCB.groups).
(function (WB) {
  const PARTS = WB.PARTS;
  const PX = 0.254; // mm per breadboard pixel
  const NO_FP = new Set(['Breadboards', 'Notes', 'Instruments', 'Logic', 'Controlled sources']);
  const PCB = (WB.PCB = {});
  PCB.RULES = { trace: 0.5, clearance: 0.25, via: 1.0, viaDrill: 0.5, edge: 0.5, pad: 1.8, drill: 1.0 };

  // ---------------------------------------------------------------- shields
  // Arduino UNO R3 and Mega 2560 R3 shields: header pin centres in mils from the board's lower-left
  // corner. Checked 2026-12-17 against KiCad's Arduino_UNO_R3 footprint, the UNO and Mega R3 shields
  // of the arduino-kicad-library, and the drawing in Arduino's Mega datasheet (A000067, section 6).
  // D8 to SCL are 0.16" from D7, not 0.1": that is the gap in the digital header.
  const row = (ids, x, y, dx) => Object.fromEntries(ids.map((id, i) => [id, [x + i * (dx || 100), y]]));
  const seq = (p, a, b) => Array.from({ length: b - a + 1 }, (_, i) => p + (a + i));
  const UNO_HDR = Object.assign({},
    row(['IOREF', 'RESET', '3V3', '5V', 'GND', 'GND2', 'VIN'], 1200, 100), // (the pin before IOREF is not connected)
    row(seq('A', 0, 5), 2000, 100),
    row(seq('D', 0, 7), 2500, 2000, -100),
    row([...seq('D', 8, 13), 'GND3', 'AREF', 'SDA', 'SCL'], 1640, 2000, -100));
  // Mega: the same, plus A6..A15, 14..21 after pin 0, and the double row 22..53 (5 V on top, GND below)
  const MEGA_HDR = Object.assign({}, UNO_HDR,
    row(['A6', 'A7'], 2600, 100), row(seq('A', 8, 15), 2900, 100),
    row(seq('D', 14, 21), 2700, 2000),
    { '5V_1': [3700, 2000], '5V_2': [3800, 2000], GND4: [3700, 300], GND5: [3800, 300] },
    ...Array.from({ length: 16 }, (_, r) => ({ ['D' + (22 + 2 * r)]: [3700, 1900 - 100 * r], ['D' + (23 + 2 * r)]: [3800, 1900 - 100 * r] })));
  const HOLE_R = 1.6; // mounting holes, mm
  const SHIELD = {
    // right: parts are placed left of this (the Mega's double row is in the way)
    uno: { w: 68.58, h: 53.34, right: 64.5, hdr: UNO_HDR, holes: [[13.97, 2.54], [15.24, 50.8], [66.04, 7.62], [66.04, 35.56]] },
    mega: { w: 101.6, h: 53.34, right: 91, hdr: MEGA_HDR, holes: [[13.97, 2.54], [15.24, 50.8], [66.04, 7.62], [66.04, 35.56], [90.17, 50.8], [96.52, 2.54]] },
  };
  const shieldOf = (type) => (/^board-uno/.test(type) ? SHIELD.uno : type === 'board-mega' ? SHIELD.mega : null);
  PCB.shieldOf = (project) => { const b = project.parts.find((p) => PARTS[p.type] && PARTS[p.type].board); return b ? { part: b, s: shieldOf(b.type) } : null; };

  // the mounting holes of the project's shield, in board coordinates (y down)
  const holesOf = (project) => { const sh = PCB.shieldOf(project); return sh && sh.s ? sh.s.holes.map(([x, y]) => [x, sh.s.h - y]) : []; };
  // Pins of a board that it joins itself (its GND pins, 5V and 5V_1, SDA and D20 …): lists of pin ids
  const joined = (part) => {
    const def = PARTS[part.type];
    return def && def.board ? (def.groups ? def.groups(part.props || {}) : []).concat([def.groundPins || []]) : [];
  };

  // ---------------------------------------------------------------- footprints
  const fpCache = new Map();
  // { pads: [{ pin, x, y, d, drill, sq }], silk: [svg path d, …] (mm, part frame), box, ref: [x, y] }
  PCB.footprint = function (part) {
    const def = PARTS[part.type];
    if (!def || NO_FP.has(def.category) || def.holes || def.annotation) return null;
    const key = part.type + '|' + JSON.stringify(part.props || {});
    if (fpCache.has(key)) return fpCache.get(key);
    const R = PCB.RULES;
    let fp;
    const sh = def.board && shieldOf(part.type);
    if (sh) {
      // headers of the shield, in board coordinates (part frame = the board's top-left corner)
      const pads = [];
      for (const q of def.pins(part.props || {})) {
        const h = sh.hdr[q.id];
        if (h) pads.push({ pin: q.id, x: (h[0] * 25.4) / 1000, y: sh.h - (h[1] * 25.4) / 1000, d: 1.7, drill: 1.0, sq: false });
      }
      const silk = [`M0,0 H${sh.w} V${sh.h} H0 Z`];
      fp = { pads, silk, box: [0, 0, sh.w, sh.h], ref: [sh.w / 2, sh.h / 2], shield: sh };
    } else {
      const pins = def.pins(part.props || {}).filter((q) => !q.hidden && q.side !== 'qwiic' && !/^(dbl|qw)/.test(q.side || ''));
      if (!pins.length) return null;
      const pads = pins.map((q, i) => ({ pin: q.id, x: q.x * PX, y: q.y * PX, d: R.pad, drill: R.drill, sq: false }));
      // pin 1 square: chips and headers, the + of an electrolytic, the cathode of a diode / LED
      const sq = (id) => { const p = pads.find((pd) => pd.pin === id); if (p) p.sq = true; };
      if (pads.length >= 3) pads[0].sq = true;
      if (part.type === 'ecap') sq('+');
      if (part.type === 'diode' || part.type === 'zener' || part.type === 'led') sq('K');
      const xs = pads.map((p) => p.x), ys = pads.map((p) => p.y);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      const silk = [];
      const m = R.pad / 2 + 0.5;
      if (part.type === 'led') silk.push(`M${cx - 2.6},${cy - 1.3} A2.9,2.9 0 1 1 ${cx - 2.6},${cy + 1.3} Z`);
      else if (part.type === 'ecap') silk.push(`M${cx + 3.15},${cy} A3.15,3.15 0 1 1 ${cx + 3.15},${cy - 0.001} Z`, `M${x0 - 1.6},${cy - 2.2} h1.2 M${x0 - 1},${cy - 2.8} v1.2`);
      else if (pads.length === 2 && x1 - x0 >= 7) {
        // axial: body between the leads
        const L = Math.min(6.4, x1 - x0 - 3), W = part.type === 'resistor' ? 2.4 : 2;
        silk.push(`M${cx - L / 2},${cy - W / 2} h${L} v${W} h${-L} Z`, `M${x0 + 0.9},${cy} H${cx - L / 2} M${cx + L / 2},${cy} H${x1 - 0.9}`);
        if (part.type === 'diode' || part.type === 'zener') silk.push(`M${cx + L / 2 - 0.8},${cy - W / 2} v${W}`);
      } else if (/^(npn|pnp)$/.test(part.type)) silk.push(`M${x0 - 1.2},${cy + 1.2} H${x1 + 1.2} A3.4,3.4 0 0 0 ${x0 - 1.2},${cy + 1.2} Z`);
      else {
        silk.push(`M${x0 - m},${y0 - m} H${x1 + m} V${y1 + m} H${x0 - m} Z`);
        if (pads.length >= 8 && y1 - y0 > 6) silk.push(`M${x0 - m},${cy - 0.8} a0.8,0.8 0 0 1 0,1.6`); // DIP notch
      }
      const b = [x0 - m - 0.3, y0 - m - 0.3, x1 + m + 0.3, y1 + m + 0.3];
      if (part.type === 'led') { b[0] = Math.min(b[0], cx - 3.2); b[1] = Math.min(b[1], cy - 3.2); b[2] = Math.max(b[2], cx + 3.2); b[3] = Math.max(b[3], cy + 3.2); }
      if (part.type === 'ecap') { b[0] = Math.min(b[0], cx - 3.5); b[1] = Math.min(b[1], cy - 3.5); b[2] = Math.max(b[2], cx + 3.5); b[3] = Math.max(b[3], cy + 3.5); }
      fp = { pads, silk, box: b, ref: [cx, b[1] - 1] };
    }
    if (fpCache.size > 400) fpCache.clear();
    fpCache.set(key, fp);
    return fp;
  };
  const rot = (x, y, r) => { const a = ((r || 0) * Math.PI) / 180, c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a)); return [x * c - y * s, x * s + y * c]; };
  PCB.rot = rot;
  // the pads of a placed part, on the board: { key, pin, x, y, d, drill, sq }
  PCB.pads = function (part) {
    const fp = PCB.footprint(part);
    if (!fp || !part.pcb) return [];
    return fp.pads.map((p) => { const [x, y] = rot(p.x, p.y, part.pcb.rot); return Object.assign({}, p, { key: part.id + ':' + p.pin, x: part.pcb.x + x, y: part.pcb.y + y }); });
  };
  PCB.allPads = (project) => project.parts.flatMap((p) => PCB.pads(p));

  // ---------------------------------------------------------------- geometry
  const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
  function segDist(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  }
  function segSeg(a, b, c, d) {
    // distance between segments ab and cd (0 if they cross)
    const cross = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
    if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
    return Math.min(segDist(a, c, d), segDist(b, c, d), segDist(c, a, b), segDist(d, a, b));
  }
  PCB.segDist = segDist;
  const segs = (t) => t.pts.slice(1).map((q, i) => [t.pts[i], q]);

  // ---------------------------------------------------------------- connectivity
  // Groups of connected pad keys made by the board's copper (for the simulation and the
  // ratsnest). Also returns, for each trace and via, the group it belongs to.
  PCB.connect = function (project) {
    const pcb = project.pcb || {}, traces = pcb.traces || [], vias = pcb.vias || [];
    const parent = new Map();
    const find = (k) => { let r = k; while (parent.get(r) !== r) r = parent.get(r); while (parent.get(k) !== r) { const n = parent.get(k); parent.set(k, r); k = n; } return r; };
    const add = (k) => { if (!parent.has(k)) parent.set(k, k); };
    const union = (a, b) => { add(a); add(b); const x = find(a), y = find(b); if (x !== y) parent.set(x, y); };
    const pads = PCB.allPads(project);
    traces.forEach((t) => add('T:' + t.id));
    vias.forEach((v) => add('V:' + v.id));
    for (const pd of pads) add(pd.key);
    // pads on the same spot (e.g. a part placed on top of another)
    for (let i = 0; i < pads.length; i++) for (let j = i + 1; j < pads.length; j++) if (dist2(pads[i], pads[j]) < 0.01) union(pads[i].key, pads[j].key);
    const P = (pd) => [pd.x, pd.y];
    for (const t of traces) {
      for (const q of t.pts) {
        for (const pd of pads) if (dist2(q, P(pd)) <= (pd.d / 2) ** 2) union('T:' + t.id, pd.key);
        for (const v of vias) if (dist2(q, [v.x, v.y]) <= (PCB.RULES.via / 2) ** 2) union('T:' + t.id, 'V:' + v.id);
        for (const o of traces) if (o !== t && o.layer === t.layer && segs(o).some(([a, b]) => segDist(q, a, b) <= (o.w || PCB.RULES.trace) / 2)) union('T:' + t.id, 'T:' + o.id);
      }
    }
    for (const v of vias) for (const pd of pads) if (dist2([v.x, v.y], P(pd)) < (pd.d / 2) ** 2) union('V:' + v.id, pd.key);
    const groups = new Map();
    for (const k of parent.keys()) { const r = find(k); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(k); }
    return { find, groups: [...groups.values()], pads };
  };
  PCB.groups = function (project) {
    if (!project.pcb || (!(project.pcb.traces || []).length && !(project.pcb.vias || []).length)) return [];
    return PCB.connect(project).groups.map((g) => g.filter((k) => !/^[TV]:/.test(k))).filter((g) => g.length > 1);
  };

  // Ratsnest on the board: the connections of the whole circuit not yet made in copper.
  PCB.ratsnest = function (app) {
    const project = app.project, topo = app.getTopo();
    const C = PCB.connect(project);
    const pos = new Map(C.pads.map((p) => [p.key, [p.x, p.y]]));
    const lines = [];
    // pins the board joins itself need no trace between them: one piece per such group
    const same = new Map();
    const top = (g) => { while (same.has(g)) g = same.get(g); return g; };
    for (const p of project.parts) for (const ids of joined(p)) {
      const gs = ids.map((id) => p.id + ':' + id).filter((k) => pos.has(k)).map((k) => top(C.find(k)));
      for (const g of gs.slice(1)) if (top(g) !== top(gs[0])) same.set(top(g), top(gs[0]));
    }
    for (const keys of topo.nets) {
      const by = new Map();
      for (const k of keys) { const p = pos.get(k); if (!p) continue; const g = top(C.find(k)); if (!by.has(g)) by.set(g, []); by.get(g).push(p); }
      if (by.size < 2) continue;
      const pieces = [...by.values()], tree = [pieces[0]], rest = pieces.slice(1);
      while (rest.length) {
        let best = null;
        for (let i = 0; i < rest.length; i++) for (const a of rest[i]) for (const t of tree) for (const b of t) { const d = dist2(a, b); if (!best || d < best.d) best = { d, i, a, b }; }
        lines.push([best.b, best.a]);
        tree.push(rest.splice(best.i, 1)[0]);
      }
    }
    return lines;
  };
  // net (topology node) of every pad, and of each piece of copper (via a pad it touches)
  function netsOf(app) {
    const topo = app.getTopo(), C = PCB.connect(app.project);
    const netOfGroup = new Map();
    for (const p of C.pads) { const n = topo.nodeOf.get(p.key); if (n !== undefined) netOfGroup.set(C.find(p.key), n); }
    const net = (k) => { const g = C.find(k); return netOfGroup.has(g) ? 'n' + netOfGroup.get(g) : 'f' + g; };
    return { C, net, topo };
  }

  // ---------------------------------------------------------------- initial placement
  // Parts without a place go on the board in rows (a shield keeps clear of its headers).
  PCB.place = function (project) {
    const pcb = (project.pcb = project.pcb || { w: 80, h: 60, traces: [], vias: [] });
    const sh = PCB.shieldOf(project);
    if (sh && sh.s) { pcb.w = sh.s.w; pcb.h = sh.s.h; if (!sh.part.pcb) sh.part.pcb = { x: 0, y: 0, rot: 0 }; sh.part.pcb.x = 0; sh.part.pcb.y = 0; sh.part.pcb.rot = 0; }
    const todo = project.parts.filter((p) => !p.pcb && PCB.footprint(p));
    if (!todo.length) return;
    todo.sort((a, b) => { const A = PCB.footprint(a).box, B = PCB.footprint(b).box; return (B[3] - B[1]) - (A[3] - A[1]); });
    const area = sh && sh.s ? [5, 8, sh.s.right, sh.s.h - 8] : [4, 4, Math.max(pcb.w - 4, 60), 1e9];
    // keep clear of everything already placed
    const used = project.parts.filter((p) => p.pcb && PCB.footprint(p) && !(sh && p === sh.part)).map((p) => boxOf(p));
    for (const [hx, hy] of holesOf(project)) used.push([hx - HOLE_R, hy - HOLE_R, hx + HOLE_R, hy + HOLE_R]);
    const g = 1.27, sn = (v) => Math.round(v / g) * g;
    // rows of parts from the top left; false when they run past the bottom of the area
    const rows = (y0, gap) => {
      const taken = used.slice();
      let x = area[0], y = y0, rowH = 0, fits = true;
      for (const p of todo) {
        const b = PCB.footprint(p).box, w = b[2] - b[0], h = b[3] - b[1];
        for (let guard = 0; guard < 400; guard++) {
          if (x + w > area[2]) { x = area[0]; y += rowH + gap; rowH = 0; }
          const cand = [x, y, x + w, y + h];
          const hit = taken.find((u) => cand[0] < u[2] + 1 && u[0] < cand[2] + 1 && cand[1] < u[3] + 1 && u[1] < cand[3] + 1);
          if (!hit) break;
          x = hit[2] + 1.5;
        }
        p.pcb = { x: sn(x - b[0]), y: sn(y - b[1]), rot: 0 };
        const bx = boxOf(p);
        taken.push(bx);
        if (bx[3] > area[3] + g) fits = false;
        x += w + gap; rowH = Math.max(rowH, h);
      }
      return fits;
    };
    // on a shield leave room for traces beside the header and between the rows, if there is space
    if (!(sh && sh.s && (rows(14, 4) || rows(12, 3)))) rows(area[1], 2);
    if (!(sh && sh.s)) {
      // a plain board: as large as the parts need, plus a margin
      let mx = 0, my = 0;
      for (const p of project.parts) if (p.pcb && PCB.footprint(p)) { const b = boxOf(p); mx = Math.max(mx, b[2]); my = Math.max(my, b[3]); }
      pcb.w = Math.max(pcb.w || 0, Math.ceil(mx + 4)); pcb.h = Math.max(20, Math.ceil(my + 4));
    }
  };
  function boxOf(p) {
    const b = PCB.footprint(p).box;
    const c = [[b[0], b[1]], [b[2], b[3]], [b[0], b[3]], [b[2], b[1]]].map(([x, y]) => rot(x, y, p.pcb.rot));
    return [p.pcb.x + Math.min(...c.map((q) => q[0])), p.pcb.y + Math.min(...c.map((q) => q[1])), p.pcb.x + Math.max(...c.map((q) => q[0])), p.pcb.y + Math.max(...c.map((q) => q[1]))];
  }
  PCB.boxOf = boxOf;

  // ---------------------------------------------------------------- autorouter
  // A grid router (0.635 mm = 25 mil cells) on two layers with vias. Each missing connection
  // of the ratsnest is routed with A* from one piece of its net to another (any copper of the
  // net counts as a target); copper of other nets, keep-out around it (clearance + half
  // widths) and the board edge are blocked. Routes are added one by one, shortest first;
  // a connection that finds no way stays in the ratsnest. Returns { routed, failed }.
  PCB.autoroute = function (app, opts) {
    opts = opts || {};
    if (!opts.only && !opts.first) {
      // When connections are left over, start again with those first (they had no room left), a few
      // times, and keep the best board. One undo step for the whole job.
      const pcb = app.project.pcb, snap0 = app.snapshot();
      const t0 = pcb.traces.slice(), v0 = pcb.vias.slice(), first = [];
      let best = null;
      for (let k = 0; k < 9; k++) {
        pcb.traces = t0.slice(); pcb.vias = v0.slice(); app.topo = null;
        const r = PCB.autoroute(app, Object.assign({}, opts, { first, skip: null, room: [1.3, 0, 2.6][k % 3] }));
        if (!best || r.failed < best.failed) best = Object.assign(r, { traces: pcb.traces, vias: pcb.vias });
        if (!r.failed) break;
        const more = r.left.filter((n) => !first.includes(n));
        if (more.length) first.unshift(...more); else first.reverse();
      }
      pcb.traces = best.traces; pcb.vias = best.vias; app.topo = null;
      if (best.routed) { app.pushUndo(snap0); app.changed(); }
      return { routed: best.routed, failed: best.failed };
    }
    // the net of a connection, by a name that stays the same from try to try
    const name = (q) => { const pd = PCB.allPads(app.project).find((p) => p.x === q[0] && p.y === q[1]); const keys = pd && app.getTopo().nets.find((ks) => ks.includes(pd.key)); return keys ? keys.slice().sort()[0] : ''; };
    const R = PCB.RULES, P = app.project, pcb = P.pcb;
    const G = 0.635, W = Math.floor(pcb.w / G) + 1, H = Math.floor(pcb.h / G) + 1, N = W * H;
    const tw = opts.width || R.trace;
    let routed = 0, failed = 0;
    const snap0 = app.snapshot();
    for (let pass = 0; pass < 2000; pass++) {
      const lines = PCB.ratsnest(app);
      if (!lines.length) break;
      const { C, net } = netsOf(app);
      // pick the shortest open connection
      lines.sort((a, b) => dist2(a[0], a[1]) - dist2(b[0], b[1]));
      if (opts.first && opts.first.length) {
        const rank = new Map(lines.map((l) => { const i = opts.first.indexOf(name(l[0])); return [l, i < 0 ? 1e9 : i]; }));
        lines.sort((a, b) => rank.get(a) - rank.get(b)); // (stable: shortest first within a rank)
      }
      if (opts.only) { const o = opts.only; const k = lines.findIndex((l) => (dist2(l[0], o[0]) < 1e-6 && dist2(l[1], o[1]) < 1e-6) || (dist2(l[0], o[1]) < 1e-6 && dist2(l[1], o[0]) < 1e-6)); if (k < 0 || pass > 0) break; lines.splice(0, lines.length, lines[k]); }
      let done = false;
      for (const [a, b] of lines) {
        if (opts.skip && opts.skip.has(a + '|' + b)) continue;
        const padA = C.pads.find((p) => p.x === a[0] && p.y === a[1]), padB = C.pads.find((p) => p.x === b[0] && p.y === b[1]);
        if (!padA || !padB) continue;
        const myNet = net(padA.key);
        // blocked cells per layer (0 = top, 1 = bottom) and the cells of my own copper
        const block = [new Uint8Array(N), new Uint8Array(N)], mine = [new Uint8Array(N), new Uint8Array(N)];
        const cx = (x) => Math.round(x / G), cy = (y) => Math.round(y / G), id = (i, j) => j * W + i;
        const stamp = (arr, x, y, r) => {
          const i0 = Math.max(0, cx(x - r) - 1), i1 = Math.min(W - 1, cx(x + r) + 1), j0 = Math.max(0, cy(y - r) - 1), j1 = Math.min(H - 1, cy(y + r) + 1);
          for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if ((i * G - x) ** 2 + (j * G - y) ** 2 <= r * r) arr[id(i, j)] = 1;
        };
        const stampSeg = (arr, s0, s1, r) => {
          const i0 = Math.max(0, cx(Math.min(s0[0], s1[0]) - r) - 1), i1 = Math.min(W - 1, cx(Math.max(s0[0], s1[0]) + r) + 1);
          const j0 = Math.max(0, cy(Math.min(s0[1], s1[1]) - r) - 1), j1 = Math.min(H - 1, cy(Math.max(s0[1], s1[1]) + r) + 1);
          for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (segDist([i * G, j * G], s0, s1) <= r) arr[id(i, j)] = 1;
        };
        const keep = R.clearance + tw / 2;
        // passing close to other pads costs extra, so that their own traces can still get out
        const near = new Uint8Array(N);
        for (const pd of C.pads) {
          const own = net(pd.key) === myNet;
          if (!own) stamp(near, pd.x, pd.y, pd.d / 2 + keep + (opts.room == null ? 1.3 : opts.room));
          for (const L of [0, 1]) stamp(own ? mine[L] : block[L], pd.x, pd.y, own ? pd.d / 2 : pd.d / 2 + keep);
        }
        for (const v of pcb.vias || []) { const own = net('V:' + v.id) === myNet; for (const L of [0, 1]) stamp(own ? mine[L] : block[L], v.x, v.y, own ? R.via / 2 : R.via / 2 + keep); }
        for (const t of pcb.traces || []) {
          const L = t.layer === 'B' ? 1 : 0, own = net('T:' + t.id) === myNet;
          for (const [s0, s1] of segs(t)) stampSeg(own ? mine[L] : block[L], s0, s1, own ? (t.w || tw) / 2 : (t.w || tw) / 2 + keep);
        }
        for (const [hx, hy] of holesOf(P)) for (const L of [0, 1]) stamp(block[L], hx, hy, HOLE_R + keep);
        // board edge
        const e = Math.ceil((R.edge + tw / 2) / G);
        for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (i < e || j < e || i >= W - e || j >= H - e) { block[0][id(i, j)] = 1; block[1][id(i, j)] = 1; }
        // own copper is never blocked; targets = the piece that b belongs to
        const gB = C.find(padB.key), target = [new Uint8Array(N), new Uint8Array(N)];
        for (const pd of C.pads) if (C.find(pd.key) === gB) for (const L of [0, 1]) stamp(target[L], pd.x, pd.y, pd.d / 2);
        for (const t of pcb.traces || []) if (C.find('T:' + t.id) === gB) for (const [s0, s1] of segs(t)) stampSeg(target[t.layer === 'B' ? 1 : 0], s0, s1, 0.01);
        for (let L = 0; L < 2; L++) for (let k = 0; k < N; k++) if (mine[L][k] || target[L][k]) block[L][k] = 0;
        // A*: states (cell, layer); 8 directions, via = layer change
        const start = id(cx(a[0]), cy(a[1]));
        const S = 2 * N, g = new Float32Array(S).fill(Infinity), prev = new Int32Array(S).fill(-1), closed = new Uint8Array(S);
        const heap = [];
        const push = (s, f) => { heap.push([f, s]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
        const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
        const hx = b[0] / G, hy = b[1] / G, h = (c) => Math.hypot((c % W) - hx, Math.floor(c / W) - hy);
        for (const L of [0, 1]) { const s = L * N + start; g[s] = 0; push(s, h(start)); }
        let goal = -1, n = 0;
        const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
        while (heap.length && n++ < 400000) {
          const [, s] = pop();
          if (closed[s]) continue;
          closed[s] = 1;
          const L = s >= N ? 1 : 0, c = s - L * N;
          if (target[L][c] && c !== start) { goal = s; break; }
          const i = c % W, j = (c - i) / W;
          for (const [di, dj, cost] of DIRS) {
            const ni = i + di, nj = j + dj;
            if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
            const nc = id(ni, nj);
            if (block[L][nc]) continue;
            if (di && dj && (block[L][id(ni, j)] || block[L][id(i, nj)])) continue; // no corner cutting
            const ns = L * N + nc, ng = g[s] + cost + (L ? 0.2 : 0) + (near[nc] ? 1.5 : 0);
            if (ng < g[ns]) { g[ns] = ng; prev[ns] = s; push(ns, ng + h(nc)); }
          }
          // a via: free on both layers, with room for the via's pad
          const o = L ? c : N + c, vr = Math.ceil((R.via / 2 + R.clearance) / G);
          let free = true;
          for (let dj = -vr; dj <= vr && free; dj++) for (let di = -vr; di <= vr && free; di++) {
            const ii = i + di, jj = j + dj;
            if (ii < 0 || jj < 0 || ii >= W || jj >= H || di * di + dj * dj > vr * vr) continue;
            const k = id(ii, jj);
            if ((block[0][k] && !mine[0][k]) || (block[1][k] && !mine[1][k])) free = false;
          }
          if (free) { const ng = g[s] + 12; if (ng < g[o]) { g[o] = ng; prev[o] = s; push(o, ng + h(c)); } }
        }
        if (goal < 0) { (opts.skip = opts.skip || new Set()).add(a + '|' + b); failed++; continue; }
        // path -> traces per layer run, vias at layer changes; ends exactly on the pad centres
        const path = [];
        for (let s = goal; s >= 0; s = prev[s]) path.push(s);
        path.reverse();
        const pts = path.map((s) => { const L = s >= N ? 1 : 0, c = s - L * N; return { L, x: +((c % W) * G).toFixed(3), y: +(Math.floor(c / W) * G).toFixed(3) }; });
        pts[0].x = a[0]; pts[0].y = a[1];
        {
          let run = [pts[0]];
          const flush = () => {
            if (run.length < 2) return;
            // keep only the corners
            const keepPts = run.filter((p, k) => k === 0 || k === run.length - 1 || (run[k + 1].x - p.x) * (p.y - run[k - 1].y) !== (run[k + 1].y - p.y) * (p.x - run[k - 1].x));
            pcb.traces.push({ id: WB.uid('tr'), layer: run[0].L ? 'B' : 'F', w: tw, pts: keepPts.map((p) => [p.x, p.y]) });
          };
          for (let k = 1; k < pts.length; k++) {
            if (pts[k].L !== pts[k - 1].L) { flush(); pcb.vias.push({ id: WB.uid('via'), x: pts[k].x, y: pts[k].y }); run = [pts[k]]; }
            else run.push(pts[k]);
          }
          flush();
        }
        app.topo = null; // the new copper joins nets
        routed++;
        done = true;
        break;
      }
      if (!done) break;
    }
    const left = PCB.ratsnest(app);
    if (opts.first) return { routed, failed: left.length, left: [...new Set(left.map((l) => name(l[0])))] };
    if (routed) { app.pushUndo(snap0); app.changed(); }
    return { routed, failed: left.length };
  };

  // ---------------------------------------------------------------- design rule check
  // Copper of different nets closer than the clearance (pads, vias, traces on a layer),
  // copper near the board edge, parts off the board, connections not yet routed.
  PCB.drc = function (app) {
    const R = PCB.RULES, P = app.project, pcb = P.pcb || { w: 0, h: 0 };
    const { C, net } = netsOf(app);
    const items = [];
    const nm = (k) => { const [id, pin] = k.split(':'); return ((app.part(id) || {}).name || id) + ' pin ' + pin; };
    for (const p of C.pads) items.push({ kind: 'pad', net: net(p.key), layers: [0, 1], c: [p.x, p.y], r: p.d / 2, what: nm(p.key) });
    for (const v of pcb.vias || []) items.push({ kind: 'via', net: net('V:' + v.id), layers: [0, 1], c: [v.x, v.y], r: R.via / 2, what: 'via' });
    for (const t of pcb.traces || []) for (const [a, b] of segs(t)) items.push({ kind: 'trace', net: net('T:' + t.id), layers: [t.layer === 'B' ? 1 : 0], s: [a, b], r: (t.w || R.trace) / 2, what: (t.layer === 'B' ? 'bottom' : 'top') + ' trace' });
    for (const h of holesOf(P)) items.push({ kind: 'hole', net: 'hole', layers: [0, 1], c: h, r: HOLE_R, what: 'mounting hole' });
    const out = [];
    const d = (A, B) => (A.s && B.s ? segSeg(A.s[0], A.s[1], B.s[0], B.s[1]) : A.s ? segDist(B.c, A.s[0], A.s[1]) : B.s ? segDist(A.c, B.s[0], B.s[1]) : Math.sqrt(dist2(A.c, B.c))) - A.r - B.r;
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
      const A = items[i], B = items[j];
      if (A.net === B.net || !A.layers.some((L) => B.layers.includes(L))) continue;
      const gap = d(A, B);
      if (gap < R.clearance - 1e-6) {
        const at = A.c || [(A.s[0][0] + A.s[1][0]) / 2, (A.s[0][1] + A.s[1][1]) / 2];
        out.push({ kind: gap <= 0 ? 'short' : 'clearance', text: `${gap <= 0 ? (A.kind === 'hole' || B.kind === 'hole' ? 'Cut by the drill' : 'Short') : 'Too close (' + Math.max(0, gap).toFixed(2) + ' mm)'}: ${A.what} and ${B.what}`, at });
      }
    }
    for (const it of items) {
      if (it.kind === 'hole') continue;
      const pts = it.s || [it.c];
      if (pts.some((q) => q[0] - it.r < R.edge || q[1] - it.r < R.edge || q[0] + it.r > pcb.w - R.edge || q[1] + it.r > pcb.h - R.edge)) out.push({ kind: 'edge', text: `Too close to the board edge: ${it.what}`, at: pts[0] });
    }
    for (const p of P.parts) {
      if (!p.pcb || !PCB.footprint(p) || PCB.footprint(p).shield) continue;
      const b = boxOf(p);
      if (b[0] < 0 || b[1] < 0 || b[2] > pcb.w || b[3] > pcb.h) out.push({ kind: 'off', text: `${p.name} is (partly) off the board`, at: [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] });
    }
    // connected pins that have no pad here (and are not joined to one that has): the board would lack
    // that connection without a dashed line to show it
    const padded = new Set(C.pads.map((p) => p.key));
    for (const keys of app.getTopo().nets) {
      const on = keys.map((k) => [k, app.part(k.split(':')[0])]).filter(([, p]) => p && PCB.footprint(p));
      for (const [k, p] of on) {
        const pin = k.slice(p.id.length + 1);
        if (padded.has(k) || !on.some(([, q]) => q !== p)) continue;
        if (joined(p).some((ids) => ids.includes(pin) && ids.some((id) => padded.has(p.id + ':' + id)))) continue;
        out.push({ kind: 'nopad', text: `No pad on this board: ${nm(k)}. Its connection will be missing — use another pin, or add a wire to the finished board`, at: p.pcb ? [p.pcb.x, p.pcb.y] : [0, 0] });
      }
    }
    const open = PCB.ratsnest(app);
    if (open.length) out.push({ kind: 'open', text: `${open.length} connection${open.length > 1 ? 's' : ''} not routed yet (dashed lines)`, at: open[0][0] });
    return out;
  };

  // ---------------------------------------------------------------- Gerber + Excellon
  // RS-274X Gerber (mm, 4.6 format) and an Excellon drill file, zipped. y is flipped (Gerber's
  // y points up). Silkscreen: footprint outlines (no text yet).
  PCB.gerber = function (app) {
    const R = PCB.RULES, P = app.project, pcb = P.pcb;
    const pads = PCB.allPads(P), H = pcb.h;
    const f = (v) => Math.round(v * 1e6).toString();
    const XY = (x, y) => `X${f(x)}Y${f(H - y)}`;
    const head = (name, layer) => `G04 JumperCraft ${WB.VERSION || ''} - ${name}*\n%FSLAX46Y46*%\n%MOMM*%\n%TF.FileFunction,${layer}*%\n%LPD*%\n`;
    const apers = new Map(); let next = 10;
    const ap = (def) => { if (!apers.has(def)) apers.set(def, next++); return 'D' + apers.get(def); };
    const copper = (layerName, L, mask) => {
      apers.clear(); next = 10;
      let body = '';
      const extra = mask ? 0.1 : 0; // solder mask opening a little larger than the pad
      for (const p of pads) body += `${ap(p.sq ? `R,${(p.d + 2 * extra).toFixed(3)}X${(p.d + 2 * extra).toFixed(3)}` : `C,${(p.d + 2 * extra).toFixed(3)}`)}*\n${XY(p.x, p.y)}D03*\n`;
      for (const v of pcb.vias || []) if (!mask) body += `${ap(`C,${R.via.toFixed(3)}`)}*\n${XY(v.x, v.y)}D03*\n`;
      if (!mask) for (const t of pcb.traces || []) {
        if ((t.layer === 'B' ? 1 : 0) !== L) continue;
        body += `${ap(`C,${(t.w || R.trace).toFixed(3)}`)}*\n${XY(t.pts[0][0], t.pts[0][1])}D02*\n`;
        for (const q of t.pts.slice(1)) body += `${XY(q[0], q[1])}D01*\n`;
      }
      return head(layerName, layerName) + [...apers].map(([d, n]) => `%ADD${n}${d}*%`).join('\n') + '\n' + body + 'M02*\n';
    };
    // silkscreen: footprint outlines as polylines (arcs approximated)
    const silk = () => {
      let body = `%ADD10C,0.150*%\nD10*\n`;
      const tmp = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      for (const p of P.parts) {
        const fp = PCB.footprint(p);
        if (!fp || !p.pcb || fp.shield) continue;
        for (const d of fp.silk) {
          tmp.setAttribute('d', d);
          const L = tmp.getTotalLength ? tmp.getTotalLength() : 0;
          if (!L) continue;
          const n = Math.max(2, Math.ceil(L / 0.25));
          // break at moves: sample and lift the pen where the path jumps
          let last = null, out = '';
          for (let k = 0; k <= n; k++) {
            const q = tmp.getPointAtLength((L * k) / n);
            const [rx, ry] = rot(q.x, q.y, p.pcb.rot), x = p.pcb.x + rx, y = p.pcb.y + ry;
            const jump = !last || Math.hypot(x - last[0], y - last[1]) > 0.6;
            out += `${XY(x, y)}${jump ? 'D02' : 'D01'}*\n`;
            last = [x, y];
          }
          body += out;
        }
      }
      return head('Top silkscreen', 'Legend,Top') + body + 'M02*\n';
    };
    const outline = head('Board outline', 'Profile,NP') + `%ADD10C,0.100*%\nD10*\n${XY(0, 0)}D02*\n${XY(pcb.w, 0)}D01*\n${XY(pcb.w, pcb.h)}D01*\n${XY(0, pcb.h)}D01*\n${XY(0, 0)}D01*\nM02*\n`;
    // Excellon drill: plated holes (pads, vias); a shield's mounting holes unplated
    const tools = new Map();
    const hole = (dia, x, y) => { const k = dia.toFixed(2); if (!tools.has(k)) tools.set(k, []); tools.get(k).push([x, y]); };
    for (const p of pads) hole(p.drill, p.x, p.y);
    for (const v of pcb.vias || []) hole(R.viaDrill, v.x, v.y);
    const sh = PCB.shieldOf(P);
    let npth = '';
    if (sh && sh.s) npth = `M48\nMETRIC,TZ\nT1C3.200\n%\nG90\nG05\nT1\n${sh.s.holes.map(([x, y]) => `X${x.toFixed(3)}Y${y.toFixed(3)}`).join('\n')}\nM30\n`;
    let drl = 'M48\nMETRIC,TZ\n', t = 1;
    const order = [...tools.keys()].sort();
    order.forEach((k) => { drl += `T${t++}C${k}\n`; });
    drl += '%\nG90\nG05\n';
    t = 1;
    for (const k of order) { drl += `T${t++}\n` + tools.get(k).map(([x, y]) => `X${x.toFixed(3)}Y${(H - y).toFixed(3)}`).join('\n') + '\n'; }
    drl += 'M30\n';
    const files = {
      'board-F_Cu.gtl': copper('Top copper', 0, false), 'board-B_Cu.gbl': copper('Bottom copper', 1, false),
      'board-F_Mask.gts': copper('Top solder mask', 0, true), 'board-B_Mask.gbs': copper('Bottom solder mask', 1, true),
      'board-F_Silkscreen.gto': silk(), 'board-Edge_Cuts.gm1': outline, 'board-PTH.drl': drl,
    };
    files['board-F_Cu.gtl'] = files['board-F_Cu.gtl'].replace('%TF.FileFunction,Top copper*%', '%TF.FileFunction,Copper,L1,Top*%');
    files['board-B_Cu.gbl'] = files['board-B_Cu.gbl'].replace('%TF.FileFunction,Bottom copper*%', '%TF.FileFunction,Copper,L2,Bot*%');
    files['board-F_Mask.gts'] = files['board-F_Mask.gts'].replace('%TF.FileFunction,Top solder mask*%', '%TF.FileFunction,Soldermask,Top*%');
    files['board-B_Mask.gbs'] = files['board-B_Mask.gbs'].replace('%TF.FileFunction,Bottom solder mask*%', '%TF.FileFunction,Soldermask,Bot*%');
    if (npth) files['board-NPTH.drl'] = npth;
    return files;
  };

  // ---------------------------------------------------------------- ZIP (stored, no compression)
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  PCB.zip = function (files) {
    const enc = new TextEncoder(), parts = [], central = [];
    let off = 0;
    for (const [name, text] of Object.entries(files)) {
      const nm = enc.encode(name), data = enc.encode(text), crc = crc32(data);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(8, 0, true);
      lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, nm.length, true);
      parts.push(new Uint8Array(lh.buffer), nm, data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true);
      ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, nm.length, true); ch.setUint32(42, off, true);
      central.push(new Uint8Array(ch.buffer), nm);
      off += 30 + nm.length + data.length;
    }
    const cdSize = central.reduce((a, b) => a + b.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, Object.keys(files).length, true); end.setUint16(10, Object.keys(files).length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, off, true);
    return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
  };
  PCB.crc32 = crc32;
})(window.WB);
