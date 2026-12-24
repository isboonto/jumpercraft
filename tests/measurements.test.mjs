// What the scope, the Data plotter and the power meter show, compared with theory — whatever the
// instruments' settings are. The time step of the solver has to follow the circuit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WB, app, document, open, advance } from './lib/app.mjs';

const part = (id, type, props = {}) => ({ id, type, x: 0, y: 0, rot: 0, name: id, props: { ...(WB.PARTS[type].defaults || {}), ...props } });
const near = (a, b, rel, what) => assert.ok(Math.abs(a - b) <= rel * Math.abs(b), `${what || ''}: ${a}, expected ${b}`);
/** parts: {id: [type, props]}, wires: 'A.1 B.2, …'; runs for ms and calls look() before it stops. */
async function measure(parts, wires, ms, look, simTime = 0) {
  const n = Object.entries(parts).map(([id, [type, props]], i) => ({ ...part(id, type, props), x: i * 300 }));
  const w = wires.split(',').map((s, i) => { const [a, b] = s.trim().split(' ').map((q) => { const [p, pin] = q.split('.'); return { part: p, pin }; }); return { id: 'w' + i, a, b, color: '#c00', pts: [] }; });
  open({ parts: n, wires: w, code: '' });
  app.project.simTime = simTime;
  const warnings = [], log = app.log;
  app.log = function (m, k) { if (k === 'warn') warnings.push(String(m)); return log.apply(app, arguments); };
  try { app.startSim(); await advance(ms); return await look(warnings); } finally { app.log = log; if (app.sim) app.stopSim(); app.project.simTime = 0; }
}
// the number before a unit in one channel's line under the scope screen: "CH1 DC  0 mV avg  4.00 Vpp  10 kHz"
const readout = (id, n) => {
  const t = document.querySelector(`[data-id="${id}"] .ro${n}`).textContent;
  const num = (re) => { const m = t.match(re); return m ? parseFloat(m[1]) * ({ m: 1e-3, µ: 1e-6, k: 1e3, M: 1e6 }[m[2]] || 1) : null; };
  return { text: t, pp: num(/([\d.]+) ([mµ]?)Vpp/), avg: num(/(-?[\d.]+) ([mµ]?)V avg/), hz: num(/([\d.]+) ([kM]?)Hz/), speed: document.querySelector(`[data-id="${id}"] .scope-speed`).textContent };
};
const series = (n = 1) => WB.Plotter.series[n - 1];
const at = (s, t) => { const i = s.t.findIndex((x) => x >= t); const k = (t - s.t[i - 1]) / (s.t[i] - s.t[i - 1]); return s.v[i - 1] + k * (s.v[i] - s.v[i - 1]); };

test('Data plotter: a fast RC circuit without a set run time', () =>
  // a slow square wave charges and discharges 1 kΩ (+ 50 Ω of the generator) and 1 µF
  measure({ G: ['fgen', { shape: 'square', freq: 20, vpp: 10 }], R: ['resistor', { ohms: 1000 }], C: ['capacitor', { farads: 1e-6 }], P: ['plotter'] },
    'G.+ R.1, R.2 C.1, C.2 G.COM, P.CH1+ C.1, P.CH1- C.2', 200, () => {
      for (const ms of [0.2, 0.5, 1, 2, 3, 5]) { const v = at(series(), 0.05 + ms / 1000), want = 5 - 10 * Math.exp(-ms / 1.05); assert.ok(Math.abs(v - want) < 0.05, `${v} V at ${ms} ms, expected ${want}`); }
    }));

test('Data plotter: a 1 kHz square wave keeps its levels and edges', () =>
  measure({ G: ['fgen', { shape: 'square', freq: 1000, vpp: 4 }], R: ['resistor', { ohms: 1e5 }], P: ['plotter'] }, 'G.+ R.1, R.2 G.COM, P.CH1+ R.1, P.CH1- R.2', 300, () => {
    const s = series(), up = s.t.filter((t, i) => i && t > 0.05 && t <= 0.15 && s.v[i - 1] < 0 && s.v[i] >= 0).length;
    assert.ok(up === 100 || up === 101, `${up} rising edges in 100 ms`);
    near(Math.max(...s.v), 2, 0.01); near(Math.min(...s.v), -2, 0.01);
  }));

