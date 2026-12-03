'use strict';
// Logic gate simulator (2.x): ideal digital parts drawn as standard (ANSI) symbols, wired like
// any other part and mixable with an Arduino, 74HC chips and the logic analyzer.
//  - Every output is an ideal source: 5 V for 1, 0 V for 0 (20 Ω), referred to the circuit's
//    ground; every input reads 1 above 2.5 V (so 3.3 V and 5 V boards both drive them) and
//    is ideal (draws no current; left open it reads 0).
//  - Gates: AND, OR, NOT, NAND, NOR, XOR, XNOR, buffer (2–4 inputs). Inputs: a switch (click it
//    while running) and a clock (0.5–10 Hz). Output: a lamp. Flip-flops: D, JK, T (rising
//    edge). Blocks: half / full adder, 4-to-1 multiplexer, 4-bit counter, BCD → 7-segment
//    decoder and a hex display.
//  - Gate outputs are worked out while the solver iterates (upd); flip-flops and counters act
//    on the rising clock edge once per solved point (commit), like the 74HC595.
// WB.Logic.truthTable / WB.Logic.expressions and the Truth table window are at the end.
(function (WB) {
  const VL = 5, TH = 2.5;
  const LEG = WB.LEG;
  const INK = '#1d2330', PAPER = '#fffdf6', ON = '#16a34a', OFF = '#9aa3ad';
  const T = (x, y, s, txt, fill, extra) => `<text x="${x}" y="${y}" font-size="${s}" text-anchor="middle" fill="${fill}" font-family="sans-serif"${extra || ''}>${txt}</text>`;
  const esc = (s) => WB.esc(String(s));

  // input level of pin (true = 1)
  const lvl = (v, c, pin) => { const n = c.n(pin); return n > 0 ? v(n) > TH : false; };
  // an ideal logic output driven by fn(v) -> boolean
  function outEl(c, pin, fn) {
    const e = { t: 'V', a: c.n(pin), b: 0, v: 0, r: 20 };
    e.upd = (v) => { const nv = fn(v) ? VL : 0; if (nv === e.v) return false; e.v = nv; return true; };
    return e;
  }
  // shown levels of some pins (for colouring the pin stubs)
  const levels = (c, pins) => Object.fromEntries(pins.map((p) => [p, c.V(p) > TH]));
  const stub = (x1, y1, x2, y2, on) => `<path d="M${x1},${y1} L${x2},${y2}" stroke="${on ? ON : OFF}" stroke-width="2.2" stroke-linecap="round"/>`;

  // ---------------------------------------------------------------- gates
  const GATE = {
    AND: { f: (a) => a.every(Boolean) }, NAND: { f: (a) => !a.every(Boolean), inv: true },
    OR: { f: (a) => a.some(Boolean) }, NOR: { f: (a) => !a.some(Boolean), inv: true },
    XOR: { f: (a) => a.filter(Boolean).length % 2 === 1 }, XNOR: { f: (a) => a.filter(Boolean).length % 2 === 0, inv: true },
    NOT: { f: (a) => !a[0], inv: true, one: true }, BUF: { f: (a) => !!a[0], one: true },
  };
  WB.LOGIC_GATES = GATE;
  const nIn = (p) => (GATE[p.type] || GATE.AND).one ? 1 : WB.clamp(+p.inputs || 2, 2, 4);
  const inY = (n) => (n === 1 ? [0] : n === 2 ? [-10, 10] : n === 3 ? [-20, 0, 20] : [-30, -10, 10, 30]);
  WB.defPart('gate', {
    label: 'Logic gate', category: 'Logic', prefix: 'G', dynamic: true,
    defaults: { type: 'AND', inputs: 2 },
    pins: (p) => {
      const n = nIn(p), names = ['A', 'B', 'C', 'D'];
      return inY(n).map((y, i) => ({ id: names[i], label: 'Input ' + names[i], x: 0, y })).concat([{ id: 'Y', label: 'Output Y', x: 60, y: 0 }]);
    },
    bbox: (p) => { const h = Math.max(20, nIn(p) * 10 + 4); return [-2, -h - 2, 64, 2 * h + 4]; },
    summary: (p) => `${p.props.type || 'AND'}${(GATE[p.props.type] || {}).one ? '' : ', ' + nIn(p.props) + ' inputs'}`,
    inspector: [
      { key: 'type', label: 'Gate', type: 'select', options: ['AND', 'OR', 'NOT', 'NAND', 'NOR', 'XOR', 'XNOR', 'BUF'].map((k) => [k, k === 'BUF' ? 'BUF (buffer)' : k]) },
      { key: 'inputs', label: 'Inputs', type: 'select', options: [[2, '2'], [3, '3'], [4, '4']] },
    ],
    elements(c) {
      const g = GATE[c.props.type] || GATE.AND, names = ['A', 'B', 'C', 'D'].slice(0, nIn(c.props));
      return [outEl(c, 'Y', (v) => g.f(names.map((p) => lvl(v, c, p))))];
    },
    visualize(c) {
      const names = ['A', 'B', 'C', 'D'].slice(0, nIn(c.props));
      return levels(c, names.concat(['Y']));
    },
    render(part, v) {
      const p = part.props || {};
      const type = GATE[p.type] ? p.type : 'AND', g = GATE[type], n = nIn(p);
      const h = Math.max(20, n * 10 + 4);
      const ys = inY(n);
      let body;
      if (g.one) body = `<path d="M14,-15 L46,0 L14,15 Z" fill="${PAPER}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>`;
      else if (type === 'AND' || type === 'NAND') body = `<path d="M14,${-h} H30 A${h},${h} 0 0 1 30,${h} H14 Z" fill="${PAPER}" stroke="${INK}" stroke-width="2"/>`;
      else {
        const x0 = type.endsWith('OR') && type.startsWith('X') ? 16 : 12;
        body = `<path d="M${x0},${-h} Q${x0 + 22},${-h} 50,0 Q${x0 + 22},${h} ${x0},${h} Q${x0 + 10},0 ${x0},${-h} Z" fill="${PAPER}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>`;
        if (type.startsWith('X')) body += `<path d="M10,${-h} Q20,0 10,${h}" fill="none" stroke="${INK}" stroke-width="2"/>`;
      }
      const ox = g.one ? 46 : type.includes('AND') ? 30 + h : 50;
      const bubble = g.inv ? `<circle cx="${ox + 4}" cy="0" r="4" fill="${PAPER}" stroke="${INK}" stroke-width="2"/>` : '';
      const names = ['A', 'B', 'C', 'D'];
      // input stubs run to the body's left edge (an OR's edge is curved)
      const edge = (y) => (g.one ? 14 : type.includes('AND') ? 14 : (type.startsWith('X') ? 16 : 12) + 10 * (1 - (y / h) * (y / h)) * 0.5);
      const ins = ys.map((y, i) => stub(0, y, edge(y), y, v && v[names[i]])).join('');
      return `${ins}${body}${bubble}${stub(g.inv ? ox + 8 : ox, 0, 60, 0, v && v.Y)}
        ${T(g.one ? 26 : 26, 3, 7, type === 'BUF' ? '' : type, '#5b6472', ' font-weight="700"')}`;
    },
  });

  // ---------------------------------------------------------------- input switch, clock, lamp
  WB.defPart('logicin', {
    label: 'Logic input (switch)', category: 'Logic', prefix: 'IN', dynamic: true, interact: 'toggle',
    defaults: { on: false, label: 'A' },
    pins: () => [{ id: 'Y', label: 'Output (1 = 5 V)', x: 40, y: 0 }],
    bbox: () => [-2, -16, 44, 32],
    summary: (p) => `${p.props.label || ''} = ${p.props.on ? 1 : 0}`,
    inspector: [{ key: 'label', label: 'Name (truth table)', type: 'text' }],
    elements: (c) => [{ t: 'V', a: c.n('Y'), b: 0, v: c.props.on ? VL : 0, r: 20 }],
    visualize: (c) => ({ on: !!c.props.on }),
    render(p) {
      const on = !!p.props.on;
      return `<rect x="0" y="-14" width="30" height="28" rx="4" fill="${on ? '#e8f7ee' : '#f1f3f5'}" stroke="${INK}" stroke-width="1.6"/>
        <rect x="5" y="-6" width="20" height="12" rx="6" fill="${on ? ON : '#c3c9d0'}"/><circle cx="${on ? 19 : 11}" cy="0" r="5" fill="#fff" stroke="#888"/>
        ${stub(30, 0, 40, 0, on)}${T(15, -17, 8, esc(p.props.label || ''), INK, ' font-weight="700"')}${T(15, 23, 7, on ? '1' : '0', on ? ON : '#6b7280', ' font-weight="700"')}`;
    },
  });
  WB.defPart('clock', {
    label: 'Clock (square wave)', category: 'Logic', prefix: 'CLK', dynamic: true, ticking: true,
    defaults: { hz: 1, label: 'CLK' },
    pins: () => [{ id: 'Y', label: 'Clock output', x: 40, y: 0 }],
    bbox: () => [-2, -16, 44, 32],
    summary: (p) => `${p.props.hz} Hz`,
    inspector: [{ key: 'hz', label: 'Frequency', type: 'select', options: [[0.5, '0.5 Hz'], [1, '1 Hz'], [2, '2 Hz'], [5, '5 Hz'], [10, '10 Hz']] }, { key: 'label', label: 'Name', type: 'text' }],
    // high for the first half of each period, from the start of the run (simulation time)
    elements(c) {
      const t = c.sim && c.sim.clock ? c.sim.clock : 0, f = +c.props.hz || 1;
      const hi = Math.floor(t * f * 2) % 2 === 0;
      return [{ t: 'V', a: c.n('Y'), b: 0, v: hi ? VL : 0, r: 20, tag: 'clock' }];
    },
    visualize: (c) => ({ on: c.V('Y') > TH }),
    render(p, v) {
      const on = v && v.on;
      return `<rect x="0" y="-14" width="30" height="28" rx="4" fill="#f1f3f5" stroke="${INK}" stroke-width="1.6"/>
        <path d="M4,5 H9 V-5 H15 V5 H21 V-5 H26" fill="none" stroke="${on ? ON : '#6b7280'}" stroke-width="1.8"/>
        ${stub(30, 0, 40, 0, on)}${T(15, -17, 7, esc(p.props.label || 'CLK'), INK, ' font-weight="700"')}${T(15, 23, 6.5, (p.props.hz || 1) + ' Hz', '#6b7280')}`;
    },
  });
  WB.defPart('logicout', {
    label: 'Logic output (lamp)', category: 'Logic', prefix: 'OUT', dynamic: true,
    defaults: { label: 'Y' },
    pins: () => [{ id: 'A', label: 'Input', x: 0, y: 0 }],
    bbox: () => [-2, -16, 44, 32],
    summary: (p) => p.props.label || '',
    inspector: [{ key: 'label', label: 'Name (truth table)', type: 'text' }],
    elements: (c) => [{ t: 'R', a: c.n('A'), b: 0, r: 1e7 }], // an ideal input (10 MΩ keeps the net defined)
    visualize: (c) => ({ on: c.V('A') > TH }),
    dblclick: (part, app) => WB.Logic.open(app),
    render(p, v) {
      const on = v && v.on;
      return `${stub(0, 0, 12, 0, on)}<circle cx="24" cy="0" r="12" fill="${on ? '#ff3b30' : '#5a1f1c'}" stroke="${INK}" stroke-width="1.6"/>
        ${on ? `<circle cx="24" cy="0" r="17" fill="#ff3b30" opacity=".25"/>` : ''}<circle cx="20" cy="-4" r="3" fill="#fff" opacity="${on ? 0.7 : 0.25}"/>
        ${T(24, -17, 8, esc(p.props.label || ''), INK, ' font-weight="700"')}${T(24, 25, 7, on ? '1' : '0', on ? '#d92d20' : '#6b7280', ' font-weight="700"')}`;
    },
  });

  // ---------------------------------------------------------------- blocks (box symbols)
  // A box with inputs on the left and outputs on the right, 20 px apart.
  function boxPins(ins, outs) {
    const n = Math.max(ins.length, outs.length), y0 = -((n - 1) * 20) / 2;
    return ins.map((id, i) => ({ id, label: 'Input ' + id, x: 0, y: y0 + i * 20 + ((n - ins.length) * 10) }))
      .concat(outs.map((id, i) => ({ id, label: 'Output ' + id, x: 70, y: y0 + i * 20 + ((n - outs.length) * 10) })));
  }
  function boxRender(title, ins, outs, v, extra) {
    const pins = boxPins(ins, outs), n = Math.max(ins.length, outs.length), h = n * 10 + 6;
    let s = `<rect x="12" y="${-h}" width="46" height="${2 * h}" rx="3" fill="${PAPER}" stroke="${INK}" stroke-width="1.8"/>`;
    for (const p of pins) {
      const left = p.x === 0, on = v && v[p.id];
      s += left ? stub(0, p.y, 12, p.y, on) : stub(58, p.y, 70, p.y, on);
      const lab = p.id.endsWith('_') ? p.id.slice(0, -1) + '̅' : p.id; // Q_ is Q̅
      s += `<text x="${left ? 15 : 55}" y="${p.y + 2.6}" font-size="7" text-anchor="${left ? 'start' : 'end'}" fill="${INK}" font-family="sans-serif">${lab === 'CLK' ? '▷' : esc(lab)}</text>`;
    }
    return s + T(35, -h - 4, 7, title, '#5b6472', ' font-weight="700"') + (extra || '');
  }
  function block(type, label, ins, outs, opts) {
    WB.defPart(type, Object.assign({
      label, category: 'Logic', prefix: opts.prefix || 'U', dynamic: true,
      pins: () => boxPins(ins, outs),
      bbox: () => { const h = Math.max(ins.length, outs.length) * 10 + 16; return [-2, -h, 74, 2 * h]; },
      visualize: (c) => Object.assign(levels(c, ins.concat(outs)), opts.vis ? opts.vis(c) : {}, { again: !!c.state.fresh && !(c.state.fresh = false) }),
      render: (p, v) => boxRender(opts.title || label, ins, outs, v, opts.extra ? opts.extra(p, v) : ''),
    }, opts.def));
  }
  // rising-edge helper for clocked blocks: on an edge calls step(v) (state changes), marks fresh
  function edge(c, el, clkPin, step) {
    const st = c.state;
    el.commit = (v) => {
      const k = lvl(v, c, clkPin);
      if (k && st.pk === false) { step(v); st.fresh = true; }
      st.pk = k;
    };
  }
  const bit = (x, i) => !!((x >> i) & 1);

  block('halfadder', 'Half adder', ['A', 'B'], ['S', 'C'], { title: 'HALF ADD', def: {
    summary: () => 'S = A ⊕ B, C = A · B',
    elements: (c) => [outEl(c, 'S', (v) => lvl(v, c, 'A') !== lvl(v, c, 'B')), outEl(c, 'C', (v) => lvl(v, c, 'A') && lvl(v, c, 'B'))],
  } });
  block('fulladder', 'Full adder', ['A', 'B', 'Cin'], ['S', 'Cout'], { title: 'FULL ADD', def: {
    summary: () => 'S = A ⊕ B ⊕ Cin, Cout = majority',
    elements(c) {
      const n = (v) => lvl(v, c, 'A') + lvl(v, c, 'B') + lvl(v, c, 'Cin');
      return [outEl(c, 'S', (v) => n(v) % 2 === 1), outEl(c, 'Cout', (v) => n(v) >= 2)];
    },
  } });
  block('mux4', 'Multiplexer 4-to-1', ['D0', 'D1', 'D2', 'D3', 'S0', 'S1'], ['Y'], { title: 'MUX 4:1', def: {
    summary: () => 'Y = D[S1 S0]',
    elements: (c) => [outEl(c, 'Y', (v) => lvl(v, c, 'D' + ((lvl(v, c, 'S1') ? 2 : 0) + (lvl(v, c, 'S0') ? 1 : 0))))],
  } });
  block('dff', 'D flip-flop', ['D', 'CLK'], ['Q', 'Q_'], { prefix: 'FF', title: 'D FF', def: {
    clocked: true, summary: () => 'Q takes D on the rising clock edge',
    elements(c) {
      const st = c.state; st.q = !!st.q;
      const q = outEl(c, 'Q', () => st.q), nq = outEl(c, 'Q_', () => !st.q);
      edge(c, q, 'CLK', (v) => { st.q = lvl(v, c, 'D'); });
      return [q, nq];
    },
  } });
  block('jkff', 'JK flip-flop', ['J', 'CLK', 'K'], ['Q', 'Q_'], { prefix: 'FF', title: 'JK FF', def: {
    clocked: true, summary: () => 'J=K=1 toggles on the rising edge',
    elements(c) {
      const st = c.state; st.q = !!st.q;
      const q = outEl(c, 'Q', () => st.q), nq = outEl(c, 'Q_', () => !st.q);
      edge(c, q, 'CLK', (v) => { const j = lvl(v, c, 'J'), k = lvl(v, c, 'K'); st.q = j && k ? !st.q : j ? true : k ? false : st.q; });
      return [q, nq];
    },
  } });
  block('tff', 'T flip-flop', ['T', 'CLK'], ['Q', 'Q_'], { prefix: 'FF', title: 'T FF', def: {
    clocked: true, summary: () => 'T=1 toggles on the rising edge',
    elements(c) {
      const st = c.state; st.q = !!st.q;
      const q = outEl(c, 'Q', () => st.q), nq = outEl(c, 'Q_', () => !st.q);
      edge(c, q, 'CLK', (v) => { if (lvl(v, c, 'T')) st.q = !st.q; });
      return [q, nq];
    },
  } });
  block('counter4', '4-bit counter', ['CLK', 'CLR'], ['Q0', 'Q1', 'Q2', 'Q3'], { title: 'COUNT 4', vis: (c) => ({ n: c.state.n || 0 }), extra: (p, v) => T(35, 4, 9, v && v.n !== undefined ? String(v.n) : '0', '#5b6472', ' font-weight="700"'), def: {
    clocked: true, summary: () => 'counts 0–15 on rising edges; CLR = 1 resets',
    elements(c) {
      const st = c.state; st.n = st.n || 0;
      const outs = [0, 1, 2, 3].map((i) => outEl(c, 'Q' + i, () => bit(st.n, i)));
      outs[0].commit = (v) => {
        const k = lvl(v, c, 'CLK');
        if (lvl(v, c, 'CLR')) { if (st.n) { st.n = 0; st.fresh = true; } }
        else if (k && st.pk === false) { st.n = (st.n + 1) & 15; st.fresh = true; }
        st.pk = k;
      };
      return outs;
    },
  } });
  // BCD -> 7 segments (a..g, active high, common cathode); 10..15 show A b C d E F
  const SEG7 = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f, 0x77, 0x7c, 0x39, 0x5e, 0x79, 0x71];
  WB.SEG7 = SEG7;
  const val4 = (v, c, pins) => pins.reduce((a, p, i) => a | (lvl(v, c, p) ? 1 << i : 0), 0);
  block('seg7dec', 'BCD to 7-segment decoder', ['A', 'B', 'C', 'D'], ['a', 'b', 'c', 'd', 'e', 'f', 'g'], { title: '7-SEG DEC', def: {
    summary: () => 'A = 1, B = 2, C = 4, D = 8 → segments a–g (1 = on); add a resistor per segment for real LEDs',
    elements: (c) => 'abcdefg'.split('').map((s, i) => outEl(c, s, (v) => bit(SEG7[val4(v, c, ['A', 'B', 'C', 'D'])], i))),
  } });
  // a hex display that reads 4 logic inputs (1, 2, 4, 8) directly, like Logisim's
  WB.defPart('hexdisplay', {
    label: 'Hex display (4 inputs)', category: 'Logic', prefix: 'HEX', dynamic: true,
    pins: () => ['1', '2', '4', '8'].map((id, i) => ({ id, label: 'Input ' + id, x: i * 10, y: 0 })),
    bbox: () => [-6, -66, 42, 68],
    summary: () => 'shows 0–F from inputs 1, 2, 4, 8',
    elements: (c) => ['1', '2', '4', '8'].map((p) => ({ t: 'R', a: c.n(p), b: 0, r: 1e7 })),
    visualize: (c) => ({ n: ['1', '2', '4', '8'].reduce((a, p, i) => a | (c.V(p) > TH ? 1 << i : 0), 0) }),
    render(p, v) {
      const m = SEG7[(v && v.n) || 0], on = (i) => (v && v.n !== undefined && (m >> i) & 1 ? '#ff3b30' : '#3a1513');
      const seg = [[6, 0, 18, 0], [24, 3, 24, 21], [24, 27, 24, 45], [6, 48, 18, 48], [0, 27, 0, 45], [0, 3, 0, 21], [6, 24, 18, 24]];
      let s = `${['1', '2', '4', '8'].map((id, i) => `<path d="M${i * 10},0 V-8" ${LEG}/>`).join('')}<rect x="-4" y="-64" width="38" height="56" rx="3" fill="#1b1b1d" stroke="#000"/>`;
      seg.forEach(([x1, y1, x2, y2], i) => { s += `<path d="M${x1 + 3},${y1 - 58} L${x2 + 3},${y2 - 58}" stroke="${on(i)}" stroke-width="4" stroke-linecap="round"/>`; });
      return s + T(15, -1.5, 4.5, '1  2  4  8', '#aaa');
    },
  });

  // ---------------------------------------------------------------- truth table & expressions
  const L = (WB.Logic = {});
  // Inputs = logic input switches (by name), outputs = logic output lamps (by name).
  // Each combination is simulated with a fresh state (flip-flops start at 0).
  L.truthTable = function (app) {
    const P = app.project;
    const ins = P.parts.filter((p) => p.type === 'logicin').sort((a, b) => String(a.props.label || a.name).localeCompare(String(b.props.label || b.name), undefined, { numeric: true }));
    const outs = P.parts.filter((p) => p.type === 'logicout').sort((a, b) => String(a.props.label || a.name).localeCompare(String(b.props.label || b.name), undefined, { numeric: true }));
    const res = { inputs: ins.map((p) => String(p.props.label || p.name)), outputs: outs.map((p) => String(p.props.label || p.name)), rows: [], sequential: P.parts.some((p) => WB.PARTS[p.type] && WB.PARTS[p.type].clocked && WB.PARTS[p.type].category === 'Logic'), error: null };
    if (!ins.length || !outs.length) { res.error = 'Add logic input switches (inputs) and logic output lamps (outputs) to make a truth table.'; return res; }
    if (ins.length > 8) { res.error = 'At most 8 inputs (256 rows).'; return res; }
    const saved = ins.map((p) => p.props.on);
    const topo = WB.Circuit.build(P);
    try {
      for (let k = 0; k < 1 << ins.length; k++) {
        // the first input is the most significant bit, as in textbooks
        ins.forEach((p, i) => { p.props.on = !!((k >> (ins.length - 1 - i)) & 1); });
        const sim = { pins: {}, partState: {}, warned: new Set(), clock: 0, analog: null };
        const r = WB.Circuit.solve(topo, P, sim, {});
        res.rows.push({ in: ins.map((p) => (p.props.on ? 1 : 0)), out: outs.map((p) => (r.vis[p.id] && r.vis[p.id].on ? 1 : 0)) });
      }
    } finally {
      ins.forEach((p, i) => { p.props.on = saved[i]; });
    }
    return res;
  };

  // Quine–McCluskey: minimal sum of products for the rows where an output is 1.
  // Returns terms as strings over {0, 1, -} (one char per input).
  function minimise(n, ones) {
    if (!ones.length) return [];
    if (ones.length === 1 << n) return ['-'.repeat(n)];
    const bin = (m) => m.toString(2).padStart(n, '0');
    let groups = ones.map((m) => ({ t: bin(m), ms: [m] }));
    const primes = [];
    while (groups.length) {
      const next = new Map(), used = new Set();
      for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) {
        const a = groups[i].t, b = groups[j].t;
        let diff = -1, cnt = 0;
        for (let k = 0; k < n; k++) if (a[k] !== b[k]) { cnt++; diff = k; }
        if (cnt !== 1 || a[diff] === '-' || b[diff] === '-') continue;
        const t = a.slice(0, diff) + '-' + a.slice(diff + 1);
        used.add(i); used.add(j);
        if (!next.has(t)) next.set(t, { t, ms: [...new Set(groups[i].ms.concat(groups[j].ms))] });
      }
      groups.forEach((g, i) => { if (!used.has(i) && !primes.some((p) => p.t === g.t)) primes.push(g); });
      groups = [...next.values()];
    }
    // cover: essential primes first, then the prime covering the most remaining minterms
    const left = new Set(ones), chosen = [];
    for (const m of ones) {
      const cov = primes.filter((p) => p.ms.includes(m));
      if (cov.length === 1 && !chosen.includes(cov[0])) chosen.push(cov[0]);
    }
    chosen.forEach((p) => p.ms.forEach((m) => left.delete(m)));
    while (left.size) {
      let best = null, bc = -1;
      for (const p of primes) { const c = p.ms.filter((m) => left.has(m)).length; if (c > bc || (c === bc && best && p.t.split('-').length > best.t.split('-').length)) { best = p; bc = c; } }
      chosen.push(best);
      best.ms.forEach((m) => left.delete(m));
    }
    return chosen.map((p) => p.t);
  }
  L.minimise = minimise;
  // Expression text: A·B + A̅·C (overline = NOT); also a plain form A*B + !A*C for copying.
  L.expressions = function (tt) {
    const n = tt.inputs.length;
    const name = (s) => (/^[A-Za-z_]\w*$/.test(s) ? s : '(' + s + ')');
    return tt.outputs.map((out, o) => {
      const ones = [];
      tt.rows.forEach((r, k) => { if (r.out[o]) ones.push(k); });
      const terms = minimise(n, ones);
      const fmt = (neg, and, or, zero, one) => {
        if (!terms.length) return zero;
        if (terms.length === 1 && /^-+$/.test(terms[0])) return one;
        return terms.map((t) => t.split('').map((ch, i) => (ch === '-' ? null : ch === '1' ? name(tt.inputs[i]) : neg(name(tt.inputs[i])))).filter(Boolean).join(and)).join(or);
      };
      return {
        out,
        pretty: fmt((x) => x.split('').map((ch) => ch + '̅').join(''), '·', ' + ', '0', '1'),
        plain: fmt((x) => '!' + x, '*', ' + ', '0', '1'),
        minterms: ones,
      };
    });
  };
  L.csv = function (tt) {
    const lines = [tt.inputs.concat(tt.outputs).join(',')];
    for (const r of tt.rows) lines.push(r.in.concat(r.out).join(','));
    return lines.join('\n') + '\n';
  };

  // ---------------- window
  L.open = function (app) {
    let w = document.getElementById('tt-wrap');
    if (!w) {
      w = document.createElement('div');
      w.id = 'tt-wrap';
      w.className = 'float-win';
      w.tabIndex = -1;
      w.setAttribute('role', 'dialog');
      w.setAttribute('aria-label', 'Truth table');
      w.innerHTML = `<div class="fw-head" title="Drag to move"><span class="fw-title">🔣 Truth table</span><span class="grow"></span>
        <button data-tt="refresh" title="Work the table out again">↻ Refresh</button><button data-tt="csv" title="Save the table as CSV">CSV</button>
        <button class="fw-close" data-tt="close" title="Close (Esc)" aria-label="Close">✕</button></div><div class="tt-body"></div>`;
      document.body.appendChild(w);
      w.addEventListener('click', (e) => {
        const b = e.target.closest('[data-tt]');
        if (!b) return;
        if (b.dataset.tt === 'close') w.hidden = true;
        else if (b.dataset.tt === 'refresh') L.fill(app);
        else if (b.dataset.tt === 'csv') {
          if (!L.last || !L.last.rows.length) return;
          const base = (app.docName || 'logic').replace(/[\\/:*?"<>|]+/g, '_');
          app.saveAs(base + ' - truth table.csv', new Blob([L.csv(L.last)], { type: 'text/csv' }), 'CSV (comma-separated values)', ['csv']);
        }
      });
      // drag by the title bar
      const head = w.querySelector('.fw-head');
      let d = null;
      head.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) return; const r = w.getBoundingClientRect(); d = { dx: e.clientX - r.left, dy: e.clientY - r.top }; try { head.setPointerCapture(e.pointerId); } catch (er) { /* fine */ } e.preventDefault(); });
      head.addEventListener('pointermove', (e) => { if (!d) return; Object.assign(w.style, { left: Math.max(0, e.clientX - d.dx) + 'px', top: Math.max(0, e.clientY - d.dy) + 'px', right: 'auto', bottom: 'auto' }); });
      head.addEventListener('pointerup', () => { d = null; });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !w.hidden && w.contains(document.activeElement)) w.hidden = true; });
    }
    w.hidden = false;
    try { w.focus({ preventScroll: true }); } catch (e) { /* older browsers */ }
    L.fill(app);
  };
  L.fill = function (app) {
    const w = document.getElementById('tt-wrap');
    if (!w) return;
    const tt = (L.last = L.truthTable(app));
    const body = w.querySelector('.tt-body');
    if (tt.error) { body.innerHTML = `<p class="tt-msg">${esc(tt.error)}</p>`; return; }
    const ex = L.expressions(tt);
    let h = '';
    if (tt.sequential) h += `<p class="tt-msg">This circuit has flip-flops or a counter: the table shows the outputs with every flip-flop at 0 (each row starts fresh), not the sequence over time — use the logic analyzer for that.</p>`;
    h += '<div class="tt-expr">' + ex.map((e) => `<div><b>${esc(e.out)}</b> = <span title="${esc(e.plain)}">${esc(e.pretty)}</span></div>`).join('') + '</div>';
    h += '<p class="tt-note">Simplified sum of products (Quine–McCluskey); a bar over a name means NOT. Point at an expression for a plain-text form.</p>';
    h += '<table><thead><tr>' + tt.inputs.map((n) => `<th>${esc(n)}</th>`).join('') + '<th class="tt-sep"></th>' + tt.outputs.map((n) => `<th class="tt-out">${esc(n)}</th>`).join('') + '</tr></thead><tbody>';
    for (const r of tt.rows) h += '<tr>' + r.in.map((b) => `<td>${b}</td>`).join('') + '<td class="tt-sep"></td>' + r.out.map((b) => `<td class="tt-out${b ? ' one' : ''}">${b}</td>`).join('') + '</tr>';
    body.innerHTML = h + '</tbody></table>';
  };
})(window.WB);
