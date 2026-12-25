// Op-amps, comparators, regulators, the 74HC14 oscillator, ULN2003, NTC and LM35, against datasheet and textbook values
import test from 'node:test';
import assert from 'node:assert/strict';
import { WB, app, open, run } from './lib/app.mjs';
import { near, project, V, amps, vis, set, circuit, bat, R } from './lib/circuit.mjs';

test('op-amps: ×11 amplifier and output limits; too little supply warns', async () => {
  for (const [model, m] of Object.entries(WB.DEV.OPAMPS)) {
    const low = m.vmax < 10, vs = low ? 5 : 15, [p, n, o] = m.units.at(-1);
    await circuit({ P: bat(vs), I: bat(0.2), U: ['opamp', { model }], R1: R(1000), R2: R(10000) }, `P.+ U.${m.vp}, P.- U.${m.vn}, I.- P.-, I.+ U.${p}, U.${n} R1.1, R1.2 P.-, U.${n} R2.1, R2.2 U.${o}`, async (w) => {
      near(V(`U.${o}`) - V('P.-'), Math.max(m.lr, 2.2), 0.01, model); assert.deepEqual(w, []);
      await set('I', { volts: 3 }); near(V(`U.${o}`) - V('P.-'), (vs - m.hr) * 11000 / 11050, 0.02, model + ' at its limit (50 Ω output)');
    });
  }
  await circuit({ P: bat(5), U: ['opamp', { model: 'TL072' }] }, 'P.+ U.8, P.- U.4', (w) => assert.match(w.join(), /at least 7 V/));
});

test('comparators: open-collector output', async () => {
  for (const model of ['LM393', 'LM339', 'LM311']) {
    const m = WB.PARTS.comparator.model({ model });
    for (const [p, n, o] of m.units) await circuit({ P: bat(5), I: bat(2), F: bat(2.5), U: ['comparator', { model }], RU: R(10000) }, `P.+ U.${m.vp}, P.- U.${m.vn}, I.- P.-, F.- P.-, I.+ U.${p}, F.+ U.${n}, RU.1 P.+, RU.2 U.${o}${m.gnd ? `, U.${m.gnd} P.-` : ''}`, async (w) => {
      near(V(`U.${o}`), 0, 0.05, model); await set('I', { volts: 3 }); near(V(`U.${o}`), 5, 0.01, model); assert.deepEqual(w, []);
    });
  }
});

test('regulators', async () => {
  for (const [model, m] of Object.entries(WB.DEV.REGS)) await circuit({ B: bat(m.vo + 5), U: ['regulator', { model }], R: R(m.vo * 50) }, 'B.+ U.IN, B.- U.GND, U.OUT R.1, R.2 B.-', (w) => { near(V('U.OUT') - V('U.GND'), m.vo, 0.02, model); assert.deepEqual(w, []); });
  for (const [model, vo] of [['7905', 5], ['7912', 12], ['7915', 15]]) await circuit({ B: bat(vo + 5), U: ['negreg', { model }], R: R(1000) }, 'B.- U.IN, B.+ U.GND, U.OUT R.1, R.2 U.GND', (w) => { near(V('U.OUT') - V('U.GND'), -vo, 0.02, model); near(Math.abs(amps('R')), vo / 1000, 1e-4); assert.deepEqual(w, []); });
  // LM317: 1.25 V · (1 + R2/R1) + 50 µA · R2
  for (const r2 of [100, 720, 1500]) await circuit({ B: bat(20), U: ['lm317'], R1: R(240), R2: R(r2), L: R(100) }, 'B.+ U.IN, U.OUT R1.1, R1.2 U.ADJ, U.ADJ R2.1, R2.2 B.-, U.OUT L.1, L.2 B.-', () => { near(V('U.OUT') - V('B.-'), 1.25 * (1 + r2 / 240) + 5e-5 * r2, 0.03, 'LM317'); near(amps('U'), (V('U.OUT') - V('B.-')) / 100 + 1.25 / 240, 1e-3, 'current from IN'); });
  await circuit({ B: bat(6), U: ['lm317'], R1: R(240), R2: R(1500), L: R(100) }, 'B.+ U.IN, U.OUT R1.1, R1.2 U.ADJ, U.ADJ R2.1, R2.2 B.-, U.OUT L.1, L.2 B.-', () => near(V('U.OUT') - V('B.-'), 4.3, 0.1, 'dropout'));
  for (const [r1, vo] of [[1e-1, 2.495], [10000, 4.99]]) await circuit({ B: bat(12), R: R(470), U: ['tl431'], R1: R(r1), R2: R(10000) }, 'B.+ R.1, R.2 U.K, U.A B.-, U.K R1.1, R1.2 U.REF, U.REF R2.1, R2.2 B.-', () => near(V('U.K') - V('U.A'), vo, 0.05, 'TL431'));
});

test('74HC14: RC oscillator', async () => {
  // thresholds 0.35 and 0.54 of VCC: T = RC · (ln(0.65/0.46) + ln(0.54/0.35)) = 0.78 RC
  await circuit({ B: bat(5), U: ['logic', { model: '74HC14' }], R: R(10000), C: ['ecap', { farads: 1e-5 }], S: ['scope', { tdiv: 50 }] }, 'B.+ U.14, B.- U.7, U.1 R.1, R.2 U.2, C.+ U.1, C.- B.-, S.CH1 U.2, S.GND B.-', () => {
    const v = app.sim.scope.S, up = v.filter((s, i) => i && v[i - 1].v1 < 2.5 && s.v1 >= 2.5).map((s) => s.t);
    assert.ok(up.length > 3); near((up.at(-1) - up[0]) / (up.length - 1), 78, 3, 'period in ms');
  }, 1500);
});

test('ULN2003 switches a relay and a lamp', () =>
  circuit({ B: bat(12), I: bat(5), U: ['uln2003'], L: R(100) }, 'B.- U.8, I.- U.8, I.+ U.1, U.16 L.1, L.2 B.+, U.9 B.+', async (w) => { near(V('U.16'), 0.86, 0.1, 'on'); await set('I', { volts: 0.5 }); near(V('U.16'), 12, 0.01, 'off'); assert.deepEqual(w, []); }));

test('NTC thermistor and LM35', async () => {
  near(WB.ntcOhms(25, 3950), 10000, 1); near(WB.ntcOhms(50, 3950), 3588, 5); near(WB.ntcOhms(0, 3950), 33620, 100);
  await circuit({ B: bat(5), N: ['ntc', { temp: 25 }], R: R(10000), U: ['lm35', { temp: 37 }] }, 'B.+ R.1, R.2 N.1, N.2 B.-, U.VS B.+, U.GND B.-', () => { near(V('N.1'), 2.5, 0.001); near(V('U.VOUT'), 0.37, 0.001); });
});
