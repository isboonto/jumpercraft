// The Thai translation (web/js/lang-th.js, web/js/i18n.js): complete where it promises to be, and
// switching the language changes nothing but the words.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { app, open, advance, ROOT } from './lib/app.mjs';

const WB = globalThis.WB, $ = (s) => document.querySelector(s);
const read = (f) => fs.readFileSync(path.join(ROOT, 'web', 'js', f), 'utf8');
const inThai = (fn) => { WB.I18n.set('th'); try { return fn(); } finally { WB.I18n.set('en'); } };
const thai = (s) => /[ก-๙]/.test(s);
// every text and tooltip under an element, except what is never translated
function texts(root) {
  const out = [];
  const walk = (n) => {
    if (n.localName === undefined) { out.push(n.data.trim().replace(/\s+/g, ' ')); return; }
    if (n.matches('svg, script, style, pre, code, #gutter, #code-wrap, #doc-name, kbd, [data-no-i18n]')) return;
    for (const a of ['title', 'placeholder', 'aria-label']) if (n.getAttribute(a)) out.push(n.getAttribute(a));
    [...n.childNodes].forEach(walk);
  };
  walk(root);
  return out.filter((s) => /[A-Za-z]{2}/.test(s));
}
// a template literal of the source as a real text: ${…} becomes a sample value,
// and ${n > 1 ? 's' : ''} nothing
const sample = (s) => { let n = 0; return s.replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, (x) => (/'' : 's'}$|: ''}$/.test(x) ? '' : ['R1', '12', '7', '3', '5', '9'][n++ % 6])).replace(/\\'/g, "'"); };

test('English is the default', () => {
  assert.equal(WB.I18n.lang, 'en');
  assert.equal(WB.t('File ▾'), 'File ▾');
});

test('every menu, button and tooltip of the page has a Thai text', () => {
  const same = new Set(['CSV', 'PNG', 'Ctrl+C', 'ms', 'Serial Monitor', '.hex…', 'Space', 'Ctrl+C / Ctrl+V', 'Del', 'Boards', 'Data plotter', 'UNO Q', '📈 Data plotter']);
  const roots = ['#toolbar', '#left', '#ctx-menu', '#lock-banner', '#hint', '#zoombar', '#right', '#plot-wrap'].map($);
  const list = [...new Set(roots.flatMap(texts))].filter((s) => !same.has(s));
  // the parts list has its own test; examples keep their English names
  const skip = new Set([...document.querySelectorAll('#palette .tile, #palette .cat-title, #examples option')].flatMap((e) => [...texts(e)]));
  const missing = inThai(() => list.filter((s) => !skip.has(s) && !thai(WB.t(s)) && !Object.values(WB.PARTS).some((d) => d.board && (s === d.label || s === d.board.info)) && !/^Rust|^JavaScript|^JumperCraft$/.test(s)));
  assert.deepEqual(missing, []);
});

test('every part category and part has a Thai name that keeps the English one', () => {
  const missing = inThai(() => [
    ...WB.CATEGORIES.filter((c) => !/Modulino|Output/.test(c) && !thai(WB.t(c))),
    ...[...new Set(WB.EXAMPLES.map((e) => e.category))].filter((c) => !thai(WB.t(c))),
    ...Object.values(WB.PARTS).filter((d) => !d.board && !d.modulino && !/^(LED|NeoPixel.*|Modulino.*)$/.test(d.label) && !thai(WB.t(d.label))).map((d) => d.label),
  ]);
  assert.deepEqual(missing, []);
  // so an English search still finds it
  const word = inThai(() => ['Resistor', 'Pushbutton', 'Diode', 'NPN transistor'].map((l) => WB.t(l).includes(l)));
  assert.deepEqual(word, [true, true, true, true]);
});

test('every short message has a Thai text', () => {
  const src = read('app.js');
  // toast('…'), toast(`…`) and toast(x ? '…' : '…')
  const lit = "(?:'(?:[^'\\\\]|\\\\.)+'|`[^`]+`)";
  const found = [...src.matchAll(new RegExp(`this\\.toast\\((?:[^;'\`]*\\? )?(${lit})(?: : (${lit}))?\\)`, 'g'))].flatMap((m) => [m[1], m[2]]).filter(Boolean).map((s) => sample(s.slice(1, -1)));
  assert.ok(found.length > 40, 'messages found: ' + found.length);
  assert.deepEqual(inThai(() => found.filter((s) => !thai(WB.t(s)))), []);
});

test('every warning of a part has a Thai text', () => {
  const list = ['parts.js', 'parts-more.js', 'parts-std.js', 'acpower.js', 'boards.js', 'boards-more.js'].flatMap((f) =>
    [...read(f).matchAll(/\bc\.warn\(`((?:[^`$]|\$(?!\{)|\$\{(?:[^{}`]|`[^`]*`|\{[^{}]*\})*\})+)`\)/g)].map((m) => sample(m[1])));
  assert.ok(list.length > 45, 'warnings found: ' + list.length);
  // a part of the sentence that is one of two words in the code becomes a sample value here
  const known = /dissipating 12 W — 7 \(or a lower|about 12|across the coil/;
  assert.deepEqual(inThai(() => list.filter((s) => !known.test(s) && !thai(WB.t(s)))), []);
});

test('numbers, names and code stay as they are', () => inThai(() => {
  assert.equal(WB.t('⚠ BAT1: short circuit (2.5 A)!'), '⚠ BAT1: ลัดวงจร (2.5 A)!');
  assert.match(WB.t('LED1 burned out (81 mA; an LED takes about 20 mA at most). Use a larger resistor in series: (supply voltage − 1.8 V) ÷ 15 mA, so at least 220 Ω at 5 V or 470 Ω at 9 V.'), /^LED1 .*81 mA.*1\.8 V.*220 Ω ที่ 5 V หรือ 470 Ω ที่ 9 V$/);
  assert.equal(WB.t("✗ Line 3: 'x' was not declared in this scope"), "✗ บรรทัด 3: 'x' was not declared in this scope");
  assert.equal(WB.t('digitalWrite() needs 2 arguments, but gets 1. Write digitalWrite(pin, HIGH) or digitalWrite(pin, LOW).'), 'digitalWrite() ต้องการอาร์กิวเมนต์ 2 ตัว แต่ได้รับ 1 ตัว ให้เขียน digitalWrite(pin, HIGH) or digitalWrite(pin, LOW)');
  assert.equal(WB.t('Something nobody translated yet'), 'Something nobody translated yet');
}));

test('every {0} of a translation exists in its English text', () => {
  const s = WB.LANGS.th.strings, bad = [];
  for (const k in s) for (const m of s[k].matchAll(/\{(\d)t?\}/g)) if (!k.includes(`{${m[1]}}`)) bad.push(k);
  for (const k in s) for (const m of k.matchAll(/\{(\d)\}/g)) if (!new RegExp(`\\{${m[1]}t?\\}`).test(s[k])) bad.push('lost: ' + k);
  assert.deepEqual(bad, []);
});

test('switching to Thai and back restores every word of the page', () => {
  open('board-uno-r3');
  const before = texts(document.body);
  WB.I18n.set('th');
  assert.equal(document.documentElement.lang, 'th');
  assert.equal($('[data-cmd="fileMenu"]').textContent, 'ไฟล์ ▾');
  assert.equal($('#btn-verify').title.slice(0, 8), 'ตรวจสอบ ');
  assert.equal(localStorage.getItem('wirebench.lang'), 'th');
  WB.I18n.set('en');
  assert.deepEqual(texts(document.body), before);
  assert.equal(document.documentElement.lang, 'en');
});

test('a text the app changes while the page is Thai is the one that comes back', () => {
  const el = $('#sim-time');
  WB.I18n.set('th');
  el.firstChild.data = 'Paused';
  WB.I18n.apply(el);
  assert.equal(el.textContent, 'หยุดชั่วคราว');
  WB.I18n.set('en');
  assert.equal(el.textContent, 'Paused');
  el.textContent = 'Stopped';
});

test("the user's own text is never translated", () => {
  const out = $('#serial-out');
  out.textContent = 'Stop';
  app.code.value = '// Stop\nvoid setup() {}\nvoid loop() {}\n';
  WB.I18n.set('th');
  assert.equal(out.textContent, 'Stop');
  assert.match(app.code.value, /^\/\/ Stop/);
  WB.I18n.set('en');
  out.textContent = '';
});

test('the parts search finds Thai and English words', () => {
  WB.I18n.set('th');
  const inp = $('#part-search');
  const hits = (q) => { inp.value = q; inp.dispatchEvent(new Event('input')); return [...document.querySelectorAll('#palette .cat')].filter((c) => c.style.display !== 'none').flatMap((c) => [...c.querySelectorAll('.tile')]).filter((t) => t.style.display !== 'none').map((t) => t.dataset.type); };
  assert.ok(hits('ตัวต้านทาน').includes('resistor'));
  assert.ok(hits('resistor').includes('resistor'));
  hits('');
  WB.I18n.set('en');
});

test('Getting started is Thai, with the full English guide below; other help pages say they are English', () => {
  WB.I18n.set('th');
  assert.match(WB.Help.render('guide'), /<h2>เริ่มต้นใช้งาน<\/h2>[\s\S]*<details[\s\S]*<h2>Getting started<\/h2>/);
  assert.match(WB.Help.render('trouble'), /หน้านี้ยังไม่มีคำแปลภาษาไทย/);
  WB.I18n.set('en');
  assert.doesNotMatch(WB.Help.render('guide'), /[ก-๙]/);
});