test('Data plotter: a long recording of a fast signal keeps its peaks', () =>
  measure({ G: ['fgen', { shape: 'sine', freq: 5000, vpp: 4 }], R: ['resistor', { ohms: 1e5 }], P: ['plotter'] }, 'G.+ R.1, R.2 G.COM, P.CH1+ R.1, P.CH1- R.2', 1800, () => {
    const s = series(), end = s.t.at(-1);
    assert.ok(s.t.length <= 60001);
    for (let a = 0; a < end - 0.02; a += 0.01) { const v = s.v.filter((_, i) => s.t[i] >= a && s.t[i] < a + 0.01); near(Math.max(...v), 2, 0.03, 'highest'); near(Math.min(...v), -2, 0.03, 'lowest'); }
  }));

// 100 Ω, 10 mH, 0.1 µF: rings at 5 kHz after every step
const ring = (tdiv) => measure({ G: ['fgen', { shape: 'square', freq: 200, vpp: 5 }], R: ['resistor', { ohms: 100 }], L: ['inductor', { henries: 0.01 }], C: ['capacitor', { farads: 1e-7 }], S: ['scope', { tdiv }] },
  'G.+ R.1, R.2 L.1, L.2 C.1, C.2 G.COM, S.CH1 G.+, S.CH2 C.1, S.GND G.COM', 700, () => readout('S', 2));
test('scope: the time base does not change the circuit', async () => {
  const L = 0.01, C = 1e-7, rw = WB.PARTS.inductor.elements({ n: () => 1, props: { henries: L }, state: {} })[0].rw;
  const a = (100 + 50 + rw) / (2 * L), wd = Math.sqrt(1 / (L * C) - a * a);
  const pp = 5 + 2 * 5 * Math.exp((-a * Math.PI) / wd);
  for (const tdiv of [1, 5, 20, 100]) { const r = await ring(tdiv); near(r.pp, pp, 0.02, `${tdiv} ms/div, ${r.text}`); }
});

for (const [f, tdiv] of [[10000, 20], [1000, 500], [100000, 0.5]]) {
  test(`scope: ${f} Hz at ${tdiv} ms/div is a band, not a false slow signal`, () =>
    measure({ G: ['fgen', { shape: 'sine', freq: f, vpp: 4 }], R: ['resistor', { ohms: 1e5 }], S: ['scope', { tdiv }] }, 'G.+ R.1, R.2 G.COM, S.CH1 G.+, S.GND G.COM', 1500, () => {
      const r = readout('S', 1);
      near(r.pp, 4, 0.02, r.text); near(r.hz, f, 0.01, r.text); assert.ok(Math.abs(r.avg) < 0.02, r.text);
      assert.match(r.speed, /TOO FAST/);
    }));
}
test('scope: a signal the time base can show is triggered as before', () =>
  measure({ G: ['fgen', { shape: 'sine', freq: 100, vpp: 4 }], R: ['resistor', { ohms: 1e5 }], S: ['scope', { tdiv: 5 }] }, 'G.+ R.1, R.2 G.COM, S.CH1 G.+, S.GND G.COM', 600, () => {
    const r = readout('S', 1); near(r.pp, 4, 0.01, r.text); near(r.hz, 100, 0.005, r.text); assert.match(r.speed, /^TRIG/);
  }));
test('scope: 1 MHz through an RC filter', () =>
  // 1 kΩ (+ 50 Ω) and 1 nF: gain 1/√(1 + (ωRC)²)
  measure({ G: ['fgen', { shape: 'sine', freq: 1e6, vpp: 4 }], R: ['resistor', { ohms: 1000 }], C: ['capacitor', { farads: 1e-9 }], S: ['scope', { tdiv: 0.01 }] }, 'G.+ R.1, R.2 C.1, C.2 G.COM, S.CH1 C.1, S.GND G.COM', 1500, () => {
    near(readout('S', 1).pp, 4 / Math.hypot(1, 2 * Math.PI * 1e6 * 1050e-9), 0.02, readout('S', 1).text);
  }));

