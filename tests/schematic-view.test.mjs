// The Schematic tab: building a circuit from symbols alone
import test from 'node:test';
import assert from 'node:assert/strict';
import { WB, app, document, open, advance } from './lib/app.mjs';

const S = WB.SchView, P = () => app.project;
const start = (o) => { app.cmd('view:bb'); open(o || { parts: [], wires: [], code: '' }); app.cmd('view:sch'); };
const add = (type, x, y) => { app.addPart(type, x === undefined ? undefined : { x, y }); return P().parts[P().parts.length - 1]; };
const pin = (p, id) => { const q = WB.Schematic.symbol(p).pins.find((k) => k.id === id), [x, y] = WB.rotPt(q.x, q.y, p.sch.rot || 0); return [p.sch.x + x, p.sch.y + y]; };
const wire = (p, a, q, b) => { S.startWire(pin(p, a)); S.finishAt(pin(q, b)); };
const nets = () => S.groups(P()).map((g) => g.slice().sort().join()).sort();
const drag = (ids, dx, dy) => { const d = { before: S.joined(), ...S.grab(new Set(ids)) }; S.moveTo(d, dx, dy); S.keepJoined(d.before); app.changed(); };
const box = (p) => S.boxOf(p);
// battery + button + resistor + LED
const circuit = () => {
  start();
  const b = add('battery', 0, 0), s = add('button', 200, -150), r = add('resistor', 400, -150), l = add('led', 600, 0);
  r.props.ohms = 470;
  wire(b, '+', s, '1'); wire(s, '3', r, '1'); wire(r, '2', l, 'A'); wire(l, 'K', b, '-');
  return { b, s, r, l };
};

test('the tabs show which view is open', () => {
  start();
  const on = () => document.querySelectorAll('#view-switch button').filter((b) => b.getAttribute('aria-selected') === 'true').map((b) => b.dataset.cmd);
  assert.deepEqual(on(), ['view:sch']);
  if (WB.PcbView) { app.cmd('view:pcb'); assert.deepEqual(on(), ['view:pcb']); }
  app.cmd('view:bb'); assert.deepEqual(on(), ['view:bb']);
});

test('every part in the list has its symbol beside its picture (all but breadboards and notes)', () => {
  const without = new Set(document.querySelectorAll('#palette .tile').filter((t) => !t.querySelector('.tile-sym')).map((t) => t.dataset.type));
  const expected = Object.keys(WB.PARTS).filter((t) => WB.PARTS[t].holes || WB.PARTS[t].annotation || !WB.PARTS[t].pins(WB.PARTS[t].defaults).length);
  assert.deepEqual([...without].sort(), expected.sort());
});

test('a dropped symbol lands where it was dropped; others go to a free place', () => {
  start();
  const r = add('resistor', 300, 200), b = box(r);
  assert.ok(Math.abs((b[0] + b[2]) / 2 - 300) <= 10 && Math.abs((b[1] + b[3]) / 2 - 200) <= 10);
  const all = [r];
  for (const t of ['led', 'battery', 'button', 'resistor', 'multimeter', 'ne555', 'board-uno-r3', 'led', 'led', 'capacitor'].filter((k) => WB.PARTS[k])) all.push(add(t));
  for (const p of all) for (const q of all) if (p !== q) { const a = box(p), c = box(q); assert.ok(a[2] <= c[0] || c[2] <= a[0] || a[3] <= c[1] || c[3] <= a[1], `${p.name} covers ${q.name}`); }
  assert.deepEqual(nets(), []);
  assert.equal(app.getTopo().nets.filter((n) => new Set(n.map((k) => k.split(':')[0])).size > 1).length, 0, 'and nothing touches on the breadboard');
});

test('a circuit wired only in the schematic runs, and its button works on the symbol', async () => {
  const { s, l } = circuit();
  assert.equal(P().wires.length, 0);
  app.startSim();
  await advance(3000, () => app.results);
  await advance(300);
  const lit = () => (app.results.vis[l.id] && app.results.vis[l.id].b) || 0;
  assert.equal(lit(), 0);
  assert.equal(S.operate(s, { clientX: 0, clientY: 0, preventDefault() {} }), true);
  await advance(500);
  assert.ok(lit() > 0.3, 'the LED lights while the button is held');
  app.editor.onUp({ clientX: 0, clientY: 0 });
  await advance(500);
  assert.equal(lit(), 0);
  app.stopSim();
});

test('a wire from an LED back to the battery goes round the LED, not through it', () => {
  const { b, l } = circuit();
  assert.ok(nets().includes([b.id + ':-', l.id + ':K'].sort().join()));
  assert.ok(!nets().some((g) => g.includes(l.id + ':A') && g.includes(l.id + ':K')));
});

