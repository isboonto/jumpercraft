// Digital chips, the DHT, DallasTemperature and Stepper libraries, stepper motors, against datasheet and textbook values
import test from 'node:test';
import assert from 'node:assert/strict';
import { WB, app, open, run } from './lib/app.mjs';
import { near, project, V, amps, vis, set, circuit, bat, R } from './lib/circuit.mjs';

// ---- chips: a sketch sets the inputs and prints the outputs
const chipTest = (type, wires, body, setup = '') => async (expected) => {
  open(project({ U: ['board-mega'], C: [type] }, wires));
  const r = await run({ code: `void clk(int p) { digitalWrite(p, HIGH); digitalWrite(p, LOW); }\nvoid setup() { Serial.begin(9600); ${setup}\n${body}\nSerial.println("#END"); }\nvoid loop() {}`, ms: 5000 });
  assert.deepEqual(r.errors, []); assert.deepEqual(r.warnings, []);
  assert.equal(r.out.trim().replace(/\n/g, ' '), expected);
};
const outs = (...p) => p.map((n) => `pinMode(${n}, OUTPUT);`).join(' ');
test('74HC74: takes D on the rising edge, divides by two, clears', () =>
  chipTest('ff7474', 'C.14 U.5V, C.7 U.GND, U.D2 C.1, U.D3 C.2, U.D4 C.3, C.4 U.5V, C.5 U.D22, C.6 U.D23, C.13 U.5V, C.10 U.5V, C.8 C.12, C.11 U.D4, C.9 U.D24',
    `#define P Serial.print(digitalRead(22)); Serial.print(digitalRead(23)); Serial.println(digitalRead(24));
P digitalWrite(3, HIGH); P clk(4); P digitalWrite(3, LOW); P clk(4); P digitalWrite(3, HIGH); clk(4); P digitalWrite(2, LOW); P`, outs(2, 3, 4) + 'digitalWrite(2, HIGH);')('010 010 101 101 010 101 011'));
test('74HC161: counts, carries, loads', () =>
  chipTest('cnt161', 'C.16 U.5V, C.8 U.GND, C.1 U.5V, C.2 U.D2, C.3 U.5V, C.4 U.GND, C.5 U.5V, C.6 U.GND, C.7 U.5V, C.10 U.5V, C.9 U.D3, C.14 U.D22, C.13 U.D23, C.12 U.D24, C.11 U.D25, C.15 U.D26',
    'for (int i = 0; i < 18; i++) { int n = 0; for (int k = 0; k < 5; k++) n |= digitalRead(22 + k) << k; Serial.println(n); clk(2); } digitalWrite(3, LOW); clk(2); Serial.println(digitalRead(22) + 2 * digitalRead(23) + 4 * digitalRead(24) + 8 * digitalRead(25));', outs(2, 3) + 'digitalWrite(3, HIGH);')('0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 31 0 1 5'));
test('CD4017: one output after the other', () =>
  chipTest('cd4017', `C.16 U.5V, C.8 U.GND, C.13 U.GND, C.14 U.D2, C.15 U.D3, ${[3, 2, 4, 7, 10, 1, 5, 6, 9, 11].map((p, i) => `C.${p} U.D${22 + i}`).join(', ')}, C.12 U.D32`,
    'for (int i = 0; i < 12; i++) { for (int k = 0; k < 10; k++) if (digitalRead(22 + k)) Serial.print(k); Serial.println(digitalRead(32) ? "h" : "l"); clk(2); } clk(3); Serial.println(digitalRead(22));', outs(2, 3))('0h 1h 2h 3h 4h 5l 6l 7l 8l 9l 0h 1h 1'));
test('74HC138: the selected output is low', () =>
  chipTest('dec138', `C.16 U.5V, C.8 U.GND, C.1 U.D2, C.2 U.D3, C.3 U.D4, C.4 U.D5, C.5 U.GND, C.6 U.5V, ${[15, 14, 13, 12, 11, 10, 9, 7].map((p, i) => `C.${p} U.D${22 + i}`).join(', ')}`,
    'for (int i = 0; i < 9; i++) { digitalWrite(2, i & 1); digitalWrite(3, i & 2); digitalWrite(4, i & 4); digitalWrite(5, i == 8); int n = 0; for (int k = 0; k < 8; k++) n |= !digitalRead(22 + k) << k; Serial.println(n); }', outs(2, 3, 4, 5))('1 2 4 8 16 32 64 128 0'));
