// The Quick simulation prints what the real board prints (tests/sketches, see tests/README.md)
import test from 'node:test';
import assert from 'node:assert/strict';
import { sketches, circuit, typing } from './lib/cases.mjs';
import { open, run, advance } from './lib/app.mjs';

for (const c of sketches()) {
  test(c.name, async () => {
    assert.ok(c.expected !== null, `${c.name}.out is missing: run  node tests/real.mjs --update`);
    open(circuit(c));
    const r = await run({ code: c.code, during: typing(c, advance) });
    assert.deepEqual(r.errors, []);
    assert.equal(r.out, c.expected);
    assert.ok(r.ended, 'the sketch did not reach #END');
    assert.deepEqual(r.warnLines, c.warnLines, r.warnings.join('\n'));
  });
}
