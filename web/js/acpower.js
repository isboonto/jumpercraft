'use strict';
// AC power (1.1): sources, loads and meters for teaching AC circuits, power factor and
// three-phase systems.
//  - Sources: single-phase (V rms, Hz, phase) and three-phase (line voltage, Hz, phase
//    sequence; L1 0°, L2 −120°, L3 +120°). Their N is earthed, like the mains neutral.
//  - Loads are rated at a voltage and frequency: P (W) and power factor (lagging = inductive,
//    leading = capacitive) give a series R + X with |Z| = V²/S and R = |Z|·PF, so at the
//    rated voltage the load takes exactly that P and Q = P·tan φ. Motors are the same with PF 0.8–0.85
//    lagging. A power-factor correction capacitor takes Q (var) at its rated voltage.
//  - Three-phase loads / motors in star (Y, per phase between the line and N) or delta (Δ,
//    between lines), balanced or unbalanced.
//  - Transformer: ideal (Vs = n·Vp, Ip = n·Is) — it passes DC too, unlike a real one.
//  - Current probe: Vout = sensitivity × I (for the oscilloscope / data plotter).
//  - Meters (wattmeter, three-phase analyzer, phasor diagram) measure through 1 mΩ current
//    shunts and high-impedance voltage inputs; the app records their pins sample by sample
//    (def.probePins) and they compute rms, power and phase over whole periods of the supply
//    frequency (DFT for phase angles).
(function (WB) {
  const LEG = WB.LEG;
  const SQ2 = Math.SQRT2, SQ3 = Math.sqrt(3);
  const T = (x, y, s, txt, fill, extra) => `<text x="${x}" y="${y}" font-size="${s}" text-anchor="middle" fill="${fill}" font-family="sans-serif"${extra || ''}>${txt}</text>`;
  const legs = (xs, y0, y1) => xs.map((x) => `<path d="M${x},${y0} V${y1}" ${LEG}/>`).join('');
  const num = (v, d) => (Number.isFinite(+v) ? +v : d);
  const SHUNT = 0.001, R_INT = 0.01;
  const fmt = (v, unit, dig) => {
    const a = Math.abs(v);
    if (!Number.isFinite(v)) return '—';
    if (a < 1e-6) return (0).toFixed(dig === undefined ? 2 : dig) + ' ' + unit;
    if (a >= 1e6) return (v / 1e6).toFixed(2) + ' M' + unit;
    if (a >= 1e3) return (v / 1e3).toFixed(a >= 1e4 ? 1 : 2) + ' k' + unit;
    if (a >= 1 || a === 0) return v.toFixed(dig === undefined ? (a >= 100 ? 1 : 2) : dig) + ' ' + unit;
    if (a >= 1e-3) return (v * 1e3).toFixed(1) + ' m' + unit;
    return (v * 1e6).toFixed(0) + ' µ' + unit;
  };
  WB.fmtAC = fmt;

  // ---------------------------------------------------------------- sources
  // A mains source shorted out: more than a fifth of its short-circuit current (and over 20 A) flows.
  function mainsShort(c) {
    for (const e of c.els) {
      const I = Math.sqrt(e.i2 || 0), isc = e.amp / SQ2 / e.r;
      if (I > 20 && I > isc / 5) { c.warn(`${c.name}: short circuit (about ${+I.toPrecision(2)} A)! A real installation's fuse or circuit breaker would switch off at once.`); break; }
    }
    return {};
  }
  WB.defPart('acsource', {
    label: 'AC source (single-phase)', category: 'AC power', prefix: 'V',
    groundPins: ['N'],
    defaults: { vrms: 230, freq: 50, phase: 0 },
    pins: () => [{ id: 'L', label: 'L (line)', x: 0, y: 0 }, { id: 'N', label: 'N (neutral, earthed)', x: 30, y: 0, kind: 'gnd' }],
    bbox: () => [-14, -58, 58, 61],
    summary: (p) => `${num(p.props.vrms, 230)} V rms, ${num(p.props.freq, 50)} Hz${num(p.props.phase, 0) ? ', ' + p.props.phase + '°' : ''}`,
    inspector: [
      { key: 'vrms', label: 'Voltage (V rms)', type: 'number', step: 'any' },
      { key: 'freq', label: 'Frequency (Hz)', type: 'select', options: [[50, '50 Hz'], [60, '60 Hz'], [400, '400 Hz'], [1000, '1 kHz']] },
      { key: 'phase', label: 'Phase angle (°)', type: 'number', step: 'any', allowZero: true },
    ],
    elements: (c) => [{ t: 'V', a: c.n('L'), b: c.n('N'), v: 0, r: 0.05, shape: 1, freq: num(c.props.freq, 50), amp: num(c.props.vrms, 230) * SQ2, ph: num(c.props.phase, 0) }],
    visualize: mainsShort,
    render(p) {
      return `${legs([0, 30], 0, -10)}<rect x="-12" y="-56" width="54" height="46" rx="5" fill="#2b3442" stroke="#151a22"/>
        <circle cx="15" cy="-38" r="12" fill="#fff" stroke="#151a22" stroke-width="1.2"/><path d="M6,-38 q4.5,-9 9,0 t9,0" fill="none" stroke="#151a22" stroke-width="1.6"/>
        ${T(15, -18, 6.5, `${num(p.props.vrms, 230)} V ~ ${num(p.props.freq, 50)} Hz`, '#e6ebf2', ' font-weight="700"')}
        ${T(0, -12.5, 5, 'L', '#ffb3b3', ' font-weight="700"')}${T(30, -12.5, 5, 'N', '#b3d4ff', ' font-weight="700"')}`;
    },
  });
  WB.defPart('ac3phase', {
    label: 'Three-phase source', category: 'AC power', prefix: 'V',
    groundPins: ['N'],
    defaults: { vline: 400, freq: 50, seq: 'abc' },
    pins: () => [{ id: 'L1', label: 'L1 (0°)', x: 0, y: 0 }, { id: 'L2', label: 'L2 (−120°)', x: 40, y: 0 }, { id: 'L3', label: 'L3 (+120°)', x: 80, y: 0 }, { id: 'N', label: 'N (neutral, earthed)', x: 120, y: 0, kind: 'gnd' }],
    bbox: () => [-18, -106, 156, 109],
    summary: (p) => `${num(p.props.vline, 400)} V line (${Math.round(num(p.props.vline, 400) / SQ3)} V phase), ${num(p.props.freq, 50)} Hz, ${p.props.seq === 'acb' ? 'L1-L3-L2' : 'L1-L2-L3'}`,
    inspector: [
      { key: 'vline', label: 'Line voltage (V rms, L–L)', type: 'number', step: 'any' },
      { key: 'freq', label: 'Frequency (Hz)', type: 'select', options: [[50, '50 Hz'], [60, '60 Hz']] },
      { key: 'seq', label: 'Phase sequence', type: 'select', options: [['abc', 'L1 → L2 → L3 (positive)'], ['acb', 'L1 → L3 → L2 (negative)']] },
    ],
    elements(c) {
      const vph = num(c.props.vline, 400) / SQ3, f = num(c.props.freq, 50), rev = c.props.seq === 'acb';
      const ph = rev ? [0, 120, 240] : [0, 240, 120];
      return ['L1', 'L2', 'L3'].map((L, i) => ({ t: 'V', a: c.n(L), b: c.n('N'), v: 0, r: 0.05, shape: 1, freq: f, amp: vph * SQ2, ph: ph[i] }));
    },
    visualize: mainsShort,
    render(p) {
      const cols = ['#c97b2a', '#2b2b2b', '#8a8f96'];
      return `${legs([0, 40, 80, 120], 0, -12)}<rect x="-16" y="-104" width="152" height="92" rx="7" fill="#2b3442" stroke="#151a22" stroke-width="1.4"/>
        ${T(60, -92, 7, 'THREE-PHASE SUPPLY', '#9fb0c4', ' font-weight="700" letter-spacing=".6"')}
        ${[0, 1, 2].map((k) => `<circle cx="${20 + k * 40}" cy="-65" r="15" fill="#fff" stroke="${cols[k]}" stroke-width="3"/><path d="M${9 + k * 40},-65 q5.5,-11 11,0 t11,0" fill="none" stroke="#151a22" stroke-width="1.8"/>`).join('')}
        ${T(60, -34, 9.5, `3~ ${num(p.props.vline, 400)} V  ${num(p.props.freq, 50)} Hz`, '#e6ebf2', ' font-weight="700"')}
        ${['L1', 'L2', 'L3', 'N'].map((t, k) => T(k * 40, -17, 7, t, k === 3 ? '#b3d4ff' : '#ffd9a8', ' font-weight="700"')).join('')}`;
    },
  });

  // ---------------------------------------------------------------- loads
  // The elements of one load branch between a and b, rated at voltage v and frequency f: a
  // series R + L (lagging) or R + C (leading) with |Z| = v²/S, R = |Z|·PF (S = P / PF), so at
  // the rated voltage it takes exactly P and Q = P·tan φ. (A series model settles within a few
  // milliseconds after switch-on; an inductor straight across the supply would keep its
  // switch-on DC offset for seconds.)
  function branch(c, a, b, v, P, pf, kind, f) {
    if (!(P > 0)) return [];
    pf = Math.min(1, Math.max(0.01, pf));
    if (kind === 'unity' || pf >= 0.9999) return [{ t: 'R', a, b, r: (v * v) / P }];
    const S = P / pf, Z = (v * v) / S, R = Z * pf, X = Z * Math.sin(Math.acos(pf)), w = 2 * Math.PI * f, m = c.newNode();
    // each storage element keeps its own state (capacitor voltage / inductor current) between solves
    const st = (c.state.br = c.state.br || {}), key = a + '-' + b, own = st[key] || (st[key] = {});
    return [{ t: 'R', a, b: m, r: R }, kind === 'lead' ? { t: 'C', a: m, b, c: 1 / (w * X), st: own } : { t: 'L', a: m, b, l: X / w, rw: 1e-3, st: own }];
  }
  const PF_OPTS = [['lag', 'Lagging (inductive)'], ['lead', 'Leading (capacitive)'], ['unity', 'Unity (resistive)']];
  const pfText = (p) => (p.props.kind === 'unity' ? 'PF 1' : `PF ${num(p.props.pf, 0.8)} ${p.props.kind === 'lead' ? 'leading' : 'lagging'}`);
  WB.defPart('acload', {
    label: 'AC load (P, power factor)', category: 'AC power', prefix: 'Z',
    defaults: { p: 1000, pf: 0.8, kind: 'lag', vr: 230, fr: 50 },
    pins: () => [{ id: '1', label: 'Terminal 1', x: 0, y: 0 }, { id: '2', label: 'Terminal 2', x: 40, y: 0 }],
    bbox: () => [-8, -44, 56, 47],
    summary: (p) => `${fmt(num(p.props.p, 1000), 'W', 0)}, ${pfText(p)} at ${num(p.props.vr, 230)} V ${num(p.props.fr, 50)} Hz`,
    inspector: [
      { key: 'p', label: 'Real power P (W) at the rated voltage', type: 'number', step: 'any' },
      { key: 'pf', label: 'Power factor (0–1)', type: 'number', step: 'any' },
      { key: 'kind', label: 'Type', type: 'select', options: PF_OPTS },
      { key: 'vr', label: 'Rated voltage (V rms)', type: 'number', step: 'any' },
      { key: 'fr', label: 'Rated frequency (Hz)', type: 'select', options: [[50, '50 Hz'], [60, '60 Hz']] },
    ],
    elements: (c) => branch(c, c.n('1'), c.n('2'), num(c.props.vr, 230), num(c.props.p, 1000), num(c.props.pf, 0.8), c.props.kind || 'lag', num(c.props.fr, 50)),
    render(p) {
      const k = p.props.kind || 'lag';
      return `${legs([0, 40], 0, -8)}<rect x="-6" y="-42" width="52" height="34" rx="3" fill="#e9ecf1" stroke="#39414d"/>
        <rect x="2" y="-35" width="36" height="9" fill="none" stroke="#39414d"/>${k === 'lead' ? `<path d="M19,-23 v6 M22,-23 v6" stroke="#39414d" stroke-width="1.2"/>` : k === 'lag' ? `<path d="M12,-20 q2,-4 4,0 q2,-4 4,0 q2,-4 4,0 q2,-4 4,0" fill="none" stroke="#39414d" stroke-width="1.1"/>` : ''}
        ${T(20, -28.5, 5.5, fmt(num(p.props.p, 1000), 'W', 0), '#1d2330', ' font-weight="700"')}${T(20, -11.5, 4.8, pfText(p), '#39414d')}`;
    },
  });
  WB.defPart('acmotor', {
    label: 'Induction motor (single-phase)', category: 'AC power', prefix: 'M',
    defaults: { p: 750, pf: 0.8, vr: 230, fr: 50 },
    pins: () => [{ id: '1', label: 'Terminal 1', x: 0, y: 0 }, { id: '2', label: 'Terminal 2', x: 40, y: 0 }],
    bbox: () => [-8, -52, 56, 55],
    summary: (p) => `${fmt(num(p.props.p, 750), 'W', 0)} input, PF ${num(p.props.pf, 0.8)} lagging`,
    inspector: [
      { key: 'p', label: 'Input power P (W) at the rated voltage', type: 'number', step: 'any' },
      { key: 'pf', label: 'Power factor (lagging)', type: 'number', step: 'any' },
      { key: 'vr', label: 'Rated voltage (V rms)', type: 'number', step: 'any' },
      { key: 'fr', label: 'Rated frequency (Hz)', type: 'select', options: [[50, '50 Hz'], [60, '60 Hz']] },
    ],
    elements: (c) => branch(c, c.n('1'), c.n('2'), num(c.props.vr, 230), num(c.props.p, 750), num(c.props.pf, 0.8), 'lag', num(c.props.fr, 50)),
    dynamic: true,
    visualize: (c) => ({ on: Math.abs(c.V('1') - c.V('2')) > 1 || (c.els[0] && Math.abs(c.els[0].i2 || 0) > 1e-6) }),
    render(p, v) {
      const spin = v && v.on;
      return `${legs([0, 40], 0, -8)}<rect x="-4" y="-48" width="48" height="38" rx="6" fill="#4a5361" stroke="#1d2330"/>
        ${[0, 1, 2, 3, 4].map((k) => `<path d="M${2 + k * 9},-46 v34" stroke="#3a414c" stroke-width="2"/>`).join('')}
        <circle cx="20" cy="-29" r="11" fill="#d8dde4" stroke="#1d2330"/>${T(20, -25.5, 10, 'M', '#1d2330', ' font-weight="700"')}${T(20, -14, 4.5, '1~', '#1d2330')}
        ${spin ? `<path d="M33,-40 a14,14 0 0 1 0,22" fill="none" stroke="#ffd166" stroke-width="1.4"/><path d="M33,-18 l-3,-1 l3,-3" fill="#ffd166"/>` : ''}
        ${T(20, -50, 5, fmt(num(p.props.p, 750), 'W', 0) + ' · PF ' + num(p.props.pf, 0.8), '#e6ebf2')}`;
    },
  });
  WB.defPart('pfcap', {
    label: 'Power-factor correction capacitor', category: 'AC power', prefix: 'C',
    defaults: { q: 500, vr: 230, fr: 50 },
    pins: () => [{ id: '1', label: 'Terminal 1', x: 0, y: 0 }, { id: '2', label: 'Terminal 2', x: 30, y: 0 }],
    bbox: () => [-8, -48, 46, 51],
    summary: (p) => { const q = num(p.props.q, 500), v = num(p.props.vr, 230), f = num(p.props.fr, 50); return `${fmt(q, 'var', 0)} at ${v} V ${f} Hz = ${(q / (2 * Math.PI * f * v * v) * 1e6).toFixed(1)} µF`; },
    inspector: [
      { key: 'q', label: 'Reactive power Q (var) at the rated voltage', type: 'number', step: 'any' },
      { key: 'vr', label: 'Rated voltage (V rms)', type: 'number', step: 'any' },
      { key: 'fr', label: 'Rated frequency (Hz)', type: 'select', options: [[50, '50 Hz'], [60, '60 Hz']] },
    ],
    elements(c) {
      const q = num(c.props.q, 500), v = num(c.props.vr, 230), f = num(c.props.fr, 50);
      return q > 0 ? [{ t: 'C', a: c.n('1'), b: c.n('2'), c: q / (2 * Math.PI * f * v * v), st: c.state }] : [];
    },
    render(p) {
      return `${legs([0, 30], 0, -8)}<rect x="-4" y="-46" width="38" height="38" rx="4" fill="#9fb4c9" stroke="#33465a"/><rect x="-4" y="-46" width="38" height="8" rx="3" fill="#6e8396"/>
        <path d="M8,-30 v12 M14,-30 v12 M2,-24 h6 M14,-24 h14" stroke="#1d2a38" stroke-width="1.6"/>${T(15, -12, 5, fmt(num(p.props.q, 500), 'var', 0), '#1d2a38', ' font-weight="700"')}`;
    },
  });
  // three-phase load / motor: star (Y) or delta (Δ)
  function load3(c, defPf, kindFixed) {
    const P = num(c.props.p, 3000), pf = num(c.props.pf, defPf), kind = kindFixed || c.props.kind || 'lag', vl = num(c.props.vr, 400), f = num(c.props.fr, 50);
    const unb = c.props.bal === 'unb';
    const Pk = unb ? [num(c.props.p1, 1000), num(c.props.p2, 1000), num(c.props.p3, 1000)] : [P / 3, P / 3, P / 3];
    const L = ['L1', 'L2', 'L3'].map((k) => c.n(k));
    if (c.props.conn === 'D') return [[0, 1], [1, 2], [2, 0]].flatMap(([a, b], i) => branch(c, L[a], L[b], vl, Pk[i], pf, kind, f));
    const star = c.n('N');
    return L.flatMap((a, i) => branch(c, a, star, vl / SQ3, Pk[i], pf, kind, f));
  }
  const LOAD3_FIELDS = (motor) => [
    { key: 'conn', label: 'Connection', type: 'select', options: [['Y', 'Star (Y) — per phase between line and N'], ['D', 'Delta (Δ) — between lines']] },
    { key: 'p', label: motor ? 'Total input power P (W)' : 'Total real power P (W) at the rated voltage', type: 'number', step: 'any' },
    { key: 'pf', label: motor ? 'Power factor (lagging)' : 'Power factor (0–1)', type: 'number', step: 'any' },
  ].concat(motor ? [] : [{ key: 'kind', label: 'Type', type: 'select', options: PF_OPTS },
    { key: 'bal', label: 'Balance', type: 'select', options: [['bal', 'Balanced (P / 3 per phase)'], ['unb', 'Unbalanced (P1, P2, P3 below)']] },
    { key: 'p1', label: 'P phase 1 (W) — unbalanced', type: 'number', step: 'any', allowZero: true },
    { key: 'p2', label: 'P phase 2 (W) — unbalanced', type: 'number', step: 'any', allowZero: true },
    { key: 'p3', label: 'P phase 3 (W) — unbalanced', type: 'number', step: 'any', allowZero: true }])
    .concat([{ key: 'vr', label: 'Rated line voltage (V rms, L–L)', type: 'number', step: 'any' }, { key: 'fr', label: 'Rated frequency (Hz)', type: 'select', options: [[50, '50 Hz'], [60, '60 Hz']] }]);
  const pins3 = () => [{ id: 'L1', label: 'L1', x: 0, y: 0 }, { id: 'L2', label: 'L2', x: 40, y: 0 }, { id: 'L3', label: 'L3', x: 80, y: 0 }, { id: 'N', label: 'N / star point (star connection only)', x: 120, y: 0 }];
  const pinLabels3 = (col) => ['L1', 'L2', 'L3', 'N'].map((t, k) => T(k * 40, -16, 6.5, t, col, ' font-weight="700"')).join('');
  WB.defPart('load3', {
    label: 'Three-phase load', category: 'AC power', prefix: 'Z',
    defaults: { conn: 'Y', p: 3000, pf: 0.8, kind: 'lag', bal: 'bal', p1: 1000, p2: 1000, p3: 1000, vr: 400, fr: 50 },
    pins: pins3,
    bbox: () => [-14, -98, 148, 101],
    summary: (p) => `${p.props.conn === 'D' ? 'Δ' : 'Y'}, ${p.props.bal === 'unb' ? `unbalanced ${num(p.props.p1, 0)} / ${num(p.props.p2, 0)} / ${num(p.props.p3, 0)} W` : fmt(num(p.props.p, 3000), 'W', 0)}, ${pfText(p)}`,
    inspector: LOAD3_FIELDS(false),
    elements: (c) => load3(c, 0.8),
    render(p) {
      const D = p.props.conn === 'D';
      // the three impedances drawn as boxes on a star or a triangle
      const box = (x, y, a) => `<rect x="-7" y="-3.5" width="14" height="7" fill="#fff" stroke="#1d2330" stroke-width="1.3" transform="translate(${x},${y}) rotate(${a})"/>`;
      const sym = D
        ? `<path d="M60,-86 L84,-44 L36,-44 Z" fill="none" stroke="#1d2330" stroke-width="1.8"/>${box(72, -65, 60)}${box(48, -65, -60)}${box(60, -44, 0)}`
        : `<path d="M60,-62 V-86 M60,-62 L39,-50 M60,-62 L81,-50" stroke="#1d2330" stroke-width="1.8"/><circle cx="60" cy="-62" r="2.2" fill="#1d2330"/>${box(60, -77, 90)}${box(48.5, -55.5, -30)}${box(71.5, -55.5, 30)}`;
      return `${legs([0, 40, 80, 120], 0, -12)}<rect x="-12" y="-96" width="144" height="84" rx="6" fill="#e9ecf1" stroke="#39414d" stroke-width="1.4"/>${sym}
        ${T(60, -29, 7, (p.props.bal === 'unb' ? 'unbalanced · ' : '') + fmt(num(p.props.p, 3000), 'W', 0) + ' · ' + pfText(p), '#1d2330', ' font-weight="700"')}
        ${T(110, -84, 8, D ? 'Δ' : 'Y', '#39414d', ' font-weight="700"')}${pinLabels3('#39414d')}`;
    },
  });
  WB.defPart('motor3', {
    label: 'Three-phase induction motor', category: 'AC power', prefix: 'M', dynamic: true,
    defaults: { conn: 'D', p: 2200, pf: 0.85, vr: 400, fr: 50 },
    pins: pins3,
    bbox: () => [-14, -124, 148, 127],
    summary: (p) => `${p.props.conn === 'Y' ? 'Y' : 'Δ'}, ${fmt(num(p.props.p, 2200), 'W', 0)} input, PF ${num(p.props.pf, 0.85)} lagging`,
    inspector: LOAD3_FIELDS(true),
    elements: (c) => load3(c, 0.85, 'lag'),
    visualize: (c) => ({ on: Math.abs(c.V('L1') - c.V('L2')) > 1 || c.els.some((e) => Math.abs(e.i2 || 0) > 1e-6) }),
    render(p, v) {
      const spin = v && v.on;
      return `${legs([0, 40, 80, 120], 0, -12)}<rect x="-12" y="-108" width="144" height="96" rx="10" fill="#4a5361" stroke="#1d2330" stroke-width="1.4"/>
        ${Array.from({ length: 13 }, (_, k) => `<path d="M${-4 + k * 11},-104 v66" stroke="#3a414c" stroke-width="3.4"/>`).join('')}
        <circle cx="60" cy="-70" r="27" fill="#d8dde4" stroke="#1d2330" stroke-width="1.4"/>${T(60, -64, 22, 'M', '#1d2330', ' font-weight="700"')}${T(60, -50, 8, '3~', '#1d2330', ' font-weight="700"')}
        ${spin ? `<path d="M96,-90 a32,32 0 0 1 0,40" fill="none" stroke="#ffd166" stroke-width="2.4"/><path d="M96,-50 l-6,-1 l5,-6" fill="#ffd166"/>` : ''}
        ${T(60, -24, 7, (p.props.conn === 'Y' ? 'Y' : 'Δ') + ' · ' + fmt(num(p.props.p, 2200), 'W', 0) + ' · PF ' + num(p.props.pf, 0.85), '#e6ebf2', ' font-weight="700"')}${pinLabels3('#e6ebf2')}`;
    },
  });

  // ---------------------------------------------------------------- transformer, current probe
  WB.defPart('xfmr', {
    label: 'Transformer (single-phase)', category: 'AC power', prefix: 'T',
    defaults: { v1: 230, v2: 12 },
    pins: () => [{ id: 'P1', label: 'Primary 1', x: 0, y: 0 }, { id: 'P2', label: 'Primary 2', x: 20, y: 0 }, { id: 'S1', label: 'Secondary 1 (in phase with P1)', x: 50, y: 0 }, { id: 'S2', label: 'Secondary 2', x: 70, y: 0 }],
    bbox: () => [-8, -60, 86, 63],
    summary: (p) => `${num(p.props.v1, 230)} V : ${num(p.props.v2, 12)} V (n = ${(num(p.props.v2, 12) / num(p.props.v1, 230)).toPrecision(3)}), ideal`,
    inspector: [{ key: 'v1', label: 'Primary voltage (V rms)', type: 'number', step: 'any' }, { key: 'v2', label: 'Secondary voltage (V rms)', type: 'number', step: 'any' }],
    elements(c) {
      const n = num(c.props.v2, 12) / Math.max(1e-6, num(c.props.v1, 230));
      const P1 = c.n('P1'), P2 = c.n('P2'), S1 = c.n('S1'), S2 = c.n('S2'), si = c.newNode();
      // secondary: Vs = n·Vp (a voltage-controlled source with 0.01 Ω inside), then a 0.01 Ω
      // sense resistor; primary: draws Ip = n·Is (a current-controlled current source)
      return [
        { t: 'G', a: S2, b: si, p: P1, q: P2, gm: n / R_INT, i0: 0 }, { t: 'R', a: si, b: S2, r: R_INT },
        { t: 'R', a: si, b: S1, r: R_INT, tag: 'sense' },
        { t: 'G', a: P1, b: P2, p: si, q: S1, gm: n / R_INT, i0: 0 },
        { t: 'R', a: P1, b: P2, r: 1e7 }, { t: 'R', a: S1, b: S2, r: 1e7 },
      ];
    },
    render(p) {
      return `${legs([0, 20, 50, 70], 0, -8)}<rect x="-6" y="-58" width="82" height="50" rx="4" fill="#59626f" stroke="#1d2330"/>
        <rect x="18" y="-52" width="34" height="38" fill="none" stroke="#9aa3ad" stroke-width="3"/>
        ${[0, 1, 2, 3].map((k) => `<path d="M12,${-48 + k * 8} q8,4 0,8" fill="none" stroke="#d98c3a" stroke-width="1.6"/><path d="M58,${-48 + k * 8} q-8,4 0,8" fill="none" stroke="#d98c3a" stroke-width="1.6"/>`).join('')}
        ${T(10, -11, 5, num(p.props.v1, 230) + ' V', '#e6ebf2')}${T(60, -11, 5, num(p.props.v2, 12) + ' V', '#e6ebf2')}
        <circle cx="4" cy="-52" r="1.6" fill="#fff"/><circle cx="66" cy="-52" r="1.6" fill="#fff"/>`;
    },
  });
  WB.defPart('iprobe', {
    label: 'Current probe (clamp)', category: 'AC power', prefix: 'CP',
    groundPins: ['COM'],
    defaults: { sens: 1 },
    pins: () => [{ id: 'A', label: 'Current in (A → B)', x: 0, y: 0 }, { id: 'B', label: 'Current out', x: 30, y: 0 }, { id: 'OUT', label: 'Output (to the scope: sensitivity × I)', x: 60, y: 0 }, { id: 'COM', label: 'Output ground', x: 90, y: 0, kind: 'gnd' }],
    bbox: () => [-14, -78, 118, 81],
    summary: (p) => `${num(p.props.sens, 1)} V/A`,
    inspector: [{ key: 'sens', label: 'Sensitivity', type: 'select', options: [[0.01, '10 mV/A'], [0.1, '100 mV/A'], [1, '1 V/A'], [10, '10 V/A'], [100, '100 V/A (small currents)']] }],
    elements(c) {
      const A = c.n('A'), B = c.n('B'), O = c.n('OUT'), G = c.n('COM'), k = num(c.props.sens, 1);
      return [{ t: 'R', a: A, b: B, r: SHUNT }, { t: 'G', a: G, b: O, p: A, q: B, gm: k / SHUNT / R_INT, i0: 0 }, { t: 'R', a: O, b: G, r: R_INT }];
    },
    render(p) {
      return `${legs([0, 30, 60, 90], 0, -12)}<rect x="-12" y="-76" width="114" height="64" rx="7" fill="#2b3442" stroke="#151a22" stroke-width="1.4"/>
        <circle cx="22" cy="-48" r="15" fill="none" stroke="#f2c94c" stroke-width="5" stroke-dasharray="80 14" transform="rotate(-60 22 -48)"/>
        <path d="M-4,-48 H44" stroke="#e6ebf2" stroke-width="2"/><path d="M39,-53 l6,5 l-6,5" fill="none" stroke="#e6ebf2" stroke-width="2"/>
        ${T(74, -52, 9, 'I PROBE', '#e6ebf2', ' font-weight="700"')}${T(74, -39, 8, num(p.props.sens, 1) + ' V/A', '#9fd0ff', ' font-weight="700"')}
        ${['A', 'B', 'OUT', 'COM'].map((t, k) => T(k * 30, -16, 6.5, t, '#e6ebf2', ' font-weight="700"')).join('')}`;
    },
  });

  // Drawn 2× bigger: these parts sit next to the large instruments, so they are scaled as a
  // whole (pins, outline and drawing) rather than redrawn.
  const enlarge = (type, k) => {
    const d = WB.PARTS[type], pins = d.pins, bbox = d.bbox, render = d.render;
    d.pins = (pr) => pins(pr).map((q) => Object.assign({}, q, { x: q.x * k, y: q.y * k }));
    d.bbox = (pr) => bbox(pr).map((v) => v * k);
    d.render = function () { return `<g transform="scale(${k})">${render.apply(this, arguments)}</g>`; };
  };
  ['ac3phase', 'load3', 'motor3'].forEach((t) => enlarge(t, 2));
  enlarge('iprobe', 4 / 3);

  // ---------------------------------------------------------------- measurement helpers
  // Supply frequency of the circuit: the first AC source / function generator, else 50 Hz.
  const supplyFreq = (app) => {
    const s = app.project.parts.find((p) => p.type === 'acsource' || p.type === 'ac3phase' || p.type === 'fgen');
    return s ? num(s.props.freq, 50) : 50;
  };
  // The recorded samples of an instrument over the last whole periods (up to 10):
  // { t: [...], v: { pin: [...] } } or null.
  function window(app, p) {
    const buf = app.sim && app.sim.inst && app.sim.inst[p.id];
    if (!buf || buf.t.length < 8) return null;
    const f = supplyFreq(app), T1 = buf.t[buf.t.length - 1], span = T1 - buf.t[0];
    const n = Math.min(10, Math.floor(span * f + 1e-9));
    if (n < 1) return null;
    const t0 = T1 - n / f;
    let k = 0;
    while (k < buf.t.length && buf.t[k] <= t0 + 1e-9) k++; // exactly n periods of samples (not both ends)
    const out = { t: buf.t.slice(k), v: {}, f, periods: n };
    for (const pin in buf.v) out.v[pin] = buf.v[pin].slice(k);
    return out;
  }
  const rms = (a) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  // fundamental phasor (rms, angle in degrees) of a signal over whole periods
  function phasor(t, a, f) {
    let re = 0, im = 0;
    for (let k = 0; k < a.length; k++) { const w = 2 * Math.PI * f * t[k]; re += a[k] * Math.cos(w); im += a[k] * Math.sin(w); }
    re *= 2 / a.length; im *= 2 / a.length;
    // a·sin(wt + φ) has re = a·sin φ, im = a·cos φ
    return { rms: Math.hypot(re, im) / SQ2, deg: (Math.atan2(re, im) * 180) / Math.PI };
  }
  const wrap180 = (d) => ((((d + 180) % 360) + 360) % 360) - 180;
  // power of one voltage / current pair
  function power(t, v, i, f) {
    const V = rms(v), I = rms(i), P = mean(v.map((x, k) => x * i[k])), S = V * I;
    const pv = phasor(t, v, f), pi = phasor(t, i, f);
    const phi = wrap180(pv.deg - pi.deg); // > 0: current lags (inductive)
    // reactive power of the fundamental; with a distorted current S² = P² + Q² + D² (D: distortion)
    let Q = pv.rms * pi.rms * Math.sin(phi * Math.PI / 180); // (√(S²−P²) amplifies tiny errors near PF 1)
    if (Math.abs(Q) < 1e-3 * S) Q = 0;
    return { V, I, P, Q, S, pf: S > 1e-12 ? Math.abs(P) / S : 1, phi };
  }
  const pfStr = (r) => (r.S < 1e-9 ? '—' : `${r.pf.toFixed(3)} ${Math.abs(r.phi) < 0.5 ? '' : r.phi > 0 ? 'lag' : 'lead'}`);
  WB.ACMeasure = { window, rms, mean, phasor, power, supplyFreq };

  // ---------------------------------------------------------------- wattmeter
  const panel = (w, h, title) => `<rect x="-6" y="${-h}" width="${w}" height="${h - 8}" rx="5" fill="#2b3442" stroke="#151a22"/>
    <rect x="0" y="${-h + 6}" width="${w - 12}" height="${h - 34}" rx="3" fill="#0d1a12" stroke="#2e5a40"/>${T(w / 2 - 6, -12, 5.5, title, '#9aa5b6', ' font-weight="700"')}`;
  WB.defPart('wattmeter', {
    label: 'Wattmeter / power meter', category: 'AC power', prefix: 'W', dynamic: true,
    probePins: ['I+', 'I-', 'V+', 'V-'],
    pins: () => [{ id: 'I+', label: 'Current in (series)', x: 0, y: 0 }, { id: 'I-', label: 'Current out (series)', x: 20, y: 0 }, { id: 'V+', label: 'Voltage +', x: 60, y: 0 }, { id: 'V-', label: 'Voltage −', x: 80, y: 0 }],
    bbox: () => [-8, -112, 100, 115],
    summary: () => 'P, Q, S, power factor, V, I',
    elements: (c) => [{ t: 'R', a: c.n('I+'), b: c.n('I-'), r: SHUNT }, { t: 'R', a: c.n('V+'), b: c.n('V-'), r: 1e6 }],
    render() {
      const rows = ['P', 'Q', 'S', 'PF', 'V', 'I'];
      return `${legs([0, 20, 60, 80], 0, -8)}${panel(98, 110, 'POWER METER')}
        ${rows.map((r, k) => `<text x="5" y="${-90 + k * 12}" font-size="7" fill="#6fae83" font-family="monospace">${r}</text><text class="wm-${r}" x="84" y="${-90 + k * 12}" font-size="${k === 0 ? 9 : 7}" text-anchor="end" fill="#9df5b5" font-family="monospace" font-weight="${k === 0 ? 700 : 400}">—</text>`).join('')}
        ${T(10, -20, 5, 'I in → out', '#e6ebf2')}${T(70, -20, 5, 'V + / −', '#e6ebf2')}`;
    },
    liveUpdate(p, g, app) {
      const set = (k, s) => { const el = g.querySelector('.wm-' + k); if (el) el.textContent = s; };
      const w = window(app, p);
      if (!w) {
        // DC (no time simulation): straight from the solved voltages
        const R = app.results;
        if (!R || R.analog) return;
        const topo = app.getTopo(), v = (pin) => { const k = topo.nodeOf.get(p.id + ':' + pin); return k ? R.V[k] : 0; };
        const V = v('V+') - v('V-'), I = (v('I+') - v('I-')) / SHUNT;
        set('P', fmt(V * I, 'W')); set('Q', '0 var'); set('S', fmt(Math.abs(V * I), 'VA')); set('PF', 'DC'); set('V', fmt(V, 'V')); set('I', fmt(I, 'A'));
        return;
      }
      const v = w.v['V+'].map((x, k) => x - w.v['V-'][k]), i = w.v['I+'].map((x, k) => (x - w.v['I-'][k]) / SHUNT);
      const r = power(w.t, v, i, w.f);
      set('P', fmt(r.P, 'W')); set('Q', fmt(r.Q, 'var')); set('S', fmt(r.S, 'VA')); set('PF', pfStr(r) + (r.S > 1e-9 ? ` ${Math.abs(r.phi).toFixed(1)}°` : '')); set('V', fmt(r.V, 'V') + ' rms'); set('I', fmt(r.I, 'A') + ' rms');
    },
  });

  // ---------------------------------------------------------------- three-phase power analyzer
  WB.defPart('pa3', {
    label: 'Three-phase power analyzer', category: 'AC power', prefix: 'PA', dynamic: true,
    probePins: ['L1i', 'L1o', 'L2i', 'L2o', 'L3i', 'L3o', 'N'],
    pins: () => [
      { id: 'L1i', label: 'L1 in (from the supply)', x: 0, y: 0 }, { id: 'L1o', label: 'L1 out (to the load)', x: 20, y: 0 },
      { id: 'L2i', label: 'L2 in', x: 50, y: 0 }, { id: 'L2o', label: 'L2 out', x: 70, y: 0 },
      { id: 'L3i', label: 'L3 in', x: 100, y: 0 }, { id: 'L3o', label: 'L3 out', x: 120, y: 0 },
      { id: 'N', label: 'N (voltage reference; leave open for a 3-wire system)', x: 150, y: 0 },
    ],
    bbox: () => [-8, -152, 170, 155],
    summary: () => 'per phase V, I, P, Q, PF · totals · line voltages · two-wattmeter method',
    elements: (c) => [1, 2, 3].map((k) => ({ t: 'R', a: c.n('L' + k + 'i'), b: c.n('L' + k + 'o'), r: SHUNT })).concat([1, 2, 3].map((k) => ({ t: 'R', a: c.n('L' + k + 'o'), b: c.n('N'), r: 1e7 }))),
    render() {
      return `${legs([0, 20, 50, 70, 100, 120, 150], 0, -8)}${panel(168, 150, 'THREE-PHASE POWER ANALYZER')}
        <text class="pa-txt" x="4" y="-136" font-size="5" fill="#9df5b5" font-family="monospace" xml:space="preserve">Start the simulation</text>
        ${['L1', 'L2', 'L3'].map((t, k) => T(10 + k * 50, -20, 5, `${t} in→out`, '#ffd9a8')).join('')}${T(150, -20, 5, 'N', '#b3d4ff')}`;
    },
    liveUpdate(p, g, app) {
      const el = g.querySelector('.pa-txt');
      const w = window(app, p);
      if (!el || !w) return;
      const nOpen = (() => { const topo = app.getTopo(), k = topo.nodeOf.get(p.id + ':N'); return k === undefined || !(topo.nets[k] && topo.nets[k].length > 1); })();
      const out = (k) => w.v['L' + k + 'o'];
      const amps = [1, 2, 3].map((k) => w.v['L' + k + 'i'].map((x, j) => (x - out(k)[j]) / SHUNT)), cur = (k) => amps[k - 1]; // (once per frame: used for every sample below)
      // phase voltages: to N, or to the virtual star point of the three lines (3-wire system)
      const ref = nOpen ? out(1).map((x, j) => (x + out(2)[j] + out(3)[j]) / 3) : w.v.N;
      const ph = [1, 2, 3].map((k) => power(w.t, out(k).map((x, j) => x - ref[j]), cur(k), w.f));
      const P = ph.reduce((s, r) => s + r.P, 0), Q = ph.reduce((s, r) => s + r.Q, 0), D2 = ph.reduce((s, r) => s + Math.sqrt(Math.max(0, r.S * r.S - r.P * r.P - r.Q * r.Q)), 0), D = D2 > 0.03 * Math.hypot(P, Q) ? D2 : 0;
      const S = Math.hypot(P, Q, D); // D: distortion (currents that are not sine waves)
      const vl = (a, b) => rms(out(a).map((x, j) => x - out(b)[j]));
      const iN = rms(cur(1).map((x, j) => x + cur(2)[j] + cur(3)[j]));
      // two-wattmeter method (L3 common): W1 = mean(v13·i1), W2 = mean(v23·i2)
      const W1 = mean(out(1).map((x, j) => (x - out(3)[j]) * cur(1)[j])), W2 = mean(out(2).map((x, j) => (x - out(3)[j]) * cur(2)[j]));
      const pad = (s, n) => String(s).padStart(n);
      const lines = [
        `      V(ph)      I        P         Q       PF`,
        ...ph.map((r, k) => `L${k + 1} ${pad(fmt(r.V, 'V'), 8)} ${pad(fmt(r.I, 'A'), 8)} ${pad(fmt(r.P, 'W'), 9)} ${pad(fmt(r.Q, 'var'), 10)} ${pad(pfStr(r), 9)}`),
        `Σ  P ${fmt(P, 'W')}   Q ${fmt(Q, 'var')}   S ${fmt(S, 'VA')}   PF ${S > 1e-9 ? (Math.abs(P) / S).toFixed(3) : '—'}`,
        `V12 ${fmt(vl(1, 2), 'V')}  V23 ${fmt(vl(2, 3), 'V')}  V31 ${fmt(vl(3, 1), 'V')}`,
        `I(N) ${fmt(iN < 1e-4 * (rms(cur(1)) + rms(cur(2)) + rms(cur(3))) ? 0 : iN, 'A')}${nOpen ? '  (3-wire: phases to the star point)' : ''}`,
        `2-wattmeter: W1 ${fmt(W1, 'W')}  W2 ${fmt(W2, 'W')}  W1+W2 ${fmt(W1 + W2, 'W')}`,
        !nOpen && iN > 0.01 * (rms(cur(1)) + rms(cur(2)) + rms(cur(3))) ? '  ✗ not valid here: the neutral carries current' : '',
        `${w.f} Hz · ${w.periods} period${w.periods > 1 ? 's' : ''}`,
      ];
      el.innerHTML = lines.filter((l) => l !== "").map((l, k) => `<tspan x="4" dy="${k ? 11 : 0}">${WB.esc(l)}</tspan>`).join('');
    },
  });

  // ---------------------------------------------------------------- phasor diagram
  const PH_COL = ['#ffd23f', '#3fd0ff', '#ff5fd2', '#5dff8a'];
  WB.defPart('phasor', {
    label: 'Phasor diagram (4 channels)', category: 'AC power', prefix: 'PH', dynamic: true,
    probePins: ['C1+', 'C1-', 'C2+', 'C2-', 'C3+', 'C3-', 'C4+', 'C4-'],
    defaults: { m1: 'V', m2: 'I', m3: 'V', m4: 'I' },
    pins: () => [1, 2, 3, 4].flatMap((k) => [{ id: `C${k}+`, label: `Channel ${k} +`, x: (k - 1) * 40, y: 0 }, { id: `C${k}-`, label: `Channel ${k} −`, x: (k - 1) * 40 + 20, y: 0 }]),
    bbox: () => [-8, -182, 170, 185],
    summary: (p) => [1, 2, 3, 4].map((k) => `CH${k} ${p.props['m' + k] === 'I' ? 'current' : 'voltage'}`).join(', '),
    inspector: [1, 2, 3, 4].map((k) => ({ key: 'm' + k, label: `Channel ${k}`, type: 'select', options: [['V', 'Voltage (between + and −)'], ['I', 'Current (flows in + and out −, 1 mΩ)'], ['off', 'Off']] })),
    elements(c) {
      const els = [];
      for (const k of [1, 2, 3, 4]) {
        const m = c.props['m' + k] || 'V';
        if (m === 'I') els.push({ t: 'R', a: c.n(`C${k}+`), b: c.n(`C${k}-`), r: SHUNT });
        else if (m === 'V') els.push({ t: 'R', a: c.n(`C${k}+`), b: c.n(`C${k}-`), r: 1e7 });
      }
      return els;
    },
    render(p) {
      const cx = 52, cy = -100, R = 58;
      let grid = '';
      for (let a = 0; a < 360; a += 30) { const r = (a * Math.PI) / 180; grid += `<path d="M${cx},${cy} L${(cx + R * Math.cos(r)).toFixed(1)},${(cy - R * Math.sin(r)).toFixed(1)}" stroke="#1f3a2a" stroke-width=".5"/>`; }
      return `${legs([0, 20, 40, 60, 80, 100, 120, 140], 0, -8)}${panel(168, 180, 'PHASOR DIAGRAM')}
        <circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="#2e5a40"/><circle cx="${cx}" cy="${cy}" r="${R / 2}" fill="none" stroke="#1f3a2a"/>${grid}
        <g class="ph-arrows"></g>
        <text class="ph-txt" x="153" y="-162" text-anchor="end" font-size="5.6" fill="#9df5b5" font-family="monospace">Start the simulation</text>
        ${[1, 2, 3, 4].map((k) => T((k - 1) * 40 + 10, -20, 5, `CH${k} ${p.props['m' + k] === 'I' ? 'I' : p.props['m' + k] === 'off' ? '—' : 'V'} + −`, PH_COL[k - 1], ' font-weight="700"')).join('')}`;
    },
    liveUpdate(p, g, app) {
      const w = window(app, p);
      const box = g.querySelector('.ph-arrows'), txt = g.querySelector('.ph-txt');
      if (!w || !box) return;
      const cx = 52, cy = -100, R = 58;
      const ch = [];
      for (const k of [1, 2, 3, 4]) {
        const m = p.props['m' + k] || 'V';
        if (m === 'off') continue;
        const a = w.v[`C${k}+`], b = w.v[`C${k}-`];
        const sig = a.map((x, j) => (x - b[j]) / (m === 'I' ? SHUNT : 1));
        const ph = phasor(w.t, sig, w.f);
        ch.push({ k, m, rms: ph.rms, deg: ph.deg });
      }
      if (!ch.length) return;
      const ref = ch[0].deg; // the first channel points to 0°
      const maxV = Math.max(1e-12, ...ch.filter((c) => c.m === 'V').map((c) => c.rms)), maxI = Math.max(1e-12, ...ch.filter((c) => c.m === 'I').map((c) => c.rms));
      let s = '', lines = [];
      for (const c of ch) {
        const ang = wrap180(c.deg - ref), r = ((c.rms / (c.m === 'I' ? maxI : maxV)) * R * (c.m === 'I' ? 0.8 : 1)), rad = (ang * Math.PI) / 180;
        const x = cx + r * Math.cos(rad), y = cy - r * Math.sin(rad), col = PH_COL[c.k - 1];
        const hx = Math.cos(rad), hy = -Math.sin(rad);
        s += `<path d="M${cx},${cy} L${x.toFixed(1)},${y.toFixed(1)}" stroke="${col}" stroke-width="${c.m === 'I' ? 1.4 : 2}"${c.m === 'I' ? ' stroke-dasharray="3 1.5"' : ''}/>`
          + `<path d="M${x.toFixed(1)},${y.toFixed(1)} L${(x - 5 * hx - 2.5 * hy).toFixed(1)},${(y - 5 * hy + 2.5 * hx).toFixed(1)} L${(x - 5 * hx + 2.5 * hy).toFixed(1)},${(y - 5 * hy - 2.5 * hx).toFixed(1)} Z" fill="${col}"/>`
          + `<text x="${(x + hx * 6).toFixed(1)}" y="${(y + hy * 6 + 2).toFixed(1)}" font-size="5.5" text-anchor="middle" fill="${col}" font-family="sans-serif" font-weight="700">${c.k}</text>`;
        lines.push({ col, t: `CH${c.k} ${fmt(c.rms, c.m === 'I' ? 'A' : 'V')} ∠${ang >= 0 ? '+' : ''}${ang.toFixed(1)}°` });
      }
      box.innerHTML = s;
      txt.innerHTML = lines.map((l, j) => `<tspan x="153" dy="${j ? 9 : 0}" fill="${l.col}">${WB.esc(l.t)}</tspan>`).join('') + `<tspan x="153" dy="12" fill="#6fae83">ref CH${ch[0].k} = 0°</tspan><tspan x="153" dy="8" fill="#6fae83">${w.f} Hz</tspan>`;
    },
  });
  // the three-phase instruments, 2× like the parts they measure
  enlarge('pa3', 2);
  enlarge('phasor', 2);
})(window.WB);
