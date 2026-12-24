// Compares the tests with the real thing: compiles every sketch for an UNO R3, Nano or Mega with the
// official Arduino compiler and runs the firmware on the emulated ATmega (avr8js).
//   node tests/real.mjs            -> checks tests/sketches/*.out and the marked lines of tests/mistakes.txt
//   node tests/real.mjs --update   -> writes the .out files from what the firmware prints
//   node tests/real.mjs strings    -> only the sketches with "strings" in their name
// It uses the arduino-cli that the JumperCraft app for Windows installs for its Real ATmega mode; set
// ARDUINO_CLI (the program) and ARDUINO_CLI_CONFIG (its .yaml file, optional) to use another one.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { sketches, mistakes, circuit, typing } from './lib/cases.mjs';

const own = path.join(process.env.LOCALAPPDATA || '', 'JumperCraft', 'arduino-cli');
const exe = process.env.ARDUINO_CLI || path.join(own, 'arduino-cli.exe'), yaml = process.env.ARDUINO_CLI ? process.env.ARDUINO_CLI_CONFIG : path.join(own, 'arduino-cli.yaml');
if (!fs.existsSync(exe)) { console.error(`arduino-cli was not found (${exe}). Choose "Real ATmega" once in the JumperCraft app, or set ARDUINO_CLI.`); process.exit(2); }
const FQBN = { 'board-uno-r3': 'arduino:avr:uno', 'board-nano': 'arduino:avr:nano:cpu=atmega328', 'board-mega': 'arduino:avr:mega:cpu=atmega2560' };
const args = process.argv.slice(2), update = args.includes('--update'), only = args.find((a) => !a.startsWith('--'));
const wanted = (c) => FQBN[c.board] && (!only || c.name.includes(only));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jumpercraft-tests-'));
let bad = 0;
const report = (name, problem) => { if (problem) bad++; console.log(`${problem ? '✗' : '✓'} ${name}${problem ? '\n    ' + problem.replace(/\n/g, '\n    ') : ''}`); };

function compile(c, k) {
  const dir = path.join(tmp, 's' + k, 'sketch'), out = path.join(tmp, 's' + k, 'out');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'sketch.ino'), c.code);
  const a = [...(yaml ? ['--config-file', yaml] : []), 'compile', '--fqbn', FQBN[c.board], '--warnings', 'default', '--build-path', path.join(tmp, 's' + k, 'build'), '--output-dir', out, dir];
  return new Promise((resolve) => execFile(exe, a, { maxBuffer: 1 << 24, windowsHide: true }, (err, so, se) => {
    const log = so + se, lines = (what) => [...new Set([...log.matchAll(new RegExp(`sketch\\.ino:(\\d+):(?:\\d+:)? (?:fatal )?${what}:`, 'g'))].map((m) => +m[1]))].sort((x, y) => x - y);
    resolve({ ok: !err, log, errors: lines('error'), warnings: lines('warning'), hex: err ? null : fs.readFileSync(path.join(out, 'sketch.ino.hex'), 'utf8') });
  }));
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

try {
  const S = sketches().filter((c) => wanted(c) && !c.byHand), M = mistakes().filter(wanted), jobs = [...S, ...M], done = [];
  // several compilers at a time, each in its own folder (the first one alone: it fills the core's cache)
  let next = 1;
  if (jobs.length) done[0] = await compile(jobs[0], 0);
  await Promise.all(Array.from({ length: Math.min(8, Math.max(2, os.cpus().length >> 1)) }, async () => { while (next < jobs.length) { const k = next++; done[k] = await compile(jobs[k], k); } }));

  const { WB, open, run, advance } = await import('./lib/app.mjs');
  // The app passes a pin's level through the circuit to another pin once per screen frame. On a real
  // board a jumper wire is instant, so here the wires of the test ("// wires: D7-D2") are exactly that.
  const P = WB.Avr.AvrRunner.prototype, applyInputs = P.applyInputs, start = P.start;
  let wires = [];
  P.wire = function (from) {
    for (const [a, b] of wires) {
      const x = this.pins.find((p) => p.name === a), y = this.pins.find((p) => p.name === b);
      if (!from || from === x.port) this.ports[y.port].setPin(y.bit, this.ports[x.port].pinState(x.bit) === WB.AVR8.PinState.High);
    }
  };
  P.applyInputs = function () { applyInputs.call(this); this.wire(); };
  P.start = function () { for (const k in this.ports) this.ports[k].addListener(() => this.wire(k)); start.call(this); };
  for (const [k, c] of S.entries()) {
    const b = done[k];
    if (!b.ok) { report(c.name, 'does not compile:\n' + b.log.slice(0, 1500)); continue; }
    open(circuit(c)); wires = c.wires;
    const r = await run({ hex: b.hex, during: typing(c, advance), ms: 20000 });
    if (!r.ended) { report(c.name, `the firmware did not reach #END. Printed:\n${r.out}\n${r.errors}`); continue; }
    if (update) fs.writeFileSync(c.out, r.out);
    const problems = [];
    if (!update && r.out !== c.expected) { const a = r.out.split('\n'), e = (c.expected || '').split('\n'), i = a.findIndex((l, j) => l !== e[j]); problems.push(`line ${i + 1} of the output: the board prints "${a[i]}", the .out file has "${e[i]}"`); }
    if (!same(b.warnings, [...c.warnLines, ...c.onlyRealWarns].sort((x, y) => x - y))) problems.push(`the compiler warns on lines ${b.warnings}, marked are ${c.warnLines}`);
    report(c.name, problems.join('\n'));
  }
  for (const [i, c] of M.entries()) {
    const b = done[S.length + i];
    if (c.warnLines.length) report(c.name, b.ok && same(b.warnings, c.warnLines) ? '' : `the compiler warns on lines ${b.warnings}, errors on ${b.errors}`);
    else report(c.name, b.ok ? 'the real compiler accepts this sketch' : !c.errorLines.length || same(b.errors, c.realLines.length ? c.realLines : c.errorLines) ? '' : `the compiler reports lines ${b.errors}, marked are ${c.errorLines}`);
  }
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(bad ? `\n${bad} differences from the real compiler` : '\nEverything agrees with the real compiler and board.');
process.exit(bad ? 1 : 0);