test('74HC165: reads 8 inputs', () =>
  chipTest('sr165', 'C.16 U.5V, C.8 U.GND, C.1 U.D2, C.2 U.D3, C.15 U.GND, C.10 U.GND, C.9 U.D22, C.11 U.5V, C.12 U.GND, C.13 U.5V, C.14 U.GND, C.3 U.GND, C.4 U.5V, C.5 U.5V, C.6 U.5V',
    'digitalWrite(2, LOW); digitalWrite(2, HIGH); int n = 0; for (int i = 0; i < 8; i++) { n = (n << 1) | digitalRead(22); clk(3); } Serial.println(n, BIN);', outs(2, 3) + 'digitalWrite(2, HIGH);')('11100101'));
test('CD4051: the selected channel reaches the analog input', () =>
  chipTest('mux4051', 'C.16 U.5V, C.8 U.GND, C.7 U.GND, C.6 U.GND, C.11 U.D2, C.10 U.D3, C.9 U.D4, C.3 U.A0, C.13 U.5V, C.14 U.GND, C.15 U.3V3, C.12 U.GND, C.1 U.5V, C.5 U.GND, C.2 U.5V, C.4 U.3V3',
    'for (int i = 0; i < 8; i++) { digitalWrite(2, i & 1); digitalWrite(3, i & 2); digitalWrite(4, i & 4); Serial.println(analogRead(A0)); }', outs(2, 3, 4))('1023 0 675 0 1023 0 1023 675'));
// ---- libraries
const sketch = async (parts, wires, code, ms = 5000) => { open(project({ U: ['board-uno-r3'], ...parts }, wires)); const r = await run({ code, ms }); assert.deepEqual(r.errors, []); return r; };
const DHT = (type, body) => `#include <DHT.h>\nDHT dht(2, ${type});\nvoid setup() { Serial.begin(9600); dht.begin(); float t = dht.readTemperature(), h = dht.readHumidity(); ${body} Serial.println("#END"); }\nvoid loop() {}`;
const D = 'D.VCC U.5V, D.GND U.GND, D.DATA U.D2';
test('DHT library', async () => {
  let r = await sketch({ D: ['dht', { model: 'DHT22', temp: 25.5, hum: 40 }] }, D, DHT('DHT22', 'Serial.println(t); Serial.println(h); Serial.println(dht.readTemperature(true)); Serial.println(dht.computeHeatIndex(t, h, false));'));
  assert.equal(r.out, '25.50\n40.00\n77.90\n25.15\n'); assert.deepEqual(r.warnings, []);
  r = await sketch({ D: ['dht', { model: 'DHT11', temp: 25.4, hum: 55 }] }, D, DHT('DHT11', 'Serial.println(t); Serial.println(h);')); assert.equal(r.out, '25.00\n55.00\n');
  r = await sketch({ D: ['dht', { model: 'DHT11' }] }, D, DHT('DHT22', 'if (isnan(t)) Serial.println("no sensor");')); assert.equal(r.out, 'no sensor\n'); assert.match(r.warnings.join(), /is a DHT11/);
});
const DS = '#include <OneWire.h>\n#include <DallasTemperature.h>\nOneWire bus(4);\nDallasTemperature sensors(&bus);\nvoid setup() { Serial.begin(9600); sensors.begin(); Serial.println(sensors.getDeviceCount()); unsigned long a = millis(); sensors.requestTemperatures(); Serial.println(millis() - a); Serial.println(sensors.getTempCByIndex(0)); Serial.println(sensors.getTempCByIndex(1)); Serial.println("#END"); }\nvoid loop() {}';
test('DallasTemperature: two DS18B20 on one wire, and the missing pull-up', async () => {
  const two = { A: ['ds18b20', { temp: 21.3 }], B: ['ds18b20', { temp: -10 }] }, w = 'A.VDD U.5V, A.GND U.GND, A.DQ U.D4, B.VDD U.5V, B.GND U.GND, B.DQ U.D4';
  let r = await sketch({ ...two, R: R(4700) }, w + ', R.1 U.D4, R.2 U.5V', DS); assert.equal(r.out, '2\n750\n21.25\n-10.00\n'); assert.deepEqual(r.warnings, []);
  r = await sketch(two, w, DS); assert.match(r.out, /-127\.00/); assert.match(r.warnings.join(), /no pull-up/);
});

