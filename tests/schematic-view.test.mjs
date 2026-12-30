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

test('two pins placed on each other connect, also without a wire anywhere in the drawing', () => {
  start();
  const a = add('resistor'), b = add('resistor'), [pa, pb] = [a, b].map((p) => WB.Schematic.symbol(p).pins);
  b.sch = { x: a.sch.x + pa[1].x - pb[0].x, y: a.sch.y + pa[1].y - pb[0].y, rot: 0 }; app.changed();
  const joined = (o) => { const { nodeOf } = WB.Circuit.build(app.project, o); return nodeOf.get(a.id + ':' + pa[1].id) === nodeOf.get(b.id + ':' + pb[0].id); };
  assert.ok(joined());
  app.cmd('view:bb');
  assert.equal(app.project.wires.length, 1); assert.ok(joined({ noSchematic: true }));
});

test('a wire whose two ends come together leaves nothing behind', () => {
  start();
  const a = add('resistor'), q = WB.Schematic.symbol(a).pins, at = (i) => [a.sch.x + q[i].x, a.sch.y + q[i].y], [x, y] = at(1);
  app.project.schWires.push({ id: 'w1', pts: [[x, y], [x, y]] });
  app.selection = new Set([a.id]); S.rotate(90);
  assert.ok(app.project.schWires.every((w) => w.pts.length > 1 && w.pts.some((p) => p.join() !== w.pts[0].join())));
});

test('the parts list switches between devices and symbols with the workspace, or by its own tabs', () => {
  const on = () => document.querySelectorAll('#parts-tabs button').filter((b) => b.getAttribute('aria-selected') === 'true').map((b) => b.dataset.cmd).join();
  start(); assert.equal(on(), 'parts:sym');
  app.cmd('parts:dev'); assert.equal(on(), 'parts:dev');
  add('led'); assert.equal(on(), 'parts:dev', 'the choice stays while the same tab is open');
  app.cmd('view:bb'); app.cmd('view:sch'); assert.equal(on(), 'parts:sym');
  app.cmd('view:bb'); assert.equal(on(), 'parts:dev');
  app.cmd('parts:sym'); assert.equal(S.on, false, 'only the list changes');
  app.cmd('parts:dev');
});

