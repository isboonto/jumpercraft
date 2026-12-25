// Transistors, MOSFETs, diodes, thyristors; every type of every part, against datasheet and textbook values
import test from 'node:test';
import assert from 'node:assert/strict';
import { WB, app, open, run } from './lib/app.mjs';
import { near, project, V, amps, vis, set, circuit, bat, R } from './lib/circuit.mjs';

test('every type of every part: pins, drawing, schematic and SPICE export', () => {
  open('board-uno-r3');
  for (const [type, d] of Object.entries(WB.PARTS)) {
    const f = (d.inspector || []).find?.((q) => q.key === 'model');
    for (const m of f ? f.options.map((o) => (Array.isArray(o) ? o[0] : o)) : [undefined]) {
      const props = { ...d.defaults, ...(m === undefined ? {} : { model: m }) }, name = `${type} ${m ?? ''}`;
      const pins = d.pins(props), ids = pins.map((q) => q.id);
      assert.equal(new Set(ids).size, ids.length, name + ': two pins with the same name');
      if (d.holes || d.annotation || d.board) continue;
      const svg = d.render({ id: 'x', type, props, rot: 0 }, {});
      assert.ok(!/NaN|undefined/.test(svg), name + ': ' + (/.{30}(NaN|undefined).{20}/.exec(svg) || [''])[0]);
      const [x, y, w, h] = d.bbox(props);
      for (const q of pins) assert.ok(q.x >= x - 1 && q.x <= x + w + 1 && q.y >= y - 1 && q.y <= y + h + 1, `${name}: pin ${q.id} is outside the part`);
      Object.assign(app.project, { parts: [{ id: 'P', type, x: 0, y: 0, rot: 0, name: 'P1', props }, { id: 'B', type: 'battery', x: 500, y: 0, rot: 0, name: 'B1', props: { volts: 5 } }],
        wires: [{ id: 'w', a: { part: 'B', pin: '+' }, b: { part: 'P', pin: ids[0] }, pts: [] }, { id: 'v', a: { part: 'B', pin: '-' }, b: { part: 'P', pin: ids.at(-1) }, pts: [] }] });
      app.topo = null;
      const sheet = WB.Schematic.build ? WB.Schematic.build(app) : null, net = WB.Spice.build(app);
      assert.ok(!/NaN|undefined/.test(JSON.stringify(sheet) + JSON.stringify(net)), name + ': schematic or SPICE');
    }
  }
});

test('the search knows type numbers', () => {
  const T = (t, q) => WB.typeFor(WB.PARTS[t], q);
  assert.equal(T('npn', 'bc337'), 'BC337'); assert.equal(T('zener', '1N4733'), '5V1'); assert.equal(T('opamp', 'LM324'), 'LM324'); assert.equal(T('regulator', '78L05'), '78L05');
  assert.equal(T('npn', 'transistor'), undefined); assert.equal(T('resistor', '100'), undefined);
  assert.match(WB.partWords(WB.PARTS.diode), /1N4007/);
});

for (const [type, models, pol] of [['npn', ['2N2222', '2N3904', '2N4401', 'BC547', 'BC337', 'BD139', 'TIP31C', 'TIP41C'], 1], ['pnp', ['2N3906', '2N2907', '2N4403', 'BC557', 'BC327', 'BD140', 'TIP32C', 'TIP42C'], -1]]) {
  test(`${type} transistors: gain, saturation, V(BE)`, async () => {
    for (const model of models) {
      const m = WB.DEV[pol > 0 ? 'NPN' : 'PNP'][model], sup = pol > 0 ? ['B.+', 'B.-'] : ['B.-', 'B.+'];
      const w = `${sup[0]} RB.1, RB.2 Q.B, ${sup[0]} RC.1, RC.2 Q.C, ${sup[1]} Q.E`;
      await circuit({ B: bat(10), RB: R(1e6), RC: R(100), Q: [type, { model }] }, w, () => {
        const vbe = pol * (V('Q.B') - V('Q.E')), ib = (10 - vbe) / 1e6;
        near(vbe, 0.6, 0.12, model + ' VBE'); near(pol * (V(sup[0]) - V('Q.C')) / 100 / ib, m.beta * (1 + (m.vaf ? (pol * (V('Q.C') - V('Q.E')) - vbe) / m.vaf : 0)), m.beta * (m.vaf ? 0.07 : 0.03), model + ' beta');
      });
      await circuit({ B: bat(10), RB: R(1000), RC: R(1000), Q: [type, { model }] }, w, (warn) => { near(pol * (V('Q.C') - V('Q.E')), m.vsat ?? 0.1, m.vsat ? 0.05 : 0.095, model + ' VCE(sat)'); assert.deepEqual(warn, []); });
    }
  });
}
test('too much collector current gives a warning', () =>
  circuit({ B: bat(10), RB: R(470), RC: R(22), Q: ['npn', { model: '2N3904' }] }, 'B.+ RB.1, RB.2 Q.B, B.+ RC.1, RC.2 Q.C, B.- Q.E', (w) => assert.match(w.join(), /max 200 mA/)));

