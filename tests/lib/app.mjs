// Starts the real app (every script of web/index.html, in its order) in Node, without a browser.
//
// Time is simulated: performance.now(), Date and all timers follow one clock that moves only when
// advance() lets it. A sketch with delay(1000) finishes at once, and the results are the same on a
// fast and a slow computer.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { makeDocument, Element, Node, parse } from './dom.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const WEB = path.join(ROOT, 'web');
const G = globalThis;
const define = (o) => { for (const k in o) Object.defineProperty(G, k, { value: o[k], writable: true, configurable: true }); };

// ------------------------------------------------------------ the clock
const realTurn = setImmediate, realNow = performance.now.bind(performance);
const turn = () => new Promise((r) => realTurn(r)); // lets every waiting promise run
let now = 1000, seq = 1;
const timers = new Map();
const START = Date.UTC(2026, 0, 1, 12);
const add = (fn, ms, every, args) => { const id = seq++; timers.set(id, { key: id, at: now + Math.max(every ? 1 : 0, +ms || 0), id, fn, args, every: every ? Math.max(1, +ms || 1) : 0 }); return id; };
// Every look at the clock takes 2 µs, so a sketch that waits with while (millis() - t < 500) gets there.
const clock = () => (now += 0.002);
class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(START + now); } static now() { return START + now; } }

/** Let ms milliseconds pass; stops early as soon as until() is true. Stops with an error after `real` ms of real time. */
export async function advance(ms, until, real = 60000) {
  const end = now + ms, t0 = realNow();
  await turn();
  while (!(until && until())) {
    if (errors.length) throw errors.shift();
    let next = null;
    for (const t of timers.values()) if (!next || t.at < next.at || (t.at === next.at && t.id < next.id)) next = t;
    if (!next || next.at > end) { now = Math.max(now, end); break; }
    now = Math.max(now, next.at);
    if (next.every) { next.at = now + next.every; next.id = seq++; } else timers.delete(next.key);
    next.fn(...(next.args || []));
    await turn();
    if (realNow() - t0 > real) throw new Error(`the simulation is too slow: ${Math.round(ms)} ms were not finished in ${real / 1000} s`);
  }
  if (errors.length) throw errors.shift();
}

// ------------------------------------------------------------ the browser
const errors = []; // errors nobody caught: they fail the test
process.on('unhandledRejection', (e) => errors.push(e instanceof Error ? e : new Error('unhandled: ' + JSON.stringify(e))));
const blobs = new Map();
const store = new Map();
const html = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
const document = makeDocument(html);
const win = new (Object.getPrototypeOf(Node))();
define({
  window: G, self: G, document,
  performance: { now: clock, mark() {}, measure() {} }, Date: FakeDate,
  setTimeout: (f, ms, ...a) => add(f, ms, false, a), clearTimeout: (id) => timers.delete(id),
  setInterval: (f, ms, ...a) => add(f, ms, true, a), clearInterval: (id) => timers.delete(id),
  requestAnimationFrame: (f) => add(() => f(now), 1000 / 60), cancelAnimationFrame: (id) => timers.delete(id),
  addEventListener: win.addEventListener.bind(win), removeEventListener: win.removeEventListener.bind(win), dispatchEvent: win.dispatchEvent.bind(win),
  localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
  sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  location: { href: 'http://localhost/', origin: 'http://localhost', protocol: 'http:', host: 'localhost', hostname: 'localhost', pathname: '/', search: '', hash: '', reload() {} },
  history: { replaceState() {}, pushState() {} },
  navigator: { userAgent: 'JumperCraft tests', platform: 'Test', language: 'en', onLine: false, maxTouchPoints: 0, clipboard: { writeText: async () => {} } },
  innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1, scrollTo() {}, focus() {}, open: () => null,
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {} }),
  getComputedStyle: (el) => new Proxy({ lineHeight: '20px', fontSize: '13px', getPropertyValue: () => '' }, { get: (t, k) => (k in t ? t[k] : (el && el.style[k]) || '') }),
  alert() {}, confirm: () => true, prompt: () => null,
  Element, HTMLElement: Element, SVGElement: Element, Node, Event: class { constructor(type, o) { Object.assign(this, o, { type }); } },
  ResizeObserver: class { observe() {} unobserve() {} disconnect() {} }, MutationObserver: class { observe() {} disconnect() {} }, IntersectionObserver: class { observe() {} disconnect() {} },
  DOMParser: class { parseFromString(t) { return makeDocument(/<html/i.test(t) ? t : `<html><head></head><body>${t}</body></html>`); } },
  CSS: { escape: (s) => s }, Image: class extends Element { constructor() { super('img'); } },
  // the app's own files only
  fetch: async (url) => {
    const f = path.join(WEB, String(url).split('?')[0]);
    if (/^https?:/.test(url) || !fs.existsSync(f)) return { ok: false, status: 404 };
    const b = fs.readFileSync(f);
    return { ok: true, status: 200, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length), text: async () => b.toString(), json: async () => JSON.parse(b) };
  },
});
define({ Event: G.Event, CustomEvent: G.Event });
G.URL.createObjectURL = (b) => { const u = 'blob:test/' + seq++; blobs.set(u, b.text); return u; };
G.URL.revokeObjectURL = (u) => blobs.delete(u);
define({ Blob: class { constructor(p) { this.text = p.join(''); this.size = this.text.length; } } });

