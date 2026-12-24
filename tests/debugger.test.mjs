// The sketch debugger: breakpoints, stepping and the values of variables
import test from 'node:test';
import assert from 'node:assert/strict';
import { open, run, advance } from './lib/app.mjs';

const code = `int total = 0;
void add(int by) {
  static int calls = 0;
  calls++;
  total += by;
}
void setup() {
}
void loop() {
  add(5);
  delay(20);
}`;

test('stops at a breakpoint, steps and shows variables', async () => {
  open('board-uno-r3');
  const r = await run({ code, ms: 10, during: async (app) => {
    const d = app.debugger;
    d.setBreakpoints(new Set([5]));
    await advance(1000, () => d.paused);
    assert.ok(d.paused, 'it did not stop at the breakpoint');
    assert.equal(d.line, 5);
    const vars = () => Object.fromEntries(d.variables().map((v) => [v.name, v.text]));
    const before = +vars().total;
    assert.equal(vars().by, '5');
    assert.equal(+vars().calls, before / 5 + 1);
    d.setBreakpoints(new Set());
    app.debugResume('step');
    await advance(1000, () => d.paused);
    assert.ok(d.paused, 'it did not stop after one step');
    assert.equal(+vars().total, before + 5);
    app.debugResume();
    await advance(100);
    assert.ok(!d.paused);
  } });
  assert.deepEqual(r.errors, []);
});
