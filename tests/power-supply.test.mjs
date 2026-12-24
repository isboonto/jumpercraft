// A power supply with a current limit protects the parts connected to it; without one they burn out
import test from 'node:test';
import assert from 'node:assert/strict';
import { WB, app, open, advance } from './lib/app.mjs';

const wire = (i, a, p, b, q) => ({ id: 'w' + i, a: { part: a, pin: p }, b: { part: b, pin: q }, color: '#c00', pts: [] });
const part = (id, type, props, x) => ({ id, type, x, y: 0, rot: 0, name: id, props: { ...WB.PARTS[type].defaults, ...props } });
const SUPPLY = {
  psu: (volts, limit) => ({ part: part('PS', 'psu', { volts, ilimit: limit }, 0), plus: '+', minus: '-' }),
  psu2: (volts, limit) => ({ part: part('PS', 'psu2', { v1: volts, i1: limit }, 0), plus: '1+', minus: '1-' }),
};
async function connect(supply, volts, limit, type, a, b, during) {
  const s = SUPPLY[supply](volts, limit);
  open({ parts: [s.part, part('X', type, {}, 300)], wires: [wire(1, 'PS', s.plus, 'X', a), wire(2, 'X', b, 'PS', s.minus)], code: '' });
  await app.startSim();
  await advance(500);
  if (during) await during(app.project.parts[0]);
  const r = { burnt: !!app.sim.partState.X.burnt, vis: { ...app.results.vis.X }, supply: { ...app.results.vis.PS } };
  app.stopSim();
  return r;
}

for (const supply of ['psu', 'psu2']) {
  test(`${supply}: a 20 mA limit protects an LED at 5 V`, async () => {
    const r = await connect(supply, 5, 0.02, 'led', 'A', 'K');
    assert.equal(r.burnt, false);
    assert.ok(Math.abs(r.vis.i - 0.02) < 0.0005, `${r.vis.i} A through the LED`);
  });
  test(`${supply}: an LED burns out with a limit of 1 A`, async () => {
    assert.equal((await connect(supply, 5, 1, 'led', 'A', 'K')).burnt, true);
  });
  test(`${supply}: an LED burns out when the limit itself is too high for it`, async () => {
    assert.equal((await connect(supply, 5, 0.05, 'led', 'A', 'K')).burnt, true);
  });
  test(`${supply}: protects an RGB LED and a bulb`, async () => {
    assert.equal((await connect(supply, 5, 0.02, 'rgbled', 'R', 'COM')).burnt, false);
    assert.equal((await connect(supply, 30, 0.1, 'bulb', '1', '2')).burnt, false);
    assert.equal((await connect(supply, 30, 5, 'bulb', '1', '2')).burnt, true);
  });
}
test('psu: more volts while it runs, still protected', async () => {
  const r = await connect('psu', 1, 0.02, 'led', 'A', 'K', async (p) => { p.props.volts = 12; app.markDirty(); await advance(300); });
  assert.equal(r.burnt, false);
  assert.equal(r.supply.cc, true);
});
