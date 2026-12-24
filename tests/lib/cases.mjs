// Reads the test sketches: tests/sketches/*.ino and tests/mistakes.txt
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const TESTS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const marked = (code, mark) => code.split('\n').flatMap((l, i) => (l.includes(mark) ? [i + 1] : []));

/** tests/sketches/<name>.ino, with its settings from comments ("// board: …") and <name>.out (what it prints) */
export function sketches() {
  const dir = path.join(TESTS, 'sketches');
  return fs.readdirSync(dir).filter((f) => f.endsWith('.ino')).sort().map((f) => {
    const code = read(path.join(dir, f)), out = path.join(dir, f.replace(/ino$/, 'out'));
    const get = (k) => (new RegExp(`^// ${k}: (.*)$`, 'm').exec(code) || [])[1];
    return {
      name: f.slice(0, -4), code, out, expected: fs.existsSync(out) ? read(out) : null, byHand: /by hand/.test(get('expected result') || ''),
      board: get('board') || 'board-uno-r3', wires: (get('wires') || '').split(/,\s*/).filter(Boolean).map((w) => w.split('-')), input: get('input'), warnLines: marked(code, '// warning'), onlyRealWarns: marked(code, '// (the real compiler warns)'),
    };
  });
}

/** tests/mistakes.txt */
export function mistakes() {
  return read(path.join(TESTS, 'mistakes.txt')).split(/^=== /m).slice(1).map((t) => {
    const nl = t.indexOf('\n'), [name, words, board] = t.slice(0, nl).split('|').map((x) => x.trim()), code = t.slice(nl + 1);
    return { name, words: words || '', board: board || 'board-uno-r3', code, errorLines: marked(code, '//!'), realLines: marked(code, '//~'), warnLines: marked(code, '//?') };
  });
}

/** The circuit of a sketch test: the board, with jumper wires between its own pins */
export const circuit = (c) => ({
  parts: [{ id: 'U1', type: c.board, x: 100, y: 100, rot: 0, props: {} }],
  wires: (c.wires || []).map(([a, b], i) => ({ id: 'w' + i, a: { part: 'U1', pin: a }, b: { part: 'U1', pin: b }, color: '#2f9e44' })),
  code: '',
});
/** Types the "// input:" text into the Serial Monitor once the sketch runs */
export const typing = (c, advance) => (c.input ? async (app) => { await advance(200); if (app.runtime) app.runtime.serialInput(c.input + '\n'); } : undefined);