test('MOSFETs: off below the threshold, on-resistance above it', async () => {
  for (const [t, tbl, pol] of [['nmos', 'NMOS', 1], ['pmos', 'PMOS', -1]]) for (const [model, m] of Object.entries(WB.DEV[tbl])) {
    const s = pol > 0 ? ['B.+', 'B.-', 'G.+', 'G.-'] : ['B.-', 'B.+', 'G.-', 'G.+'];
    const w = `${s[0]} RL.1, RL.2 Q.D, ${s[1]} Q.S, ${s[2]} Q.G, ${s[3]} Q.S`;
    await circuit({ B: bat(10), G: bat(10), RL: R(100), Q: [t, { model }] }, w, async () => {
      near(Math.abs(V('Q.D') - V('Q.S')), (10 * m.ron) / (100 + m.ron), 0.01, model + ' on');
      await set('G', { volts: m.vth - 0.3 }); near(Math.abs(V('Q.D') - V('Q.S')), 10, 0.01, model + ' off');
    });
  }
});

test('Zeners hold their voltage; diodes warn above their limits', async () => {
  for (const [model, z] of Object.entries(WB.DEV.ZENERS)) await circuit({ B: bat(30), R: R(1000), Z: ['zener', { model }] }, 'B.+ R.1, R.2 Z.K, Z.A B.-', () => near(V('Z.K') - V('Z.A'), z.vz, 0.15, model));
  assert.equal(WB.DEV.ZENERS['4V7'].label, '4.7 V (1N4732A)'); assert.equal(WB.DEV.ZENERS['12V'].label, '12 V (1N4742A)'); assert.equal(WB.DEV.ZENERS['24V'].label, '24 V (1N4749A)');
  await circuit({ B: bat(12), R: R(6), D: ['diode', { model: '1N4007' }] }, 'B.+ R.1, R.2 D.A, D.K B.-', (w) => assert.match(w.join(), /max 1 A/));
  await circuit({ B: bat(30), R: R(1000), D: ['diode', { model: 'schottky' }] }, 'B.+ R.1, R.2 D.K, D.A B.-', (w) => assert.match(w.join(), /max 20 V/));
});

test('bridge rectifier: both half-waves reach the load, two diode drops lower', () =>
  circuit({ G: ['fgen', { shape: 'sine', freq: 50, vpp: 20, floating: true }], D: ['bridge'], R: R(100000), C: ['ecap', { farads: 1e-5 }] }, 'G.+ D.~1, G.COM D.~2, D.+ R.1, D.- R.2, D.+ C.+, D.- C.-', () => near(V('D.+') - V('D.-'), 10 - 1.4, 0.4), 1500));

test('thyristor: stays on after the gate pulse, off when its current stops', async () => {
  for (const model of ['C106', 'BT151']) await circuit({ B: bat(12), K: ['switch', { on: true }], L: R(100), RG: R(1000), G: ['switch', { on: false }], Q: ['scr', { model }] }, 'B.+ K.C, K.2 L.1, L.2 Q.A, Q.K B.-, G.C B.+, G.2 RG.1, RG.2 Q.G', async (w) => {
    near(V('L.2'), 12, 0.05, 'off'); await set('G', { on: true }); near(V('Q.A') - V('Q.K'), 1, 0.15, 'on');
    await set('G', { on: false }); near(V('Q.A') - V('Q.K'), 1, 0.15, 'latched');
    await set('K', { on: false }); await set('K', { on: true }); near(V('L.2'), 12, 0.05, 'off again'); assert.deepEqual(w, []);
  });
});
test('thyristor: stays latched with LEDs in series', async () => {
  for (const n of [1, 3]) await circuit({ B: bat(9), L: R(330), RG: R(10000), G: ['switch', { on: false }], Q: ['scr'], ...Object.fromEntries([...Array(n)].map((_, i) => ['D' + i, ['led']])) },
    'B.+ L.1, L.2 D0.A, ' + [...Array(n - 1)].map((_, i) => `D${i}.K D${i + 1}.A, `).join('') + `D${n - 1}.K Q.A, Q.K B.-, G.C B.+, G.2 RG.1, RG.2 Q.G`, async () => {
      assert.ok(amps('D0') < 1e-6, 'off'); await set('G', { on: true }); assert.ok(amps('D0') > 3e-3, 'on');
      await set('G', { on: false }); assert.ok(amps('D0') > 3e-3, n + ' LEDs: latched');
    });
});
test('TRIAC: conducts both half-waves with gate current, none without', async () => {
  const at = async (on) => { let q = 0; await circuit({ G: ['fgen', { shape: 'sine', freq: 50, vpp: 20 }], L: R(220), RG: R(330), K: ['switch', { on }], Q: ['triac'], M: ['multimeter', { mode: 'V~' }] }, 'G.+ L.1, L.2 Q.MT2, Q.MT1 G.COM, L.2 K.C, K.2 RG.1, RG.2 Q.G, M.V L.1, M.COM L.2', () => { q = Math.sqrt(app.results.elements.find((e) => e.part === 'L').i2) * 220; }, 2000); return q; };
  // (peak 10 V − 1 V, 220 of 270 Ω, and off around each zero crossing)
  assert.ok(await at(false) < 0.05); const rms = await at(true); assert.ok(rms > 3.9 && rms < 5.2, `load voltage ${rms} V`);
});
