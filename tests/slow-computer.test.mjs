// A circuit with a capacitor keeps the sketch's time, also when the page draws only a few frames a second
import test from 'node:test';
import assert from 'node:assert/strict';
import { WB, app, open, run } from './lib/app.mjs';

const wire = (i, a, p, b, q) => ({ id: 'w' + i, a: { part: a, pin: p }, b: { part: b, pin: q }, color: '#c00', pts: [] });
const part = (id, type, props, x) => ({ id, type, x, y: 0, rot: 0, name: id, props: { ...WB.PARTS[type].defaults, ...props } });
// pin 7 → 10 kΩ → A0 → 100 µF → GND: RC = 1 s
const RC = (o = {}) => ({
  parts: [part('U', 'board-uno-r3', {}, 0), part('R', 'resistor', { ohms: 10000 }, 400), part('C', 'ecap', { farads: 100e-6 }, 500)],
  wires: [wire(1, 'U', 'D7', 'R', '1'), wire(2, 'R', '2', 'U', 'A0'), wire(3, 'R', '2', 'C', '+'), wire(4, 'C', '-', 'U', 'GND3')], code: '', ...o,
});
const fps = async (n, fn) => {
  const raf = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (f) => setTimeout(() => f(performance.now()), 1000 / n);
  try { return await fn(); } finally { globalThis.requestAnimationFrame = raf; }
};

for (const n of [60, 10, 1.7]) {
  test(`charging and discharging at ${n} frames per second`, () => fps(n, async () => {
    open(RC());
    const r = await run({ ms: 9000, code: `
unsigned long t0;
void show(char c) { Serial.print(c); Serial.print(' '); Serial.print(millis() - t0); Serial.print(' '); Serial.println(analogRead(A0)); }
void setup() {
  Serial.begin(9600); pinMode(7, OUTPUT);
  digitalWrite(7, HIGH); t0 = millis();
  for (int i = 0; i < 9; i++) { delay(230); show('c'); }
  delay(130); digitalWrite(7, LOW); t0 = millis();
  for (int i = 0; i < 9; i++) { delay(230); show('d'); }
  Serial.println("#END");
}
void loop() {}` });
    assert.deepEqual(r.errors, []);
    const rows = r.out.trim().split('\n').map((l) => l.split(' '));
    assert.equal(rows.length, 18);
    const top = 5 * (1 - Math.exp(-2.2));
    for (const [c, ms, adc] of rows) {
      // right to within 20 ms (about one frame at normal speed), at any frame rate
      const at = (t) => (c === 'c' ? 5 * (1 - Math.exp(-t / 1000)) : top * Math.exp(-t / 1000));
      const got = (adc * 5) / 1023, [lo, hi] = [at(ms - 20), at(+ms + 20)].sort((x, y) => x - y);
      assert.ok(got > lo - 0.015 && got < hi + 0.015, `${c} after ${ms} ms: ${got.toFixed(3)} V, expected ${lo.toFixed(3)}–${hi.toFixed(3)} V`);
    }
  }));
}
test('a simulation-time limit: the run ends at it, counted from the start of the sketch', () => fps(1.7, async () => {
  open(RC());
  app.project.simTime = 2;
  let clock = 0;
  const stop = app.stopSim.bind(app), upload = app.uploadProgress;
  app.stopSim = () => { if (app.sim) clock = app.sim.clock; stop(); };
  app.uploadProgress = async () => { await new Promise((r) => setTimeout(r, 3000)); return !!app.sim; }; // longer than the limit
  let r;
  try {
    r = await run({ ms: 8000, code: 'void setup() { Serial.begin(9600); pinMode(7, OUTPUT); digitalWrite(7, HIGH); }\nvoid loop() { delay(100); Serial.print(millis()); Serial.print(" "); Serial.println(analogRead(A0)); }' });
  } finally { delete app.stopSim; app.uploadProgress = upload; app.project.simTime = 0; }
  assert.ok(Math.abs(clock - 2) < 0.003, `stopped at ${clock} s`);
  const rows = r.out.trim().split('\n').map((l) => l.split(' ').map(Number));
  assert.ok(rows.length >= 19, `${rows.length} readings`);
  // the last readings do not freeze while the page still has to stop the run
  for (const [ms, adc] of rows) assert.ok(Math.abs(adc - 1023 * (1 - Math.exp(-ms / 1000))) < 22, `${adc} at ${ms} ms`);
}));
test('a warning is logged once while its voltage changes', async () => {
  const p = RC();
  p.wires[2].b.pin = '-'; p.wires[3].a.pin = '+'; // the capacitor the wrong way round
  open(p);
  const r = await run({ ms: 3000, code: 'void setup() { pinMode(7, OUTPUT); digitalWrite(7, HIGH); }\nvoid loop() { delay(10); }' });
  assert.equal(r.warnings.filter((w) => /backwards/.test(w)).length, 1);
});
test('the same warning about two parts is logged twice', async () => {
  const p = RC({ parts: [part('U', 'board-uno-r3', {}, 0), part('LED1', 'led', {}, 400), part('LED2', 'led', {}, 500)],
    wires: [wire(1, 'U', 'D7', 'LED1', 'A'), wire(2, 'LED1', 'K', 'U', 'GND3'), wire(3, 'U', 'D8', 'LED2', 'A'), wire(4, 'LED2', 'K', 'U', 'GND3')] });
  open(p);
  const r = await run({ ms: 1000, code: 'void setup() { pinMode(7, OUTPUT); pinMode(8, OUTPUT); digitalWrite(7, HIGH); digitalWrite(8, HIGH); }\nvoid loop() { delay(10); }' });
  for (const n of ['LED1', 'LED2']) assert.equal(r.warnings.filter((w) => w.includes(n)).length, 1, r.warnings.join('\n'));
});
test('analogRead of a filtered PWM signal is steady', async () => {
  const p = RC();
  p.parts[2].props.farads = 10e-6;
  p.wires[0].a.pin = 'D9';
  open(p);
  const r = await run({ ms: 6000, code: 'void setup() { Serial.begin(9600); analogWrite(9, 127); delay(1500); for (int i = 0; i < 40; i++) { Serial.println(analogRead(A0)); delay(7); } Serial.println("#END"); }\nvoid loop() {}' });
  const v = r.out.trim().split('\n').map(Number);
  assert.equal(v.length, 40);
  assert.ok(Math.min(...v) >= 503 && Math.max(...v) <= 516, v.join(' ')); // 1023 × 127/255 = 509
});
