// Every built-in example runs for a second without an error or a warning. The examples are split
// over a few test files because Node runs test files at the same time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WB, open, run } from './app.mjs';

export function examples(part, parts) {
  WB.EXAMPLES.forEach((x, i) => {
    if (i % parts !== part) return;
    test(x.slug, async () => {
      open(x.build());
      const r = await run({ ms: 1000 });
      assert.deepEqual(r.errors, []);
      assert.deepEqual(r.warnings, []);
      assert.ok(r.live, 'the simulation stopped by itself');
    });
  });
}
