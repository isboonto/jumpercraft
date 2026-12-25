// The examples with the standard parts do what their text says
import test from 'node:test';
import assert from 'node:assert/strict';
import { WB, app, open, run, advance } from './lib/app.mjs';
import { near, V, set, amps } from './lib/circuit.mjs';

const example = (name) => WB.EXAMPLES.find((e) => e.name.includes(name)).build();
const live = async (name, look) => { open(example(name)); app.startSim(); try { await advance(300); await look(); } finally { if (app.sim) app.stopSim(); } };

test('running light: every LED lights, one at a time, in order', () => live('Running light', async () => {
  const seen = [];
  for (let i = 0; i < 100; i++) {
    await advance(20);
    const on = []; for (let n = 1; n <= 10; n++) if (V('bar.A' + n) - V('bar.K' + n) > 1.4) on.push(n);
    assert.ok(on.length <= 1, 'LEDs on: ' + on);
    if (on.length && seen.at(-1) !== on[0]) seen.push(on[0]);
  }
  assert.ok(seen.length >= 11, 'seen ' + seen);
  seen.forEach((n, i) => i && assert.equal(n, seen[i - 1] % 10 + 1, 'order ' + seen));
}));

test('thyristor: a press latches the LED on, the switch turns it off', () => live('Thyristor', async () => {
  const lit = () => amps('led') > 1e-3;
  assert.equal(lit(), false);
  app.transient.btn = { pressed: true }; await set('btn', {});
  assert.equal(lit(), true, 'pressed');
  app.transient.btn = { pressed: false }; await set('btn', {});
  assert.equal(lit(), true, 'released');
  await set('sw', { on: false }); assert.equal(lit(), false, 'switched off');
  await set('sw', { on: true }); assert.equal(lit(), false, 'switched on again');
}));

test('LM317: 1.25 V to 12.7 V', () => live('LM317', async () => {
  await set('pot', { pos: 0 }); near(V('u1.OUT') - V('ps.-'), 1.25, 0.1, 'lowest');
  await set('pot', { pos: 1 }); near(V('u1.OUT') - V('ps.-'), 12.7, 0.4, 'highest');
}));

test('bridge rectifier: about 7 V DC', () => live('bridge rectifier', async () => {
  near(V('c1.+') - V('c1.-'), 7, 1, 'output');
}));

test('DHT22, DS18B20 and stepper print what they should', async () => {
  open(example('DHT22')); assert.match((await run({ ms: 2500 })).out, /Temperature: 24\.5 C {2}Humidity: 55\.0 %/);
  open(example('DS18B20')); assert.match((await run({ ms: 2500 })).out, /Sensors found: 1\s+21\.50/);
  open(example('Stepper motor')); const r = await run({ ms: 2500 });
  assert.match(r.out, /clockwise\s+and back/); assert.deepEqual(r.warnings, []);
});

// A small firmware in machine code: D8…D11 HIGH one after the other, 2.5 ms each (a stepper's coils),
// and 25 % PWM from timer 0 on D6.
function coilFirmware() {
  const ldi = (d, k) => 0xe000 | ((k & 0xf0) << 4) | ((d - 16) << 4) | (k & 15), out = (a, r) => 0xb800 | ((a & 0x30) << 5) | (r << 4) | (a & 15);
  const io = (a, k) => [ldi(16, k), out(a, 16)];
  const w = [...io(0x04, 0x0f), ...io(0x0a, 0x40), ...io(0x27, 64), ...io(0x24, 0x83), ...io(0x25, 3)], loop = w.length;
  for (const p of [1, 2, 4, 8]) w.push(...io(0x05, p), ldi(24, 10000 & 255), ldi(25, 10000 >> 8), 0x9701, 0xf7f1); // sbiw r24, 1; brne
  w.push(0xc000 | ((loop - w.length - 1) & 0xfff)); // rjmp loop
  const bytes = w.flatMap((x) => [x & 255, x >> 8]), lines = [];
  for (let a = 0; a < bytes.length; a += 16) {
    const b = bytes.slice(a, a + 16), rec = [b.length, a >> 8, a & 255, 0, ...b];
    lines.push(':' + [...rec, -rec.reduce((s, x) => s + x, 0) & 255].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase());
  }
  return [...lines, ':00000001FF', ''].join('\n');
}
test('Real ATmega: a stepper follows every step, while PWM is still averaged', async () => {
  open(example('Stepper motor'));
  const vis = WB.PARTS.stepper28.visualize, turns = [];
  let duty = [];
  WB.PARTS.stepper28.visualize = (c) => { const v = vis(c); turns.push(v.turn); if (app.runtime) duty.push(app.sim.pins.D6 && app.sim.pins.D6.duty); return v; };
  try { const r = await run({ hex: coilFirmware(), ms: 1500 }); assert.deepEqual(r.errors, []); } finally { WB.PARTS.stepper28.visualize = vis; }
  // one step of 1/2048 turn every 2.5 ms, always the same way
  assert.ok(Math.abs(turns.at(-1)) > 0.1, `turned ${turns.at(-1)}`);
  for (let i = 1; i < turns.length; i++) assert.ok((turns[i] - turns[i - 1]) * Math.sign(turns.at(-1)) > -1e-9, 'the motor turned back');
  near(duty.at(-1), 0.25, 0.02, 'PWM duty');
});
