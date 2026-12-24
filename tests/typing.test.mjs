// Typing a part's name over the workspace, with a part selected: R turns it, "res" searches
import test from 'node:test';
import assert from 'node:assert/strict';
import { app, open, advance } from './lib/app.mjs';

const start = () => {
  open('board-uno-r3');
  app.mouse = { x: 300, y: 300, over: true };
  app.qa.box.classList.remove('open');
  app.qa.inp.blur();
  app.selection = new Set(['U1']);
};
const key = (k) => app.onKey({ key: k, code: '', preventDefault() {} });
const state = () => ({ rot: app.project.parts[0].rot || 0, open: app.qa.box.classList.contains('open'), text: app.qa.inp.value });

test('R turns the selected part', () => { start(); key('r'); assert.deepEqual([state().rot, state().open], [90, false]); key('r'); assert.equal(state().rot, 180); });
test('R and another letter right after it search for a part, and nothing is turned', async () => {
  start(); key('r'); await advance(150); key('e');
  assert.deepEqual(state(), { rot: 0, open: true, text: 're' });
  assert.equal(app.undoStack.length, 0);
});
test('a letter long after R does not undo the turn', async () => {
  start(); key('r'); await advance(1500); key('l');
  assert.deepEqual(state(), { rot: 90, open: true, text: 'l' });
});
