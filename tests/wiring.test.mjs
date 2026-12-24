// Automatic wires keep off the pins of parts, so every pin can still be clicked; Delete and drawing
import test from 'node:test';
import assert from 'node:assert/strict';
import { WB, app, open } from './lib/app.mjs';

const start = () => open({ parts: [{ id: 'U', type: 'board-uno-r3', x: 0, y: 0, rot: 0, name: 'U1', props: {} }, { id: 'B', type: 'breadboard-half', x: 0, y: 300, rot: 0, name: 'BB', props: {} }], wires: [], code: '' });
const draw = (a, b) => { app.editor.drawing = { from: { part: 'U', pin: a }, pts: [] }; app.editor.finishWire({ part: 'B', pin: b }); return app.project.wires.at(-1); };
// pins of the board under the wire, other than its own
const covered = (w) => {
  const pts = app.editor.wirePoints(w), own = [w.a.pin, w.b.pin];
  return WB.worldPins(app.project.parts[0]).filter((p) => !own.includes(p.id) && pts.some(([x1, y1], i) => {
    if (!i) return false;
    const [x0, y0] = pts[i - 1];
    return p.x > Math.min(x0, x1) - 2 && p.x < Math.max(x0, x1) + 2 && p.y > Math.min(y0, y1) - 2 && p.y < Math.max(y0, y1) + 2;
  })).map((p) => p.id);
};
for (const pin of ['GND', '5V', 'A2', 'D7']) {
  test(`five wires from ${pin} leave the pins next to it free`, () => {
    start();
    for (const hole of ['a5', 'a9', 'a13', 'a20', 'a27']) draw(pin, hole);
    for (const w of app.project.wires) assert.deepEqual(covered(w), [], `${w.a.pin} → ${w.b.pin}`);
  });
}
test('Delete while drawing a wire drops that wire only', () => {
  start();
  const w = draw('GND', 'a5');
  app.selection = new Set([w.id]);
  app.editor.drawing = { from: { part: 'U', pin: 'GND' }, pts: [] };
  app.deleteSelection();
  assert.deepEqual([app.project.wires.length, app.editor.drawing], [1, null]);
  app.deleteSelection();
  assert.equal(app.project.wires.length, 0);
});
