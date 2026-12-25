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