/** the shaft's position (turns) at the end of a sketch */
async function turned(parts, wires, code, ms) {
  let t = 0; const solve = app.solveNow;
  app.solveNow = function () { const q = solve.apply(this, arguments); t = vis('M').turn; return q; };
  try { return [await sketch(parts, wires, code, ms), t]; } finally { delete app.solveNow; }
}
const ULN = 'D.8 U.GND, D.9 U.5V, M.COM U.5V, U.D8 D.1, U.D9 D.2, U.D10 D.3, U.D11 D.4, D.16 M.A, D.15 M.B, D.14 M.C, D.13 M.D';
test('28BYJ-48: Stepper library, half steps, wrong pin order', async () => {
  const lib = (o) => `#include <Stepper.h>\nStepper m(2048, ${o});\nvoid setup() { Serial.begin(9600); m.setSpeed(12); unsigned long a = millis(); m.step(129); Serial.println((millis() - a) / 100); delay(20); Serial.println("#END"); }\nvoid loop() {}`;
  const P = { D: ['uln2003'], M: ['stepper28'] };
  let [r, t] = await turned(P, ULN, lib('8, 10, 9, 11')); near(t, 0.0625, 0.001); assert.equal(r.out, '3\n'); assert.deepEqual(r.warnings, []);
  [r, t] = await turned(P, ULN, lib('8, 9, 10, 11')); near(t, 0, 0.001, 'wrong order: only hums');
  [r, t] = await turned(P, ULN, 'int s[8] = {1, 3, 2, 6, 4, 12, 8, 9};\nvoid setup() { for (int i = 8; i < 12; i++) pinMode(i, OUTPUT); for (int k = 0; k < 257; k++) { for (int i = 0; i < 4; i++) digitalWrite(8 + i, bitRead(s[k % 8], i)); delay(1); } delay(5); Serial.begin(9600); Serial.println("#END"); }\nvoid loop() {}'); near(t, 0.0625, 0.001, '256 half steps');
});
test('A4988 and NEMA 17: full steps, 1/16 steps, reset not connected', async () => {
  const P = { D: ['a4988'], M: ['nema17'], B: ['psu', { volts: 12 }] }, w = 'D.GND U.GND, D.VDD U.5V, D.VMOT B.+, D.GND2 B.-, U.D3 D.STEP, U.D4 D.DIR, D.1A M.A+, D.1B M.A-, D.2A M.B+, D.2B M.B-, U.D5 D.MS1, U.D5 D.MS2, U.D5 D.MS3';
  const go = 'void turn(int n) { for (int i = 0; i < n; i++) { digitalWrite(3, HIGH); delayMicroseconds(500); digitalWrite(3, LOW); delayMicroseconds(500); } }\nvoid setup() { Serial.begin(9600); pinMode(3, OUTPUT); pinMode(4, OUTPUT); pinMode(5, OUTPUT); digitalWrite(4, HIGH); delay(1); ';
  let [r, t] = await turned(P, w + ', D.RST D.SLP', go + 'turn(100); delay(5); Serial.println("#END"); }\nvoid loop() {}'); near(t, 0.5, 0.001); assert.deepEqual(r.warnings, []);
  [r, t] = await turned(P, w + ', D.RST D.SLP', go + 'digitalWrite(5, HIGH); digitalWrite(4, LOW); turn(160); delay(5); Serial.println("#END"); }\nvoid loop() {}'); near(t, -0.05, 0.001);
  [r, t] = await turned(P, w, go + 'turn(20); Serial.println("#END"); }\nvoid loop() {}'); near(t, 0, 1e-9); assert.match(r.warnings.join(), /Join RESET to SLEEP/);
});

test('28BYJ-48: no step is lost when the computer waits too long', async () => {
  // a busy computer: every wait of the sketch ends up to 6 ms late
  const st = globalThis.setTimeout; let n = 0;
  globalThis.setTimeout = (f, ms, ...a) => st(f, (ms || 0) + (ms > 0 ? (n = (n * 7 + 3) % 13) / 2 : 0), ...a);
  try {
    open(WB.EXAMPLES.find((e) => e.name.includes('Stepper motor')).build());
    const vis = WB.PARTS.stepper28.visualize, turns = [];
    WB.PARTS.stepper28.visualize = (c) => { const v = vis(c); turns.push(v.turn); return v; };
    try {
      const r = await run({ ms: 12000, code: '#include <Stepper.h>\nStepper m(2048, 8, 10, 9, 11);\nvoid setup() { Serial.begin(9600); m.setSpeed(12); m.step(300); delay(50); Serial.println("half"); m.step(-300); delay(50); Serial.println("#END"); }\nvoid loop() {}' });
      assert.ok(r.ended);
    } finally { WB.PARTS.stepper28.visualize = vis; }
    near(Math.max(...turns) * 2048, 300, 1.1, 'steps forward'); near(turns.at(-1) * 2048, 0, 1.1, 'steps after going back');
  } finally { globalThis.setTimeout = st; }
});
