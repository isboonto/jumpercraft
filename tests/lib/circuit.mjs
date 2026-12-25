// Helpers for tests of circuits: build one from a short text, run it, read voltages and currents
import assert from 'node:assert/strict';
import { WB, app, open, run, advance } from './app.mjs';

export const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a}, expected ${b} ± ${tol}`);
export const project = (parts, wires, code = '') => ({
  parts: Object.entries(parts).map(([id, [type, props]], i) => ({ id, type, x: i * 400, y: 0, rot: 0, name: id, props: { ...WB.PARTS[type].defaults, ...props } })),
  wires: wires.split(',').map((s, i) => { const [a, b] = s.trim().split(' ').map((q) => { const k = q.indexOf('.'); return { part: q.slice(0, k), pin: q.slice(k + 1) }; }); return { id: 'w' + i, a, b, color: '#c00', pts: [] }; }),
  code,
});
export const node = (q) => { const k = q.indexOf('.'); return app.getTopo().nodeOf.get(q.slice(0, k) + ':' + q.slice(k + 1)); };
export const V = (q) => app.results.V[node(q)] || 0;
export const amps = (id, k = 0) => app.results.elements.filter((e) => e.part === id)[k].i;
export const vis = (id) => app.results.vis[id];
export const set = async (id, props, ms = 60) => { Object.assign(app.part(id).props, props); app.markDirty(); await advance(ms); };
/** Runs a circuit without a board and calls look(warnings). */
export async function circuit(parts, wires, look, ms = 100) {
  open(project(parts, wires));
  for (const w of app.project.wires) for (const e of [w.a, w.b]) assert.ok(WB.worldPin(app.part(e.part), e.pin), `no pin ${e.part}.${e.pin}`);
  const seen = [], log = app.log;
  app.log = function (m, k) { if (k === 'warn') seen.push(String(m)); return log.apply(app, arguments); };
  try { app.startSim(); await advance(ms); await look(seen); } finally { app.log = log; if (app.sim) app.stopSim(); }
}
export const bat = (volts, amp = 3) => ['psu', { volts, ilimit: amp }];
export const R = (ohms) => ['resistor', { ohms }];

