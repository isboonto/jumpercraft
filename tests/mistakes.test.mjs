// Common mistakes are found before the sketch runs, on the right line (tests/mistakes.txt)
import test from 'node:test';
import assert from 'node:assert/strict';
import { mistakes, circuit } from './lib/cases.mjs';
import { open, run } from './lib/app.mjs';

for (const c of mistakes()) {
  test(c.name, { todo: c.name.startsWith('known bug') }, async () => {
    open(circuit(c));
    const r = await run({ code: c.code, ms: 100 });
    if (c.warnLines.length) {
      assert.deepEqual(r.errors, []);
      assert.deepEqual(r.warnLines, c.warnLines);
      assert.ok(r.warnings.join('\n').includes(c.words), r.warnings.join('\n'));
      return;
    }
    assert.ok(r.errors.length, 'the mistake was not found');
    assert.ok(!/Runtime error/.test(r.errors.join()), 'found only while running: ' + r.errors.join('\n'));
    if (c.errorLines.length) assert.deepEqual(r.errorLines, c.errorLines, r.errors.join('\n'));
    assert.ok(!r.errors.join().includes("reference to `setup'") || c.words === 'setup', r.errors.join('\n'));
    assert.ok(r.errors.join('\n').includes(c.words), `the message should contain "${c.words}": ${r.errors.join('\n')}`);
  });
}