test('every part in the list has a symbol (all but breadboards and notes)', () => {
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

test('a picture of the breadboard shows the connections made in the schematic, from either tab', () => {
  circuit();
  const dashed = () => (S.ratMarkup().match(/<path /g) || []).length;
  assert.equal(dashed(), 4);
  assert.match(S.ratMarkup(), /stroke="#e8590c".*stroke-dasharray=/, 'drawn without the page\'s stylesheet');
  app.cmd('view:bb');
  assert.equal(dashed(), 0, 'there they are jumper wires');
});

// the connections between part pins (not breadboard holes) without the schematic
const onBoard = () => {
  const real = new Set(P().parts.filter((p) => !WB.PARTS[p.type].holes).map((p) => p.id));
  return WB.Circuit.build(P(), { noSchematic: true, noPcb: true }).nets.map((g) => g.filter((k) => real.has(k.split(':')[0])).sort().join()).filter((s) => s.includes(',')).sort();
};

test('opening the Breadboard tab draws the connections of the schematic as right-angle jumper wires', () => {
  circuit();
  const undo = app.undoStack.length;
  app.cmd('view:bb');
  assert.equal(P().wires.length, 4);
  assert.equal(P().wires.filter((w) => WB.Router.slanted(app, w)).length, 0);
  assert.equal(app.undoStack.length, undo, 'not a step to undo');
  app.cmd('view:sch'); app.cmd('view:bb');
  assert.equal(P().wires.length, 4, 'once');
});

test('such a wire goes with its connection in the schematic, and comes back with undo', () => {
  const { l } = circuit();
  const lk = () => { const t = WB.Circuit.build(P()); return t.nets[t.nodeOf.get(l.id + ':K')].length; };
  app.cmd('view:bb'); app.cmd('view:sch');
  const n = lk(), at = pin(l, 'K').join();
  S.sel = { kind: 'wire', id: P().schWires.find((w) => w.pts[0].join() === at || w.pts[w.pts.length - 1].join() === at).id };
  app.deleteSelection();
  assert.equal(P().wires.length, 3);
  assert.equal(lk(), 1, 'the LED is off the battery');
  app.undo();
  assert.equal(P().wires.length, 4);
  assert.equal(lk(), n);
});

test('deleted on the breadboard, it stays connected (dashed); re-plugged there, it is an ordinary wire', () => {
  const { b, l } = circuit();
  app.cmd('view:bb');
  const w = P().wires.find((x) => [x.a, x.b].some((e) => e.part === l.id && e.pin === 'K'));
  app.selection = new Set([w.id]); app.deleteSelection();
  assert.equal(P().wires.length, 3);
  assert.equal(S.bbRatLines().length, 1);
  app.undo();
  const v = P().wires.find((x) => x.id === w.id), e = v.a.part === l.id ? 'a' : 'b';
  app.mutate(() => { v[e] = { part: b.id, pin: '+' }; }); // a mistake of the user's: it must survive
  app.cmd('view:sch');
  assert.equal(P().wires.find((x) => x.id === w.id).sch, undefined);
  app.selection = new Set([l.id]); app.cmd('rotate');
  assert.ok(P().wires.some((x) => x.id === w.id));
});

test('parts plugged into a breadboard are wired through free holes, all as before', () => {
  for (const name of ['UNO R3 · Traffic light', 'Running light']) {
    start(WB.EXAMPLES.find((e) => e.name.includes(name)).build());
    const before = onBoard();
    P().wires = []; app.changed();
    assert.notDeepEqual(onBoard(), before);
    app.cmd('view:bb');
    assert.deepEqual(onBoard(), before, name);
    const ends = P().wires.flatMap((w) => [w.a, w.b]).filter((e) => WB.PARTS[app.part(e.part).type].holes).map((e) => e.part + ':' + e.pin);
    assert.equal(new Set(ends).size, ends.length, 'one wire per hole');
    const legs = new Set(P().parts.filter((p) => !WB.PARTS[p.type].holes).flatMap((p) => WB.worldPins(p).map((q) => Math.round(q.x) + ',' + Math.round(q.y))));
    for (const k of ends) { const [id, h] = k.split(':'), q = WB.worldPin(app.part(id), h); assert.ok(!legs.has(Math.round(q.x) + ',' + Math.round(q.y)), 'not in a hole with a leg'); }
  }
});

test('the tab can be opened while the circuit runs', async () => {
  const { s, l } = circuit();
  app.startSim();
  await advance(3000, () => app.results);
  S.operate(s, { clientX: 0, clientY: 0, preventDefault() {} });
  await advance(500);
  const lit = () => (app.results.vis[l.id] || {}).b || 0, was = lit();
  assert.ok(was > 0.3);
  app.cmd('view:bb');
  assert.equal(P().wires.length, 4);
  await advance(300);
  assert.ok(app.sim && Math.abs(lit() - was) < 0.01);
  app.editor.onUp({ clientX: 0, clientY: 0 });
  app.stopSim();
});

test('a burned out LED is crossed out on its symbol', async () => {
  const { s, r } = circuit();
  const crossed = () => { S.render(); return S.root.querySelector('.sch-parts').innerHTML.includes('sch-burnt'); };
  r.props.ohms = 10;
  app.startSim();
  await advance(3000, () => app.results);
  await advance(300);
  assert.equal(crossed(), false);
  S.operate(s, { clientX: 0, clientY: 0, preventDefault() {} });
  await advance(500);
  assert.equal(crossed(), true);
  app.editor.onUp({ clientX: 0, clientY: 0 });
  app.stopSim();
  assert.equal(crossed(), false, 'a new run starts with a good LED');
});

test('a saved schematic opens as it was', () => {
  const { r } = circuit();
  app.selection = new Set([r.id]);
  app.cmd('rotate');
  const before = { nets: nets(), sch: P().parts.map((p) => p.sch), wires: WB.clone(P().schWires) };
  app.cmd('view:bb'); // draws the jumper wires
  const text = app.projectFileText();
  start();
  assert.equal(P().parts.length, 0);
  app.loadProject(JSON.parse(text), true);
  assert.deepEqual({ nets: nets(), sch: P().parts.map((p) => p.sch), wires: P().schWires }, before);
  assert.equal(P().wires.filter((w) => w.sch).length, 4);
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

test('the pointer is a finger where a click starts or ends a wire', () => {
  const { r } = circuit();
  const vertex = { kind: 'wire', vertex: true }, middle = { kind: 'wire', vertex: false }, onPin = { kind: 'pin' }, body = { kind: 'part', id: r.id };
  assert.deepEqual([onPin, vertex, middle, body, { kind: 'none' }].map((h) => S.pointer(h)), ['on-pin', 'on-pin', '', '', '']);
  // while a wire is drawn, a wire or a ground symbol ends it too
  S.startWire(pin(r, '1'));
  assert.deepEqual([onPin, middle, { kind: 'gnd' }, body, { kind: 'none' }].map((h) => S.pointer(h)), ['on-pin', 'on-pin', 'on-pin', 'wiring', 'wiring']);
  S.cancel();
  // while running nothing can be wired
  app.startSim();
  assert.equal(S.pointer(onPin), '');
  app.stopSim();
  assert.equal(S.pointer(onPin), 'on-pin');
});

test('tapping Space fits the drawing of the tab that is open', () => {
  circuit();
  const key = (type) => globalThis.window.dispatchEvent({ type, code: 'Space', key: ' ', repeat: false, preventDefault() {}, stopPropagation() {} });
  const tap = (moved) => { key('keydown'); if (moved) app.editor.spacePanned = true; key('keyup'); };
  S.fit(); const fitted = { ...S.view }, bb = { ...app.editor.view };
  S.view = { z: 3, x: 999, y: -999 };
  tap(true);
  assert.deepEqual(S.view, { z: 3, x: 999, y: -999 }, 'Space + drag moved the view: no fit');
  tap(false);
  assert.deepEqual(S.view, fitted);
  assert.deepEqual(app.editor.view, bb, 'the breadboard stays as it was');
});

test('Duplicate in the schematic keeps the shape of the breadboard wires', () => {
  start({ parts: [], wires: [], code: '' });
  const a = add('resistor'), b = add('led');
  app.cmd('view:bb');
  P().wires.push({ id: 'w1', a: { part: a.id, pin: '2' }, b: { part: b.id, pin: 'A' }, pts: [[a.x + 60, a.y + 90], [b.x, b.y + 90]], color: '#c00' });
  app.changed(); app.cmd('view:sch');
  app.selection = new Set([a.id, b.id]);
  app.cmd('duplicate');
  const c = P().parts[2], w = P().wires.find((o) => o.a.part === c.id);
  assert.deepEqual(w.pts, [[a.x + 60, a.y + 90], [b.x, b.y + 90]].map(([x, y]) => [x + c.x - a.x, y + c.y - a.y]));
});
