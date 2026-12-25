'use strict';
// Standard parts used in textbooks and labs: bridge rectifier, thyristor and TRIAC, comparators,
// adjustable / negative regulators and the TL431, flip-flop, counters, decoder, shift register and
// analog multiplexer, ULN2003, thermistor, LM35, DS18B20, DHT11 / DHT22, stepper motors and the
// A4988 driver. The shared models (push-pull outputs, transistor switch, chip drawings) are in
// parts-more.js; more types of transistors, MOSFETs, diodes and op-amps are in the tables there.
(function (WB) {
  const { T, legs, pushPull, isHi, ceSwitch, dipPins, dipBody, dipBox, chipQuiescent, supplyWarn, to92, to220, PKG_BOX } = WB.PartKit;
  const LEG = WB.LEG, clamp = WB.clamp, def = WB.defPart;
  const inline = (ids) => ids.map(([id, label, kind], i) => ({ id, label, x: i * 10, y: 0, kind }));

  // ---------------------------------------------------------------- Bridge rectifier
  const BRIDGE = { imax: 2, vr: 600 };
  def('bridge', {
    label: 'Bridge rectifier (KBP206)', category: 'Passive', prefix: 'BR', keywords: 'diode full-wave rectifier graetz',
    pins: () => inline([['+', '+ (DC output)'], ['~1', '~ (AC input)'], ['~2', '~ (AC input)'], ['-', '− (DC output)']]),
    bbox: () => [-9, -38, 48, 41],
    summary: () => '4 diodes, 2 A, 600 V',
    elements(c) {
      const P = c.n('+'), N = c.n('-'), a = c.n('~1'), b = c.n('~2');
      return [[a, P], [b, P], [N, a], [N, b]].map(([A, K]) => ({ t: 'D', a: A, b: K, vf: 0.8, rs: 0.08 }));
    },
    visualize(c) {
      const i = c.els.reduce((s, e) => s + Math.max(0, e.i), 0) / 2;
      if (i > BRIDGE.imax * 1.02) c.warn(`${c.name}: ${i.toFixed(1)} A is too much for this bridge rectifier (max ${BRIDGE.imax} A).`);
      return {};
    },
    render: () => `${legs([0, 10, 20, 30], 0, -9)}<path d="M-7,-9 V-36 H31 L37,-30 V-9 Z" fill="#222427" stroke="#000"/>
      ${T(0, -12, 7, '+', '#e6e8ec')}${T(10, -12, 7, '~', '#e6e8ec')}${T(20, -12, 7, '~', '#e6e8ec')}${T(30, -12, 7, '−', '#e6e8ec')}${T(15, -24, 6, 'KBP206', '#cfd5df', ' font-family="monospace" font-weight="700"')}`,
  });

  // ---------------------------------------------------------------- Thyristor (SCR) and TRIAC
  // A latch: a gate current switches it on, and it stays on until its current falls below the
  // holding current. on(v): the gate current now. key: which latch in the part's state.
  function latch(c, from, to, m, gate, key) {
    const st = c.state;
    const e = { t: 'V', a: from, b: to, v: m.von, r: m.ron, off: !st[key], mode: st[key] ? 'on' : 'off' };
    let flips = 0, low = 0;
    e.upd = (v) => {
      const vak = v(from) - v(to), gated = gate(v) > m.igt;
      let on = e.mode === 'on';
      if (on) {
        on = (vak - m.von) / m.ron > (gated ? 0 : m.ih);
        // Too little current may only mean that an LED or a transistor in series has not settled yet:
        // let go only when it stays that way (true: solve once more).
        if (on) low = 0; else if (++low < 8) return true;
        low = 0;
      } else on = gated && vak > m.von;
      const mode = on ? 'on' : 'off';
      if (mode === e.mode || ++flips > 8) return false;
      e.mode = mode; e.off = !on;
      return true;
    };
    e.commit = () => { flips = low = 0; st[key] = e.mode === 'on'; };
    return e;
  }
  const thyVis = (m) => (c) => {
    const s = c.els.filter((e) => e.mode !== undefined), i = Math.max(...s.map((e) => Math.abs(e.i)));
    if (i > m(c).imax * 1.02) c.warn(`${c.name}: ${i.toFixed(1)} A is too much (max ${m(c).imax} A).`);
    const g = c.els.find((e) => e.tag === 'gate');
    if (g && Math.abs(g.i) > 0.2) c.warn(`${c.name}: ${Math.round(Math.abs(g.i) * 1000)} mA into the gate — use a gate resistor.`);
    return { on: s.some((e) => e.mode === 'on') };
  };
  const SCRS = {
    C106: { von: 0.9, ron: 0.08, igt: 0.0002, ih: 0.003, imax: 4, label: 'C106 (sensitive gate, 4 A)' },
    BT151: { von: 0.9, ron: 0.04, igt: 0.005, ih: 0.01, imax: 12, label: 'BT151 (12 A)' },
  };
  def('scr', {
    label: 'Thyristor (SCR)', category: 'Semiconductors', prefix: 'Q', dynamic: true, keywords: 'silicon controlled rectifier',
    defaults: { model: 'C106' },
    pins: () => inline([['K', 'Cathode (to GND)'], ['A', 'Anode (to the load)'], ['G', 'Gate (through a resistor)']]),
    bbox: () => PKG_BOX.to220,
    summary: (p) => (SCRS[p.props.model] || SCRS.C106).label,
    inspector: [{ key: 'model', label: 'Type', type: 'select', options: Object.keys(SCRS).map((k) => [k, SCRS[k].label]) }],
    elements(c) {
      const m = SCRS[c.props.model] || SCRS.C106, A = c.n('A'), K = c.n('K'), G = c.n('G');
      return [{ t: 'D', a: G, b: K, vf: 0.6, rs: 20, tag: 'gate' }, { t: 'R', a: G, b: K, r: 20000 }, latch(c, A, K, m, (v) => (v(G) - v(K) - 0.6) / 20, 'on')];
    },
    visualize: thyVis((c) => SCRS[c.props.model] || SCRS.C106),
    render: (p, v) => to220(p.props.model, v && v.on !== undefined ? (v.on ? 'on (latched)' : 'off') : 'K  A  G'),
  });
  const TRIACS = {
    BT136: { von: 1, ron: 0.1, igt: 0.005, ih: 0.005, imax: 4, label: 'BT136 (4 A)' },
    BTA16: { von: 1, ron: 0.03, igt: 0.02, ih: 0.02, imax: 16, label: 'BTA16 (16 A)' },
  };
  def('triac', {
    label: 'TRIAC', category: 'Semiconductors', prefix: 'Q', dynamic: true, keywords: 'dimmer ac switch',
    defaults: { model: 'BT136' },
    pins: () => inline([['MT1', 'MT1 (main terminal 1, the gate\'s return)'], ['MT2', 'MT2 (main terminal 2, to the load)'], ['G', 'Gate (through a resistor)']]),
    bbox: () => PKG_BOX.to220,
    summary: (p) => (TRIACS[p.props.model] || TRIACS.BT136).label,
    inspector: [{ key: 'model', label: 'Type', type: 'select', options: Object.keys(TRIACS).map((k) => [k, TRIACS[k].label]) }],
    elements(c) {
      const m = TRIACS[c.props.model] || TRIACS.BT136, A = c.n('MT2'), B = c.n('MT1'), G = c.n('G');
      const ig = (v) => Math.max(0, Math.abs(v(G) - v(B)) - 0.8) / 20; // either direction triggers it
      return [{ t: 'D', a: G, b: B, vf: 0.8, rs: 20, tag: 'gate' }, { t: 'D', a: B, b: G, vf: 0.8, rs: 20 }, { t: 'R', a: G, b: B, r: 20000 }, latch(c, A, B, m, ig, 'pos'), latch(c, B, A, m, ig, 'neg')];
    },
    visualize: thyVis((c) => TRIACS[c.props.model] || TRIACS.BT136),
    render: (p, v) => to220(p.props.model, v && v.on !== undefined ? (v.on ? 'on' : 'off') : 'MT1 MT2 G'),
  });

  // ---------------------------------------------------------------- Comparators (open-collector outputs)
  const COMPS = {
    LM393: { label: 'LM393 (dual)', units: [['3', '2', '1'], ['5', '6', '7']], vp: '8', vn: '4', rq: 12000,
      pins: ['OUT A', 'IN− A', 'IN+ A', 'GND', 'IN+ B', 'IN− B', 'OUT B', 'VCC'] },
    LM339: { label: 'LM339 (quad)', units: [['5', '4', '2'], ['7', '6', '1'], ['9', '8', '14'], ['11', '10', '13']], vp: '3', vn: '12', rq: 6000,
      pins: ['OUT 2', 'OUT 1', 'VCC', 'IN− 1', 'IN+ 1', 'IN− 2', 'IN+ 2', 'IN− 3', 'IN+ 3', 'IN− 4', 'IN+ 4', 'GND', 'OUT 4', 'OUT 3'] },
    LM311: { label: 'LM311 (single)', units: [['2', '3', '7']], vp: '8', vn: '4', gnd: '1', rq: 3000,
      pins: ['GND (output emitter)', 'IN+', 'IN−', 'V−', 'Balance', 'Balance / strobe', 'OUT', 'V+'] },
  };
  const compOf = (pr) => COMPS[pr.model] || COMPS.LM393;
  def('comparator', {
    label: 'Comparator (LM393)', category: 'ICs', prefix: 'U', dynamic: true, keywords: 'open collector',
    defaults: { model: 'LM393' }, model: compOf, // (model: for the schematic)
    pins: (pr) => dipPins(compOf(pr).pins.length, compOf(pr).pins),
    bbox: (pr) => dipBox(compOf(pr).pins.length),
    summary: (p) => compOf(p.props).label + ', open-collector outputs: add a pull-up resistor',
    inspector: [{ key: 'model', label: 'Type', type: 'select', options: Object.keys(COMPS).map((k) => [k, COMPS[k].label]) }],
    elements(c) {
      const m = compOf(c.props), nP = c.n(m.vp), nN = c.n(m.vn), E = c.n(m.gnd || m.vn);
      const mem = c.state.cmp || (c.state.cmp = {});
      const out = [{ t: 'R', a: nP, b: nN, r: m.rq }];
      m.units.forEach(([p, n, o], k) => {
        const P = c.n(p), N = c.n(n), O = c.n(o);
        const e = { t: 'R', a: O, b: E, r: 40, off: !mem[o] };
        let flips = 0;
        e.upd = (v) => {
          const s = v(nP) - v(nN), d = v(P) - v(N) + 5e-5;
          const low = s > 2 && d < 0; // IN+ below IN−: the output transistor conducts
          if (e.off === !low || ++flips > 3 + k) return false;
          e.off = !low;
          return true;
        };
        e.commit = () => { flips = 0; mem[o] = !e.off; };
        out.push(e);
      });
      return out;
    },
    visualize(c) {
      const m = compOf(c.props);
      supplyWarn(c, m.vp, m.vn, 36, 'this comparator');
      if (c.els.some((e) => e.upd && e.i > 0.03)) c.warn(`${c.name}: more than 30 mA into an output — use a larger resistor.`);
      return {};
    },
    render: (p) => { const k = COMPS[p.props.model] ? p.props.model : 'LM393'; return dipBody(COMPS[k].pins.length, k, 'comparator'); },
  });

  // ---------------------------------------------------------------- LM317, 79xx, TL431
  // LM317: holds 1.25 V between OUT and ADJ, with the current taken from IN; 50 µA flow out of ADJ.
  def('lm317', {
    label: 'Adjustable regulator (LM317)', category: 'Semiconductors', prefix: 'U', dynamic: true, keywords: 'voltage regulator variable',
    pins: () => inline([['ADJ', 'ADJ (adjust: to the resistor divider)'], ['OUT', 'Output'], ['IN', 'Input']]),
    bbox: () => PKG_BOX.to220,
    summary: () => 'Vout = 1.25 V × (1 + R2/R1), 1.5 A',
    elements(c) {
      const A = c.n('ADJ'), O = c.n('OUT'), I = c.n('IN'), GM = 50, DROP = 1.7, RD = 0.3;
      const g = { t: 'G', a: I, b: O, p: A, q: O, gm: GM, i0: GM * 1.25, off: true, mode: 'off' };
      const d = { t: 'V', a: I, b: O, v: DROP, r: RD, off: true };
      const adj = { t: 'G', a: I, b: A, p: I, q: A, gm: 0, i0: 5e-5, off: true };
      g.upd = (v) => {
        const vd = v(I) - v(O), want = GM * (1.25 - (v(O) - v(A))), can = (vd - DROP) / RD;
        const mode = g.mode === 'reg' ? (want <= 0 ? 'off' : vd < DROP ? 'drop' : 'reg') : g.mode === 'drop' ? (can < 0 ? 'off' : want < can ? 'reg' : 'drop') : want > 0 && vd > DROP ? 'reg' : 'off';
        if (mode === g.mode) return false;
        g.mode = mode; g.off = mode !== 'reg'; d.off = mode !== 'drop'; adj.off = mode === 'off';
        return true;
      };
      return [g, d, adj];
    },
    visualize(c) {
      const g = c.els.find((e) => e.mode !== undefined), i = g ? Math.max(0, g.mode === 'reg' ? g.i : g.mode === 'drop' ? c.els[1].i : 0) : 0;
      const pw = Math.max(0, c.V('IN') - c.V('OUT')) * i;
      if (pw > 1.5) c.warn(`${c.name}: dissipating ${pw.toFixed(1)} W — it needs a heatsink (or a lower input voltage).`);
      if (i > 1.53) c.warn(`${c.name}: ${i.toFixed(1)} A is more than this regulator can give (max 1.5 A).`);
      if (c.V('IN') - c.V('OUT') > 40) c.warn(`${c.name}: more than 40 V between input and output.`);
      return { mode: g ? g.mode : 'off' };
    },
    render: (p, v) => to220('LM317', v && v.mode === 'drop' ? 'input too low' : 'ADJ OUT IN'),
  });
  const NEG = { '7905': { vo: 5, label: 'LM7905 (−5 V)' }, '7912': { vo: 12, label: 'LM7912 (−12 V)' }, '7915': { vo: 15, label: 'LM7915 (−15 V)' } };
  def('negreg', {
    label: 'Negative voltage regulator (79xx)', category: 'Semiconductors', prefix: 'U', dynamic: true,
    defaults: { model: '7905' },
    pins: () => inline([['GND', 'GND', 'gnd'], ['IN', 'Input (negative)'], ['OUT', 'Output (negative)']]),
    bbox: () => PKG_BOX.to220,
    summary: (p) => (NEG[p.props.model] || NEG['7905']).label,
    inspector: [{ key: 'model', label: 'Type', type: 'select', options: Object.keys(NEG).map((k) => [k, NEG[k].label]) }],
    elements(c) {
      // the 78xx model with every polarity turned round
      const m = NEG[c.props.model] || NEG['7905'], IN = c.n('IN'), G = c.n('GND'), O = c.n('OUT'), r = 0.05, DROP = 2;
      const reg = { t: 'V', a: G, b: O, v: m.vo, r, off: true, mode: 'off' };
      const pass = { t: 'G', a: G, b: IN, p: G, q: O, gm: -1 / r, i0: m.vo / r, off: true };
      const drop = { t: 'V', a: IN, b: O, v: -DROP, r: 0.3, off: true };
      reg.upd = (v) => {
        const vin = v(G) - v(IN), mode = vin < DROP + 0.5 ? 'off' : vin < m.vo + DROP ? 'drop' : 'reg';
        if (mode === reg.mode) return false;
        reg.mode = mode; reg.off = pass.off = mode !== 'reg'; drop.off = mode !== 'drop';
        return true;
      };
      return [reg, pass, drop, { t: 'R', a: G, b: IN, r: 2000 }];
    },
    visualize(c) {
      const m = NEG[c.props.model] || NEG['7905'], reg = c.els.find((e) => e.mode !== undefined);
      const io = reg && reg.mode === 'reg' ? reg.i : 0, pw = Math.max(0, (c.V('OUT') - c.V('IN')) * io);
      if (pw > 1.5) c.warn(`${c.name}: dissipating ${pw.toFixed(1)} W — it needs a heatsink.`);
      if (reg && reg.mode === 'drop') c.warn(`${c.name}: the input must be at least ${m.vo + 2} V below GND to give −${m.vo} V.`);
      if (c.V('IN') - c.V('GND') > 0.5) c.warn(`${c.name}: the input is positive — this regulator needs a negative input voltage.`);
      return { mode: reg ? reg.mode : 'off' };
    },
    render: (p) => to220('L' + p.props.model, 'GND IN OUT'),
  });
  def('tl431', {
    label: 'Voltage reference (TL431)', category: 'Semiconductors', prefix: 'U', dynamic: true, keywords: 'shunt regulator adjustable zener',
    pins: () => inline([['REF', 'Reference (2.5 V above the anode)'], ['A', 'Anode (to GND)'], ['K', 'Cathode (through a resistor to +)']]),
    bbox: () => PKG_BOX.to92,
    summary: () => 'adjustable shunt regulator, 2.5–36 V, 1–100 mA',
    elements(c) {
      const R = c.n('REF'), A = c.n('A'), K = c.n('K'), GM = 2, VR = 2.495;
      const g = { t: 'G', a: K, b: A, p: R, q: A, gm: GM, i0: -GM * VR, off: true };
      return [g, { t: 'R', a: R, b: A, r: 1.2e6 }, { t: 'R', a: K, b: A, r: 1e6 }, ceSwitch(K, A, g, (v) => GM * (v(R) - v(A) - VR), 2, 2)];
    },
    visualize(c) {
      const g = c.els.find((e) => e.t === 'G'), s = c.els.find((e) => e.mode !== undefined), i = g && s ? (s.mode === 'act' ? g.i : s.mode === 'sat' ? s.i : 0) : 0;
      if (i > 0.1) c.warn(`${c.name}: ${Math.round(i * 1000)} mA is too much (max 100 mA) — use a larger series resistor.`);
      return { on: i > 1e-3 };
    },
    render: (p, v) => to92('TL431', v && v.on ? 'regulating' : 'REF A K'),
  });

  // ---------------------------------------------------------------- Digital chips
  // d: n, labels, vcc, gnd (pin numbers), outs { pin: fn(H, st) → 1 / 0 / null }, clock(H, st, was)
  // called once per solved point (H(pin): input high?; was: the inputs last time), max supply, out (Ω).
  function chip(type, title, sub, d) {
    const max = d.max || 6;
    def(type, {
      label: d.label, category: 'ICs', prefix: 'U', dynamic: true, clocked: !!d.clock, keywords: d.keywords,
      pins: () => dipPins(d.n, d.labels), bbox: () => dipBox(d.n), summary: () => d.summary,
      elements(c) {
        const st = c.state, first = chipQuiescent(c, d.vcc, d.gnd);
        if (st.n === undefined) Object.assign(st, { n: 0, was: null }, d.init || {});
        const at = (v, sup) => (p) => isHi(v, c, String(p), d.gnd, sup);
        const out = [first];
        for (const pin in d.outs) out.push(...pushPull(c, pin, d.vcc, d.gnd, (v, sup) => d.outs[pin](at(v, sup), st), { r: d.out || 25 }));
        if (d.clock) first.commit = (v) => {
          const sup = v(c.n(d.vcc)) - v(c.n(d.gnd));
          if (sup < 2) { st.was = null; return; }
          const H = at(v, sup), now = {};
          for (const p of d.watch) now[p] = H(p);
          const before = d.show(st);
          d.clock(H, st, (p) => (st.was ? now[p] && !st.was[p] : false)); // rising edge on pin p?
          st.was = now;
          if (d.show(st) !== before) st.fresh = true;
        };
        return out;
      },
      visualize(c) {
        supplyWarn(c, d.vcc, d.gnd, max, d.label.replace(/.*\((.*)\)$/, 'the $1'));
        const again = !!c.state.fresh;
        c.state.fresh = false;
        return { txt: d.clock && d.show(c.state), again };
      },
      render: (p, v) => dipBody(d.n, title, v && v.txt ? v.txt : sub),
    });
  }
  const bin = (n, k) => (n >>> 0).toString(2).padStart(k, '0');

  const FF = { 1: { clr: 1, d: 2, clk: 3, pre: 4, q: 5, nq: 6 }, 2: { clr: 13, d: 12, clk: 11, pre: 10, q: 9, nq: 8 } };
  chip('ff7474', '74HC74', 'flip-flops', {
    label: 'Dual D flip-flop (74HC74)', summary: '2 edge-triggered flip-flops with set and reset', keywords: 'latch bistable divider', n: 14, vcc: '14', gnd: '7',
    labels: ['CLR1 (clear, active low — tie to VCC)', 'D1 (data)', 'CLK1 (clock ↑)', 'PRE1 (preset, active low — tie to VCC)', 'Q1', 'Q1′ (inverted)', 'GND', 'Q2′ (inverted)', 'Q2', 'PRE2 (preset, active low — tie to VCC)', 'CLK2 (clock ↑)', 'D2 (data)', 'CLR2 (clear, active low — tie to VCC)', 'VCC'],
    outs: Object.fromEntries([1, 2].flatMap((k) => { const f = FF[k], q = (H, st) => (!H(f.clr) ? 0 : !H(f.pre) ? 1 : (st.n >> (k - 1)) & 1);
      return [[f.q, q], [f.nq, (H, st) => (!H(f.pre) ? 1 : 1 - q(H, st))]]; })),
    watch: [3, 11],
    clock(H, st, rise) {
      for (const k of [1, 2]) {
        const f = FF[k], b = k;
        if (!H(f.clr)) st.n &= ~b; else if (!H(f.pre)) st.n |= b; else if (rise(f.clk)) st.n = H(f.d) ? st.n | b : st.n & ~b;
      }
    },
    show: (st) => `Q1 ${st.n & 1}  Q2 ${(st.n >> 1) & 1}`,
  });
  chip('cnt161', '74HC161', '4-bit counter', {
    label: '4-bit binary counter (74HC161)', summary: 'counts 0–15, can be loaded and cascaded', n: 16, vcc: '16', gnd: '8',
    labels: ['CLR (clear, active low — tie to VCC)', 'CLK (clock ↑)', 'A (load input, 1)', 'B (load input, 2)', 'C (load input, 4)', 'D (load input, 8)', 'ENP (count enable — tie to VCC)', 'GND', 'LOAD (active low — tie to VCC)', 'ENT (count enable — tie to VCC)', 'QD (8)', 'QC (4)', 'QB (2)', 'QA (1)', 'RCO (ripple carry out)', 'VCC'],
    outs: { ...Object.fromEntries(['14', '13', '12', '11'].map((p, i) => [p, (H, st) => (H(1) ? (st.n >> i) & 1 : 0)])), 15: (H, st) => (H(10) && st.n === 15 ? 1 : 0) },
    watch: [2],
    clock(H, st, rise) {
      if (!H(1)) st.n = 0;
      else if (rise(2)) { if (!H(9)) st.n = [3, 4, 5, 6].reduce((s, p, i) => s | (H(p) ? 1 << i : 0), 0); else if (H(7) && H(10)) st.n = (st.n + 1) & 15; }
    },
    show: (st) => `count ${st.n}  ${bin(st.n, 4)}`,
  });
  const cd4017 = [3, 2, 4, 7, 10, 1, 5, 6, 9, 11]; // Q0..Q9
  chip('cd4017', 'CD4017', 'decade counter', {
    label: 'Decade counter, 10 outputs (CD4017)', summary: 'one of 10 outputs is high; running lights', keywords: 'johnson 4017 chaser', n: 16, vcc: '16', gnd: '8', max: 18, out: 300,
    labels: ['Q5', 'Q1', 'Q0', 'Q2', 'Q6', 'Q7', 'Q3', 'VSS (GND)', 'Q8', 'Q4', 'Q9', 'CO (carry out: clock ÷ 10)', 'CE (clock inhibit, active high — tie to GND)', 'CLK (clock ↑)', 'RESET (active high — tie to GND)', 'VDD'],
    outs: { ...Object.fromEntries(cd4017.map((p, i) => [p, (H, st) => ((H(15) ? 0 : st.n) === i ? 1 : 0)])), 12: (H, st) => (H(15) || st.n < 5 ? 1 : 0) },
    watch: [14],
    clock(H, st, rise) { if (H(15)) st.n = 0; else if (rise(14) && !H(13)) st.n = (st.n + 1) % 10; },
    show: (st) => `Q${st.n} is high`,
  });
  const y138 = [15, 14, 13, 12, 11, 10, 9, 7];
  chip('dec138', '74HC138', '3 → 8 decoder', {
    label: '3-to-8 decoder (74HC138)', summary: 'the selected output is LOW, the others HIGH', keywords: 'demultiplexer', n: 16, vcc: '16', gnd: '8',
    labels: ['A (select, 1)', 'B (select, 2)', 'C (select, 4)', 'G2A (enable, active low — tie to GND)', 'G2B (enable, active low — tie to GND)', 'G1 (enable, active high — tie to VCC)', 'Y7', 'GND', 'Y6', 'Y5', 'Y4', 'Y3', 'Y2', 'Y1', 'Y0', 'VCC'],
    outs: Object.fromEntries(y138.map((p, i) => [p, (H) => (H(6) && !H(4) && !H(5) && ((H(1) ? 1 : 0) | (H(2) ? 2 : 0) | (H(3) ? 4 : 0)) === i ? 0 : 1)])),
  });
  const d165 = [11, 12, 13, 14, 3, 4, 5, 6]; // D0..D7
  const load165 = (H) => d165.reduce((s, p, i) => s | (H(p) ? 1 << i : 0), 0);
  chip('sr165', '74HC165', 'parallel in', {
    label: 'Shift register, parallel in (74HC165)', summary: '8 inputs read with 3 Arduino pins', keywords: 'inputs piso', n: 16, vcc: '16', gnd: '8',
    labels: ['PL (load, active low)', 'CP (shift clock ↑)', 'D4', 'D5', 'D6', 'D7', 'Q7′ (inverted output)', 'GND', 'Q7 (serial out)', 'DS (serial in, to cascade — else GND)', 'D0', 'D1', 'D2', 'D3', 'CE (clock enable, active low — tie to GND)', 'VCC'],
    outs: { 9: (H, st) => ((H(1) ? st.n : load165(H)) >> 7) & 1, 7: (H, st) => 1 - (((H(1) ? st.n : load165(H)) >> 7) & 1) },
    watch: [2],
    clock(H, st, rise) { if (!H(1)) st.n = load165(H); else if (rise(2) && !H(15)) st.n = ((st.n << 1) | (H(10) ? 1 : 0)) & 255; },
    show: (st) => 'D7..D0 ' + bin(st.n, 8),
  });
  // CD4051: a rotary switch for analog signals: COM is joined to the selected channel through ~125 Ω.
  const MUX_CH = ['13', '14', '15', '12', '1', '5', '2', '4'];
  def('mux4051', {
    label: 'Analog multiplexer, 8 channels (CD4051)', category: 'ICs', prefix: 'U', dynamic: true, keywords: 'analog switch 74HC4051 demultiplexer',
    pins: () => dipPins(16, ['X4 (channel 4)', 'X6 (channel 6)', 'COM (common in/out)', 'X7 (channel 7)', 'X5 (channel 5)', 'INH (inhibit, active high — tie to GND)', 'VEE (lowest signal voltage — tie to GND)', 'VSS (GND)', 'C (select, 4)', 'B (select, 2)', 'A (select, 1)', 'X3 (channel 3)', 'X0 (channel 0)', 'X1 (channel 1)', 'X2 (channel 2)', 'VDD']),
    bbox: () => dipBox(16),
    summary: () => 'joins COM to one of 8 channels, for more analog inputs',
    elements(c) {
      const nV = c.n('16'), nG = c.n('8'), out = [chipQuiescent(c, '16', '8')];
      MUX_CH.forEach((pin, i) => {
        const e = { t: 'R', a: c.n('3'), b: c.n(pin), r: 125, off: c.state.ch !== i };
        e.upd = (v) => {
          const sup = v(nV) - v(nG), H = (p) => isHi(v, c, p, '8', sup);
          const off = !(sup > 2.5 && !H('6') && ((H('11') ? 1 : 0) | (H('10') ? 2 : 0) | (H('9') ? 4 : 0)) === i);
          if (off === e.off) return false;
          e.off = off;
          return true;
        };
        e.commit = () => { if (!e.off) c.state.ch = i; else if (c.state.ch === i) c.state.ch = -1; };
        out.push(e);
      });
      return out;
    },
    visualize(c) {
      supplyWarn(c, '16', '8', 18, 'the CD4051');
      return { ch: c.state.ch };
    },
    render: (p, v) => dipBody(16, 'CD4051', v && v.ch >= 0 ? 'channel ' + v.ch : 'analog mux'),
  });

  // ---------------------------------------------------------------- ULN2003: 7 Darlington drivers
  def('uln2003', {
    label: 'Darlington driver, 7 channels (ULN2003)', category: 'ICs', prefix: 'U', dynamic: true, keywords: 'stepper relay driver ULN2003A',
    pins: () => dipPins(16, [...[1, 2, 3, 4, 5, 6, 7].map((k) => `IN${k}`), 'GND', 'COM (to the load\'s +: flyback diodes)', ...[7, 6, 5, 4, 3, 2, 1].map((k) => `OUT${k} (switches to GND)`)]),
    bbox: () => dipBox(16),
    summary: () => '7 × 500 mA switches to GND, for relays, motors, lamps',
    elements(c) {
      const G = c.n('8'), COM = c.n('9'), out = [];
      for (let k = 1; k <= 7; k++) {
        const I = c.n(String(k)), O = c.n(String(17 - k)), gm = 1000 / 2700;
        const g = { t: 'G', a: O, b: G, p: I, q: G, gm, i0: -gm * 1.3, off: true };
        out.push({ t: 'D', a: I, b: G, vf: 1.3, rs: 2700 }, g, ceSwitch(O, G, g, (v) => gm * (v(I) - v(G) - 1.3), 0.75, 1), { t: 'D', a: O, b: COM, vf: 1, rs: 1 });
      }
      return out;
    },
    visualize(c) {
      const s = c.els.filter((e) => e.mode !== undefined);
      const i = Math.max(...s.map((e) => Math.abs(e.i)));
      if (i > 0.51) c.warn(`${c.name}: ${i.toFixed(2)} A on an output — the ULN2003 takes at most 0.5 A per channel.`);
      return { on: s.map((e) => (e.mode === 'off' ? '·' : '●')).join('') };
    },
    render: (p, v) => dipBody(16, 'ULN2003', v && v.on ? 'OUT1–7 ' + v.on : '7 × driver'),
  });

  // ---------------------------------------------------------------- Temperature and humidity sensors
  const degC = (v) => Math.round(v * 10) / 10 + ' °C';
  const tempKnob = (min, max) => ({ interact: 'knob', knob: { key: 'temp', min, max, fmt: degC } });
  const tempInsp = (min, max, step) => ({ key: 'temp', label: 'Temperature', type: 'range', min, max, step: step || 1, fmt: degC });
  def('ntc', {
    label: 'Thermistor (NTC 10 kΩ)', category: 'Sensors', prefix: 'TH', dynamic: true, keywords: 'temperature sensor resistor', ...tempKnob(-20, 120),
    defaults: { temp: 25, beta: 3950 },
    pins: () => inline([['1', 'Pin 1'], ['2', 'Pin 2']]),
    bbox: () => [-6, -30, 22, 33],
    summary: (p) => `10 kΩ at 25 °C, β = ${p.props.beta || 3950} K`,
    inspector: [tempInsp(-20, 120), { key: 'beta', label: 'β (K)', type: 'select', options: [[3435, '3435'], [3950, '3950'], [4300, '4300']] }],
    elements: (c) => [{ t: 'R', a: c.n('1'), b: c.n('2'), r: WB.ntcOhms(Number(c.props.temp), Number(c.props.beta) || 3950) }],
    render: (p) => `<path d="M0,0 V-7 L3,-10 M10,0 V-7 L7,-10" ${LEG}/><circle cx="5" cy="-15" r="7" fill="#2f6b4a" stroke="#153a26"/>${T(5, -13.3, 4.6, '103', '#d8f0e2', ' font-family="monospace"')}${T(5, -25, 6, degC(p.props.temp), '#9fb0c3')}`,
  });
  // R = 10 kΩ · exp(β·(1/T − 1/298.15 K))
  WB.ntcOhms = (t, beta) => 1e4 * Math.exp(beta * (1 / (t + 273.15) - 1 / 298.15));

  def('lm35', {
    label: 'Temp sensor (LM35)', category: 'Sensors', prefix: 'U', dynamic: true, keywords: 'temperature analog', ...tempKnob(2, 150),
    defaults: { temp: 25 },
    pins: () => inline([['VS', '+Vs (4–30 V)'], ['VOUT', 'Vout (10 mV/°C)'], ['GND', 'GND', 'gnd']]),
    bbox: () => [-5, -32, 30, 35],
    summary: () => 'analog, 10 mV per °C',
    inspector: [tempInsp(2, 150)],
    elements: (c) => [{ t: 'V', a: c.n('VOUT'), b: c.n('GND'), v: clamp(Number(c.props.temp), 0, 150) * 0.01, r: 50, cond: { a: c.n('VS'), b: c.n('GND'), min: 3.9 } }, { t: 'R', a: c.n('VS'), b: c.n('GND'), r: 80000 }],
    render: (p) => to92('LM35', degC(p.props.temp)),
  });
  // Read by the DallasTemperature library (runtime.js), which looks for the parts on its pin.
  def('ds18b20', {
    label: 'Temp sensor, digital (DS18B20)', category: 'Sensors', prefix: 'U', dynamic: true, keywords: 'temperature onewire 1-wire dallas', ...tempKnob(-55, 125),
    defaults: { temp: 25 },
    pins: () => inline([['GND', 'GND', 'gnd'], ['DQ', 'DQ (data: 4.7 kΩ pull-up to +)'], ['VDD', 'VDD (3–5.5 V)', 'pwr']]),
    bbox: () => [-5, -32, 30, 35],
    summary: () => '1-Wire, ±0.06 °C steps (DallasTemperature library)',
    inspector: [tempInsp(-55, 125, 0.5)],
    elements: (c) => [{ t: 'R', a: c.n('VDD'), b: c.n('GND'), r: 50000 }],
    render: (p) => to92('18B20', degC(p.props.temp)),
  });
  const DHTS = { DHT11: { fill: '#2f7fd0', label: 'DHT11 (0–50 °C, 1° steps)', code: 11 }, DHT22: { fill: '#e9ecef', label: 'DHT22 / AM2302 (−40–80 °C, 0.1° steps)', code: 22 } };
  WB.DHTS = DHTS;
  def('dht', {
    label: 'Temperature & humidity (DHT11 / DHT22)', category: 'Sensors', prefix: 'U', dynamic: true, keywords: 'dht humidity am2302', ...tempKnob(-40, 80),
    defaults: { model: 'DHT11', temp: 25, hum: 50 },
    pins: () => inline([['VCC', 'VCC (3.3–5 V)', 'pwr'], ['DATA', 'DATA'], ['NC', 'not connected'], ['GND', 'GND', 'gnd']]),
    bbox: () => [-9, -56, 48, 59],
    summary: (p) => (DHTS[p.props.model] || DHTS.DHT11).label + ', DHT library',
    inspector: [
      { key: 'model', label: 'Type', type: 'select', options: Object.keys(DHTS).map((k) => [k, DHTS[k].label]) },
      tempInsp(-40, 80, 0.5),
      { key: 'hum', label: 'Humidity', type: 'range', min: 0, max: 100, step: 1, fmt: (v) => Math.round(v) + ' %' },
    ],
    elements: (c) => [{ t: 'R', a: c.n('VCC'), b: c.n('GND'), r: 20000 }],
    render(p) {
      const m = DHTS[p.props.model] ? p.props.model : 'DHT11', ink = m === 'DHT11' ? '#cfe4f7' : '#8a929b';
      let grid = '';
      for (let y = 0; y < 4; y++) for (let x = 0; x < 5; x++) grid += `<rect x="${-2 + x * 7}" y="${-39 + y * 6}" width="5" height="3.4" rx="1" fill="#0003"/>`;
      return `${legs([0, 10, 20, 30], 0, -8)}<rect x="-6" y="-44" width="42" height="36" rx="2" fill="${DHTS[m].fill}" stroke="#0006"/>${grid}${T(15, -10.5, 4.6, m, ink, ' font-weight="700"')}
        ${T(15, -48, 6, degC(p.props.temp) + '  ' + Math.round(p.props.hum) + ' %', '#9fb0c3')}`;
    },
  });

  // ---------------------------------------------------------------- Stepper motors
  // The rotor turns to the direction of the coils' magnetic field: the field angle is followed the
  // short way round, so any drive sequence works (full step, half step, microsteps), a wrong wire
  // order makes it shake to and fro, and a step of 180° does nothing. cycles: field turns per
  // revolution of the shaft. st.pos counts field turns.
  function rotor(c, x, y, min) {
    const st = c.state, now = c.sim.moment ? c.sim.moment() : null, was = st.field;
    const a = Math.hypot(x, y) < min ? null : Math.atan2(y, x) / (2 * Math.PI); // null: no current, the rotor stays
    if (now === null) follow(st, a);
    else {
      // follow only a field that has lasted, not the moments while a sketch changes pin after pin
      if (was && now - was.t >= 1) follow(st, was.a);
      if (!was || (a === null) !== (was.a === null) || Math.abs(a - was.a) > 1e-6) st.field = { a, t: now };
    }
  }
  function follow(st, a) {
    if (a === null) return;
    if (st.pos === undefined) { st.pos = a; st.zero = a; return; }
    let d = a - (st.pos - Math.floor(st.pos));
    d -= Math.round(d);
    if (Math.abs(Math.abs(d) - 0.5) > 1e-3) st.pos += d;
  }
  const turnOf = (st, cycles) => (st.pos === undefined ? 0 : (st.pos - st.zero) / cycles);
  function turnRotor(p, g, app, cx, cy) {
    const rot = g.querySelector('.rotor'), v = app.results && app.results.vis[p.id];
    if (rot) rot.setAttribute('transform', `rotate(${v ? ((v.turn * 360) % 360).toFixed(1) : 0} ${cx} ${cy})`);
  }
  const stepText = (v) => (v && v.turn !== undefined ? `${(v.turn * 360).toFixed(1)}°` : '');
  def('stepper28', {
    label: 'Stepper motor (28BYJ-48, 5 V)', category: 'Output', prefix: 'M', dynamic: true, steps: true, keywords: 'step unipolar geared',
    pins: () => inline([['A', 'Coil 1 (blue)'], ['B', 'Coil 2 (pink)'], ['C', 'Coil 3 (yellow)'], ['D', 'Coil 4 (orange)'], ['COM', '+5 V (red, common)', 'pwr']]),
    bbox: () => [-14, -76, 68, 79],
    summary: () => '2048 steps per turn, 4 coils of 50 Ω, driven by a ULN2003',
    elements(c) {
      const K = c.n('COM'), n = ['A', 'B', 'C', 'D'].map((p) => c.n(p)), els = n.map((q) => ({ t: 'R', a: K, b: q, r: 50 }));
      els[0].commit = (v) => { const i = n.map((q) => (v(K) - v(q)) / 50); rotor(c, i[0] - i[2], i[1] - i[3], 0.03); };
      return els;
    },
    visualize(c) {
      const i = Math.max(...c.els.map((e) => Math.abs(e.i)));
      if (i > 0.16) c.warn(`${c.name}: ${Math.round(i * 1000)} mA in a coil — this motor is made for 5 V.`);
      return { turn: turnOf(c.state, 512) };
    },
    render: (p, v) => `${[0, 10, 20, 30, 40].map((x, i) => `<path d="M${x},0 V-14" stroke="${['#2f6fd6', '#e78ac3', '#f2c200', '#f08c00', '#d62828'][i]}" stroke-width="2.4" fill="none"/>`).join('')}
      <rect x="-12" y="-46" width="64" height="8" rx="4" fill="#b9bec5" stroke="#7d838b"/><circle cx="20" cy="-42" r="27" fill="#d5d9de" stroke="#8a9096"/><rect x="4" y="-19" width="32" height="8" rx="2" fill="#2f6fd6"/>
      <g class="rotor"><circle cx="20" cy="-42" r="9" fill="#c9a24a" stroke="#7a5f1f"/><path d="M20,-42 V-58" stroke="#d62828" stroke-width="2.4" stroke-linecap="round"/></g>${T(20, -13, 4.4, '28BYJ-48', '#e6eeff')}${T(20, -71, 6, stepText(v), '#9fb0c3')}`,
    liveUpdate(p, g, app) { turnRotor(p, g, app, 20, -42); },
  });
  def('nema17', {
    label: 'Stepper motor (NEMA 17, bipolar)', category: 'Output', prefix: 'M', dynamic: true, steps: true, keywords: 'step 3d printer cnc',
    pins: () => inline([['A+', 'Coil A +'], ['A-', 'Coil A −'], ['B+', 'Coil B +'], ['B-', 'Coil B −']]),
    bbox: () => [-19, -80, 68, 83],
    summary: () => '200 steps per turn, 2 coils of 3 Ω, 1 A; use a driver such as the A4988',
    elements(c) {
      const n = ['A+', 'A-', 'B+', 'B-'].map((p) => c.n(p)), a = { t: 'R', a: n[0], b: n[1], r: 3 };
      a.commit = (v) => rotor(c, (v(n[0]) - v(n[1])) / 3, (v(n[2]) - v(n[3])) / 3, 0.08);
      return [a, { t: 'R', a: n[2], b: n[3], r: 3 }];
    },
    visualize(c) {
      const i = Math.max(...c.els.map((e) => Math.abs(e.i)));
      if (i > 1.6) c.warn(`${c.name}: ${i.toFixed(1)} A in a coil is too much (max 1 A) — use a stepper driver such as the A4988, which limits the current.`);
      return { turn: turnOf(c.state, 50) };
    },
    render: (p, v) => `${legs([0, 10, 20, 30], 0, -10)}<rect x="-17" y="-74" width="64" height="64" rx="7" fill="#2b2f36" stroke="#111"/><circle cx="15" cy="-42" r="21" fill="#c3c8ce" stroke="#7d838b"/>
      ${[[-10, -67], [40, -67], [-10, -17], [40, -17]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.6" fill="#111" stroke="#666"/>`).join('')}
      <g class="rotor"><circle cx="15" cy="-42" r="7" fill="#eef0f2" stroke="#7d838b"/><path d="M15,-42 V-58" stroke="#d62828" stroke-width="2.4" stroke-linecap="round"/></g>${T(15, -12.5, 4.6, 'NEMA 17', '#cfd5df')}${T(15, -76, 5.5, stepText(v), '#9fb0c3')}`,
    liveUpdate(p, g, app) { turnRotor(p, g, app, 15, -42); },
  });

  // ---------------------------------------------------------------- A4988 stepper driver module
  // Each STEP pulse moves on along a sine table (1/16 steps), and the current of each coil is limited
  // to the set value, as the real driver does by chopping.
  const A4 = [['EN', 'ENABLE (active low)'], ['MS1', 'MS1 (microsteps)'], ['MS2', 'MS2 (microsteps)'], ['MS3', 'MS3 (microsteps)'], ['RST', 'RESET (active low — join it to SLEEP)'], ['SLP', 'SLEEP (active low — join it to RESET)'], ['STEP', 'STEP (one step per rising edge)'], ['DIR', 'DIR (direction)']];
  const A4T = [['VMOT', 'VMOT (8–35 V motor supply)', 'pwr'], ['GND2', 'GND (motor supply)', 'gnd'], ['2B', '2B (coil B)'], ['2A', '2A (coil B)'], ['1A', '1A (coil A)'], ['1B', '1B (coil A)'], ['VDD', 'VDD (3–5.5 V logic)', 'pwr'], ['GND', 'GND (logic)', 'gnd']];
  const STEPS16 = { 0: 16, 1: 8, 2: 4, 3: 2, 7: 1 }; // MS1 + 2·MS2 + 4·MS3 → sixteenths of a full step
  def('a4988', {
    label: 'Stepper motor driver (A4988)', category: 'ICs', prefix: 'U', dynamic: true, clocked: true, keywords: 'stepstick microstep nema',
    defaults: { ilim: 0.8 },
    pins: () => [...inline(A4), ...A4T.map(([id, label, kind], i) => ({ id, label, kind, x: i * 10, y: -50 }))],
    groups: () => [['GND', 'GND2']],
    bbox: () => [-9, -56, 88, 62],
    summary: (p) => `STEP / DIR, full to 1/16 steps, ${p.props.ilim} A per coil`,
    inspector: [{ key: 'ilim', label: 'Current limit per coil', type: 'select', options: [[0.3, '0.3 A'], [0.5, '0.5 A'], [0.8, '0.8 A'], [1, '1 A'], [1.5, '1.5 A']] }],
    elements(c) {
      const st = c.state, G = c.n('GND'), VD = c.n('VDD'), VM = c.n('VMOT'), I = clamp(Number(c.props.ilim) || 0.8, 0.1, 2);
      if (st.k === undefined) st.k = 8; // the home position: 45°
      const hi = (v, p) => v(c.n(p)) - v(G) > (v(VD) - v(G)) / 2;
      const powered = (v) => v(VD) - v(G) > 2.7 && v(VM) - v(G) > 6;
      const awake = (v) => powered(v) && hi(v, 'RST') && hi(v, 'SLP');
      const q = { t: 'R', a: VD, b: G, r: 1500 }, out = [q, { t: 'R', a: c.n('SLP'), b: VD, r: 1e5 }];
      for (const p of ['EN', 'MS1', 'MS2', 'MS3']) out.push({ t: 'R', a: c.n(p), b: G, r: 1e5 });
      // One coil: the set current goes from one output through the coil to the other one, which is joined to
      // GND; if VMOT is too low for that current, the output is simply joined to VMOT. The chopper takes
      // only the coils' power from VMOT (load), as the real one.
      const load = { t: 'R', a: VM, b: G, r: st.load || 1e5 }, srcs = [];
      out.push(load);
      const coil = (p1, p2, part) => [[p1, p2, 1], [p2, p1, -1]].forEach(([p, r, sign]) => {
        const a = c.n(p), b = c.n(r);
        const src = { t: 'G', a: G, b: a, p: G, q: a, gm: 0, i0: 0, off: true }, full = { t: 'R', a: VM, b: a, r: 0.3, off: true }, low = { t: 'R', a: b, b: G, r: 0.3, off: true, tag: 'coil', mode: 'off' };
        let flips = 0;
        low.upd = (v) => {
          const i = I * part((st.k / 32) * Math.PI) * sign;
          const mode = !(i > 1e-3 && awake(v) && !hi(v, 'EN')) ? 'off' : low.mode === 'full' ? ((v(VM) - v(a)) / 0.3 > i ? 'cur' : 'full') : v(a) > v(VM) ? 'full' : 'cur';
          if (mode === low.mode && (mode !== 'cur' || src.i0 === i)) return false;
          if (++flips > 12) return false;
          low.mode = mode; low.off = mode === 'off'; full.off = mode !== 'full'; src.off = mode !== 'cur'; src.i0 = mode === 'cur' ? i : 0;
          return true;
        };
        low.commit = () => { flips = 0; };
        srcs.push([src, a]);
        out.push(src, full, low);
      });
      coil('1A', '1B', Math.cos); coil('2A', '2B', Math.sin);
      q.commit = (v) => {
        const w = srcs.reduce((sum, [e, a]) => sum + (e.off ? 0 : e.i0 * (v(a) - v(G))), 0), vm = v(VM) - v(G);
        st.load = w > 0.01 && vm > 6 ? Math.max(4, (vm * vm) / w) : 1e5;
        if (!awake(v)) { st.pS = undefined; if (powered(v) && !hi(v, 'RST') && st.k !== 8) { st.k = 8; st.fresh = true; } return; }
        const s = hi(v, 'STEP');
        if (s && st.pS === false && !hi(v, 'EN')) {
          const ms = (hi(v, 'MS1') ? 1 : 0) | (hi(v, 'MS2') ? 2 : 0) | (hi(v, 'MS3') ? 4 : 0);
          st.k = (st.k + (hi(v, 'DIR') ? 1 : -1) * (STEPS16[ms] || 1) + 64) % 64; st.fresh = true;
        }
        st.pS = s;
      };
      return out;
    },
    visualize(c) {
      const vd = c.V('VDD') - c.V('GND'), vm = c.V('VMOT') - c.V('GND'), on = c.els.some((e) => e.tag === 'coil' && !e.off);
      if (vd > 5.6) c.warn(`${c.name}: ${vd.toFixed(1)} V on VDD — the logic supply is 3–5.5 V.`);
      if (vm > 35) c.warn(`${c.name}: ${vm.toFixed(1)} V on VMOT — at most 35 V.`);
      if (vd > 2.7 && vm > 0.5 && vm < 7.9) c.warn(`${c.name}: VMOT is only ${vm.toFixed(1)} V — the motor supply must be 8–35 V.`);
      if (vd > 2.7 && c.V('RST') - c.V('GND') < vd / 2) c.warn(`${c.name}: RESET is low or not connected, so the driver stays off. Join RESET to SLEEP.`);
      const again = !!c.state.fresh;
      c.state.fresh = false;
      return { on, again };
    },
    render: (p, v) => `<rect x="-7" y="-54" width="84" height="58" rx="2" fill="#a3242c" stroke="#5e1217"/>${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<circle cx="${i * 10}" cy="0" r="2.4" fill="#d8b04a"/><circle cx="${i * 10}" cy="-50" r="2.4" fill="#d8b04a"/>${T(i * 10, -5, 3.6, A4[i][0], '#ffe9ea')}${T(i * 10, -42.5, 3.6, A4T[i][0].replace('GND2', 'GND'), '#ffe9ea')}`).join('')}
      <rect x="24" y="-36" width="22" height="22" rx="1" fill="#1d1d1f"/><rect x="27" y="-33" width="16" height="16" fill="#8a9096"/><circle cx="60" cy="-25" r="5" fill="#d9dde2" stroke="#777"/><path d="M57,-25 h6" stroke="#444"/>${T(10, -24, 5.5, 'A4988', '#fff', ' font-weight="700"')}${T(10, -17, 4, v && v.on !== undefined ? (v.on ? 'on' : 'off') : 'driver', '#ffc9cc')}`,
  });
})(window.WB);
