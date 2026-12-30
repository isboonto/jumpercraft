// Valid C++ that the Quick simulation can't do gives an error on its line, never a wrong result
import test from 'node:test';
import assert from 'node:assert/strict';
import { open, run } from './lib/app.mjs';

const cases = [
  ['a reference as a variable', 'int x = 5;\nint &r = x;\nr = 6;', 5],
  ['the bytes of a longer number', 'long v = 1000;\nbyte *b = (byte *)&v;', 5],
  ['a pointer to a pointer', 'int a = 1, *p = &a;\nint **q = &p; **q = 2;', 5],
];
for (const [name, code, line] of cases) {
  test(name, async () => {
    open('board-uno-r3');
    const r = await run({ code: `// line 1\nvoid loop() {}\nvoid setup() {\n${code}\n}\n`, ms: 100 });
    assert.deepEqual(r.errorLines, [line], r.errors.join('\n'));
    assert.ok(!/Runtime error/.test(r.errors.join()));
  });
}
