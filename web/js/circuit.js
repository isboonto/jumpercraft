'use strict';
(function (WB) {
  // ------------------------------------------------------------------
  // Topology: union-find over every pin. Pins are connected by wires,
  // by a part's internal connections (breadboard strips, button legs),
  // and by being at the same location (a leg plugged into a hole).
  // Node 0 is the common ground (all board GND pins).
  // ------------------------------------------------------------------
  function build(project, opts) {
    const parent = new Map();
    const add = (k) => { if (!parent.has(k)) parent.set(k, k); };
    const find = (k) => {
      let r = k;
      while (parent.get(r) !== r) r = parent.get(r);
      while (parent.get(k) !== r) { const n = parent.get(k); parent.set(k, r); k = n; }
      return r;
    };
    const union = (a, b) => {
      add(a); add(b);
      const ra = find(a), rb = find(b);
      if (ra === rb) return;
      if (ra === 'GND0') parent.set(rb, ra); else parent.set(ra, rb);
    };
    add('GND0');
    const byPos = new Map();
    for (const part of project.parts) {
      const def = WB.PARTS[part.type];
      if (!def) continue;
      for (const p of WB.worldPins(part)) {
        const k = part.id + ':' + p.id;
        add(k);
        const pk = Math.round(p.x) + ',' + Math.round(p.y);
        let list = byPos.get(pk);
        if (!list) byPos.set(pk, (list = []));
        list.push({ k, part: part.id, hole: !!def.holes });
      }
      for (const g of def.groups(part.props || {})) for (let i = 1; i < g.length; i++) union(part.id + ':' + g[0], part.id + ':' + g[i]);
      const gp = typeof def.groundPins === 'function' ? def.groundPins(part.props || {}) : def.groundPins || [];
      for (const g of gp) union(part.id + ':' + g, 'GND0');
    }
    // No board or earthed instrument: the − terminal of the first battery / power supply is the reference.
    if (![...parent.keys()].some((k) => k !== 'GND0' && find(k) === find('GND0'))) {
      const src = project.parts.find((pt) => WB.PARTS[pt.type] && WB.PARTS[pt.type].refPin);
      if (src) union(src.id + ':' + WB.PARTS[src.type].refPin, 'GND0');
    }
    const occupied = new Set();
    for (const list of byPos.values()) {
      if (list.length < 2) continue;
      for (let i = 1; i < list.length; i++) union(list[0].k, list[i].k);
      for (const it of list) if (it.hole && list.some((o) => o.part !== it.part)) occupied.add(it.k);
    }
    for (const w of project.wires) {
      if (w.sch && opts && opts.noAuto) continue; // a wire that SchView.autoWire drew
      const ka = w.a.part + ':' + w.a.pin, kb = w.b.part + ':' + w.b.pin;
      if (!parent.has(ka) || !parent.has(kb)) continue;
      union(ka, kb);
      occupied.add(ka); occupied.add(kb);
    }
    // 2.x: connections drawn in the schematic view (wires, ground symbols) join nets too
    if (WB.SchView && !(opts && opts.noSchematic) && WB.SchView.hasJoints(project)) {
      for (const g of WB.SchView.groups(project)) for (let i = 1; i < g.length; i++) if ((parent.has(g[0]) || g[0] === 'GND0') && (parent.has(g[i]) || g[i] === 'GND0')) union(g[0], g[i]);
    }
    // 2.x: copper on the PCB joins nets as well
    if (WB.PCB && !(opts && opts.noPcb) && project.pcb && ((project.pcb.traces || []).length || (project.pcb.vias || []).length)) {
      for (const g of WB.PCB.groups(project)) for (let i = 1; i < g.length; i++) if (parent.has(g[0]) && parent.has(g[i])) union(g[0], g[i]);
    }
    const nodeOf = new Map();
    const rootIdx = new Map([[find('GND0'), 0]]);
    const nets = [[]];
    let n = 1;
    for (const k of parent.keys()) {
      if (k === 'GND0') continue;
      const r = find(k);
      let idx = rootIdx.get(r);
      if (idx === undefined) { idx = n++; rootIdx.set(r, idx); nets.push([]); }
      nodeOf.set(k, idx);
      nets[idx].push(k);
    }
    return { nodeOf, nodeCount: n, nets, occupied };
  }

  // ------------------------------------------------------------------
  // Nodal analysis. Every element is reduced to conductances and
  // current injections (voltage sources use their Norton equivalent).
  // LEDs are piecewise-linear (off, or Vf + series resistance) and
  // solved iteratively. PWM is averaged over 16 phases.
  // ------------------------------------------------------------------
  function gauss(A, b, n) {
    for (let k = 0; k < n; k++) {
      let piv = k, max = Math.abs(A[k * n + k]);
      for (let i = k + 1; i < n; i++) { const v = Math.abs(A[i * n + k]); if (v > max) { max = v; piv = i; } }
      if (max < 1e-30) continue;
      if (piv !== k) {
        for (let j = 0; j < n; j++) { const t = A[k * n + j]; A[k * n + j] = A[piv * n + j]; A[piv * n + j] = t; }
        const t = b[k]; b[k] = b[piv]; b[piv] = t;
      }
      const d = A[k * n + k];
      for (let i = k + 1; i < n; i++) {
        const f = A[i * n + k] / d;
        if (f === 0) continue;
        for (let j = k; j < n; j++) A[i * n + j] -= f * A[k * n + j];
        b[i] -= f * b[k];
      }
    }
    const x = new Float64Array(n);
    for (let i = n - 1; i >= 0; i--) {
      let s = b[i];
      for (let j = i + 1; j < n; j++) s -= A[i * n + j] * x[j];
      const d = A[i * n + i];
      x[i] = Math.abs(d) < 1e-30 ? 0 : s / d;
    }
    return x;
  }

  const srcV = (e, phase) => (e.duty != null ? (phase < e.duty ? e.v : 0) : e.v);
  // Source voltage at time t (s). shape: 1 sine, 2 square, 3 triangle, 4 sawtooth; PWM uses freq.
  const frac = (x) => x - Math.floor(x);
  function srcAt(e, t) {
    if (e.fn) return e.v + e.fn(t); // custom waveform (sound sensor: clap, microphone)
    if (e.ph && e.shape && e.freq > 0) t += e.ph / (360 * e.freq); // phase shift in degrees (three-phase supplies)
    switch (e.shape | 0) {
      case 1: return e.v + e.amp * Math.sin(2 * Math.PI * e.freq * t);
      case 2: return e.v + (frac(t * e.freq) < 0.5 ? e.amp : -e.amp);
      case 3: { const p = frac(t * e.freq); return e.v + e.amp * (p < 0.25 ? 4 * p : p < 0.75 ? 2 - 4 * p : 4 * p - 4); }
      case 4: return e.v + e.amp * (2 * frac(t * e.freq) - 1);
      default:
        if (e.duty != null) return frac(t * (e.freq > 0 ? e.freq : 490)) < e.duty ? e.v : 0;
        return e.v;
    }
  }
  // Fraction of (t0, t1] that a pulse train of frequency f is high for the first `duty` of each period.
  function onFraction(t0, t1, f, duty) {
    if (!(t1 > t0) || !(f > 0)) return duty > 0 ? 1 : 0;
    const d = Math.min(1, Math.max(0, duty)), acc = (x) => Math.floor(x) * d + Math.min(x - Math.floor(x), d);
    return Math.min(1, Math.max(0, (acc(t1 * f) - acc(t0 * f)) / ((t1 - t0) * f)));
  }
  // Source voltage averaged over the step (t - dt, t]: PWM and square waves use the exact part of the
  // step they are high (so their average does not depend on the step size), others the value at t.
  function srcStep(e, t, dt) {
    if ((e.shape | 0) === 2) { const s = e.ph && e.freq > 0 ? e.ph / (360 * e.freq) : 0; return e.v + e.amp * (2 * onFraction(t + s - dt, t + s, e.freq, 0.5) - 1); }
    if (!e.shape && e.duty != null) return e.v * onFraction(t - dt, t, e.freq > 0 ? e.freq : 490, e.duty);
    return srcAt(e, t);
  }
  // m: { phase } for a DC solve, { t, dt } for one transient step.
  const value = (e, m) => (m.dt ? srcStep(e, m.t, m.dt) : srcV(e, m.phase));

  const rwOf = (e) => Math.max(1e-3, e.rw || 0);
  // ---- Shockley diodes (the same model and Newton iteration as wb-core): elements with is > 0
  // and n > 0 follow I = Is·(exp(Vj / (n·Vt)) − 1) with Vd = Vj + I·Rs; zeners (vz) add an
  // exponential breakdown that reaches vz at IZT. e.vj is the junction voltage of the current
  // linearisation. Diodes without is / n stay piecewise-linear (transistor junctions, body diodes).
  const VT = 0.025852, IZT = 5e-3, NBV = 1;
  const isExp = (e) => e.t === 'D' && e.is > 0 && e.n > 0;
  const explim = (x) => { if (x > 80) { const e = Math.exp(80); return [e * (1 + x - 80), e]; } const e = Math.exp(x); return [e, e]; };
  const vzJunction = (e) => Math.max(0.1, e.vz - IZT * e.rs);
  function junction(e, vj) {
    const nvt = e.n * VT;
    const [ef, df] = explim(vj / nvt);
    let i = e.is * (ef - 1), g = e.is * df / nvt;
    if (e.vz > 0) { const [eb, db] = explim((-vj - vzJunction(e)) / (NBV * VT)); i -= IZT * eb; g += IZT * db / (NBV * VT); }
    return [i, g + 1e-12];
  }
  function vjOf(e, vd) {
    if (!(e.rs > 1e-9)) return vd;
    let lo = vd >= 0 ? 0 : vd, hi = vd >= 0 ? vd : 0;
    let x = Math.min(hi, Math.max(lo, e.vj || 0));
    for (let k = 0; k < 200; k++) {
      const [i, g] = junction(e, x), f = x + e.rs * i - vd;
      if (f > 0) hi = x; else lo = x;
      let nx = x - f / (1 + e.rs * g);
      if (!(nx > lo && nx < hi)) nx = 0.5 * (lo + hi);
      const done = Math.abs(nx - x) < 1e-13 || hi - lo < 1e-13;
      x = nx;
      if (done) break;
    }
    return x;
  }
  function pnjlim(vnew, vold, nvt, vcrit) {
    if (vnew > vcrit && Math.abs(vnew - vold) > 2 * nvt) {
      if (vold > 0) { const arg = 1 + (vnew - vold) / nvt; return arg > 0 ? vold + nvt * Math.log(arg) : vcrit; }
      return nvt * Math.log(vnew / nvt);
    }
    return vnew;
  }
  // move the linearisation towards terminal voltage vd; true while not converged
  function newtonStep(e, vd) {
    const target = vjOf(e, vd), old = e.vj || 0, nvt = e.n * VT;
    let nw = pnjlim(target, old, nvt, nvt * Math.log(nvt / (Math.SQRT2 * e.is)));
    if (e.vz > 0 && nw < 0) {
      const vz = vzJunction(e), bvt = NBV * VT;
      nw = -pnjlim(-nw - vz, -old - vz, bvt, bvt * Math.log(bvt / (Math.SQRT2 * IZT))) - vz;
    }
    e.vj = nw;
    // Hardly any current: rounding (a 0.05 Ω ammeter beside an open switch) moves the voltage a little at every
    // step. That must not keep the iteration going, or a thyristor in series never gets to decide (e.late).
    if (Math.abs(nw - old) < 1e-3 && Math.abs(nw - target) < 1e-3 && Math.abs(junction(e, nw)[0] - junction(e, old)[0]) < 1e-13) return false;
    return Math.abs(nw - old) > 1e-9 + 1e-9 * Math.abs(nw) || Math.abs(nw - target) > 1e-6;
  }

  // ---- Bipolar transistor 'Q' (a subset of SPICE's Gummel-Poon model): nodes a = collector,
  // b = emitter, p = base; pol +1 NPN / −1 PNP. Parameters: is, bf, br (forward / reverse β),
  // vaf (Early voltage, 0 = none), ikf (high-current β roll-off, 0 = none). Base / collector
  // resistances are ordinary resistors on internal nodes (see bjtEls in parts-more.js).
  //   If = Is·(e^(Vbe/Vt) − 1), Ir = Is·(e^(Vbc/Vt) − 1)
  //   qb = q1·(1 + √(1 + 4·If/Ikf)) / 2 with q1 = 1 / (1 − Vbc/Vaf)
  //   Ic = (If − Ir)/qb − Ir/Br,  Ib = If/Bf + Ir/Br
  // e.vbe / e.vbc are the junction voltages of the current linearisation (Newton state).
  function bjtEval(e, vbe, vbc) {
    const [ef, df] = explim(vbe / VT), [er, dr] = explim(vbc / VT);
    const iF = e.is * (ef - 1), iR = e.is * (er - 1), gf = (e.is * df) / VT + 1e-12, gr = (e.is * dr) / VT + 1e-12;
    let q1 = 1, dq1 = 0;
    if (e.vaf > 0) { q1 = 1 / Math.max(0.1, 1 - vbc / e.vaf); dq1 = (q1 * q1) / e.vaf; }
    let s = 1, q2d = 0;
    if (e.ikf > 0) { const q2 = Math.max(0, iF) / e.ikf; s = Math.sqrt(1 + 4 * q2); q2d = iF > 0 ? gf / e.ikf : 0; }
    const qb = (q1 * (1 + s)) / 2, dqbF = (q1 * q2d) / s, dqbR = (dq1 * (1 + s)) / 2;
    const ict = (iF - iR) / qb;
    const ic = ict - iR / e.br, ib = iF / e.bf + iR / e.br;
    const dictF = gf / qb - (ict / qb) * dqbF, dictR = -gr / qb - (ict / qb) * dqbR;
    return { ic, ib, dicF: dictF, dicR: dictR - gr / e.br, dibF: gf / e.bf, dibR: gr / e.br };
  }
  function bjtStep(e, V) {
    const s = e.pol || 1, nvb = s * (V[e.cp] - V[e.cb]), nvc = s * (V[e.cp] - V[e.ca]);
    const ob = e.vbe || 0, oc = e.vbc || 0, vcrit = VT * Math.log(VT / (Math.SQRT2 * e.is));
    const lb = pnjlim(nvb, ob, VT, vcrit), lc = pnjlim(nvc, oc, VT, vcrit);
    e.vbe = lb; e.vbc = lc;
    const tol = (x, y) => Math.abs(x - y) > 1e-9 + 1e-9 * Math.abs(x);
    return tol(lb, ob) || tol(lc, oc) || Math.abs(lb - nvb) > 1e-6 || Math.abs(lc - nvc) > 1e-6;
  }
  // currents into the collector and base for node voltages V (exact, not linearised)
  function bjtCurrents(e, V) {
    const s = e.pol || 1, r = bjtEval(e, s * (V[e.cp] - V[e.cb]), s * (V[e.cp] - V[e.ca]));
    return { ic: s * r.ic, ib: s * r.ib };
  }

  // Discretised derivative of a capacitor voltage / inductor current y (same as wb-core's
  // companion()): X·dy/dt ≈ g·y_new − hist. BDF2 (Gear-2) from the last two values y, y1 (h1 apart);
  // backward Euler when y1 is unknown (first step).
  function companion(x, y, y1, dt, h1) {
    y = y || 0;
    if (Number.isFinite(y1)) { const q = dt / h1, k = x / (dt * (1 + q)); return [k * (1 + 2 * q), k * ((1 + q) * (1 + q) * y - q * q * y1)]; }
    const g = x / dt;
    return [g, g * y];
  }
  // tiny leak from every node to ground (and across an open diode), as in SPICE: it keeps the
  // matrix solvable when a node floats, without loading high-resistance circuits
  const GMIN = 1e-12;
  function assemble(N, els, m) {
    const n = N - 1;
    const V = new Float64Array(N);
    if (n <= 0) return V;
    const A = new Float64Array(n * n), b = new Float64Array(n);
    const g2 = (p, q, g) => {
      if (p > 0) A[(p - 1) * n + p - 1] += g;
      if (q > 0) A[(q - 1) * n + q - 1] += g;
      if (p > 0 && q > 0) { A[(p - 1) * n + q - 1] -= g; A[(q - 1) * n + p - 1] -= g; }
    };
    const inj = (p, q, cur) => { if (p > 0) b[p - 1] += cur; if (q > 0) b[q - 1] -= cur; };
    for (let i = 0; i < n; i++) A[i * n + i] += GMIN;
    for (const e of els) {
      if ((e.cond && !e.cOn) || e.off) continue;
      if (e.t === 'R') g2(e.ca, e.cb, 1 / e.r);
      else if (e.t === 'G') {
        // voltage-controlled current source: i(a→b) = gm·(V[p] − V[q]) + i0
        const a = e.ca - 1, b2 = e.cb - 1, p = e.cp - 1, q = e.cq - 1;
        if (a >= 0) { if (p >= 0) A[a * n + p] += e.gm; if (q >= 0) A[a * n + q] -= e.gm; b[a] -= e.i0 || 0; }
        if (b2 >= 0) { if (p >= 0) A[b2 * n + p] -= e.gm; if (q >= 0) A[b2 * n + q] += e.gm; b[b2] += e.i0 || 0; }
      }
      else if (e.t === 'V') { const g = 1 / e.r; g2(e.ca, e.cb, g); inj(e.ca, e.cb, value(e, m) * g); }
      else if (e.t === 'C') {
        if (m.dt) { const [g, hist] = companion(e.c, e.vc, e.vc1, m.dt, m.h1); g2(e.ca, e.cb, g); inj(e.ca, e.cb, hist); }
        else g2(e.ca, e.cb, GMIN);
      }
      else if (e.t === 'Q') {
        // linearised at (vbe, vbc): I ≈ I0 + dI/dvbe·(vbe − vbe0) + dI/dvbc·(vbc − vbc0), with
        // vbe = s·(Vb − Ve), vbc = s·(Vb − Vc); the currents into C and B (into E = −both)
        const s = e.pol || 1, vbe = e.vbe || 0, vbc = e.vbc || 0, r = bjtEval(e, vbe, vbc);
        const C2 = e.ca - 1, E2 = e.cb - 1, B2 = e.cp - 1;
        const row = (k, dF, dR, i0, sign) => {
          if (k < 0) return;
          const gB = sign * (dF + dR), gE = -sign * dF, gC = -sign * dR;
          if (B2 >= 0) A[k * n + B2] += gB;
          if (E2 >= 0) A[k * n + E2] += gE;
          if (C2 >= 0) A[k * n + C2] += gC;
          b[k] -= sign * s * (i0 - dF * vbe - dR * vbc);
        };
        row(C2, r.dicF, r.dicR, r.ic, 1);
        row(B2, r.dibF, r.dibR, r.ib, 1);
        row(E2, r.dicF + r.dibF, r.dicR + r.dibR, r.ic + r.ib, -1);
      }
      else if (isExp(e)) {
        // linearised at the junction voltage vj: i ≈ i0 + g·(vd − v0)
        const vj = e.vj || 0, [i0, gj] = junction(e, vj), g = 1 / (e.rs + 1 / gj);
        g2(e.ca, e.cb, g); inj(e.ca, e.cb, g * (vj + e.rs * i0) - i0);
      }
      else if (e.t === 'D') {
        if (e.on) { const g = 1 / e.rs; g2(e.ca, e.cb, g); inj(e.ca, e.cb, e.vf * g); }
        else if (e.rev) { const g = 1 / e.rs; g2(e.ca, e.cb, g); inj(e.ca, e.cb, -e.vz * g); } // zener breakdown
        else g2(e.ca, e.cb, GMIN);
      }
      else if (e.t === 'L') {
        // v = Rw·i + L·di/dt with L·di/dt ≈ k·i − hist  =>  i = g·v + g·hist; a short through Rw in DC
        if (m.dt) { const [k, hist] = companion(e.l, e.il, e.il1, m.dt, m.h1), g = 1 / (rwOf(e) + k); g2(e.ca, e.cb, g); inj(e.ca, e.cb, -g * hist); }
        else g2(e.ca, e.cb, 1 / rwOf(e));
      }
    }
    const x = gauss(A, b, n);
    for (let i = 0; i < n; i++) V[i + 1] = x[i];
    return V;
  }

  function current(e, V, m) {
    if ((e.cond && !e.cOn) || e.off) return 0;
    const vd = V[e.ca] - V[e.cb];
    if (e.t === 'G') return e.gm * (V[e.cp] - V[e.cq]) + (e.i0 || 0);
    if (e.t === 'R') return vd / e.r;
    if (e.t === 'V') return (value(e, m) - vd) / e.r;
    if (e.t === 'C') { if (!m.dt) return 0; const [g, hist] = companion(e.c, e.vc, e.vc1, m.dt, m.h1); return g * vd - hist; }
    if (e.t === 'Q') { const q = bjtCurrents(e, V); e._ib = q.ib; return q.ic; }
    if (isExp(e)) return junction(e, vjOf(e, vd))[0];
    if (e.t === 'D') return e.on ? (vd - e.vf) / e.rs : e.rev ? (vd + e.vz) / e.rs : 0;
    if (e.t === 'L') { if (!m.dt) return vd / rwOf(e); const [k, hist] = companion(e.l, e.il, e.il1, m.dt, m.h1); return (vd + hist) / (rwOf(e) + k); }
    return 0;
  }

  // Solve one operating point, iterating diode states until they settle (same as wb-core).
  // Behavioural parts (transistors, op-amps, logic chips) re-decide their state in e.upd(v),
  // where v(node) reads a node voltage; e.commit(v) runs once per solved point (clock edges).
  // Parts with e.late (thyristors) decide only when everything else has settled: a latch must not let
  // go because an LED in series has not started to conduct yet.
  let curMap = null;
  const reader = (V) => (node) => { if (node === 0) return 0; const c = node > 0 && curMap ? curMap.get(node) : undefined; return c === undefined ? 0 : V[c] || 0; };
  function commitAll(nl, V) { let rd = null; for (const e of nl) if (e.commit) e.commit(rd || (rd = reader(V))); }
  function solvePoint(N, els, nl, m, maxIter) {
    // With Shockley diodes: up to 150 Newton iterations. Switching decisions (behavioural parts,
    // piecewise-linear diodes, conditional elements) are frozen after FREEZE iterations, so a
    // part that flips back and forth with the diode's operating point (a 555 whose threshold
    // moves with the supply sag of the LED it drives) can't keep the Newton iteration from settling.
    const exp = nl.some((e) => isExp(e) || e.t === 'Q'), FREEZE = 40;
    if (exp) maxIter = Math.max(maxIter, 150);
    let V = assemble(N, els, m);
    for (let it = 0; it < maxIter; it++) {
      let changed = false;
      let rd = null;
      const frozen = exp && it >= FREEZE;
      for (const e of nl) {
        if (isExp(e)) { if (newtonStep(e, V[e.ca] - V[e.cb])) changed = true; continue; }
        if (e.t === 'Q') { if (bjtStep(e, V)) changed = true; continue; }
        if (frozen) continue;
        if (e.upd && !e.late && e.upd(rd || (rd = reader(V)), m)) changed = true;
        if (e.t === 'D') {
          const vd = V[e.ca] - V[e.cb], on = vd > e.vf, rev = e.vz > 0 && -vd > e.vz;
          if (on !== !!e.on || rev !== !!e.rev) { e.on = on; e.rev = rev; changed = true; }
        }
        if (e.cond) { const on = V[e.cc1] - V[e.cc2] >= e.cond.min; if (on !== !!e.cOn) { e.cOn = on; changed = true; } }
      }
      if (!changed) for (const e of nl) if (e.late && e.upd(rd || (rd = reader(V)), m)) changed = true;
      if (!changed) break;
      V = assemble(N, els, m);
    }
    return V;
  }

  // Which nodes have a conductive path to ground (others are floating)? Capacitors count.
  function reachable(N, els) {
    const adj = Array.from({ length: N }, () => []);
    for (const e of els) {
      if (e.t === 'Q') {
        if (e.is * Math.exp(Math.min(80, (e.vbe || 0) / VT)) > 1e-6) { adj[e.cp].push(e.cb); adj[e.cb].push(e.cp); }
        if (e.is * Math.exp(Math.min(80, (e.vbc || 0) / VT)) > 1e-6 || Math.abs(e.i || 0) > 1e-6) { adj[e.cp].push(e.ca); adj[e.ca].push(e.cp); }
        continue;
      }
      // (a meter's own 10 MΩ doesn't connect a node; a 10 MΩ resistor does)
      const conductive = e.off ? false : e.t === 'R' ? e.r < (e.tau ? 1e7 : 1e12) : e.t === 'V' ? !(e.cond && !e.cOn) : isExp(e) ? Math.abs(junction(e, e.vj || 0)[0]) > 1e-6 : e.t === 'D' ? e.on || e.rev : e.t === 'C' || e.t === 'L';
      if (conductive) { adj[e.ca].push(e.cb); adj[e.cb].push(e.ca); }
    }
    const reach = new Uint8Array(N);
    const stack = [0];
    reach[0] = 1;
    while (stack.length) { const u = stack.pop(); for (const v of adj[u]) if (!reach[v]) { reach[v] = 1; stack.push(v); } }
    return reach;
  }

  function solveNetwork(N, els) {
    const nl = els.filter((e) => e.t === 'D' || e.t === 'Q' || e.cond || e.upd || e.commit);
    const pwm = els.some((e) => e.duty != null && e.duty > 0 && e.duty < 1);
    const K = pwm ? 16 : 1;
    const Vavg = new Float64Array(N);
    const phases = [];
    for (const e of els) { e.i = 0; e.ipk = 0; e.i2 = 0; if (e.t === 'Q') e.ib = 0; }
    for (let k = 0; k < K; k++) {
      const m = { phase: (k + 0.5) / K };
      const V = solvePoint(N, els, nl, m, 60);
      commitAll(nl, V);
      for (const e of els) {
        const i = current(e, V, m);
        if (e.t === 'Q') e.ib += e._ib / K;
        e.i += i / K;
        e.i2 += (i * i) / K;
        if (Math.abs(i) > Math.abs(e.ipk)) e.ipk = i;
      }
      for (let j = 0; j < N; j++) Vavg[j] += V[j] / K;
      if (K > 1) phases.push(V);
    }
    return { V: Vavg, reach: reachable(N, els), phases };
  }

  // A meter's display averaging, one time step (the same as wb-core's meter_step): like a real
  // meter it integrates continuously, with smoothing stages of time constant e.tau, so a ripple or an
  // AC signal doesn't make a DC reading jump. e.aux: the current through three stages, its square
  // through two.
  function meterStep(e, i, dt) {
    const a = e.aux;
    if (!a || a.some((x) => !Number.isFinite(x))) { e.aux = [i, i, i, i * i, i * i]; return; }
    const k = 1 - Math.exp(-dt / e.tau);
    a[0] += k * (i - a[0]); a[1] += k * (a[0] - a[1]); a[2] += k * (a[1] - a[2]);
    a[3] += k * (i * i - a[3]); a[4] += k * (a[3] - a[4]);
  }
  // Time-domain run (BDF2), the same algorithm as wb-core's transient(): steps of dt seconds.
  // Capacitor voltages / inductor currents (e.vc / e.il, …1 and …2 one and two steps earlier) carry
  // the state; samples = flat [t, V(probe)...] every decim steps.
  // o (optional) lets the step follow the circuit: each step of dt is divided into shorter ones, so
  // that no capacitor voltage or inductor current is off by more than o.tol of its size per step —
  // whatever the instruments' settings are. o: { h, h1, h2 (next and last two step sizes), hmin,
  // tol, budget (points to solve), rem (rest of a dt step begun last time), phase (steps since the
  // last sample), all (record every point in .all) }; h, h1, h2, rem, phase are updated.
  // The run stops early when the budget is used up; .time is the simulated time.
  const SAVED = ['off', 'on', 'rev', 'mode', 'from', 'q', 'rs', 'vf', 'gm', 'i0', 'v', 'r', 'cOn', 'vj', 'vbe', 'vbc'];
  function transientNetwork(N, els, t0, dt, steps, probes, decim, o) {
    const nl = els.filter((e) => e.t === 'D' || e.t === 'Q' || e.cond || e.upd || e.commit);
    const re = els.filter((e) => e.t === 'C' || e.t === 'L');
    o = o || { hmin: dt };
    steps = Math.max(1, steps); decim = Math.max(1, decim);
    const hmin = o.hmin, fixed = hmin >= dt || !re.length, tol = o.tol || 1e-4, budget = o.budget || Infinity;
    let h1 = o.h1 || dt, h2 = o.h2 || dt, hn = fixed ? dt : Math.min(dt, o.h || dt), phase = o.phase || 0;
    let rem = o.rem > 0 && o.rem < dt ? o.rem : dt, end = t0 + rem, solves = 0, time = 0;
    const Vavg = new Float64Array(N);
    const samples = [], all = o.all ? [] : null;
    for (const e of els) { e.i = 0; e.ipk = 0; e.i2 = 0; e.isum = 0; if (e.t === 'Q') e.ib = 0; }
    // what a try that is not accepted changes: the state of diodes, transistors, chips …
    const keep = fixed ? [] : els.filter((e) => nl.includes(e) || e.off !== undefined || e.t === 'G');
    const y = (e) => (e.t === 'C' ? e.vc || 0 : e.il || 0);
    let k = 0, part = 0;
    while (k < steps && (solves < budget || !solves)) {
      const n = Math.max(1, Math.ceil(rem / hn - 1e-9)), h = rem / n;
      const m = { t: n === 1 ? end : end - rem + h, dt: h, h1 };
      const free = !fixed && h > hmin * 1.0001; // may still be divided
      const was = free ? keep.map((e) => SAVED.map((f) => e[f])) : null;
      const V = solvePoint(N, els, nl, m, 30);
      solves++;
      let grow = 2;
      if (!fixed) {
        // local error of a BDF2 step, from the third derivative over the last four values
        let worst = 0;
        for (const e of re) {
          const c = e.t === 'C', y0 = y(e), y1 = c ? e.vc1 : e.il1, y2 = c ? e.vc2 : e.il2;
          const yn = c ? V[e.ca] - V[e.cb] : current(e, V, m);
          e.yn = yn;
          if (!Number.isFinite(y1) || !Number.isFinite(y2)) continue;
          const a = (yn - y0) / h, b = (y0 - y1) / h1, d = (y1 - y2) / h2;
          const d3 = ((a - b) / (h + h1) - (b - d) / (h1 + h2)) / (h + h1 + h2);
          const err = Math.abs(d3) * h * h * (h + h1) * (h + h1) / (2 * h + h1);
          worst = Math.max(worst, err / (tol * Math.max(Math.abs(yn), e.ypk || 0) + (c ? 1e-7 : 1e-10)));
        }
        const f = 0.9 / Math.cbrt(Math.max(worst, 1e-9));
        if (worst > 1 && free) {
          hn = Math.max(hmin, h * Math.min(0.5, Math.max(0.1, f)));
          keep.forEach((e, i) => SAVED.forEach((f2, j) => { if (e[f2] !== was[i][j]) e[f2] = was[i][j]; }));
          continue;
        }
        grow = Math.min(2, Math.max(0.3, f));
      }
      commitAll(nl, V);
      for (const e of els) {
        const i = current(e, V, m);
        if (e.t === 'Q') e.ib += e._ib * h;
        e.i += i * h;
        e.i2 += i * i * h;
        e.isum += i * h;
        if (e.tau) meterStep(e, i, h);
        if (e.t === 'C') { e.vc2 = e.vc1; e.vc1 = e.vc || 0; e.vc = V[e.ca] - V[e.cb]; }
        else if (e.t === 'L') { e.il2 = e.il1; e.il1 = e.il || 0; e.il = i; }
        if (e.t === 'C' || e.t === 'L') e.ypk = Math.max(Math.abs(y(e)), (e.ypk || 0) * 0.998);
      }
      for (let j = 0; j < N; j++) Vavg[j] += V[j] * h;
      time += h; part += h;
      h2 = h1; h1 = h;
      hn = fixed ? dt : WB.clamp(h * grow, hmin, dt);
      rem = n === 1 ? 0 : rem - h;
      if (all) { all.push(m.t); for (const p of probes) all.push(V[p] || 0); }
      if (rem > 0) continue;
      // a whole step of dt is done. (Peak currents: averages over such a step, not of shorter spikes.)
      for (const e of els) { const i = e.isum / part; if (Math.abs(i) > Math.abs(e.ipk)) e.ipk = i; e.isum = 0; }
      part = 0; k++; rem = dt; end += dt;
      if (++phase >= decim) { phase = 0; samples.push(m.t); for (const p of probes) samples.push(V[p] || 0); }
    }
    if (part > 0) for (const e of els) { const i = e.isum / part; if (Math.abs(i) > Math.abs(e.ipk)) e.ipk = i; }
    if (time > 0) { for (const e of els) { e.i /= time; e.i2 /= time; if (e.t === 'Q') e.ib /= time; } for (let j = 0; j < N; j++) Vavg[j] /= time; }
    Object.assign(o, { h: hn, h1, h2, rem, phase });
    return { V: Vavg, reach: reachable(N, els), samples, all, time, solves };
  }

  // Every part's circuit elements, with compact node numbers (ca, cb, …) for the solvers.
  function makeElements(topo, project, sim, opts) {
    let next = topo.nodeCount;
    const els = [];
    const partEls = {};
    const nodeFn = (part) => (pin) => { const v = topo.nodeOf.get(part.id + ':' + pin); return v === undefined ? -1 : v; };
    for (const part of project.parts) {
      const def = WB.PARTS[part.type];
      if (!def || !def.elements) continue;
      const state = sim.partState[part.id] || (sim.partState[part.id] = {});
      const ctx = { part, props: part.props || {}, sim, state, ui: (opts.transient && opts.transient[part.id]) || {}, n: nodeFn(part), newNode: () => next++, sweep: opts.sweep || null };
      const list = (def.elements(ctx) || []).filter((e) => e.a >= 0 && e.b >= 0 && e.a !== undefined && e.b !== undefined && !(e.cond && (e.cond.a < 0 || e.cond.b < 0)) && !(e.t === 'G' && (!(e.p >= 0) || !(e.q >= 0))) && !(e.t === 'Q' && !(e.p >= 0)));
      for (const e of list) { e.part = part.id; els.push(e); }
      partEls[part.id] = list;
    }
    // Compact node numbering (only nodes touched by an element)
    const map = new Map([[0, 0]]);
    const cn = (node) => { let c = map.get(node); if (c === undefined) { c = map.size; map.set(node, c); } return c; };
    for (const e of els) {
      e.ca = cn(e.a); e.cb = cn(e.b);
      if (e.cond) { e.cc1 = cn(e.cond.a); e.cc2 = cn(e.cond.b); }
      if (e.t === 'G') { e.cp = cn(e.p); e.cq = cn(e.q); }
      if (e.t === 'Q') e.cp = cn(e.p);
      if (e.w) for (const node of e.w) if (node >= 0) cn(node);
    }
    // the Rust solver handles R, V, D, C, L; behavioural parts use the JavaScript solver
    const behavioural = els.some((e) => e.t === 'G' || e.t === 'Q' || e.fn || e.upd || e.commit || e.off !== undefined);
    return { els, partEls, map, N: map.size, next, nodeFn, behavioural };
  }

  function solve(topo, project, sim, opts) {
    opts = opts || {};
    const { els, partEls, map, N, next, nodeFn, behavioural } = makeElements(topo, project, sim, opts);
    curMap = map;
    const native = WB.Native && WB.Native.ready && WB.Native.transient && !opts.forceJS && !behavioural;
    // Circuits with capacitors or function generators are simulated through time.
    const an = opts.analog;
    const timeDomain = !!an && els.some((e) => e.t === 'C' || e.t === 'L' || e.shape);
    let cV, reach, cPh = null, analog = null, nowV = null;
    if (timeDomain) {
      // Time step: fine enough for the scope's screen and for every waveform in the circuit.
      let dt = an.res || 1e-3;
      for (const e of els) {
        if (e.shape && e.freq > 0) dt = Math.min(dt, 1 / e.freq / (e.fn ? 10 : 100));
        else if (e.duty != null && e.duty > 0 && e.duty < 1) dt = Math.min(dt, 1 / (e.freq || 490) / 50);
      }
      dt = WB.clamp(dt, 2e-8, 1e-3);
      // The solver divides these steps further where the circuit itself is faster (see transientNetwork).
      // Points per call are limited so the UI stays smooth; if that is not enough
      // to keep up with real time, the analog part runs in slow motion.
      const elapsed = Math.max(0, an.elapsed || 0);
      // whole steps only (at least one): what they run ahead is taken off the next time
      const due = elapsed - (an.ahead || 0);
      const steps = Math.max(1, Math.ceil(due / dt - 1e-9));
      // With a sketch, a long frame (slow computer) is caught up in full, so the circuit keeps the sketch's
      // time — unless computing it would itself hold the page up for more than ~40 ms. Without one, the
      // page stays smooth (~14 ms a frame, more only if frames are long anyway).
      let budget = N <= 12 ? 4000 : N <= 25 ? 2000 : 800;
      if (an.solveMs) budget = WB.clamp(Math.floor((an.reads ? 40 : WB.clamp(elapsed * 500, 14, 40)) / an.solveMs), 200, 16000);
      const began = performance.now();
      const decim = an.fine ? 1 : Math.max(1, Math.round((an.res || dt) / dt));
      const probes = (an.probes || []).map((node) => (node === 0 ? 0 : map.get(node) || 0));
      const o = an.step || (an.step = {});
      if (o.dt !== dt) { o.dt = dt; o.rem = 0; o.phase = 0; }
      // instruments show every detail; without one, only what the sketch reads and the LEDs show matters
      o.tol = an.watched ? 6e-5 : 2e-4; o.hmin = Math.min(dt, an.watched ? 2e-9 : 1e-6); o.all = !!an.watched;
      for (const e of els) {
        const st = e.st || {};
        if (e.t === 'C') { e.vc = st.vc || 0; e.vc1 = st.vc1 ?? e.vc; e.vc2 = st.vc2 ?? e.vc1; e.ypk = st.ypk || 0; }
        else if (e.t === 'L') { e.il = st.il || 0; e.il1 = st.il1 ?? e.il; e.il2 = st.il2 ?? e.il1; e.ypk = st.ypk || 0; }
        else if (e.tau) e.aux = e.st && e.st.auxKey === e.mkey && e.st.aux ? e.st.aux.slice() : null;
      }
      const go = (t, n, b) => { o.budget = b; return (native ? WB.Native.transient : transientNetwork)(N, els, t, dt, n, probes, decim, o); };
      // Voltages and currents are averages over the whole time that passed (what an LED or a meter
      // shows). An analog input reads the present: the average over the last PWM period, or the
      // last step — so the end of the run is computed apart and then averaged in.
      let last = dt;
      for (const e of els) if (e.duty != null && e.duty > 0 && e.duty < 1) last = Math.max(last, Math.min(0.003, 1 / (e.freq || 490)));
      const head = an.reads ? Math.max(0, steps - Math.ceil(last / dt - 1e-9)) : 0;
      let r, solves = 0;
      if (head) {
        const h = go(an.t, head, Math.ceil(budget * 0.8)), was = els.map((e) => [e.i, e.i2, e.ipk, e.ib]);
        r = go(an.t + h.time, steps - head, Math.max(1, budget - h.solves));
        nowV = r.V; solves = h.solves;
        const time = h.time + r.time, k = h.time / time;
        r.V = r.V.map((v, i) => h.V[i] * k + v * (1 - k));
        r.samples = h.samples.concat(r.samples);
        if (r.all) r.all = h.all.concat(r.all);
        r.time = time;
        els.forEach((e, i) => {
          const [a, a2, pk, ib] = was[i];
          e.i = a * k + e.i * (1 - k); e.i2 = a2 * k + e.i2 * (1 - k);
          if (e.t === 'Q') e.ib = ib * k + e.ib * (1 - k);
          if (Math.abs(pk) > Math.abs(e.ipk)) e.ipk = pk;
        });
      } else { r = go(an.t, steps, budget); nowV = r.V; }
      solves += r.solves;
      if (solves >= 10) an.solveMs = (performance.now() - began) / solves;
      for (const e of els) {
        if (!e.st) continue;
        if (e.t === 'C') Object.assign(e.st, { vc: e.vc, vc1: e.vc1, vc2: e.vc2, ypk: e.ypk });
        else if (e.t === 'L') Object.assign(e.st, { il: e.il, il1: e.il1, il2: e.il2, ypk: e.ypk });
        else if (e.tau) { e.st.aux = e.aux; e.st.auxKey = e.mkey; }
      }
      an.t += r.time;
      an.ahead = Math.max(0, r.time - due); // (time it could not keep up with is lost: slow motion)
      cV = r.V; reach = r.reach;
      analog = { samples: r.samples, all: r.all || r.samples, nProbes: probes.length, dt, steps, solves, speed: due > 0 ? Math.min(1, r.time / due) : 1 };
    } else {
      ({ V: cV, reach, phases: cPh } = native ? WB.Native.solve(N, els) : solveNetwork(N, els));
      for (const e of els) if (e.tau && e.st) e.st.aux = null; // a DC solve: meters read it as is
    }
    // PWM waveform of a node (for the oscilloscope): { hi, lo, duty, periodMs } or null when the node is steady.
    // Frequency of a node's waveform = that of the nearest PWM source (breadth-first over the circuit).
    const pwmEls = els.filter((e) => e.duty != null && e.duty > 0 && e.duty < 1);
    let adj = null;
    const nodeFreq = (c) => {
      if (!pwmEls.length) return 490;
      if (!adj) {
        adj = Array.from({ length: N }, () => []);
        for (const e of els) { if (e.t === 'R' && e.r > 1e5) continue; adj[e.ca].push(e); adj[e.cb].push(e); }
      }
      const seen = new Uint8Array(N);
      let frontier = [c];
      seen[c] = 1;
      while (frontier.length) {
        const next = [];
        for (const u of frontier) for (const e of adj[u]) {
          if (e.duty != null && e.duty > 0 && e.duty < 1) return e.freq || 490;
          const v = e.ca === u ? e.cb : e.ca;
          if (v !== 0 && !seen[v]) { seen[v] = 1; next.push(v); }
        }
        frontier = next;
      }
      return pwmEls[0].freq || 490;
    };
    const wave = (node) => {
      const c = node === 0 ? 0 : map.get(node);
      if (!cPh || !cPh.length || c === undefined) return null;
      const periodMs = 1000 / nodeFreq(c);
      let hi = -Infinity, lo = Infinity;
      for (const ph of cPh) { hi = Math.max(hi, ph[c]); lo = Math.min(lo, ph[c]); }
      if (hi - lo < 0.02) return null;
      const mid = (hi + lo) / 2;
      const duty = cPh.filter((ph) => ph[c] > mid).length / cPh.length;
      return { hi, lo, duty, periodMs };
    };
    const V = new Float64Array(next), now = nowV ? new Float64Array(next) : null;
    const floating = new Set();
    for (let node = 1; node < next; node++) {
      const c = map.get(node);
      if (c === undefined) { floating.add(node); continue; }
      V[node] = cV[c];
      if (now) now[node] = nowV[c];
      if (!reach[c]) floating.add(node);
    }
    const warnings = [];
    const vis = {};
    const boardId = opts.boardId;
    // Power supplies first: when one just reached its current limit, the currents of this solution are
    // higher than the supply gives. The circuit is solved again; until then nothing burns out (settling).
    const supply = (p) => !!(WB.PARTS[p.type] && WB.PARTS[p.type].limits);
    let settling = false;
    for (const part of [...project.parts.filter(supply), ...project.parts.filter((p) => !supply(p))]) {
      const def = WB.PARTS[part.type];
      if (!def || !def.visualize) continue;
      const n = nodeFn(part);
      const ctx = {
        settling,
        part, name: part.name || def.label, props: part.props || {}, sim, state: sim.partState[part.id], els: partEls[part.id] || [], n,
        V: (pin) => { const k = n(pin); return k > 0 ? V[k] : 0; },
        boardNode: (pinName) => { if (!boardId) return -2; const v = topo.nodeOf.get(boardId + ':' + pinName); return v === undefined ? -2 : v; },
        warn: (m) => warnings.push(m),
      };
      vis[part.id] = def.visualize(ctx) || {};
      if (def.limits && vis[part.id].again) settling = true;
    }
    return { V, now, floating, vis, warnings, elements: els, wave, analog };
  }

  // ------------------------------------------------------------------
  // Bode plot: a stepped-sine frequency sweep, like a real network analyser. For each
  // frequency the Bode plotter's own generator (element tag 'bode-src', between its OUT and
  // COM pins) drives the circuit with a small sine, the circuit is simulated through time with
  // the normal transient solver (so op-amps, transistors and diodes behave as usual) until the
  // response has settled, and amplitude and phase are measured with a DFT over whole periods:
  //   H(f) = V(IN) / V(OUT)  →  gain in dB and phase in degrees.
  // Every other generator is set to zero AC (its DC offset stays), as in a SPICE .ac analysis.
  // opts: { partId, freqs[], amp, sim, onProgress(done, total) } → Promise of
  //   { f[], db[], ph[], ok[] } (ok = settled within the time limit), or { error }.
  async function bodeSweep(topo, project, opts) {
    const sim = opts.sim;
    const { els, map, N, behavioural } = makeElements(topo, project, sim, { sweep: { id: opts.partId, amp: opts.amp } });
    const src = els.find((e) => e.tag === 'bode-src' && e.part === opts.partId);
    const inEl = els.find((e) => e.tag === 'bode-in' && e.part === opts.partId);
    if (!src) return { error: 'Connect the Bode plotter: OUT drives the circuit input, COM to circuit ground.' };
    if (!inEl) return { error: 'Connect the Bode plotter IN to the circuit output.' };
    for (const e of els) if (e !== src && e.shape) e.amp = 0;
    const native = WB.Native && WB.Native.ready && WB.Native.transient && !behavioural;
    // DC operating point: capacitors charged and inductor currents flowing as in steady DC,
    // so each frequency starts without the slow DC settling.
    curMap = map;
    const dc = solveNetwork(N, els).V;
    const init = els.map((e) => (e.t === 'C' ? dc[e.ca] - dc[e.cb] : e.t === 'L' ? (dc[e.ca] - dc[e.cb]) / rwOf(e) : 0));
    const probes = [src.ca, src.cb, inEl.ca];
    const S = 100, P = 2; // steps per period, periods per measuring block
    const out = { f: [], db: [], ph: [], ok: [] };
    for (let k = 0; k < opts.freqs.length; k++) {
      const f = opts.freqs[k], dt = 1 / (f * S), w = 2 * Math.PI * f;
      src.freq = f;
      els.forEach((e, i) => {
        if (e.t === 'C') { e.vc = init[i]; e.vc1 = NaN; }
        else if (e.t === 'L') { e.il = init[i]; e.il1 = NaN; }
      });
      curMap = map; // the live simulation may have run since the last frequency
      let prev = null, H = null, ok = false, t = 0;
      for (let block = 0; block < 150; block++) {
        const r = native ? WB.Native.transient(N, els, t, dt, P * S, probes, 1) : transientNetwork(N, els, t, dt, P * S, probes, 1);
        t += P * S * dt;
        let orr = 0, oi = 0, ir = 0, ii = 0;
        const s = r.samples;
        for (let o = 0; o + 4 <= s.length; o += 4) {
          const c = Math.cos(w * s[o]), sn = -Math.sin(w * s[o]);
          const vo = s[o + 1] - s[o + 2], vi = s[o + 3] - s[o + 2];
          orr += vo * c; oi += vo * sn; ir += vi * c; ii += vi * sn;
        }
        const d = orr * orr + oi * oi;
        if (d < 1e-30) break;
        H = [(ir * orr + ii * oi) / d, (ii * orr - ir * oi) / d];
        const mag = Math.hypot(H[0], H[1]);
        if (prev && block >= 2 && Math.hypot(H[0] - prev[0], H[1] - prev[1]) <= 1e-3 * mag + 1e-7) { ok = true; break; }
        prev = H;
      }
      if (!H) return { error: 'The Bode plotter output is shorted or not connected to anything.' };
      out.f.push(f);
      out.db.push(20 * Math.log10(Math.max(1e-12, Math.hypot(H[0], H[1]))));
      // phase, unwrapped so it doesn't jump by 360° between neighbouring points
      let ph = (Math.atan2(H[1], H[0]) * 180) / Math.PI;
      if (out.ph.length) { const pv = out.ph[out.ph.length - 1]; while (ph - pv > 180) ph -= 360; while (ph - pv < -180) ph += 360; }
      out.ph.push(ph);
      out.ok.push(ok);
      if (opts.onProgress) opts.onProgress(k + 1, opts.freqs.length, out);
      if (opts.cancelled && opts.cancelled()) return { error: 'cancelled' };
      await new Promise((res) => setTimeout(res, 0)); // keep the window responsive
    }
    return out;
  }

  WB.Circuit = { build, solve, solveNetwork, transientNetwork, srcAt, bodeSweep };
})(window.WB);