test('interrupting an inductor: the same spike with every instrument, and a warning', async () => {
  for (const inst of [['scope', { tdiv: 20 }], ['scope', { tdiv: 1 }], ['plotter', {}]]) {
    const plot = inst[0] === 'plotter';
    await measure({ B: ['battery'], K: ['switch', { on: true }], R: ['resistor', { ohms: 100 }], L: ['inductor', { henries: 0.1 }], S: inst },
      'B.+ K.C, K.1 R.1, R.2 L.1, L.2 B.-, ' + (plot ? 'S.CH1+ L.1, S.CH1- L.2' : 'S.CH1 L.1, S.GND L.2'), 300, async (warnings) => {
        const e = () => app.results.elements.find((x) => x.t === 'L');
        const k = app.project.parts.find((p) => p.id === 'K');
        const before = Math.abs(e().i);
        if (before < 0.01) k.props.on = !k.props.on;
        app.markDirty(); await advance(100);
        assert.ok(Math.abs(e().i) > 0.05, `the coil carries ${e().i} A`);
        k.props.on = !k.props.on; app.markDirty(); await advance(plot ? 40 : inst[1].tdiv * 4);
        const buf = app.sim.scope.S, low = plot ? Math.min(...series().v) : Math.min(...buf.map((s) => s.L1));
        near(low, -1000, 0.03, inst.join());
        assert.ok(warnings.some((w) => /flyback/.test(w)), 'warning');
      });
  }
});

test('power meter: distorted current', () =>
  // 230 V, diode, 100 µF ∥ 1 kΩ. Q belongs to the fundamental, so P² + Q² < S²
  measure({ V: ['acsource'], W: ['wattmeter'], D: ['diode'], C: ['ecap', { farads: 1e-4 }], R: ['resistor', { ohms: 1000 }] },
    'V.L W.I+, W.I- D.A, D.K C.+, C.- V.N, R.1 C.+, R.2 V.N, W.V+ V.L, W.V- V.N', 1500, () => {
      const v = (k) => parseFloat(document.querySelector(`[data-id="W"] .wm-${k}`).textContent);
      const deg = parseFloat(document.querySelector('[data-id="W"] .wm-PF').textContent.match(/([\d.]+)°/)[1]);
      near(Math.abs(v('Q')), v('P') * Math.tan((deg * Math.PI) / 180), 0.03, 'Q');
      assert.ok(Math.hypot(v('P'), v('Q')) < 0.6 * v('S'), `P ${v('P')} Q ${v('Q')} S ${v('S')}`);
    }));

test('a shorted mains source warns, a normal load does not', async () => {
  const w = (ohms) => measure({ V: ['acsource'], R: ['resistor', { ohms }] }, 'V.L R.1, R.2 V.N', 200, (x) => x.filter((m) => /short circuit/.test(m)).length);
  assert.equal(await w(0.01) > 0, true);
  assert.equal(await w(20), 0);
});

test('SPICE export keeps the phase angles of a three-phase source', () => {
  open({ parts: [part('V', 'ac3phase'), ...[1, 2, 3].map((k) => part('R' + k, 'resistor', { ohms: 100 }))], wires: [1, 2, 3].flatMap((k) => [{ id: 'a' + k, a: { part: 'V', pin: 'L' + k }, b: { part: 'R' + k, pin: '1' }, color: '#c00', pts: [] }, { id: 'b' + k, a: { part: 'R' + k, pin: '2' }, b: { part: 'V', pin: 'N' }, color: '#c00', pts: [] }]), code: '' });
  const out = WB.Spice.build(app), text = String(out.text || out.netlist || out);
  assert.deepEqual([...text.matchAll(/SINE\(0 326\.6 50(?: 0 0 (\d+))?\)/g)].map((m) => +(m[1] || 0)).sort((a, b) => a - b), [0, 120, 240]);
});

test('the JavaScript and the Rust solver take the same steps', async () => {
  const both = [];
  for (const js of [false, true]) {
    const solve = WB.Circuit.solve;
    if (js) WB.Circuit.solve = (t, p, s, o) => solve(t, p, s, { ...o, forceJS: true });
    try {
      await measure({ G: ['fgen', { shape: 'square', freq: 300, vpp: 5 }], R: ['resistor', { ohms: 100 }], L: ['inductor', { henries: 0.01 }], D: ['diode'], C: ['capacitor', { farads: 1e-7 }], P: ['plotter'] },
        'G.+ R.1, R.2 L.1, L.2 D.A, D.K C.1, C.2 G.COM, P.CH1+ C.1, P.CH1- C.2', 60, () => { both.push({ t: series().t.slice(), v: series().v.slice() }); });
    } finally { WB.Circuit.solve = solve; }
  }
  const [a, b] = both, end = Math.min(a.t.at(-1), b.t.at(-1));
  for (let t = 0.002; t < end; t += 0.00037) assert.ok(Math.abs(at(a, t) - at(b, t)) < 0.01, `${at(a, t)} / ${at(b, t)} V at ${t} s`);
});