test('undo takes back one step at a time', () => {
  const { r } = circuit(), before = nets();
  app.selection = new Set([r.id]);
  app.cmd('rotate');
  assert.equal(app.part(r.id).sch.rot, 90);
  assert.deepEqual(nets(), before);
  app.undo();
  assert.equal(app.part(r.id).sch.rot, 0);
  assert.deepEqual(nets(), before);
  app.undo();
  assert.equal(nets().length, 3, 'the last wire is gone');
});

test('deleting a part takes the wires that led only to it, and keeps the others', () => {
  const { b, r, l } = circuit();
  const m = add('multimeter', 300, 200);
  // the meter's wire joins the middle of the wire from the resistor to the LED
  const w = P().schWires[2], mid = [w.pts[1][0], w.pts[1][1]];
  S.startWire(pin(m, 'V')); S.finishAt(mid);
  assert.equal(nets().find((g) => g.includes(r.id + ':2')).split(',').length, 3);
  app.selection = new Set([l.id]);
  app.deleteSelection();
  assert.equal(nets().find((g) => g.includes(r.id + ':2')), [m.id + ':V', r.id + ':2'].sort().join(), 'the resistor is still joined to the meter');
  assert.ok(!nets().some((g) => g.includes(b.id + ':-')));
});

test('a copy gets its own place, wires and all, and is not joined to the original', () => {
  const { s, r } = circuit(), n = nets().length;
  app.selection = new Set([s.id, r.id]);
  app.copySelection(false);
  S.mouse = { x: 0, y: 400 };
  app.paste();
  const [s2, r2] = P().parts.slice(-2);
  assert.ok(nets().includes([s2.id + ':3', r2.id + ':1'].sort().join()));
  assert.equal(nets().length, n + 1);
  app.selection = new Set([r.id]);
  app.duplicateSelection();
  assert.equal(nets().length, n + 1);
  // the same on the breadboard: the copy must not lie on the original's symbol
  app.cmd('view:bb');
  app.selection = new Set([r.id]);
  app.duplicateSelection();
  assert.equal(P().parts[P().parts.length - 1].sch, undefined);
  app.cmd('view:sch');
  assert.equal(nets().length, n + 1);
});

test('a saved schematic opens as it was', () => {
  const { r } = circuit();
  app.selection = new Set([r.id]);
  app.cmd('rotate');
  const before = { nets: nets(), sch: P().parts.map((p) => p.sch), wires: WB.clone(P().schWires) };
  const text = app.projectFileText();
  start();
  assert.equal(P().parts.length, 0);
  app.loadProject(JSON.parse(text), true);
  assert.deepEqual({ nets: nets(), sch: P().parts.map((p) => p.sch), wires: P().schWires }, before);
  assert.deepEqual(app.unreadable(JSON.parse(text)), [], 'nothing in the file is unknown to this version');
});

test('a circuit from the breadboard gets a schematic with the same connections', () => {
  for (const name of ['UNO R3 · Traffic light', 'Running light', 'BC337', 'BT151']) {
    const ex = WB.EXAMPLES.find((e) => e.name.includes(name));
    assert.ok(ex, name);
    start(ex.build());
    assert.equal(S.ratLines().length, 0, name + ': every connection is drawn');
    // and the drawing joins nothing that is not joined on the breadboard
    const count = (o) => WB.Circuit.build(P(), o).nets.length;
    assert.equal(count(), count({ noSchematic: true, noPcb: true }), name);
  }
});

// pseudo-random, the same every time
const random = (seed) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;
for (const name of ['UNO R3 · Traffic light', 'Running light']) {
  test(`moving and turning symbols never cuts a connection: ${name}`, () => {
    const ex = WB.EXAMPLES.find((e) => e.name.includes(name));
    assert.ok(ex);
    start(ex.build());
    const rnd = random(7);
    for (let i = 0; i < 60; i++) {
      const joined = S.groups(P()), parts = P().parts.filter((p) => p.sch), p = parts[Math.floor(rnd() * parts.length)];
      if (rnd() < 0.35) { app.selection = new Set([p.id]); app.cmd('rotate'); } else drag([p.id], Math.round(rnd() * 20 - 10) * 10, Math.round(rnd() * 20 - 10) * 10);
      const now = S.groups(P());
      for (const g of joined) assert.ok(now.some((h) => g.every((k) => h.includes(k))), `step ${i}, ${p.name}: ${g.join()} came apart`);
    }
  });
}