// The translated sketch arrives as a <script src="blob:…">, as in the browser
Node.onScript = (el) => {
  const js = blobs.get(el.src);
  if (js === undefined) throw new Error('unexpected script ' + el.src);
  queueMicrotask(() => {
    try { vm.runInThisContext(js, { filename: el.src }); } catch (e) {
      const line = +((e.stack || '').match(/:(\d+)\n/) || [])[1] || 1;
      win.dispatchEvent({ type: 'error', filename: el.src, message: 'Uncaught ' + e, lineno: line, preventDefault() {} });
    }
    if (el.onload) el.onload();
  });
};

for (const [, src] of html.matchAll(/<script src="([^"?]+)/g)) vm.runInThisContext(fs.readFileSync(path.join(WEB, src), 'utf8'), { filename: path.join(WEB, src) });
const WB = G.WB;
await WB.nativeReady;
win.dispatchEvent({ type: 'DOMContentLoaded' });
const app = WB.app;
await advance(200);
if (!WB.Native.ready) throw new Error('the circuit solver (web/wasm/wb_core.wasm) did not load');

// ------------------------------------------------------------ what the tests use
let log = [], serial = '';
{
  const l = app.log.bind(app), s = app.serialOut.bind(app);
  app.log = (m, k) => { log.push({ kind: k || '', text: String(m) }); return l(m, k); };
  app.serialOut = (t) => { serial += t; return s(t); };
  app.uploadProgress = async () => !!app.sim; // no waiting for the progress bar
}
const messages = (kind) => log.filter((l) => l.kind === kind).map((l) => l.text);
const linesOf = (kind) => [...new Set(messages(kind).flatMap((t) => [...t.matchAll(/\bline (\d+)/gi)].map((m) => +m[1])))].sort((a, b) => a - b);

export { WB, app, document, parse };
export const time = () => now;

/** Open a circuit: a project object, or a board type such as 'board-uno-r3' (a board with nothing connected). */
export function open(project) {
  if (app.sim) app.stopSim();
  if (typeof project === 'string') project = { parts: [{ id: 'U1', type: project, x: 100, y: 100, rot: 0, props: {} }], wires: [], code: '' };
  app.modified = false;
  store.clear();
  app.loadProject(WB.clone(project), true);
}

/**
 * Run the open circuit for `ms` of simulated time, or until the sketch prints #END.
 * opts.code: the sketch; opts.hex: run this firmware on the emulated ATmega instead;
 * opts.during(app): called when the sketch is running. Returns what was printed and reported.
 */
export async function run(opts = {}) {
  if (app.sim) app.stopSim();
  log = []; serial = '';
  if (opts.code !== undefined) app.code.value = opts.code;
  app.engine = opts.hex ? 'hex' : 'quick';
  app.firmware = opts.hex ? { name: 'test.hex', hex: opts.hex } : null;
  app.startSim().catch((e) => errors.push(e));
  if (opts.during) { await advance(1000, () => (app.runtime && app.runtime.started !== false && messages('ok').length > 1) || !app.sim); await opts.during(app); }
  await advance(opts.ms ?? 10000, () => serial.includes('#END') || !app.sim || messages('error').length > 0);
  const live = !!app.sim, ended = serial.includes('#END');
  if (app.sim) app.stopSim();
  await advance(50); // whatever was still waiting stops now
  return { out: serial.replace(/\r/g, '').split('#END')[0], ended, live, errors: messages('error'), warnings: messages('warn'), hints: messages('info'), errorLines: linesOf('error'), warnLines: linesOf('warn') };
}
