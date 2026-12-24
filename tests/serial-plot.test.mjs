// The graph in the Serial Monitor: which printed lines become which points
import test from 'node:test';
import assert from 'node:assert/strict';
import { WB, app, open, advance } from './lib/app.mjs';

const P = WB.SerialPlot;
const after = (text) => { P.reset(); P.feed(text); return { names: [...P.names], rows: P.rows.map((r) => [...r.v]) }; };

test('one number per line', () => assert.deepEqual(after('1\r\n2.5\r\n-3e2\n'), { names: ['value 1'], rows: [[1], [2.5], [-300]] }));
test('several numbers per line', () => assert.deepEqual(after('1,2\n3 4\n5\t6\n'), { names: ['value 1', 'value 2'], rows: [[1, 2], [3, 4], [5, 6]] }));
test('names', () => assert.deepEqual(after('temp:23.5,light:512\ntemp:24 light:500\n'), { names: ['temp', 'light'], rows: [[23.5, 512], [24, 500]] }));
test('a word before the number, a unit after it', () => assert.deepEqual(after('Temperature = 23.5 C\n'), { names: ['Temperature'], rows: [[23.5]] }));
test('a first line of names', () => assert.deepEqual(after('temp,light\n23,500\n'), { names: ['temp', 'light'], rows: [[23, 500]] }));
test('a name of two words needs a colon or =', () => assert.deepEqual(after('Light level: 512\nWaiting for 3 s\n'), { names: ['Light level'], rows: [[512]] }));
test('a name that ends in a number', () => assert.deepEqual(after('Sensor 1: 512, Sensor 2: 300\nSensor 1: 510, Sensor 2: 301\n'), { names: ['Sensor 1', 'Sensor 2'], rows: [[512, 300], [510, 301]] }));
test('names with brackets, numbers and units in the line', () => assert.deepEqual(after('Motor speed (PWM): 128\nSensor 1 value: 5\nReading #5: 6\nV=3.3 V I=20 mA\nDistance is 23 cm\n').names, ['Motor speed (PWM)', 'Sensor 1 value', 'Reading #5', 'V', 'I', 'Distance']));
test('a number inside a sentence is not data, one with a unit is', () => assert.deepEqual(after('Potentiometer 1 ready\nLED 1 on\nDistance 23 cm\n'), { names: ['Distance'], rows: [[23]] }));
test('text is not data', () => assert.deepEqual(after('Starting...\nLogging every 100 ms\n\n[Bridge] add(1, 2) → 3\n'), { names: [], rows: [] }));
test('a line that arrives in pieces', () => { P.reset(); P.feed('12'); assert.equal(P.rows.length, 0); P.feed('3\n4'); P.feed('5\n'); assert.deepEqual(P.rows.map((r) => r.v[0]), [123, 45]); });
test('only the newest 500 lines are kept', () => {
  after(Array.from({ length: 1200 }, (_, i) => i).join('\n') + '\n');
  assert.deepEqual([P.rows.length, P.rows[0].n, P.rows[499].v[0]], [500, 701, 1199]);
});
test('a hidden line does not count for the scale', () => {
  after('a:1,b:1000\na:2,b:900\n');
  assert.ok(P.range()[1] > 1000);
  P.hidden.add(1);
  assert.ok(P.range()[1] < 3);
});
test('a value that never changes, and nothing at all, still have a scale', () => {
  after('5\n5\n'); assert.ok(P.range()[0] < 5 && P.range()[1] > 5);
  after('0\n'); assert.deepEqual(P.range(), [-1, 1]);
  after(''); assert.equal(P.range(), null);
});
test('a running sketch fills the graph, a new start empties it', async () => {
  const board = { id: 'U', type: 'board-uno-r3', x: 0, y: 0, rot: 0, name: 'U1', props: {} };
  open({ parts: [board], wires: [], code: 'int n = 0;\nvoid setup() { Serial.begin(9600); }\nvoid loop() { Serial.print("n:"); Serial.print(n); Serial.print(",twice:"); Serial.println(2 * n); n++; delay(100); }' });
  P.show(true, true);
  await app.startSim();
  await advance(10000, () => P.rows.length >= 5);
  assert.deepEqual([[...P.names], [...P.rows[4].v]], [['n', 'twice'], [4, 8]]);
  app.stopSim();
  await app.startSim();
  assert.ok(P.rows.length <= 1);
  app.stopSim();
  P.show(false, true);
});
test('what was printed last before a stop does not appear in the next run', async () => {
  open({ parts: [{ id: 'U', type: 'board-uno-r3', x: 0, y: 0, rot: 0, name: 'U1', props: {} }], wires: [], code: 'void setup() { Serial.begin(9600); }\nvoid loop() { delay(500); }' });
  await app.startSim();
  await advance(300);
  app.serialOut('793\n');
  app.stopSim();
  assert.match(document.querySelector('#serial-out').textContent, /793/);
  app.serialOut('794\n'); // a late piece of the old run
  await app.startSim();
  await advance(300);
  assert.deepEqual([P.rows.length, document.querySelector('#serial-out').textContent], [0, '']);
  app.stopSim();
});
