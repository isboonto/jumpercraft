// The "Testing parts" examples: what the meters show lies in the range the datasheets give, and the
// steps described in their notes work
import test from 'node:test';
import assert from 'node:assert/strict';
import { WB, app, open, run, advance } from './lib/app.mjs';
import { near, vis, set } from './lib/circuit.mjs';

const ex = (n) => { const e = WB.EXAMPLES.find((x) => x.name.startsWith('Testing parts') && x.name.includes(n)); assert.ok(e, n); return e.build(); };
const within = (x, lo, hi, what) => assert.ok(x >= lo && x <= hi, `${what}: ${x}, datasheet ${lo} to ${hi}`);
const read = (id) => vis(id).reading;
/** Runs an example without a board and calls look(warnings) */
async function lab(n, look) {
  open(ex(n));
  const seen = [], log = app.log;
  app.log = function (m, k) { if (k === 'warn') seen.push(String(m)); return log.apply(app, arguments); };
  try { app.startSim(); await advance(1500); await look(seen); } finally { app.log = log; if (app.sim) app.stopSim(); }
}

test('BC337: current gain', () => lab('BC337', async (warn) => {
  within(read('ic') / read('ib'), 100, 630, 'hFE'); near(read('ic'), 0.1, 0.03, 'collector current');
  const h = read('ic') / read('ib');
  await set('ps', { v1: 3 }, 1500);
  near(read('ic') / read('ib') / h, 1, 0.2, 'gain at a smaller current'); assert.deepEqual(warn, []);
}));

test('2N7000: threshold voltage', () => lab('2N7000', (warn) => {
  within(read('vgs'), 0.8, 3, 'V(GS)th'); near(read('id'), 1e-3, 1e-4, 'test current'); assert.deepEqual(warn, []);
}));

test('1N4733A: Zener voltage and dynamic resistance', () => lab('1N4733A', async (warn) => {
  const v = read('vz'), i = read('iz');
  within(v, 4.85, 5.36, 'VZ'); near(i, 0.049, 0.004, 'test current');
  await set('ps', { volts: 8 }, 1500);
  within((v - read('vz')) / (i - read('iz')), 0.5, 7, 'dynamic resistance'); assert.deepEqual(warn, []);
}));

test('LM7805: output voltage, load regulation, dropout', () => lab('LM7805', async (warn) => {
  const v = read('vo');
  within(v, 4.8, 5.2, 'output without a load'); near(read('io'), 0, 1e-6, 'no load');
  await set('sw', { on: true }, 1500);
  near(read('io'), 0.1, 0.005, 'load current'); within(v - read('vo'), 0, 0.1, 'load regulation');
  await set('ps', { volts: 7.5 }, 1500); near(read('vo'), 5, 0.1, 'at 7.5 V'); assert.deepEqual(warn, []);
  await set('ps', { volts: 6 }, 1500); assert.ok(read('vo') < 4.5, 'in dropout'); assert.match(warn.join(), /input too low/);
}));

test('BT151: trigger current, latching, holding current', () => lab('BT151', async (warn) => {
  assert.ok(!vis('q').on);
  let ig = 0, pos = 1;
  while (!vis('q').on && pos > 0) { ig = read('ig'); await set('rv1', { pos: (pos -= 0.02) }, 1200); }
  assert.ok(vis('q').on, 'never triggered'); within(read('ig'), 0, 0.015, 'I(GT)'); assert.ok(read('ig') > ig);
  await set('sw', { on: true }, 1200);
  near(read('ig'), 0, 1e-5, 'gate open'); assert.ok(vis('q').on, 'did not latch');
  let ih = 0; pos = 0;
  while (vis('q').on && pos < 1) { ih = read('ia'); await set('rv2', { pos: (pos += 0.02) }, 1200); }
  assert.ok(!vis('q').on, 'never went out'); within(ih, 0.001, 0.02, 'I(H)');
  await set('rv2', { pos: 0 }, 1200); assert.ok(!vis('q').on, 'came on without a gate current'); assert.deepEqual(warn, []);
}));

test('LM741: output swing', () => lab('LM741', async (warn) => {
  // the lowest and highest output voltage the scope recorded on CH2
  const swing = () => { const b = app.sim.scope.osc.slice(-200); return [Math.min(...b.map((q) => q.L2 ?? q.v2)), Math.max(...b.map((q) => q.H2 ?? q.v2))]; };
  const [lo, hi] = swing();
  within(hi, 12, 14.9, 'positive swing'); within(-lo, 12, 14.9, 'negative swing');
  await set('fg', { vpp: 2 }, 1500);
  const [l2, h2] = swing();
  near(h2, 11, 0.4, 'not cut off'); near(l2, -11, 0.4, 'not cut off'); assert.deepEqual(warn, []);
}));

test('diode tester: names every kind of part', async () => {
  const say = async (change) => { const p = ex('diode and LED'); change(p); open(p); const r = await run({ ms: 2500 }); assert.deepEqual(r.errors, []); return r.out.split('\n')[0]; };
  const swap = (type, props) => (p) => Object.assign(p.parts.find((q) => q.id === 'd'), { type, props });
  const cut = (p) => { p.parts = p.parts.filter((q) => q.id !== 'd'); };
  const turn = (p) => { const d = p.parts.find((q) => q.id === 'd'); d.rot = 180; d.x += 40; };
  assert.match(await say(() => {}), /OK, silicon/);
  for (const model of ['1N4148', '1N4001', '1N5408']) assert.match(await say(swap('diode', { model })), /OK, silicon/, model);
  for (const model of ['schottky', '1N5819', 'BAT85']) assert.match(await say(swap('diode', { model })), /OK, Schottky/, model);
  // the LED's legs are closer together: the same nets, joined by wires
  const led = (color) => (p) => { cut(p); p.parts.push({ id: 'd', type: 'led', x: 900, y: 0, rot: 0, name: 'D1', props: { ...WB.PARTS.led.defaults, color } }); p.wires.push({ id: 'la', a: { part: 'd', pin: 'A' }, b: { part: 'bb', pin: 'b12' }, pts: [] }, { id: 'lk', a: { part: 'd', pin: 'K' }, b: { part: 'bb', pin: 'b16' }, pts: [] }); };
  for (const c of ['red', 'yellow', 'green']) assert.match(await say(led(c)), /OK, red, yellow or green/, c);
  for (const c of ['blue', 'white']) assert.match(await say(led(c)), /OK, blue or white/, c);
  assert.match(await say(turn), /wrong way round/);
  assert.match(await say(cut), /no part/);
  assert.match(await say((p) => { cut(p); p.wires.push({ id: 's', a: { part: 'bb', pin: 'b12' }, b: { part: 'bb', pin: 'b16' }, pts: [] }); }), /SHORT/);
  assert.match(await say(swap('zener', { model: '3V3' })), /both ways/);
});

test('capacitance meter: right to within 10 %', async () => {
  for (const farads of [47e-6, 100e-6, 220e-6]) {
    const p = ex('capacitance'); p.parts.find((q) => q.id === 'c1').props.farads = farads;
    open(p);
    const r = await run({ ms: 9000 }), c = [...r.out.matchAll(/C = ([\d.]+)/g)].map((m) => +m[1]);
    assert.deepEqual([...r.errors, ...r.warnings], []); assert.ok(c.length > 0, 'nothing measured');
    for (const x of c) near(x / (farads * 1e6), 1, 0.1, farads * 1e6 + ' µF');
  }
});
