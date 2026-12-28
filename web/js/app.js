'use strict';
(function (WB) {
  const PARTS = WB.PARTS;
  const $ = (s) => document.querySelector(s);
  const LS_KEY = 'wirebench.autosave.v1';
  // version of the .wbproj file format written by Save (1 = the older plain .json project files)
  const PROJECT_FORMAT = 3;
  // what this version reads from a project file; anything else in a file is lost when it is opened
  const PROJECT_KEYS = new Set('format formatVersion generator saved title name board parts wires simTime code schWires schSyms pcb'.split(' '));
  const KEY_NAMES = { schWires: 'the schematic drawing, with any connections made only there', schSyms: 'the schematic drawing, with any connections made only there', pcb: 'the PCB layout' };
  // circuit warnings on the canvas: shown at least this long after they last occurred, then faded out
  // two warnings are the same one when only their numbers differ ("42 mA" / "43 mA"); names (LED1, D9) and "pin 9" count
  const warnKey = (w) => w.replace(/(?<![\w.]|\bpin )-?\d+(?:\.\d+)?/g, '#');
  const WARN_HOLD = 4000, WARN_FADE = 600, WARN_MAX = 4;

  // ------------------------------------------------------------ audio: see sound.js (WB.Sound)

  // ------------------------------------------------------------ code editor
  const KW = new Set('if else for while do switch case default break continue return goto sizeof const static volatile unsigned signed struct class new delete true false void bool boolean char short int long float double byte word String size_t uint8_t int8_t uint16_t int16_t uint32_t int32_t uint64_t int64_t auto'.split(' '));
  const FN = new Set('setup loop pinMode digitalWrite digitalRead analogRead analogWrite analogReadResolution analogWriteResolution delay delayMicroseconds millis micros tone noTone map constrain min max abs random randomSeed attachInterrupt detachInterrupt digitalPinToInterrupt pulseIn shiftOut bitRead bitWrite bitSet bitClear sqrt pow sin cos Serial Monitor Bridge Servo Arduino_LED_Matrix ArduinoLEDMatrix'.split(' '));
  const CONST = new Set('HIGH LOW INPUT OUTPUT INPUT_PULLUP INPUT_PULLDOWN LED_BUILTIN A0 A1 A2 A3 A4 A5 A6 A7 A8 A9 A10 A11 A12 A13 A14 A15 RISING FALLING CHANGE DEC HEX BIN OCT PI'.split(' '));
  function highlight(src) {
    const re = /(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|("(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?)|(^[ \t]*#[^\n]*)|(\b\d[\w.]*\b)|([A-Za-z_]\w*)/gm;
    let out = '', last = 0, m;
    while ((m = re.exec(src))) {
      out += WB.esc(src.slice(last, m.index));
      const t = WB.esc(m[0]);
      if (m[1]) out += `<span class="t-com">${t}</span>`;
      else if (m[2]) out += `<span class="t-str">${t}</span>`;
      else if (m[3]) out += `<span class="t-pre">${t}</span>`;
      else if (m[4]) out += `<span class="t-num">${t}</span>`;
      else if (KW.has(m[0])) out += `<span class="t-kw">${t}</span>`;
      else if (FN.has(m[0])) out += `<span class="t-fn">${t}</span>`;
      else if (CONST.has(m[0])) out += `<span class="t-const">${t}</span>`;
      else out += t;
      last = re.lastIndex;
    }
    return out + WB.esc(src.slice(last));
  }

  // ------------------------------------------------------------ project files
  // A project file can come from anyone (a shared lab file, a download), so everything in it is
  // checked before it reaches the screen: only known part types, well-formed ids, pins, numbers
  // and colours, and setting values from each part's own list. Anything else falls back to the
  // part's default, so no text in a file can inject markup or script into the page.
  const UNSAFE = /[<>"'`\\]/;
  const SAFE_ID = /^[\w.-]{1,64}$/;
  const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const ownKeys = (o) => (o && typeof o === 'object' ? Object.keys(o).filter((k) => k !== '__proto__' && k !== 'constructor' && k !== 'prototype') : []);
  // plain data with no unsafe text anywhere inside (for settings that have no inspector field)
  function safeData(v, depth) {
    if (v === null || typeof v === 'boolean') return true;
    if (typeof v === 'number') return Number.isFinite(v);
    if (typeof v === 'string') return v.length <= 4000 && !UNSAFE.test(v);
    if (depth > 4 || typeof v !== 'object') return false;
    if (Array.isArray(v)) return v.length <= 100000 && v.every((x) => safeData(x, depth + 1));
    return ownKeys(v).every((k) => SAFE_ID.test(k) && safeData(v[k], depth + 1));
  }
  function cleanProps(def, raw) {
    const props = WB.clone(def.defaults || {});
    const fields = {};
    for (const f of def.inspector || []) fields[f.key] = f;
    for (const k of ownKeys(raw)) {
      if (!SAFE_ID.test(k)) continue;
      const v = raw[k], f = fields[k];
      if (f && f.type === 'select') {
        if ((f.options || []).some((o) => (Array.isArray(o) ? o[0] : o) === v)) props[k] = v;
      } else if (f && (f.type === 'number' || f.type === 'range')) {
        if (typeof v === 'number' && Number.isFinite(v)) props[k] = v;
      } else if (f && f.type === 'text') {
        if (typeof v === 'string') props[k] = v.slice(0, 20000); // note text: always shown escaped
      } else if (safeData(v, 0)) props[k] = WB.clone(v);
    }
    return props;
  }
  function cleanProject(o) {
    o = o && typeof o === 'object' ? o : {};
    const ids = new Map(); // id in the file -> id used here
    const parts = [];
    for (const p of Array.isArray(o.parts) ? o.parts : []) {
      if (!p || typeof p !== 'object' || typeof p.type !== 'string' || !Object.prototype.hasOwnProperty.call(PARTS, p.type)) continue;
      const def = PARTS[p.type];
      const id = typeof p.id === 'string' && SAFE_ID.test(p.id) && !ids.has(p.id) ? p.id : WB.uid((def.prefix || 'p').toLowerCase());
      if (typeof p.id === 'string' || typeof p.id === 'number') ids.set(String(p.id), id);
      parts.push({
        id, type: p.type,
        x: num(p.x, 0), y: num(p.y, 0), rot: [0, 90, 180, 270].includes(p.rot) ? p.rot : 0,
        name: typeof p.name === 'string' ? p.name.replace(/[<>"'`\\]/g, '').slice(0, 40) : '',
        props: cleanProps(def, p.props),
      });
      // 2.x: place in the schematic view
      if (p.pcb && typeof p.pcb === 'object' && Number.isFinite(p.pcb.x) && Number.isFinite(p.pcb.y)) {
        parts[parts.length - 1].pcb = { x: num(p.pcb.x, 0), y: num(p.pcb.y, 0), rot: [0, 90, 180, 270].includes(p.pcb.rot) ? p.pcb.rot : 0 };
      }
      if (p.sch && typeof p.sch === 'object' && Number.isFinite(p.sch.x) && Number.isFinite(p.sch.y)) {
        parts[parts.length - 1].sch = { x: num(p.sch.x, 0), y: num(p.sch.y, 0), rot: [0, 90, 180, 270].includes(p.sch.rot) ? p.sch.rot : 0 };
      }
    }
    const end = (e) => (e && typeof e === 'object' && ids.has(String(e.part)) && typeof e.pin === 'string' && e.pin.length <= 32 && !UNSAFE.test(e.pin)
      ? { part: ids.get(String(e.part)), pin: e.pin } : null);
    const wires = [];
    for (const w of Array.isArray(o.wires) ? o.wires : []) {
      const a = end(w && w.a), b = end(w && w.b);
      if (!a || !b) continue;
      const wire = {
        id: typeof w.id === 'string' && SAFE_ID.test(w.id) ? w.id : WB.uid('w'), a, b,
        pts: (Array.isArray(w.pts) ? w.pts : []).filter((q) => Array.isArray(q) && Number.isFinite(q[0]) && Number.isFinite(q[1])).map((q) => [q[0], q[1]]),
        color: typeof w.color === 'string' && /^(#[0-9a-f]{3,8}|[a-z]{3,20})$/i.test(w.color) ? w.color : '#2f7de1',
      };
      if (w.route === true) wire.route = true;
      if (typeof w.auto === 'boolean') wire.auto = w.auto;
      if (w.curve === true) wire.curve = true;
      if (w.sch === true) wire.sch = true; // drawn for a connection of the schematic (SchView.autoWire)
      wires.push(wire);
    }
    // 2.x schematic view: wires are polylines in schematic coordinates (connected by geometry),
    // symbols are ground symbols
    const pt = (q) => Array.isArray(q) && Number.isFinite(q[0]) && Number.isFinite(q[1]) && Math.abs(q[0]) < 1e6 && Math.abs(q[1]) < 1e6;
    const schWires = [];
    for (const w of Array.isArray(o.schWires) ? o.schWires.slice(0, 20000) : []) {
      const pts = w && Array.isArray(w.pts) ? w.pts.filter(pt).map((q) => [Math.round(q[0]), Math.round(q[1])]) : [];
      if (pts.length >= 2) schWires.push({ id: typeof w.id === 'string' && SAFE_ID.test(w.id) ? w.id : WB.uid('sw'), pts });
    }
    const schSyms = [];
    for (const g of Array.isArray(o.schSyms) ? o.schSyms.slice(0, 5000) : []) {
      if (g && g.kind === 'gnd' && Number.isFinite(g.x) && Number.isFinite(g.y)) schSyms.push({ id: typeof g.id === 'string' && SAFE_ID.test(g.id) ? g.id : WB.uid('gs'), kind: 'gnd', x: Math.round(g.x), y: Math.round(g.y) });
    }
    // 2.x PCB: board size (mm), traces and vias
    let pcb = null;
    if (o.pcb && typeof o.pcb === 'object') {
      const fin = (v, lo, hi, d) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
      pcb = { w: fin(o.pcb.w, 5, 1000, 80), h: fin(o.pcb.h, 5, 1000, 60), traces: [], vias: [] };
      for (const t of Array.isArray(o.pcb.traces) ? o.pcb.traces.slice(0, 20000) : []) {
        const pts = t && Array.isArray(t.pts) ? t.pts.filter(pt).map((q) => [+q[0], +q[1]]) : [];
        if (pts.length >= 2) pcb.traces.push({ id: typeof t.id === 'string' && SAFE_ID.test(t.id) ? t.id : WB.uid('tr'), layer: t.layer === 'B' ? 'B' : 'F', w: fin(+t.w, 0.1, 5, 0.5), pts });
      }
      for (const v of Array.isArray(o.pcb.vias) ? o.pcb.vias.slice(0, 5000) : []) if (v && Number.isFinite(v.x) && Number.isFinite(v.y)) pcb.vias.push({ id: typeof v.id === 'string' && SAFE_ID.test(v.id) ? v.id : WB.uid('via'), x: +v.x, y: +v.y });
    }
    // simulation time in seconds (toolbar ⏱): the run stops by itself after it; 0 = until stopped
    const simTime = Number(o.simTime);
    return { parts, wires, schWires, schSyms, pcb, code: typeof o.code === 'string' ? o.code : WB.DEFAULT_CODE, simTime: Number.isFinite(simTime) && simTime > 0 ? Math.min(simTime, 3600) : 0 };
  }
  WB.cleanProject = cleanProject;

  // ------------------------------------------------------------ share links
  // File → Share as a link: the project file, compressed (deflate) and base64url-encoded, goes in
  // the part of the address after '#', which browsers never send to the server: nothing is
  // uploaded anywhere. Opening such a link loads the project like opening a file (same checks).
  const SHARE_SITE = 'https://isboonto.github.io/jumpercraft/app/'; // where links from the desktop app point
  // A project name typed by the user, usable as a file name.
  const fileSafe = (n) => String(n).replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-').trim();
  const SHARE_MAX = 4 * 1024 * 1024; // a link never unpacks to more than this
  const AVR_LIBS = { 'LiquidCrystal_I2C.h': 'LiquidCrystal I2C', 'Stepper.h': 'Stepper' }; // Real ATmega · compile: header → Arduino library (src-tauri/src/avr.rs, LIBS)
  const BOM_METERS = new Set(['iprobe', 'wattmeter', 'pa3', 'phasor']); // AC-power meters: instruments, not parts to buy
  async function packShare(text) {
    const z = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    const buf = new Uint8Array(await new Response(z).arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  async function unpackShare(code) {
    const bin = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
    const z = new Blob([Uint8Array.from(bin, (c) => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const reader = z.getReader(), chunks = [];
    let n = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.length;
      if (n > SHARE_MAX) { reader.cancel(); throw new Error('too large'); }
      chunks.push(value);
    }
    return new TextDecoder().decode(await new Blob(chunks).arrayBuffer());
  }

  class CodeEditor {
    constructor(onChange) {
      this.ta = $('#code'); this.hl = $('#hl'); this.gutter = $('#gutter'); this.errEl = $('#err-line');
      this.onChange = onChange;
      this.errLine = null; // the first error's line
      this.errLines = []; // every error line
      this.breakpoints = new Set(); // line numbers with a breakpoint (click a line number)
      this.execLine = null;         // the line the debugger stopped at
      this.ta.addEventListener('input', () => { this.moveBreakpoints(); this.clearError(); this.update(); this.onChange(); });
      this.gutter.addEventListener('click', (e) => {
        const d = e.target.closest('#gutter > div');
        if (d) this.toggleBreakpoint([...this.gutter.children].indexOf(d) + 1);
      });
      this.ta.addEventListener('scroll', () => this.sync());
      this.ta.addEventListener('keydown', (e) => this.key(e));
    }
    get value() { return this.ta.value; }
    set value(v) { if (v !== this.ta.value) { this.breakpoints.clear(); this.execLine = null; } this.ta.value = v; this.lastText = this.ta.value; this.clearError(); this.update(); this.ta.scrollTop = 0; }
    update() {
      this.hl.innerHTML = highlight(this.ta.value) + '\n';
      const n = this.ta.value.split('\n').length;
      let g = '';
      const bad = new Set(this.errLines);
      for (let i = 1; i <= n; i++) {
        const c = (bad.has(i) ? ' err' : '') + (this.breakpoints.has(i) ? ' bp' : '') + (this.execLine === i ? ' exec' : '');
        g += `<div${c ? ` class="${c.trim()}"` : ''} title="${this.breakpoints.has(i) ? 'Remove the breakpoint' : 'Set a breakpoint: the sketch pauses before this line'}">${i}</div>`;
      }
      this.gutter.innerHTML = g;
      this.sync();
    }
    sync() {
      this.hl.style.transform = `translate(${-this.ta.scrollLeft}px, ${-this.ta.scrollTop}px)`;
      this.gutter.scrollTop = this.ta.scrollTop;
      const ex = $('#exec-line');
      ex.hidden = !this.execLine;
      if (this.execLine) ex.style.top = 8 + (this.execLine - 1) * parseFloat(getComputedStyle(this.ta).lineHeight) - this.ta.scrollTop + 'px';
      if (this.errLines.length) {
        const lh = parseFloat(getComputedStyle(this.ta).lineHeight);
        [...this.errEl.children].forEach((d, k) => { d.style.top = 8 + (this.errLines[k] - 1) * lh - this.ta.scrollTop + 'px'; });
      }
    }
    toggleBreakpoint(line) {
      if (this.breakpoints.has(line)) this.breakpoints.delete(line); else this.breakpoints.add(line);
      this.lastText = this.ta.value;
      this.update();
      if (this.onBreakpoints) this.onBreakpoints(line);
    }
    get cursorLine() { return this.ta.value.slice(0, this.ta.selectionStart).split('\n').length; }
    // After an edit: breakpoints below the changed lines move with their text
    moveBreakpoints() {
      const now = this.ta.value;
      if (this.breakpoints.size || this.execLine) {
        const a = (this.lastText || '').split('\n'), b = now.split('\n'), d = b.length - a.length;
        if (d) {
          let top = 0, end = 0;
          const lim = Math.min(a.length, b.length);
          while (top < lim && a[top] === b[top]) top++;
          while (end < lim - top && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
          const move = (l) => (l <= top ? l : l > a.length - end ? l + d : l <= b.length - end ? l : 0); // 0: its line was deleted
          this.breakpoints = new Set([...this.breakpoints].map(move).filter(Boolean));
          if (this.execLine) this.execLine = move(this.execLine) || null;
        }
      }
      this.lastText = now;
    }
    // The line the debugger stopped at (null: none); the view scrolls to it
    showExec(line) {
      this.execLine = line || null;
      this.update();
      if (!line) return;
      const lh = parseFloat(getComputedStyle(this.ta).lineHeight), y = (line - 1) * lh;
      if (y < this.ta.scrollTop || y > this.ta.scrollTop + this.ta.clientHeight - 2 * lh) this.ta.scrollTop = Math.max(0, y - this.ta.clientHeight / 3);
      this.sync();
    }
    // Mark the error lines (a number or a list); the view scrolls to the first one.
    showError(lines, noScroll) {
      const list = [...new Set([].concat(lines).filter((l) => l > 0))].sort((a, b) => a - b);
      if (!list.length) return;
      const line = list[0];
      this.errLine = line;
      this.errLines = list;
      this.errEl.innerHTML = list.map(() => '<div></div>').join('');
      this.errEl.style.display = 'block';
      this.update();
      const lh = parseFloat(getComputedStyle(this.ta).lineHeight);
      const y = (line - 1) * lh;
      if (!noScroll && (y < this.ta.scrollTop || y > this.ta.scrollTop + this.ta.clientHeight - 40)) this.ta.scrollTop = Math.max(0, y - 60);
      this.sync();
    }
    goToLine(line) {
      const lines = this.ta.value.split('\n');
      const start = lines.slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0);
      this.ta.focus();
      this.ta.setSelectionRange(start, start + (lines[line - 1] || '').length);
      const lh = parseFloat(getComputedStyle(this.ta).lineHeight);
      const y = (line - 1) * lh;
      if (y < this.ta.scrollTop || y > this.ta.scrollTop + this.ta.clientHeight - 40) this.ta.scrollTop = Math.max(0, y - 60);
      this.sync();
    }
    clearError() { if (this.errLine) { this.errLine = null; this.errLines = []; this.errEl.innerHTML = ''; this.errEl.style.display = 'none'; this.update(); } }
    key(e) {
      const ta = this.ta;
      if (e.key === 'Tab') {
        e.preventDefault();
        document.execCommand('insertText', false, '  ');
      } else if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
        const before = ta.value.slice(0, ta.selectionStart);
        const line = before.slice(before.lastIndexOf('\n') + 1);
        let ind = (line.match(/^\s*/) || [''])[0];
        if (/\{\s*$/.test(line)) ind += '  ';
        e.preventDefault();
        document.execCommand('insertText', false, '\n' + ind);
      } else if (e.key === '}') {
        const before = ta.value.slice(0, ta.selectionStart);
        const line = before.slice(before.lastIndexOf('\n') + 1);
        if (/^\s+$/.test(line) && line.length >= 2) {
          e.preventDefault();
          ta.selectionStart = ta.selectionStart - 2;
          document.execCommand('insertText', false, '}');
        }
      }
    }
  }

  // ------------------------------------------------------------ app
  class App {
    constructor() {
      this.project = { parts: [], wires: [], schWires: [], schSyms: [], code: '' };
      this.selection = new Set();
      this.undoStack = [];
      this.redoStack = [];
      this.transient = {};
      this.sim = null;
      this.results = null;
      this.topo = null;
      this.dirty = false;
      this.serialBuf = '';
      this.warnShown = '';
      this.applyTheme(); // Default / Light / Dark, plus the canvas override (◐)
      // Wires are always auto-routed (right angles, around parts). Until 1.0.0-beta.1 this could be
      // switched off from the canvas menu; a stored "off" is cleared so everyone gets the same behaviour.
      this.autoRoute = true;
      // new wires: straight (auto-routed, right angles) or curved -- File menu > New wires
      try { this.curvedWires = localStorage.getItem('wirebench.curvedWires') === '1'; } catch (e) { this.curvedWires = false; }
      try { this.engine = localStorage.getItem('wirebench.engine') || 'quick'; } catch (e) { this.engine = 'quick'; }
      if (!['quick', 'cli', 'hex'].includes(this.engine) || (this.engine === 'cli' && !WB.isDesktop)) this.engine = 'quick';
      this.firmware = null; // the chosen .hex file {name, hex} (Real ATmega · .hex file)
      this.avrBuild = null; // the last arduino-cli build {code, fqbn, hex}
      if (!WB.isDesktop) $('#engine option[value="cli"]').remove();
      $('#engine').value = this.engine;
      $('#engine').addEventListener('change', (e) => {
        this.engine = e.target.value;
        try { localStorage.setItem('wirebench.engine', this.engine); } catch (err) { /* storage unavailable */ }
        this.syncEngineUI();
        if (this.engine !== 'quick') this.log(this.engine === 'cli' ? 'Real ATmega mode: the sketch is compiled with the official Arduino compiler (arduino-cli) and the firmware runs on an emulated ATmega chip.' : 'Real ATmega mode: the board runs a .hex file (Arduino IDE: Sketch → Export Compiled Binary) on an emulated ATmega chip. The code in the editor is not used.', 'info');
        if (this.sim) this.rerun();
      });
      this.syncWireMenu();
      try { localStorage.removeItem('wirebench.autoroute'); } catch (e) { /* storage unavailable */ }
      this.editor = new WB.Editor(this);
      WB.SchView.init(this);
      WB.PcbView.init(this);
      this.code = new CodeEditor(() => {
        this.project.code = this.code.value;
        this.saveLocalSoon();
        this.updateModified();
        this.clearCodeStatus(); // the last result no longer matches the code
        this.syncCodePending();
      });
      this.code.onBreakpoints = (line) => { this.syncBreakpoints(line); this.syncDebugUI(); };
      this.hiddenCats = new Set();
      try { this.hiddenCats = new Set(JSON.parse(localStorage.getItem('wirebench.hiddenCats') || '[]')); } catch (e) { /* storage unavailable */ }
      WB.applyIcons();
      this.buildPalette();
      this.bindUI();
      WB.Plotter.bind(this);
      WB.Logger.bind(this);
      WB.Flow.init(this);
      WB.SerialPlot.bind(this);
      $('#simtime').addEventListener('change', () => this.readSimTimeUI());
      $('#simtime').addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) { this.readSimTimeUI(); e.target.blur(); }
        if (!e.ctrlKey && !e.metaKey && !e.altKey && !/^F\d+$/.test(e.key)) e.stopPropagation(); // typing; shortcuts still work
        else this.readSimTimeUI(); // e.g. Ctrl+Enter: use the number just typed
      });
      $('#simtime-unit').addEventListener('change', () => this.readSimTimeUI());
      this.syncSimTimeUI();
      let panelPref = null;
      try { panelPref = localStorage.getItem('wirebench.codePanel'); } catch (e) { /* storage unavailable */ }
      if (panelPref === 'hidden') this.setCodePanel(false, true); else $('#btn-panel').classList.add('active');
      this.loadLayout();
      // phones: start with the circuit on the whole screen (the panels open on top of it)
      if (this.narrow()) { this.setLeftPanel(false, true); this.setCodePanel(false, true); }
      // tablets: one panel at a time. Turning the tablet (or resizing the window) makes room again,
      // and brings back what the user had open once there is space for it.
      const roomForPanels = () => {
        if (this.narrow()) { this.setLeftPanel(false, true, true); this.setCodePanel(false, true, true); return; }
        if (this.tablet()) { if (!document.body.classList.contains('left-hidden')) this.setCodePanel(false, true, true); return; }
        let code = null, layout = null;
        try { code = localStorage.getItem('wirebench.codePanel'); layout = JSON.parse(localStorage.getItem('wirebench.layout') || 'null'); } catch (e) { /* storage unavailable */ }
        if (code !== 'hidden') this.setCodePanel(true, true, true);
        if (!layout || layout.left !== false) this.setLeftPanel(true, true, true);
      };
      if (this.tablet()) roomForPanels();
      for (const w of window.matchMedia ? [700, 900] : []) {
        const mq = window.matchMedia(`(max-width: ${w}px)`);
        if (mq.addEventListener) mq.addEventListener('change', () => { roomForPanels(); this.fitAfterResize(); });
      }
      const saved = this.loadLocal();
      if (saved) this.loadProject(saved, true);
      else this.loadProject(WB.EXAMPLES[1].build(), true);
      let docName = null;
      try { docName = localStorage.getItem('wirebench.docName'); } catch (e) { /* storage unavailable */ }
      this.setDocName(saved && docName ? docName : 'Untitled');
      // unsaved-changes tracking: fingerprint of the project as last saved / opened
      try { this.savedSig = saved ? localStorage.getItem('wirebench.savedSig') : null; } catch (e) { this.savedSig = null; }
      if (!this.savedSig) this.markSaved(); else this.updateModified();
      if (WB.isDesktop) this.bindDesktopWindow();
      // desktop app started by double-clicking a .wbproj file: open that file
      // (after asking, if the work restored from the last session was never saved)
      if (WB.isDesktop) WB.invoke('startup_file').then((f) => {
        if (f) this.askSaveChanges(`opening ${f.name.split(/[\\/]/).pop()}`).then((go) => { if (go) this.openProjectText(f.contents, f.name); });
      }).catch(() => {});
      // web: opened from a shared link (#p=…), now or later (a link pasted into the address bar)
      if (!WB.isDesktop) {
        const open = () => { this.openSharedLink(); this.openExampleLink(); };
        open();
        window.addEventListener('hashchange', open);
      }
      requestAnimationFrame(() => this.editor.fit());
      WB.nativeReady.then(() => { this.refreshInspector(); this.markDirty(); });
      this.frame = this.frame.bind(this);
      requestAnimationFrame(this.frame);
    }

    // ---------------- model helpers
    part(id) { return this.project.parts.find((p) => p.id === id); }
    wire(id) { return this.project.wires.find((w) => w.id === id); }
    boardPart() { return this.project.parts.find((p) => PARTS[p.type] && PARTS[p.type].board); }
    getTopo() { return this.topo || (this.topo = WB.Circuit.build(this.project)); }
    snapshot() { return JSON.stringify({ parts: this.project.parts, wires: this.project.wires, schWires: this.project.schWires || [], schSyms: this.project.schSyms || [], pcb: this.project.pcb || null }); }
    pushUndo(snap) {
      this.undoStack.push(snap || this.snapshot());
      if (this.undoStack.length > 200) this.undoStack.shift();
      this.redoStack = [];
    }
    // While simulating, the circuit is locked: it can be operated (buttons, knobs) but not edited.
    locked() { return !!this.sim; }
    lockedToast() {
      const now = performance.now();
      if (now - (this._lockT || 0) > 1500) { this._lockT = now; this.toast('🔒 Stop the simulation to edit the circuit.'); }
      return false;
    }
    mutate(fn) {
      if (this.locked()) return this.lockedToast();
      const s = this.snapshot(); fn(); this.pushUndo(s); this.changed();
      return true;
    }
    changed() {
      if (WB.SchView.on) WB.SchView.pruneWires();
      this.topo = null;
      for (const id of [...this.selection]) if (!this.part(id) && !this.wire(id)) this.selection.delete(id);
      this.editor.render();
      if (WB.SchView.on) WB.SchView.render(); else if (WB.PcbView.on) WB.PcbView.render(); else WB.SchView.renderBB();
      this.markDirty();
      this.saveLocal();
      this.updateModified();
      this.refreshInspector();
      this.refreshPropDialog();
      this.updateBoardLabel();
    }
    restore(s) {
      const o = JSON.parse(s);
      this.project.parts = o.parts;
      this.project.wires = o.wires;
      this.project.schWires = o.schWires || [];
      this.project.schSyms = o.schSyms || [];
      WB.SchView.adoptWires();
      if (!WB.SchView.on) WB.SchView.autoWire();
      this.project.pcb = o.pcb || null;
      this.changed();
    }
    undo() { if (this.locked()) return this.lockedToast(); if (!this.undoStack.length) return this.toast('Nothing to undo'); this.redoStack.push(this.snapshot()); this.restore(this.undoStack.pop()); }
    redo() { if (this.locked()) return this.lockedToast(); if (!this.redoStack.length) return this.toast('Nothing to redo'); this.undoStack.push(this.snapshot()); this.restore(this.redoStack.pop()); }

    nextName(prefix) {
      let n = 1;
      const names = new Set(this.project.parts.map((p) => p.name));
      while (names.has(prefix + n)) n++;
      return prefix + n;
    }
    // text: what was searched for; "BC337" adds the NPN transistor as a BC337
    addPart(type, at, text) {
      if (this.locked()) return this.lockedToast();
      const def = PARTS[type];
      if (def.board && this.boardPart()) {
        const b = this.boardPart();
        if (!confirm(WB.t(`This project already has a ${PARTS[b.type].label}. Replace it with a ${def.label}? (Wires to matching pins are kept.)`))) return;
        this.changeBoardType(b, type);
        return;
      }
      const props = WB.clone(def.defaults), model = WB.typeFor(def, text === undefined ? $('#part-search').value : text);
      if (model !== undefined) props.model = model;
      const [bx, by, bw, bh] = def.bbox(props);
      const inSch = WB.SchView.on, schAt = inSch ? at : null;
      if (inSch || WB.PcbView.on) {
        // added in the schematic or PCB view: on the (hidden) breadboard, a free place to the right
        // of everything, so its legs don't land on another part's and connect by accident
        const f = this.rightOfAll();
        at = { x: f.x + bw / 2, y: f.y + bh / 2 };
      }
      let inView = true;
      if (!at) {
        const free = this.freePlace(bw, bh, !!def.annotation);
        at = free.at;
        inView = free.inView;
      }
      const part = { id: WB.uid(def.prefix.toLowerCase()), type, x: WB.snap(at.x - bx - bw / 2), y: WB.snap(at.y - by - bh / 2), rot: 0, props, name: this.nextName(def.prefix) };
      if (inSch) {
        part.sch = WB.SchView.placeFor(part, schAt);
        if (!part.sch) { delete part.sch; this.toast(`${def.label} has no schematic symbol: it is on the Breadboard tab.`); }
      }
      this.mutate(() => { this.project.parts.push(part); this.selection = new Set([part.id]); });
      if (!inView) this.editor.fit(); // the free place was outside the view
      if (this.narrow()) this.setLeftPanel(false, true); // phones: show the new part instead of the parts list
    }
    // The top left corner of a free place on the breadboard, to the right of everything
    rightOfAll() {
      WB.SchView.newOnBB = true; // see SchView.show: fitted into view when the Breadboard tab opens
      let x = 0, y = Infinity;
      for (const p of this.project.parts) {
        if (!PARTS[p.type]) continue;
        const b = WB.worldBBox(p);
        x = Math.max(x, b.x + b.w); y = Math.min(y, b.y);
      }
      return { x: x + 60, y: Number.isFinite(y) ? y : 100 };
    }
    // Where a part of this size goes when no place was chosen (double-click in the parts list): the
    // spot nearest to the middle of the view that covers no other part, in view if there is one.
    freePlace(w, h, anywhere) {
      const ed = this.editor, v = ed.view, r = ed.svg.getBoundingClientRect();
      const x0 = -v.x / v.s, y0 = -v.y / v.s, x1 = x0 + r.width / v.s, y1 = y0 + (r.height - ed.coveredBelow(r)) / v.s;
      const mid = { x: x0 + r.width / v.s / 2, y: y0 + r.height / v.s / 2 };
      if (anywhere) return { at: mid, inView: true };
      const gap = 10, STEP = 20;
      const boxes = this.project.parts.filter((p) => PARTS[p.type]).map((p) => WB.worldBBox(p));
      const isFree = (x, y) => boxes.every((b) => x + w / 2 + gap <= b.x || x - w / 2 - gap >= b.x + b.w || y + h / 2 + gap <= b.y || y - h / 2 - gap >= b.y + b.h);
      if (isFree(mid.x, mid.y)) return { at: mid, inView: true };
      // far enough to get past everything there is
      let far = 0;
      for (const b of boxes) far = Math.max(far, Math.abs(b.x - mid.x) + b.w, Math.abs(b.y - mid.y) + b.h);
      const n = Math.ceil((far + Math.max(w, h) + gap) / STEP);
      let best = null, bestIn = null;
      for (let j = -n; j <= n; j++) {
        for (let i = -n; i <= n; i++) {
          const x = mid.x + i * STEP, y = mid.y + j * STEP, d = i * i + j * j;
          if (bestIn && d >= bestIn.d) continue;
          const seen = x - w / 2 >= x0 && x + w / 2 <= x1 && y - h / 2 >= y0 && y + h / 2 <= y1;
          if (!seen && best && d >= best.d) continue;
          if (!isFree(x, y)) continue;
          if (seen) bestIn = { x, y, d }; else best = { x, y, d };
        }
      }
      const at = bestIn || best || mid;
      return { at: { x: at.x, y: at.y }, inView: !!bestIn };
    }
    // Toolbar "📝 Note" / key N: drop a note in the middle of the view and open its editor
    // with the placeholder text selected, so typing replaces it.
    addNote() {
      const before = this.project.parts.length;
      this.addPart('note');
      if (this.project.parts.length === before) return; // locked (simulation running)
      const p = this.project.parts[this.project.parts.length - 1];
      const r = $('#stage').getBoundingClientRect();
      this.openPropDialog(p.id, r.left + r.width / 2 + 120, r.top + r.height / 2 - 60);
      const ta = $('#prop-dialog textarea');
      if (ta) { ta.focus(); ta.select(); }
    }
    changeBoardType(b, type) {
      this.mutate(() => {
        b.type = type;
        b.props = WB.clone(PARTS[type].defaults);
        const ok = new Set(PARTS[type].pins({}).map((p) => p.id));
        this.project.wires = this.project.wires.filter((w) => !((w.a.part === b.id && !ok.has(w.a.pin)) || (w.b.part === b.id && !ok.has(w.b.pin))));
      });
      if (this.sim) this.stopSim();
      this.clearCodeStatus();
    }
    deleteSelection() {
      if (this.editor.drawing) { this.editor.cancelDraw(); return; } // Delete while drawing a wire: only drop that wire
      if (WB.SchView.on && WB.SchView.sel) return WB.SchView.del(); // a schematic wire or ground symbol
      if (!this.selection.size) return;
      const dashed = WB.SchView.on ? 0 : WB.SchView.bbRatLines().length;
      const done = this.mutate(() => {
        const ids = this.selection, tidy = WB.SchView.beforeDelete(ids);
        this.project.parts = this.project.parts.filter((p) => !ids.has(p.id));
        this.project.wires = this.project.wires.filter((w) => !ids.has(w.id) && !ids.has(w.a.part) && !ids.has(w.b.part));
        tidy();
        this.selection = new Set();
      });
      if (done && !WB.SchView.on && WB.SchView.bbRatLines().length > dashed) this.toast('Still connected in the Schematic tab (dashed line). Delete the wire there to disconnect it.');
    }
    rotateSelection(dir) {
      if (WB.SchView.on) return WB.SchView.rotate(dir || 90);
      const parts = [...this.selection].map((id) => this.part(id)).filter(Boolean);
      if (!parts.length) return;
      this.mutate(() => {
        for (const p of parts) p.rot = (((p.rot || 0) + (dir || 90)) % 360 + 360) % 360;
        const ids = new Set(parts.map((p) => p.id));
        const affected = this.project.wires.filter((w) => ids.has(w.a.part) || ids.has(w.b.part));
        if (affected.length) WB.Router.retidy(this, affected);
      });
    }

    // ---------------- wire auto-routing
    // Tidy the selected wires, or every wire when none is selected.
    tidyAllWires() {
      const sel = this.project.wires.filter((w) => this.selection.has(w.id));
      const wires = sel.length ? sel : this.project.wires.filter((w) => !w.curve); // all: leave curved wires alone
      if (!wires.length) { this.toast('There are no wires to tidy.'); return; }
      let n = 0;
      if (this.mutate(() => { n = WB.Router.routeMany(this, wires); })) this.toast(`Tidied ${n} wire${n === 1 ? '' : 's'}`);
    }
    // ---------------- clipboard (Ctrl+C / Ctrl+X / Ctrl+V)
    copySelection(cut) {
      if (cut && this.locked()) return this.lockedToast();
      const parts = [...this.selection].map((id) => this.part(id)).filter(Boolean);
      if (!parts.length) { this.toast('Select one or more parts to copy.'); return false; }
      const ids = new Set(parts.map((p) => p.id));
      const wires = this.project.wires.filter((w) => ids.has(w.a.part) && ids.has(w.b.part));
      this.clipboard = { parts: WB.clone(parts), wires: WB.clone(wires), sch: WB.SchView.inside(ids), pastes: 0 };
      if (cut) { this.deleteSelection(); this.toast(`Cut ${parts.length} part${parts.length > 1 ? 's' : ''}`); }
      else this.toast(`Copied ${parts.length} part${parts.length > 1 ? 's' : ''} — Ctrl+V to paste`);
      return true;
    }
    paste() {
      const cb = this.clipboard;
      if (!cb || !cb.parts.length) { this.toast('Nothing to paste — copy a part first (Ctrl+C).'); return; }
      let parts = WB.clone(cb.parts);
      if (parts.some((p) => PARTS[p.type].board) && this.boardPart()) {
        parts = parts.filter((p) => !PARTS[p.type].board);
        this.toast('The board was skipped — a project can only have one microcontroller board.');
        if (!parts.length) return;
      }
      // Place at the mouse pointer when it is over the canvas, otherwise step away from the original.
      const boxes = parts.map((p) => WB.worldBBox(p));
      const x0 = Math.min(...boxes.map((b) => b.x)), y0 = Math.min(...boxes.map((b) => b.y));
      let dx, dy;
      const m = this.editor.mouseWorld, inSch = WB.SchView.on;
      if (inSch) { const f = this.rightOfAll(); cb.pastes++; dx = WB.snap(f.x - x0); dy = WB.snap(f.y - y0); }
      else if (m && this.editor.mouseInside) { dx = WB.snap(m.x - x0); dy = WB.snap(m.y - y0); }
      else { cb.pastes++; dx = dy = 30 * cb.pastes; }
      const map = {};
      for (const p of parts) { map[p.id] = WB.uid(PARTS[p.type].prefix.toLowerCase()); }
      this.mutate(() => {
        for (const p of parts) {
          p.id = map[p.id]; p.x += dx; p.y += dy;
          p.name = this.nextName(PARTS[p.type].prefix);
          delete p.pcb; if (!inSch) delete p.sch; // on top of the original there, it would connect to it
          this.project.parts.push(p);
        }
        if (inSch) WB.SchView.placeCopies(parts, cb.sch, cb.pastes);
        for (const w of cb.wires) {
          if (!map[w.a.part] || !map[w.b.part]) continue;
          this.project.wires.push({ id: WB.uid('w'), a: { part: map[w.a.part], pin: w.a.pin }, b: { part: map[w.b.part], pin: w.b.pin }, pts: (w.pts || []).map(([x, y]) => [x + dx, y + dy]), color: w.color });
        }
        this.selection = new Set(parts.map((p) => p.id));
      });
    }

    // Copies the selected parts (and wires running between them). Returns true if anything was copied.
    duplicateSelection(offset) {
      if (this.locked()) return this.lockedToast();
      const off = offset === undefined ? 30 : offset;
      const parts = [...this.selection].map((id) => this.part(id)).filter(Boolean);
      if (!parts.length) { this.toast('Select a part to duplicate.'); return false; }
      if (parts.some((p) => PARTS[p.type].board)) { this.toast('Only one microcontroller board per project — boards can\'t be duplicated.'); return false; }
      const map = {};
      const inSch = WB.SchView.on;
      let dx = off, dy = off;
      if (inSch) { const f = this.rightOfAll(), b = parts.map((p) => WB.worldBBox(p)); dx = WB.snap(f.x - Math.min(...b.map((q) => q.x))); dy = WB.snap(f.y - Math.min(...b.map((q) => q.y))); }
      const copies = parts.map((p) => { const c = WB.clone(p); c.id = WB.uid(PARTS[p.type].prefix.toLowerCase()); map[p.id] = c.id; c.x += dx; c.y += dy; delete c.pcb; if (!inSch) delete c.sch; return c; });
      const sch = inSch ? WB.SchView.inside(new Set(parts.map((p) => p.id))) : null;
      this.mutate(() => {
        for (const c of copies) { c.name = this.nextName(PARTS[c.type].prefix); this.project.parts.push(c); }
        for (const w of this.project.wires.slice()) {
          if (map[w.a.part] && map[w.b.part]) this.project.wires.push({ id: WB.uid('w'), a: { part: map[w.a.part], pin: w.a.pin }, b: { part: map[w.b.part], pin: w.b.pin }, pts: (w.pts || []).map(([x, y]) => [x + off, y + off]), color: w.color });
        }
        if (inSch) WB.SchView.placeCopies(copies, sch, 1, true);
        this.selection = new Set(copies.map((c) => c.id));
      });
      return true;
    }

    // ---------------- selection & inspector
    select(id, add) {
      if (add) { if (this.selection.has(id)) this.selection.delete(id); else this.selection.add(id); }
      else this.selection = new Set([id]);
      this.selectionChanged();
    }
    clearSelection() { if (!this.selection.size) return; this.selection = new Set(); this.selectionChanged(); }
    selectionChanged() { this.editor.refreshSelection(); this.editor.renderWires(); this.refreshInspector(); if (WB.SchView.on) WB.SchView.render(); }

    refreshInspector() {
      const el = $('#inspector');
      const ids = [...this.selection];
      if (!ids.length) {
        const b = this.boardPart();
        el.innerHTML = `<div class="insp-empty">
          <p>Select a part or wire to edit it.</p>
          ${b ? `<p class="muted">Board: <b>${WB.esc(PARTS[b.type].label)}</b></p><p class="muted small">${WB.esc(PARTS[b.type].board.info)}</p>` : '<p class="muted">Add a board from <b>Boards</b> to run code.</p>'}
          <p class="muted small">Tip: during simulation, press buttons, flip switches and drag knobs (potentiometer, light, temperature) right on the breadboard.</p>
          <p class="muted small">Circuit solver: <b>${WB.esc(WB.Native.kind)}</b>${WB.isDesktop ? ' · desktop app' : ''}</p></div>`;
        return;
      }
      if (ids.length > 1) {
        el.innerHTML = `<div class="insp-title">${ids.length} items selected</div><div class="insp-actions"><button data-act="rotate">⟳ Rotate</button><button data-act="dup">Duplicate</button><button data-act="del" class="danger">Delete</button></div>`;
        this.bindInspectorActions(el);
        if (this.locked()) this.lockForm(el);
        return;
      }
      const w = this.wire(ids[0]);
      if (w) {
        const pa = this.part(w.a.part), pb = this.part(w.b.part);
        el.innerHTML = `<div class="insp-title">Wire</div>
          <div class="muted small">${WB.esc(pa ? pa.name : '?')}.${WB.esc(w.a.pin)} → ${WB.esc(pb ? pb.name : '?')}.${WB.esc(w.b.pin)}</div>
          <label class="field-label">Color</label>
          <div class="swatches">${WB.WIRE_COLORS.map((c) => `<button class="sw${c === w.color ? ' on' : ''}" data-color="${c}" style="background:${c}" title="${WB.wireColorName(c)}"></button>`).join('')}</div>
          <div class="insp-actions"><button data-act="autoroute">${WB.icon('route')} Auto-route</button><button data-act="del" class="danger">Delete</button></div>`;
        el.querySelectorAll('.sw').forEach((b) => b.addEventListener('click', () => this.mutate(() => { w.color = b.dataset.color; })));
        this.bindInspectorActions(el, w);
        if (this.locked()) this.lockForm(el);
        return;
      }
      const p = this.part(ids[0]);
      if (!p) return;
      this.renderPartForm(el, p, 'insp', true);
    }

    // Picture of the part (as on the breadboard, with its current settings) next to its standard
    // schematic symbol. Boards and breadboards get the picture only.
    partFigureHTML(p, def) {
      if (def.annotation) return '';
      const props = p.props || {};
      const [x, y, w, h] = def.bbox(props);
      const pad = 3;
      const pic = `<svg viewBox="${x - pad} ${y - pad} ${w + pad * 2} ${h + pad * 2}" preserveAspectRatio="xMidYMid meet">${def.render({ id: 'fig', type: p.type, props, rot: 0, name: '' }, {})}</svg>`;
      let sym = '';
      try { sym = WB.Schematic && WB.Schematic.preview ? WB.Schematic.preview(p) : ''; } catch (e) { sym = ''; }
      return `<div class="part-fig"><div class="fig-pic" title="Picture">${pic}</div>${sym ? `<div class="fig-sym" title="Schematic symbol">${sym}</div>` : ''}</div>`;
    }
    // Settings form for one part — used by the inspector and the double-click dialog.
    renderPartForm(el, p, prefix, withTitle) {
      const def = PARTS[p.type];
      let html = this.partFigureHTML(p, def);
      html += withTitle
        ? `<div class="insp-title"><input class="name" value="${WB.esc(p.name || '')}" title="Part label"></div><div class="muted small"><span>${WB.esc(def.label)}</span>${def.summary ? ' · ' + WB.esc(def.summary(p)) : ''}</div>`
        : `<label class="field-label">Name</label><input class="name wide" value="${WB.esc(p.name || '')}"><div class="muted small" style="margin-top:4px"><span>${WB.esc(def.label)}</span>${def.summary ? ' · ' + WB.esc(def.summary(p)) : ''}</div>`;
      if (def.board) {
        html += `<label class="field-label">Board type</label><select data-board>${Object.keys(WB.BOARDS).map((t) => `<option value="${t}"${t === p.type ? ' selected' : ''}>${WB.esc(WB.BOARDS[t].label)}</option>`).join('')}</select>
          <p class="muted small">${WB.esc(def.board.info)}</p>`;
      }
      (def.inspector || []).forEach((f, i) => {
        const v = p.props[f.key];
        html += `<label class="field-label">${WB.esc(f.label)}${f.type === 'range' ? ` <span class="val" data-val="${i}">${WB.esc(f.fmt(v))}</span>` : ''}</label>`;
        if (f.type === 'select') {
          html += `<select data-f="${i}"${f.live ? ' data-live' : ''}>${f.options.map((o, j) => { const [ov, ol] = Array.isArray(o) ? o : [o, o]; return `<option value="${j}"${ov === v ? ' selected' : ''}>${WB.esc(ol)}</option>`; }).join('')}</select>`;
        } else if (f.type === 'number') {
          html += `<input type="number" data-f="${i}"${f.live ? ' data-live' : ''} value="${v}"${f.min !== undefined ? ` min="${f.min}"` : ''} step="${f.step || 'any'}" list="dl-${prefix}-${i}">`;
          if (f.suggestions) html += `<datalist id="dl-${prefix}-${i}">${f.suggestions.map((s) => `<option value="${s}">${(f.sugFmt || WB.fmtOhms)(s)}</option>`).join('')}</datalist>`;
        } else if (f.type === 'range') {
          html += `<input type="range" data-f="${i}" value="${v}" min="${f.min}" max="${f.max}" step="${f.step}">`;
        } else if (f.type === 'text') {
          html += `<textarea data-f="${i}" data-live rows="5" spellcheck="true">${WB.esc(v == null ? '' : v)}</textarea>`;
        }
      });
      html += this.pinoutHTML(def, p);
      if (def.modulino) html += `<p class="muted small" style="margin-top:10px">Connects over I2C (Qwiic). Use the Modulino library in your sketch.</p><button data-act="qwiic" class="wide-btn">🔌 Connect to board (Qwiic)</button>`;
      else if (!(def.inspector || []).length && !def.board) html += `<p class="muted small" style="margin-top:10px">This part has no settings.</p>`;
      html += `<div class="insp-actions"><button data-act="rotate">⟳ Rotate</button><button data-act="dup">Duplicate</button><button data-act="del" class="danger">Delete</button></div>`;
      el.innerHTML = html;
      el.querySelector('.name').addEventListener('change', (e) => this.mutate(() => { p.name = e.target.value.trim() || p.name; }));
      const bs = el.querySelector('[data-board]');
      if (bs) bs.addEventListener('change', () => this.changeBoardType(p, bs.value));
      (def.inspector || []).forEach((f, i) => {
        const inp = el.querySelector(`[data-f="${i}"]`);
        if (!inp) return;
        if (f.type === 'range') {
          inp.addEventListener('input', () => {
            p.props[f.key] = Number(inp.value);
            el.querySelector(`[data-val="${i}"]`).textContent = f.fmt(p.props[f.key]);
            this.editor.rerenderBody(p);
            this.markDirty();
            this.saveLocalSoon();
          });
          // keep the other form (inspector <-> dialog) in sync once the slider is released
          inp.addEventListener('change', () => { if (prefix === 'dlg') this.refreshInspector(); else this.refreshPropDialog(); });
        } else if (f.type === 'text') {
          // free text (notes): the canvas updates while typing; one undo step per edit, and it
          // stays editable during the simulation (annotations don't affect the circuit)
          let before = null;
          inp.addEventListener('focus', () => { before = this.snapshot(); });
          inp.addEventListener('input', () => {
            p.props[f.key] = inp.value;
            this.editor.rerenderBody(p);
            this.saveLocalSoon();
          });
          inp.addEventListener('change', () => {
            if (before && !this.locked()) this.pushUndo(before);
            before = this.snapshot();
            this.saveLocalSoon();
            if (prefix === 'dlg') this.refreshInspector(); else this.refreshPropDialog();
          });
        } else {
          inp.addEventListener('change', () => {
            let val;
            if (f.type === 'select') { const o = f.options[+inp.value]; val = Array.isArray(o) ? o[0] : o; }
            else { val = Number(inp.value); if (!(val > 0) && !(f.allowZero && Number.isFinite(val))) { inp.value = p.props[f.key]; return; } }
            if (f.live && this.locked()) {
              // instrument controls (meter mode, scope time base) stay usable while simulating
              p.props[f.key] = val;
              this.editor.rerenderBody(p);
              this.markDirty();
              this.saveLocalSoon();
              if (prefix === 'dlg') this.refreshInspector(); else this.refreshPropDialog();
              return;
            }
            this.mutate(() => { p.props[f.key] = val; });
          });
        }
      });
      this.bindInspectorActions(el);
      const qb = el.querySelector('[data-act="qwiic"]');
      if (qb) qb.addEventListener('click', () => this.connectQwiic(p));
      if (this.locked()) this.lockForm(el);
    }

    // Pin diagram for chips and transistors (Semiconductors / ICs), shown in the settings forms.
    //  - DIP chips: the datasheet top view (pin 1 top-left at the notch, numbers inside,
    //    names outside); on the breadboard the same chip lies turned, pin 1 bottom-left.
    //  - 3-leg parts (TO-92, TO-220): the part as drawn on the canvas with each leg labelled.
    pinoutHTML(def, p) {
      if (!/^(ICs|Semiconductors)$/.test(def.category)) return '';
      const pins = def.pins(p.props || {});
      if (!pins.length) return '';
      const nameOf = (q) => { const m = /^\d+ · (.*)$/.exec(q.label || ''); return m ? m[1] : q.label || q.id; };
      const shortOf = (q) => nameOf(q).replace(/\s*\(.*\)\s*$/, '');
      const ys = new Set(pins.map((q) => q.y));
      const dip = pins.length >= 4 && pins.length % 2 === 0 && pins.every((q) => /^\d+$/.test(q.id)) && ys.size === 2;
      let svg;
      if (dip) {
        // width follows the longest pin name, so the drawing fills the panel without empty margins
        const longest = Math.max(...pins.map((q) => shortOf(q).length));
        const n = pins.length, h = n / 2, pitch = 20, top = 14, bodyW = 54, side = 30 + longest * 7, W = bodyW + 2 * side, bx = side;
        const H = top * 2 + h * pitch;
        const byNum = (k) => pins.find((q) => q.id === String(k));
        let s = `<rect x="${bx}" y="${top - 6}" width="${bodyW}" height="${h * pitch + 12}" rx="4" class="po-body"/>
          <path d="M${W / 2 - 8},${top - 6} a8,8 0 0 0 16,0" class="po-notch"/>
          <circle cx="${bx + 23}" cy="${top + 4}" r="2.6" class="po-dot"/>`;
        for (let k = 1; k <= n; k++) {
          const left = k <= h, row = left ? k - 1 : n - k;
          const y = top + row * pitch + pitch / 2, q = byNum(k) || { id: String(k), label: '' };
          const x0 = left ? bx - 12 : bx + bodyW, nx = left ? bx + 9 : bx + bodyW - 9;
          s += `<rect x="${x0}" y="${y - 3.5}" width="12" height="7" rx="1" class="po-pin"/>
            <text x="${nx}" y="${y + 3.5}" text-anchor="middle" class="po-num">${k}</text>
            <text x="${left ? bx - 16 : bx + bodyW + 16}" y="${y + 3.8}" text-anchor="${left ? 'end' : 'start'}" class="po-name"><title>${WB.esc(k + ' · ' + nameOf(q))}</title>${WB.esc(shortOf(q))}</text>`;
        }
        svg = `<svg viewBox="0 0 ${W} ${H}" class="po-svg" role="img" aria-label="Pinout">${s}</svg>
          <p class="muted small po-note">Top view, pin 1 at the notch. On the breadboard the chip lies turned: pin 1 is bottom-left, next to the notch.</p>`;
      } else {
        const [bx, by, bw, bh] = def.bbox(p.props || {}), pad = 6, lab = 12;
        let s = `<g>${def.render(p, {})}</g>`;
        for (const q of pins) s += `<circle cx="${q.x}" cy="${q.y}" r="1.6" class="po-leg"/><text x="${q.x}" y="${q.y + 8}" text-anchor="middle" class="po-legname">${WB.esc(q.id)}</text>`;
        svg = `<svg viewBox="${bx - pad} ${by - pad} ${bw + 2 * pad} ${bh + 2 * pad + lab}" class="po-svg po-small" role="img" aria-label="Pinout">${s}</svg>
          <div class="po-legend">${pins.map((q) => `<div><b>${WB.esc(q.id)}</b> ${WB.esc(nameOf(q))}</div>`).join('')}</div>`;
      }
      return `<label class="field-label">Pinout</label><div class="pinout">${svg}</div>`;
    }

    // During simulation: everything read-only except live controls (sliders such as knob, light, temperature).
    lockForm(el) {
      el.querySelectorAll('input:not([type=range]):not([data-live]), select:not([data-live]), button[data-act], .sw').forEach((x) => { x.disabled = true; });
      if (!el.querySelector('.lock-note')) el.insertAdjacentHTML('afterbegin', '<div class="lock-note">🔒 Simulation running — stop it to edit. Sliders and instrument controls still work.</div>');
    }

    // ---------------- double-click properties dialog (Tinkercad-style)
    openPropDialog(partId, clientX, clientY) {
      const p = this.part(partId);
      if (!p) return;
      this.selection = new Set([p.id]);
      this.selectionChanged();
      const dlg = $('#prop-dialog');
      dlg.dataset.part = p.id;
      dlg.classList.add('open');
      this.refreshPropDialog();
      // place next to the pointer, kept inside the canvas
      const st = $('#stage').getBoundingClientRect();
      let x = clientX - st.left + 18, y = clientY - st.top - 20;
      if (x + dlg.offsetWidth > st.width - 8) x = clientX - st.left - dlg.offsetWidth - 18;
      x = WB.clamp(x, 8, Math.max(8, st.width - dlg.offsetWidth - 8));
      y = WB.clamp(y, 8, Math.max(8, st.height - dlg.offsetHeight - 8));
      dlg.style.left = x + 'px';
      dlg.style.top = y + 'px';
      const first = dlg.querySelector('select, input[type=number], input.name');
      if (first) first.focus();
    }
    refreshPropDialog() {
      const dlg = $('#prop-dialog');
      if (!dlg.classList.contains('open')) return;
      const p = this.part(dlg.dataset.part);
      if (!p) { this.closePropDialog(); return; }
      dlg.querySelector('.pdlg-title').innerHTML = `${WB.esc(p.name || '')} — <span>${WB.esc(PARTS[p.type].label)}</span>`; // its own element, so it can be translated
      this.renderPartForm(dlg.querySelector('.pdlg-body'), p, 'dlg', false);
    }
    closePropDialog() { $('#prop-dialog').classList.remove('open'); }
    bindInspectorActions(el, wire) {
      el.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
        const a = b.dataset.act;
        if (a === 'del') this.deleteSelection();
        else if (a === 'rotate') this.rotateSelection(90);
        else if (a === 'dup') this.duplicateSelection();
        else if (a === 'autoroute' && wire) this.mutate(() => { WB.Router.routeWire(this, wire); });
      }));
    }

    // ---------------- palette
    // Order of the part categories: the user's saved order, then any category it doesn't list yet
    // (e.g. new in this version) in the default order.
    categoryOrder() {
      let saved = [];
      try { saved = JSON.parse(localStorage.getItem('wirebench.catOrder') || '[]'); } catch (e) { /* storage unavailable */ }
      const known = new Set(WB.CATEGORIES);
      const order = (Array.isArray(saved) ? saved : []).filter((c) => known.has(c));
      for (const c of WB.CATEGORIES) if (!order.includes(c)) order.push(c);
      // General (new in 1.0.0-beta.5) starts at the top, also for someone who had reordered the list
      if (!saved.includes('General') && order[0] !== 'General') { order.splice(order.indexOf('General'), 1); order.unshift('General'); }
      return order;
    }
    // Put the categories in this order (moves the existing elements, so nothing is rebuilt).
    setCategoryOrder(order, quiet) {
      const pal = $('#palette');
      for (const c of order) { const el = [...pal.querySelectorAll(':scope > .cat')].find((x) => x.dataset.cat === c); if (el) pal.appendChild(el); }
      const isDefault = order.every((c, i) => c === WB.CATEGORIES[i]);
      try { if (isDefault) localStorage.removeItem('wirebench.catOrder'); else localStorage.setItem('wirebench.catOrder', JSON.stringify(order)); } catch (e) { /* storage unavailable */ }
      if (!quiet) this.toast(isDefault ? 'Categories back in the default order' : 'Category order saved');
    }
    moveCategory(cat, where) {
      const order = this.categoryOrder(), i = order.indexOf(cat);
      if (i < 0) return;
      order.splice(i, 1);
      const j = where === 'top' ? 0 : where === 'bottom' ? order.length : where === 'up' ? Math.max(0, i - 1) : Math.min(order.length, i + 1);
      order.splice(j, 0, cat);
      this.setCategoryOrder(order);
    }
    // Right-click a category heading: move it, or reset the order.
    showCategoryMenu(cat, x, y) {
      let m = $('#cat-menu');
      if (!m) {
        m = document.createElement('div');
        m.id = 'cat-menu';
        document.body.appendChild(m);
        m.addEventListener('click', (e) => {
          const b = e.target.closest('button[data-move]');
          if (!b) return;
          m.classList.remove('open');
          if (b.dataset.move === 'reset') this.setCategoryOrder(WB.CATEGORIES.slice());
          else this.moveCategory(m.dataset.cat, b.dataset.move);
        });
        document.addEventListener('pointerdown', (e) => { if (!m.contains(e.target)) m.classList.remove('open'); }, true);
      }
      const order = this.categoryOrder(), i = order.indexOf(cat), last = order.length - 1;
      const isDefault = order.every((c, k) => c === WB.CATEGORIES[k]);
      m.dataset.cat = cat;
      m.innerHTML = `<div class="cm-title">${WB.esc(cat)}</div>
        <button data-move="top"${i === 0 ? ' disabled' : ''}>${WB.icon('toTop')}<span>Move to top</span></button>
        <button data-move="up"${i === 0 ? ' disabled' : ''}>${WB.icon('up')}<span>Move up</span></button>
        <button data-move="down"${i === last ? ' disabled' : ''}>${WB.icon('down')}<span>Move down</span></button>
        <button data-move="bottom"${i === last ? ' disabled' : ''}>${WB.icon('toBottom')}<span>Move to bottom</span></button>
        <hr><button data-move="reset"${isDefault ? ' disabled' : ''}>${WB.icon('reset')}<span>Reset category order</span></button>
        <div class="cm-hint">Tip: you can also drag a heading up or down.</div>`;
      m.classList.add('open');
      m.style.left = Math.min(x, window.innerWidth - 230) + 'px';
      m.style.top = Math.min(y, window.innerHeight - 220) + 'px';
    }
    // Drag a category heading to a new place in the list (a line shows where it will go).
    bindCategoryDrag() {
      const pal = $('#palette');
      let dragging = null;
      const clear = () => pal.querySelectorAll('.cat.drop-before, .cat.drop-after').forEach((c) => c.classList.remove('drop-before', 'drop-after'));
      const target = (e) => {
        const cats = [...pal.querySelectorAll(':scope > .cat')].filter((c) => c.style.display !== 'none');
        for (const c of cats) { const r = c.querySelector('.cat-title').getBoundingClientRect(); if (e.clientY < r.top + r.height / 2) return { el: c, before: true }; }
        return cats.length ? { el: cats[cats.length - 1], before: false } : null;
      };
      pal.addEventListener('dragstart', (e) => {
        const t = e.target.closest && e.target.closest('.cat-title');
        if (!t) return;
        dragging = t.parentElement.dataset.cat;
        e.dataTransfer.setData('text/x-wb-cat', dragging);
        e.dataTransfer.effectAllowed = 'move';
        t.parentElement.classList.add('dragging');
      });
      pal.addEventListener('dragover', (e) => {
        if (!dragging) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        clear();
        const tg = target(e);
        if (tg) tg.el.classList.add(tg.before ? 'drop-before' : 'drop-after');
      });
      pal.addEventListener('drop', (e) => {
        if (!dragging) return;
        e.preventDefault();
        const tg = target(e);
        clear();
        if (!tg || tg.el.dataset.cat === dragging) return;
        const order = this.categoryOrder().filter((c) => c !== dragging);
        const k = order.indexOf(tg.el.dataset.cat);
        order.splice(tg.before ? k : k + 1, 0, dragging);
        this.setCategoryOrder(order);
      });
      pal.addEventListener('dragend', () => { clear(); pal.querySelectorAll('.cat.dragging').forEach((c) => c.classList.remove('dragging')); dragging = null; });
    }
    buildPalette() {
      const pal = $('#palette');
      let html = '';
      for (const cat of this.categoryOrder()) {
        const types = cat === 'General' ? WB.GENERAL.filter((t) => PARTS[t]) : Object.keys(PARTS).filter((t) => PARTS[t].category === cat);
        if (!types.length) continue;
        const shut = this.hiddenCats.has(cat);
        let syms = 0; // a category without a single symbol (breadboards) is hidden among the symbols
        html += `<div class="cat${shut ? ' collapsed' : ''}" data-cat="${WB.esc(cat)}"><button class="cat-title" draggable="true" title="Click to hide / show ${WB.esc(cat)} · drag to move it · right-click for more"><span class="chev">${shut ? '▸' : '▾'}</span><span>${WB.esc(cat)}</span><span class="count">${types.length}</span></button><div class="tiles">`;
        for (const t of types) {
          const def = PARTS[t];
          const props = WB.clone(def.defaults);
          const [x, y, w, h] = def.bbox(props);
          const pad = 4;
          let sym = null;
          try { sym = WB.Schematic.tile({ id: 'icon', type: t, props }); } catch (e) { /* no symbol: the picture only */ }
          if (sym) syms++;
          html += `<div class="tile${sym ? '' : ' no-sym'}" draggable="true" data-type="${t}" data-kw="${WB.esc(WB.partWords(def))}" title="${WB.esc(def.label)} — drag onto the canvas, or double-click to add">
            <div class="tile-figs"><svg viewBox="${x - pad} ${y - pad} ${w + pad * 2} ${h + pad * 2}" preserveAspectRatio="xMidYMid meet">${def.render({ id: 'icon', type: t, props }, {})}</svg>${sym || ''}</div>
            <span>${WB.esc(def.label)}</span></div>`;
        }
        html += '</div></div>';
        if (!syms) html = html.replace(`<div class="cat${shut ? ' collapsed' : ''}" data-cat="${WB.esc(cat)}"`, `<div class="cat no-sym${shut ? ' collapsed' : ''}" data-cat="${WB.esc(cat)}"`);
      }
      pal.innerHTML = html;
      pal.querySelectorAll('.cat').forEach((c) => { const n = c.querySelector('.count'), t = [...c.querySelectorAll('.tile')]; n.dataset.dev = t.length; n.dataset.sym = t.filter((x) => !x.classList.contains('no-sym')).length; });
      this.showParts(document.body.classList.contains('parts-sym') ? 'sym' : 'dev');
      pal.querySelectorAll('.cat-title').forEach((b) => {
        b.addEventListener('click', () => {
          const cat = b.parentElement.dataset.cat;
          this.setCategory(cat, this.hiddenCats.has(cat));
        });
        b.addEventListener('contextmenu', (e) => { e.preventDefault(); this.showCategoryMenu(b.parentElement.dataset.cat, e.clientX, e.clientY); });
      });
      this.bindCategoryDrag();
      pal.querySelectorAll('.tile').forEach((tile) => {
        tile.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-wb-part', tile.dataset.type); e.dataTransfer.setData('text/plain', tile.dataset.type); e.dataTransfer.effectAllowed = 'copy'; });
        // Single click only explains; double-click (or drag and drop) adds the part.
        tile.addEventListener('click', (e) => {
          if (e.detail !== 1) return;
          clearTimeout(this._tileHintT);
          this._tileHintT = setTimeout(() => this.toast('Drag it onto the canvas, or double-click to add it.'), 350);
        });
        tile.addEventListener('dblclick', () => { clearTimeout(this._tileHintT); this.addPart(tile.dataset.type); });
      });
      $('#part-search').addEventListener('input', (e) => {
        const q = e.target.value.trim().toLowerCase();
        // every word must be found, in any order ("esp32 supermini" finds "ESP32-C3 SuperMini")
        const words = q.split(/\s+/).filter(Boolean);
        pal.querySelectorAll('.tile').forEach((t) => {
          const hay = (t.title + ' ' + t.dataset.type + ' ' + (t.dataset.kw || '')).toLowerCase(), hay2 = hay.replace(/[-_]/g, ' ');
          t.style.display = !q || hay.includes(q) || words.every((w) => hay.includes(w) || hay2.includes(w)) ? '' : 'none';
        });
        // while searching, General is hidden: its parts are found in their own categories
        pal.querySelectorAll('.cat').forEach((c) => { c.style.display = (q && c.dataset.cat === 'General') || ![...c.querySelectorAll('.tile')].some((t) => t.style.display !== 'none') ? 'none' : ''; });
        pal.classList.toggle('searching', !!q);
      });
    }
    // The parts list as devices ('dev') or as schematic symbols ('sym'). Opening a tab of the
    // workspace picks the one that goes with it (SchView.markTab); the user can change it.
    showParts(kind) {
      document.body.classList.toggle('parts-sym', kind === 'sym');
      document.querySelectorAll('#parts-tabs button').forEach((b) => { const on = b.dataset.cmd === 'parts:' + kind; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
      document.querySelectorAll('#palette .count').forEach((c) => { c.textContent = c.dataset[kind]; });
    }
    // Hide / show one category of the parts list (remembered between sessions).
    setCategory(cat, show) {
      if (show) this.hiddenCats.delete(cat); else this.hiddenCats.add(cat);
      const el = [...document.querySelectorAll('#palette .cat')].find((c) => c.dataset.cat === cat);
      if (el) { el.classList.toggle('collapsed', !show); el.querySelector('.chev').textContent = show ? '▾' : '▸'; }
      try { localStorage.setItem('wirebench.hiddenCats', JSON.stringify([...this.hiddenCats])); } catch (e) { /* storage unavailable */ }
    }
    toggleAllCats() {
      const cats = [...document.querySelectorAll('#palette .cat')].map((c) => c.dataset.cat);
      const show = cats.every((c) => this.hiddenCats.has(c)); // all collapsed -> expand all, else collapse all
      cats.forEach((c) => this.setCategory(c, show));
    }

    // ---------------- UI wiring
    bindUI() {
      document.querySelectorAll('[data-cmd]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); this.cmd(b.dataset.cmd); }));
      document.addEventListener('click', () => document.querySelectorAll('.menu.open').forEach((m) => m.classList.remove('open')));
      $('#modal .modal-x').addEventListener('click', (e) => e.currentTarget.closest('dialog').close()); // no inline handlers: the CSP blocks them
      // navigation buttons inside the help dialog
      $('#modal-body').addEventListener('click', (e) => {
        const b = e.target.closest('[data-help]');
        if (b) { this.showHelp(b.dataset.help); return; }
        // web links (About page): in the desktop app open them in the system browser, not inside the app
        const a = e.target.closest('a[data-ext]');
        if (a && WB.isDesktop) { e.preventDefault(); WB.invoke('open_url', { url: a.href }).catch((err) => this.toast('Could not open the link: ' + err)); }
      });
      const ex = $('#examples');
      for (const cat of WB.EXAMPLE_CATEGORIES) {
        const g = document.createElement('optgroup');
        g.label = cat;
        WB.EXAMPLES.forEach((x, i) => { if (x.category !== cat) return; const o = document.createElement('option'); o.value = i; o.textContent = x.label; o.title = x.name; g.appendChild(o); });
        ex.appendChild(g);
      }
      ex.addEventListener('change', () => {
        const v = ex.value;
        ex.value = '';
        if (v === '') return;
        if (v === 'folder') { this.openExamplesFolder(); return; }
        let name, get;
        if (v.startsWith('u:')) {
          const u = this.userExamples[+v.slice(2)];
          if (!u) return;
          name = u.name;
          get = () => JSON.parse(u.contents);
        } else {
          name = WB.EXAMPLES[v].name;
          get = () => WB.EXAMPLES[v].build();
        }
        this.askSaveChanges(`opening the example "${name}"`).then((go) => {
          if (!go) return;
          try { const o = get(), c = v.startsWith('u:') ? this.checkNewer(o, name) : { lost: false }; if (!c) return; this.loadProject(o); this.setDocName((v.startsWith('u:') ? name + (c.lost ? ' (copy)' : '') : WB.EXAMPLES[v].label || name).replace(/[\\/:*?"<>|]+/g, '-')); this.markSaved(); this.editor.fit(); }
          catch (err) { alert(`Could not open example "${name}": ${err.message}`); }
        });
      });
      this.userExamples = [];
      if (WB.isDesktop) {
        this.refreshUserExamples();
        // pick up files added while the app was in the background (e.g. from File Explorer)
        window.addEventListener('focus', () => this.refreshUserExamples());
      }
      $('#file-input').addEventListener('change', (e) => {
        const f = e.target.files[0];
        e.target.value = '';
        if (!f) return;
        f.text().then((t) => this.openProjectText(t, f.name));
      });
      $('#serial-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const inp = $('#serial-input');
        if (this.runtime && this.runtime.running) { this.runtime.serialInput(inp.value + (inp.value.startsWith('@') ? '' : '\n')); this.serialOut(''); }
        else this.toast('Start the simulation to send data to the board.');
        inp.value = '';
      });
      // properties dialog: close button, drag by title bar, close when clicking elsewhere on the canvas
      const dlg = $('#prop-dialog');
      dlg.querySelector('.pdlg-close').addEventListener('click', () => this.closePropDialog());
      dlg.querySelector('.pdlg-head').addEventListener('pointerdown', (e) => {
        if (e.target.closest('.pdlg-close')) return;
        e.preventDefault();
        const sx = e.clientX - dlg.offsetLeft, sy = e.clientY - dlg.offsetTop;
        const move = (ev) => { dlg.style.left = ev.clientX - sx + 'px'; dlg.style.top = Math.max(0, ev.clientY - sy) + 'px'; };
        const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      });
      $('#canvas').addEventListener('pointerdown', (e) => {
        if (!dlg.classList.contains('open')) return;
        const pe = e.target.closest('.part');
        if (!pe || pe.getAttribute('data-id') !== dlg.dataset.part) this.closePropDialog();
      }, true);
      window.addEventListener('keydown', (e) => this.onKey(e));
      window.addEventListener('beforeunload', () => this.saveLocal());
      // keep the toolbar fitting the window (and refit once web fonts have loaded)
      this.fitToolbar();
      const refit = () => this.fitToolbar();
      window.addEventListener('resize', refit);
      if (window.ResizeObserver) {
        new ResizeObserver(refit).observe(document.body);
        // no help text over a narrow workspace: it would wrap into a column over the circuit
        new ResizeObserver((es) => { for (const x of es) document.body.classList.toggle('slim-stage', x.contentRect.width < 560); }).observe($('#stage'));
      }
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => this.fitToolbar());
      // where the mouse is on the workspace (type-to-add puts the new part there)
      this.mouse = { x: 0, y: 0, over: false };
      $('#canvas').addEventListener('pointermove', (e) => { this.mouse = { x: e.clientX, y: e.clientY, over: true }; });
      $('#canvas').addEventListener('pointerleave', () => { this.mouse.over = false; });
      this.bindQuickAdd();
    }

    // ---------------- type-to-add: with the mouse over the workspace, typing a part name opens
    // a small search box at the mouse; Enter (or a click) puts the chosen part there.
    bindQuickAdd() {
      const box = document.createElement('div');
      box.id = 'quick-add';
      box.innerHTML = '<input type="text" spellcheck="false" autocomplete="off" placeholder="Type a part name…"><div class="qa-list"></div><div class="qa-hint">↑ ↓ choose · Enter add · Esc close</div>';
      document.body.appendChild(box);
      const inp = box.querySelector('input'), list = box.querySelector('.qa-list');
      this.qa = { box, inp, list, items: [], sel: 0 };
      inp.addEventListener('input', () => this.quickAddFilter());
      inp.addEventListener('keydown', (e) => {
        const q = this.qa;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          if (q.items.length) { q.sel = (q.sel + (e.key === 'ArrowDown' ? 1 : -1) + q.items.length) % q.items.length; this.quickAddHighlight(); }
        } else if (e.key === 'Enter') { e.preventDefault(); if (q.items[q.sel]) this.quickAddPick(q.items[q.sel]); }
        else if (e.key === 'Escape') { e.preventDefault(); this.closeQuickAdd(); }
        e.stopPropagation(); // keep Delete / Ctrl+Z etc. inside the search box
      });
      list.addEventListener('pointerdown', (e) => { const it = e.target.closest('.qa-item'); if (it) { e.preventDefault(); this.quickAddPick(it.dataset.type); } });
      list.addEventListener('pointermove', (e) => { const it = e.target.closest('.qa-item'); if (it) { this.qa.sel = +it.dataset.i; this.quickAddHighlight(); } });
      document.addEventListener('pointerdown', (e) => { if (box.classList.contains('open') && !box.contains(e.target)) this.closeQuickAdd(); }, true);
    }
    openQuickAdd(first) {
      if (this.locked()) { this.lockedToast(); return; }
      const q = this.qa;
      q.at = { x: this.mouse.x, y: this.mouse.y };
      q.box.classList.add('open');
      // keep the box on screen
      const W = 300, H = 330;
      q.box.style.left = Math.max(8, Math.min(window.innerWidth - W - 8, q.at.x + 12)) + 'px';
      q.box.style.top = Math.max(8, Math.min(window.innerHeight - H - 8, q.at.y + 12)) + 'px';
      q.inp.value = first || '';
      q.inp.focus();
      this.quickAddFilter();
    }
    closeQuickAdd() {
      this.qa.box.classList.remove('open');
      if (document.activeElement === this.qa.inp) this.qa.inp.blur();
    }
    quickAddFilter() {
      const q = this.qa, s = q.inp.value.trim().toLowerCase();
      // rank: name starts with it, a word in the name starts with it, name contains it, then type / category
      const scored = [];
      for (const cat of WB.CATEGORIES) {
        for (const t of Object.keys(PARTS)) {
          const d = PARTS[t];
          if (d.category !== cat) continue;
          const name = d.label.toLowerCase();
          let score = -1;
          if (!s) score = 9;
          else if (name.startsWith(s)) score = 0;
          else if (name.split(/[\s(),·/–-]+/).some((w) => w.startsWith(s))) score = 1;
          else if (s.length >= 4 && name.includes(s)) score = 2; // mid-word only for longer text ("led" ≠ "control·led")
          else if (t.toLowerCase().startsWith(s) || cat.toLowerCase().split(/\s+/).some((w) => w.startsWith(s))) score = 3; // e.g. "sensors", "vcvs"
          // a type number the part can be set to, or another word for it: "BC337", "thermistor"
          else if (s.length >= 3 && WB.partWords(d).toLowerCase().split(/[\s(),]+/).some((w) => w.startsWith(s))) score = 2;
          // the everyday parts come first: "button" is the pushbutton, not the Modulino Buttons
          const everyday = WB.GENERAL.includes(t);
          if (s && everyday && (score >= 0 || t.startsWith(s))) score = t === s ? 0 : Math.min(1, score < 0 ? 1 : score);
          if (score >= 0) scored.push({ t, d, score, cat, first: s && everyday ? 0 : 1 });
        }
      }
      scored.sort((a, b) => a.score - b.score || a.first - b.first || a.d.label.localeCompare(b.d.label));
      q.items = scored.slice(0, 8).map((x) => x.t);
      q.sel = 0;
      q.list.innerHTML = scored.length ? scored.slice(0, 8).map((x, i) => {
        const props = WB.clone(x.d.defaults), model = WB.typeFor(x.d, s);
        if (model !== undefined) props.model = model;
        const [bx, by, bw, bh] = x.d.bbox(props), pad = 3;
        return `<div class="qa-item" data-type="${x.t}" data-i="${i}"><svg viewBox="${bx - pad} ${by - pad} ${bw + 2 * pad} ${bh + 2 * pad}" preserveAspectRatio="xMidYMid meet">${x.d.render({ id: 'qa', type: x.t, props }, {})}</svg><span class="qa-name">${WB.esc(x.d.label)}</span><span class="qa-cat">${WB.esc(x.cat)}</span></div>`;
      }).join('') : '<div class="qa-empty">No part matches.</div>';
      this.quickAddHighlight();
    }
    quickAddHighlight() {
      this.qa.list.querySelectorAll('.qa-item').forEach((el, i) => el.classList.toggle('active', i === this.qa.sel));
    }
    quickAddPick(type) {
      const q = this.qa, e = { clientX: q.at.x, clientY: q.at.y };
      const at = WB.SchView.on ? WB.SchView.world(e) : this.editor.toWorld(e);
      const text = q.inp.value;
      this.closeQuickAdd();
      if (type === 'note') {
        // same as the toolbar button: open the note's editor right away
        const before = this.project.parts.length;
        this.addPart('note', at);
        if (this.project.parts.length > before) {
          const p = this.project.parts[this.project.parts.length - 1];
          this.openPropDialog(p.id, q.at.x + 40, q.at.y);
          const ta = $('#prop-dialog textarea');
          if (ta) { ta.focus(); ta.select(); }
        }
        return;
      }
      this.addPart(type, at, text);
    }
    onKey(e) {
      const el = document.activeElement;
      const inField = /INPUT|TEXTAREA|SELECT/.test(el.tagName);
      const mod = e.ctrlKey || e.metaKey;
      // Letter of a Ctrl shortcut: the typed letter when it is Latin (so AZERTY etc. keep their
      // own Z / Y), otherwise the physical key — with a Thai (or other non-Latin) layout active,
      // the Z key types "ผ" but Ctrl+Z must still undo.
      const k = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : /^Key[A-Z]$/.test(e.code || '') ? e.code.slice(3).toLowerCase() : (e.key || '').toLowerCase();
      if (e.key === 'F1') { e.preventDefault(); this.showHelp('guide'); return; }
      if (mod && k === 's') { e.preventDefault(); this.cmd('save'); return; }
      if (mod && k === 'p') { e.preventDefault(); this.cmd('print'); return; }
      // as in the Arduino IDE: Ctrl+R verify, Ctrl+U upload
      if (mod && !e.shiftKey && k === 'r') { e.preventDefault(); this.cmd('verify'); return; }
      if (mod && !e.shiftKey && k === 'u') { e.preventDefault(); this.cmd('upload'); return; }
      // debugger: F8 pause / continue, F9 breakpoint, F10 step, F11 step into, Shift+F11 step out
      if (e.key === 'F9' && el === this.code.ta && this.boardPart()) { e.preventDefault(); this.code.toggleBreakpoint(this.code.cursorLine); return; }
      const dk = !mod && this.debugger && { F8: 'dbgPause', F10: 'dbgStep', F11: e.shiftKey ? 'dbgOut' : 'dbgInto' }[e.key];
      if (dk) { e.preventDefault(); this.cmd(dk); return; }
      if (mod && e.key === 'Enter') { e.preventDefault(); this.cmd('run'); return; }
      if (mod && k === 'b') { e.preventDefault(); this.cmd(e.shiftKey ? 'toggleLeft' : 'togglePanel'); return; }
      // Undo / redo also from a settings box (number, slider, drop-down): the change is committed,
      // then undone. Free-text fields (sketch code, note text, names, search) keep their own text undo.
      if (mod && (k === 'z' || k === 'y')) {
        const freeText = el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && /^(text|search|)$/.test(el.getAttribute('type') || ''));
        if (!freeText) {
          e.preventDefault();
          if (inField) el.blur();
          if (k === 'y' || e.shiftKey) this.redo(); else this.undo();
          return;
        }
      }
      if (e.key === 'Escape' && $('#prop-dialog').classList.contains('open')) { this.closePropDialog(); document.activeElement.blur(); return; }
      if (e.key === 'Enter' && document.activeElement.closest && document.activeElement.closest('#prop-dialog')) { document.activeElement.blur(); return; }
      if (mod && (e.key === '=' || e.key === '+')) { e.preventDefault(); this.viewer().zoom(1.25); return; }
      if (mod && e.key === '-') { e.preventDefault(); this.viewer().zoom(0.8); return; }
      if (mod && e.key === '0') { e.preventDefault(); this.cmd('fit'); return; }
      if (inField) return;
      // a number colours the selected wires (after wiring, the new wire is selected)
      if (!mod && !e.altKey && /^[0-9]$/.test(e.key) && this.colorWires(+e.key)) { e.preventDefault(); return; }
      // type-to-add: a letter or digit with the mouse over the workspace opens the part search
      // (R still rotates when something is selected; Space fits the view)
      if (!mod && !e.altKey && this.mouse && this.mouse.over && e.key.length === 1 && /[a-z0-9]/i.test(e.key)
        && !(/^r$/i.test(e.key) && [...this.selection].some((id) => this.part(id)))) {
        e.preventDefault();
        // "res": the R just before was the start of a name, not a command — turn the part back
        const r = this.rotated;
        this.rotated = null;
        const name = r && performance.now() - r.at < 1000 && this.undoStack.length === r.undo && !this.locked();
        if (name) { this.undo(); this.redoStack = []; }
        this.openQuickAdd((name ? r.key : '') + e.key);
        return;
      }
      if (mod && k === 'o') { e.preventDefault(); this.cmd('open'); }
      else if (mod && k === 'c') { e.preventDefault(); this.copySelection(false); }
      else if (mod && k === 'x') { e.preventDefault(); this.copySelection(true); }
      else if (mod && k === 'v') { e.preventDefault(); this.paste(); }
      else if (mod && k === 'd') { e.preventDefault(); this.duplicateSelection(); }
      else if (mod && k === 'a') { e.preventDefault(); this.selection = new Set(this.project.parts.map((p) => p.id).concat(WB.SchView.on ? [] : this.project.wires.map((w) => w.id))); this.selectionChanged(); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); this.deleteSelection(); }
      else if (e.key === 'r' || e.key === 'R') {
        const n = this.undoStack.length;
        this.rotateSelection(e.shiftKey ? -90 : 90);
        this.rotated = this.undoStack.length > n ? { key: e.key, at: performance.now(), undo: this.undoStack.length } : null;
      }
      else if (e.key === 'f' || e.key === 'F') this.cmd('fit');
      else if (!mod && (e.key === 'n' || e.key === 'N')) { e.preventDefault(); this.cmd('note'); }
      else if (e.key === 'Escape') { this.editor.hideMenu(); if (this.editor.drawing) this.editor.cancelDraw(); else this.clearSelection(); }
      else if (e.key === '+' || e.key === '=') this.viewer().zoom(1.2);
      else if (e.key === '-') this.viewer().zoom(1 / 1.2);
    }
    viewer() { return WB.SchView.on ? WB.SchView : this.editor; } // what the zoom buttons act on
    // Number key n: colour the selected wires. False when no wire (or also a part) is selected.
    colorWires(n) {
      const wires = [...this.selection].map((id) => this.wire(id));
      if (!wires.length || !wires.every(Boolean)) return false;
      if (this.locked()) { this.lockedToast(); return true; }
      const [color, name] = WB.WIRE_KEYS[n];
      if (wires.some((w) => w.color !== color)) this.mutate(() => { for (const w of wires) w.color = color; });
      this.toast(`Wire color: ${name.toLowerCase()} (keys 0–9)`);
      return true;
    }
    // Help dialog (topic: guide, shortcuts, parts, reference, trouble, about)
    showHelp(topic) {
      document.querySelectorAll('.menu.open').forEach((m) => m.classList.remove('open'));
      const dlg = $('#modal');
      dlg.classList.add('help');
      dlg.classList.remove('wide'); // each dialog sets its own layout
      $('#modal-body').innerHTML = WB.Help.render(topic);
      $('#modal-body').scrollTop = 0;
      if (!dlg.open) dlg.showModal();
    }
    // Open a web page: in the desktop app in the system browser, on the web in a new tab.
    openLink(url) {
      if (WB.isDesktop) WB.invoke('open_url', { url }).catch((err) => this.toast('Could not open the link: ' + err));
      else window.open(url, '_blank', 'noopener');
    }
    syncWireMenu() {
      document.querySelectorAll('#wires-menu button').forEach((b) => b.classList.toggle('on', b.dataset.cmd === (this.curvedWires ? 'wires:curved' : 'wires:straight')));
    }
    // Themes: 'default' (slate panels, light canvas), 'light', 'dark'. The canvas follows the
    // theme unless it was switched with the ◐ button (stored as wirebench.canvas).
    applyTheme() {
      let theme = 'default', canvas = null;
      try { theme = localStorage.getItem('wirebench.theme') || 'default'; canvas = localStorage.getItem('wirebench.canvas'); } catch (e) { /* storage unavailable */ }
      if (!['default', 'light', 'dark'].includes(theme)) theme = 'default';
      if (theme === 'default') delete document.body.dataset.theme; else document.body.dataset.theme = theme;
      document.body.classList.toggle('canvas-dark', canvas ? canvas === 'dark' : theme === 'dark');
      document.querySelectorAll('#theme-menu button').forEach((b) => b.classList.toggle('on', b.dataset.cmd === 'theme:' + theme));
      return theme;
    }
    setTheme(theme) {
      try { localStorage.setItem('wirebench.theme', theme); localStorage.removeItem('wirebench.canvas'); } catch (e) { /* storage unavailable */ }
      this.applyTheme();
      this.toast(`${theme[0].toUpperCase() + theme.slice(1)} theme`);
    }
    // English or another language (js/i18n.js); the page changes at once, also during a simulation
    setLanguage(code) {
      WB.I18n.set(code);
    }
    cmd(c) {
      if (c.startsWith('help:')) { this.showHelp(c.slice(5)); return; }
      if (c === 'update:check') { document.querySelectorAll('.menu.open').forEach((m) => m.classList.remove('open')); WB.Update.open(); return; }
      if (c.startsWith('gh:')) { document.querySelectorAll('.menu.open').forEach((m) => m.classList.remove('open')); this.openLink(WB.githubLink(c.slice(3))); return; }
      if (c.startsWith('wires:')) {
        document.querySelectorAll('.menu.open').forEach((m) => m.classList.remove('open'));
        this.curvedWires = c === 'wires:curved';
        try { localStorage.setItem('wirebench.curvedWires', this.curvedWires ? '1' : '0'); } catch (e) { /* storage unavailable */ }
        this.syncWireMenu();
        this.toast(this.curvedWires ? 'New wires will be curved. Drag a curved wire anywhere to bend it.' : 'New wires will be straight and auto-routed.');
        return;
      }
      if (c.startsWith('lang:')) { document.querySelectorAll('.menu.open').forEach((m) => m.classList.remove('open')); this.setLanguage(c.slice(5)); return; }
      if (c.startsWith('theme:')) { document.querySelectorAll('.menu.open').forEach((m) => m.classList.remove('open')); this.setTheme(c.slice(6)); return; }
      if (!c.endsWith('Menu')) document.querySelectorAll('.menu.open').forEach((m) => m.classList.remove('open'));
      switch (c) {
        case 'new':
          this.askSaveChanges('starting a new project').then((go) => {
            if (!go) return;
            this.loadProject({ parts: [], wires: [], code: WB.DEFAULT_CODE });
            this.setDocName('Untitled');
            this.markSaved();
          });
          break;
        case 'open':
          this.askSaveChanges('opening another project').then((go) => {
            if (!go) return;
            if (WB.isDesktop) this.openDesktop(); else $('#file-input').click();
          });
          break;
        case 'note': this.addNote(); break;
        case 'save': this.saveProject(); break;
        case 'rename': this.renameProject(); break;
        case 'fileMenu': this.toggleMenu('#file-menu'); break;
        case 'helpMenu': this.toggleMenu('#help-menu'); break;
        case 'exportSVG': this.saveAs('jumpercraft-breadboard.svg', new Blob([this.editor.exportSVGString()], { type: 'image/svg+xml' }), 'SVG image', ['svg']); break;
        case 'exportPNG': this.exportPNG(); break;
        case 'exportSketch': this.saveAs('sketch.ino', new Blob([this.code.value], { type: 'text/plain' }), 'Arduino sketch', ['ino']); break;
        case 'netlist': this.showNetlist(); break;
        case 'share': this.showShare(); break;
        case 'pickHex': this.chooseHex(); break;
        case 'bom': this.saveBom(); break;
        case 'print': this.showPrint(); break;
        case 'schematic': this.showSchematic(); break;
        case 'spice': this.showSpice(); break;
        case 'undo': this.undo(); break;
        case 'redo': this.redo(); break;
        case 'rotate': this.rotateSelection(90); break;
        case 'duplicate': this.duplicateSelection(); break;
        case 'tidy': this.tidyAllWires(); break;
        case 'copy': this.copySelection(false); break;
        case 'paste': this.paste(); break;
        case 'zoom100': this.viewer().setZoom(1); break;
        case 'canvasTheme': {
          const dark = !document.body.classList.contains('canvas-dark');
          document.body.classList.toggle('canvas-dark', dark);
          try { localStorage.setItem('wirebench.canvas', dark ? 'dark' : 'light'); } catch (e) { /* storage unavailable */ }
          this.toast(dark ? 'Dark canvas' : 'Light canvas');
          break;
        }
        case 'delete': this.deleteSelection(); break;
        case 'zoomIn': this.viewer().zoom(1.25); break;
        case 'zoomOut': this.viewer().zoom(0.8); break;
        case 'fit': (WB.PcbView.on ? WB.PcbView : this.viewer()).fit(); break;
        case 'run': if (this.sim) this.stopSim(); else this.startSim(); break;
        case 'rerun': this.rerun(); break;
        case 'plotCsv': this.savePlotCsv(); break;
        case 'plotPng': this.savePlotPng(); break;
        case 'plotClear': WB.Plotter.clear(); break;
        case 'showLogger': WB.Logger.open(); break;
        case 'truthTable': WB.Logic.open(this); break;
        case 'view:bb': WB.PcbView.show(false); WB.SchView.show(false); break;
        case 'parts:dev': this.showParts('dev'); break;
        case 'parts:sym': this.showParts('sym'); break;
        case 'view:sch': WB.PcbView.show(false); WB.SchView.show(true); break;
        case 'view:pcb': WB.SchView.show(false); WB.PcbView.show(true); break;
        case 'logCsv': this.saveLogCsv(); break;
        case 'verify': this.verify(); break;
        case 'upload': this.upload(); break;
        case 'engineQuick': { const s = $('#engine'); s.value = 'quick'; s.dispatchEvent(new Event('change')); break; }
        case 'engineHelp': this.showHelp('modes'); break;
        case 'dbgPause': { const d = this.debugger; if (d) { if (d.paused) this.debugResume(); else { d.pause(); this.syncDebugUI(); } } break; }
        case 'dbgStep': this.debugResume('over'); break;
        case 'dbgInto': this.debugResume('into'); break;
        case 'dbgOut': { const d = this.debugger; if (d && d.stack.length > 1) this.debugResume('out'); break; }
        case 'togglePanel': this.setCodePanel(document.body.classList.contains('code-hidden')); break;
        case 'toggleAllCats': this.toggleAllCats(); break;
        case 'toggleLeft': this.setLeftPanel(document.body.classList.contains('left-hidden')); break;
        case 'clearSerial': $('#serial-out').textContent = ''; this.serialBuf = ''; WB.SerialPlot.reset(); break;
        case 'serialPlot':
          WB.SerialPlot.show(!WB.SerialPlot.open);
          if (WB.SerialPlot.open) this.setSection('serial', true);
          break;
        case 'webBrowser': WB.WIFI.open(); break;
        case 'flow': WB.Flow.toggle(); break;
        case 'mute': WB.Sound.setMuted(!WB.Sound.muted); $('#btn-mute').textContent = WB.Sound.muted ? '🔇' : '🔊'; break;
        case 'recAudio': this.toggleAudioRec(); break;
      }
    }

    // ---------------- persistence
    loadProject(o, quiet) {
      if (this.sim) this.stopSim();
      this.closePropDialog();
      this.project = cleanProject(o);
      for (const p of this.project.parts) if (!p.name) p.name = this.nextName(PARTS[p.type].prefix);
      // wires marked "route" (e.g. in examples) are laid out by the auto-router
      const toRoute = this.project.wires.filter((w) => w.route);
      if (toRoute.length) { WB.Router.routeMany(this, toRoute); toRoute.forEach((w) => delete w.route); }
      // auto-routed wires that no longer fit their pins (a part's pins moved in a newer version, e.g. the
      // larger power supplies in 1.0) are routed again instead of ending in a slanted piece
      const stale = this.project.wires.filter((w) => w.auto && WB.Router.slanted(this, w));
      if (stale.length) WB.Router.routeMany(this, stale);
      WB.SchView.adoptWires();
      this.selection = new Set();
      if (WB.SchView && WB.SchView.on) setTimeout(() => WB.SchView.show(true), 0);
      if (WB.PcbView && WB.PcbView.on) setTimeout(() => WB.PcbView.show(true), 0);
      this.undoStack = [];
      this.redoStack = [];
      this.transient = {};
      this.nvs = null; // values saved with Preferences (ESP32)
      this.code.value = this.project.code;
      this.syncSimTimeUI();
      WB.Plotter.newProject(this);
      WB.Logger.reset(this);
      if (WB.WIFI) WB.WIFI.close(true); // the web browser showed the other project's board
      $('#serial-out').textContent = ''; this.serialBuf = ''; WB.SerialPlot.reset(); // and the Serial Monitor its output
      this.clearConsole();
      this.clearCodeStatus();
      this.changed();
      if (!quiet) this.toast('Project loaded');
    }
    saveLocal() {
      try { localStorage.setItem(LS_KEY, JSON.stringify({ parts: this.project.parts, wires: this.project.wires, schWires: this.project.schWires || [], schSyms: this.project.schSyms || [], pcb: this.project.pcb || null, code: this.code.value, simTime: this.project.simTime || 0 })); } catch (e) { /* storage unavailable */ }
    }
    saveLocalSoon() { clearTimeout(this._saveT); this._saveT = setTimeout(() => this.saveLocal(), 600); }
    loadLocal() {
      try { const s = localStorage.getItem(LS_KEY); return s ? JSON.parse(s) : null; } catch (e) { return null; }
    }

    // ---------------- files (browser download, or native dialogs in the desktop app)
    // Bode plotter: run a frequency sweep (or stop the one that is running). It works on its own
    // copy of the circuit state, so it runs whether or not the simulation is running.
    async runBodeSweep(p) {
      const cur = WB.bodeResults.get(p.id);
      if (cur && cur.status === 'running') { cur.cancel = true; return; }
      const lo = Math.min(+p.props.fstart || 10, +p.props.fstop || 1e5), hi = Math.max(+p.props.fstart || 10, +p.props.fstop || 1e5);
      const freqs = WB.bodeFreqs(p);
      const r = { f: [], db: [], ph: [], ok: [], status: 'running', done: 0, total: freqs.length, key: `${lo}|${hi}` };
      WB.bodeResults.set(p.id, r);
      const redraw = () => { if (this.part(p.id)) this.editor.rerenderBody(p); };
      redraw();
      const newSim = () => ({ pins: this.sim ? this.sim.pins : {}, servos: [], modulino: {}, scope: {}, analog: { t: 0 }, matrix: null, partState: {}, warned: new Set(), t0: performance.now(), lcd: {}, neo: {}, irq: [] });
      const sweep = (list, base, onOut) => WB.Circuit.bodeSweep(this.getTopo(), this.project, {
        partId: p.id, freqs: list, amp: +p.props.amp || 0.1, sim: newSim(), cancelled: () => r.cancel,
        onProgress: (done, total, out) => { onOut(out); r.done = base + done; redraw(); },
      });
      let res;
      try {
        res = await sweep(freqs, 0, (out) => Object.assign(r, { f: out.f, db: out.db, ph: out.ph, ok: out.ok }));
        // then measure more points around the peak and the −3 dB points (twice), so that a sharp
        // resonance between two sweep points is found exactly
        for (let pass = 0; pass < 2 && !res.error && WB.bodeResults.get(p.id) === r; pass++) {
          Object.assign(r, { f: res.f, db: res.db, ph: res.ph, ok: res.ok });
          const extra = WB.bodeRefineFreqs(r);
          if (!extra.length) break;
          const base = r.done;
          r.total = base + extra.length;
          const more = await sweep(extra, base, () => {});
          if (more.error) { res = more; break; }
          const idx = res.f.map((f, i) => ['a', i]).concat(more.f.map((f, i) => ['b', i]));
          const pick = (k) => (src, i) => (src === 'a' ? res : more)[k][i];
          idx.sort((x, y) => pick('f')(...x) - pick('f')(...y));
          res = { f: idx.map((x) => pick('f')(...x)), db: idx.map((x) => pick('db')(...x)), ph: idx.map((x) => pick('ph')(...x)), ok: idx.map((x) => pick('ok')(...x)) };
          // unwrap the phase again along the merged points, so it doesn't jump by 360°
          for (let i = 1; i < res.ph.length; i++) { while (res.ph[i] - res.ph[i - 1] > 180) res.ph[i] -= 360; while (res.ph[i] - res.ph[i - 1] < -180) res.ph[i] += 360; }
        }
      } catch (e) { res = { error: 'Sweep failed: ' + e.message }; }
      if (WB.bodeResults.get(p.id) !== r) return;
      if (res.error === 'cancelled') r.status = 'done';
      else if (res.error) { r.status = 'error'; r.error = res.error; }
      else { Object.assign(r, res); r.status = 'done'; }
      redraw();
    }
    // Toolbar: compact it step by step (classes c1…c9, see app.css) until everything fits.
    fitToolbar() {
      const tb = $('#toolbar');
      const N = 9;
      const fits = () => {
        const right = tb.getBoundingClientRect().right - (parseFloat(getComputedStyle(tb).paddingRight) || 0);
        return $('#btn-run').getBoundingClientRect().right <= right + 0.5;
      };
      for (let i = 1; i <= N; i++) tb.classList.remove('c' + i);
      for (let i = 1; i <= N && !fits(); i++) tb.classList.add('c' + i);
    }
    toggleMenu(sel) {
      document.querySelectorAll('.menu.open').forEach((m) => { if (m !== $(sel)) m.classList.remove('open'); });
      $(sel).classList.toggle('open');
    }
    async savePlotPng() {
      const blob = await WB.Plotter.exportPNG();
      if (!blob) { this.toast('Nothing recorded yet: add a Data plotter, connect its probes and press Run.'); return; }
      const base = (this.docName || 'plot').replace(/[\\/:*?"<>|]+/g, '_');
      this.saveAs(base + ' - plot.png', blob, 'PNG image', ['png']);
    }
    // ⏺ in the toolbar: record everything the circuit plays, then save it as a WAV file
    toggleAudioRec() {
      const b = $('#btn-rec');
      if (!WB.Sound.recording()) {
        if (!WB.Sound.startRec()) { this.toast('Sound is not available here.'); return; }
        b.classList.add('rec-on'); b.title = 'Recording the sound — press again to stop and save it as a WAV file';
        this.toast('Recording sound — press ⏺ again to stop and save it as a WAV file');
        return;
      }
      const r = WB.Sound.stopRec();
      b.classList.remove('rec-on'); b.title = 'Record the sound the circuit plays and save it as a WAV file';
      if (!r || r.seconds < 0.05) { this.toast('Nothing recorded.'); return; }
      const base = (this.docName || 'sound').replace(/[\\/:*?"<>|]+/g, '_');
      this.saveAs(base + ' - sound.wav', r.blob, 'WAV sound', ['wav']);
    }
    // a sound sensor set to "Computer's microphone": ask for the microphone when the run starts
    startMicIfNeeded() {
      if (!this.project.parts.some((p) => p.type === 'soundsensor' && p.props.src === 'mic')) return;
      WB.Sound.micStart().catch((e) => this.toast("The computer's microphone is not available: " + (e && e.message ? e.message : e)));
    }
    saveLogCsv() {
      if (!WB.Logger.hasData()) { this.toast('Nothing logged yet: print numbers from the sketch (Serial.println) and press Run.'); return; }
      const base = (this.docName || 'log').replace(/[\\/:*?"<>|]+/g, '_');
      this.saveAs(base + ' - log.csv', new Blob([WB.Logger.csv()], { type: 'text/csv' }), 'CSV (comma-separated values)', ['csv']);
    }
    savePlotCsv() {
      if (!WB.Plotter.hasData()) { this.toast('Nothing recorded yet: add a Data plotter, connect its probes and press Run.'); return; }
      const base = (this.docName || 'plot').replace(/[\\/:*?"<>|]+/g, '_');
      this.saveAs(base + ' - plot.csv', new Blob([WB.Plotter.csv()], { type: 'text/csv' }), 'CSV (comma-separated values)', ['csv']);
    }
    async saveAs(name, blob, filterName, exts) {
      if (!WB.isDesktop) { WB.download(name, blob); this.toast('Saved ' + name); return name; }
      try {
        const args = { defaultName: name, filterName, extensions: exts, text: null, base64: null };
        if (/^(text|application\/json|image\/svg)/.test(blob.type)) args.text = await blob.text(); // includes text/csv
        else {
          const bytes = new Uint8Array(await blob.arrayBuffer());
          let bin = '';
          for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
          args.base64 = btoa(bin);
        }
        const path = await WB.invoke('save_file', args);
        if (path) this.toast('Saved ' + path);
        return path || null;
      } catch (e) { alert('Could not save: ' + e); return null; }
    }
    // Example projects saved as files in %APPDATA%\JumperCraft\examples (or an "examples"
    // folder next to jumpercraft.exe) are listed under "My examples" — no rebuild needed.
    async refreshUserExamples() {
      let res;
      try { res = await WB.invoke('list_examples'); } catch (e) { console.warn('JumperCraft: could not list examples', e); return; }
      const sig = JSON.stringify(res.items.map((u) => [u.file, u.contents.length]));
      if (sig === this._userExSig) return;
      this._userExSig = sig;
      this.userExamples = res.items.map((u) => {
        let name = u.name;
        try { const j = JSON.parse(u.contents); if (j && typeof j.name === 'string' && j.name.trim()) name = j.name.trim(); } catch (e) { /* reported when chosen */ }
        return { name, file: u.file, contents: u.contents };
      });
      const ex = $('#examples');
      ex.querySelectorAll('.user-ex').forEach((n) => n.remove());
      const g = document.createElement('optgroup');
      g.className = 'user-ex';
      g.label = 'My examples';
      this.userExamples.forEach((u, i) => { const o = document.createElement('option'); o.value = 'u:' + i; o.textContent = u.name; o.title = u.file; g.appendChild(o); });
      const o = document.createElement('option');
      o.value = 'folder';
      o.textContent = 'Open examples folder…';
      o.title = res.dir;
      g.appendChild(o);
      ex.appendChild(g);
    }
    async openExamplesFolder() {
      try { await WB.invoke('open_examples_folder'); this.toast('Save a project into this folder and it appears under "My examples".'); }
      catch (e) { alert('Could not open the examples folder: ' + e); }
    }
    async openDesktop() {
      try {
        const f = await WB.invoke('open_project');
        if (f) this.openProjectText(f.contents, f.name);
      } catch (e) { alert('Could not open this file: ' + e); }
    }

    // ---------------- project files (.wbproj)
    // A JumperCraft project file is JSON with a header saying what it is, so other programs and
    // future versions can recognise it:
    //   format        "wirebench-project"   formatVersion  3 (since 2.0: the schematic, the PCB
    //                 and the logic parts; 2 = 1.x; 1 = the older plain .json files)
    //   generator     "JumperCraft 0.6.8"     saved          ISO date/time
    //   title, board  then parts, wires and the sketch code
    // Each part and wire is written on its own line: readable, and small, clean diffs in Git.
    projectFileText() {
      const board = this.boardPart();
      const head = {
        format: 'wirebench-project',
        formatVersion: PROJECT_FORMAT,
        generator: 'JumperCraft ' + (WB.VERSION || ''),
        saved: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
        title: this.docName || 'Untitled',
        board: board ? board.type : null,
      };
      // fixed, readable field order inside each part / wire; anything else keeps its place after them
      const ordered = (o, keys) => Object.fromEntries([...keys.filter((k) => k in o).map((k) => [k, o[k]]), ...Object.entries(o).filter(([k]) => !keys.includes(k))]);
      const list = (arr, keys) => (arr.length ? '[\n' + arr.map((x) => '    ' + JSON.stringify(ordered(x, keys))).join(',\n') + '\n  ]' : '[]');
      return '{\n'
        + Object.entries(head).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join('\n') + '\n'
        + `  "parts": ${list(this.project.parts, ['id', 'type', 'name', 'x', 'y', 'rot', 'props', 'sch', 'pcb'])},\n`
        + `  "wires": ${list(this.project.wires, ['id', 'a', 'b', 'color', 'pts', 'auto', 'sch'])},\n`
        + ((this.project.schWires || []).length ? `  "schWires": ${list(this.project.schWires, ['id', 'pts'])},\n` : '')
        + ((this.project.schSyms || []).length ? `  "schSyms": ${list(this.project.schSyms, ['id', 'kind', 'x', 'y'])},\n` : '')
        + (this.project.pcb ? `  "pcb": ${JSON.stringify(this.project.pcb)},\n` : '')
        + (this.project.simTime ? `  "simTime": ${this.project.simTime},\n` : '')
        + `  "code": ${JSON.stringify(this.code.value)}\n}\n`;
    }
    // What of a project file this version can't read (files from a newer version): a list of names.
    unreadable(o) {
      const out = new Set();
      const n = {};
      for (const p of Array.isArray(o.parts) ? o.parts : []) if (p && typeof p.type === 'string' && !Object.prototype.hasOwnProperty.call(PARTS, p.type)) { const k = p.type.replace(/[^\w-]/g, '').slice(0, 30); n[k] = (n[k] || 0) + 1; }
      const types = Object.entries(n).map(([k, c]) => (c > 1 ? `${c} × ${k}` : k));
      if (types.length) out.add(`parts this version doesn't have, and their wires: ${types.slice(0, 8).join(', ')}${types.length > 8 ? ' …' : ''}`);
      for (const [k, v] of Object.entries(o)) {
        if (PROJECT_KEYS.has(k) || v == null || (Array.isArray(v) && !v.length)) continue;
        out.add(Object.prototype.hasOwnProperty.call(KEY_NAMES, k) ? KEY_NAMES[k] : `"${k.slice(0, 30)}"`);
      }
      return [...out];
    }
    // Before opening a file from a newer version: say what would be missing. Returns null when the
    // user cancels, else whether something is missing (then Save suggests another file name).
    checkNewer(o, name) {
      const lost = (o.formatVersion || 1) >= 2 ? this.unreadable(o) : [];
      if (!lost.length) return { lost: false };
      const by = typeof o.generator === 'string' ? o.generator.slice(0, 40) : 'a newer JumperCraft';
      return confirm(`"${name || 'This project'}" was made with ${by}. This is JumperCraft ${WB.VERSION || ''}, which can't read all of it. These would be missing:\n\n• ${lost.join('\n• ')}\n\nOpen it without them? The file itself is not changed; saving suggests a new file name.`) ? { lost: true } : null;
    }
    // Open project text (from the file dialog, the web file picker, or a double-clicked file).
    openProjectText(text, fileName) {
      let o;
      try { o = JSON.parse(text); } catch (e) { alert(`Could not open ${fileName || 'this file'}: it is not a JumperCraft project (${e.message}).`); return false; }
      if (!o || typeof o !== 'object' || (o.format && o.format !== 'wirebench-project') || !Array.isArray(o.parts || [])) {
        alert(WB.t(`Could not open ${fileName || 'this file'}: it is not a JumperCraft project.`)); return false;
      }
      const c = this.checkNewer(o, String(fileName || o.title || '').split(/[\\/]/).pop());
      if (!c) return false;
      this.loadProject(o);
      this.setDocName(fileName || o.title || 'Untitled');
      if (c.lost) this.setDocName(this.docName + ' (copy)');
      this.markSaved();
      this.editor.fit();
      this.toast('Opened ' + this.docName + ((o.formatVersion || 1) > PROJECT_FORMAT ? ` — saved by a newer version (${String(o.generator || 'unknown').slice(0, 40)}), so check that it still works` : ''));
      return true;
    }
    // Name of the open document (without folder and extension); used for Save and the page title.
    setDocName(nameOrPath) {
      const base = String(nameOrPath || 'Untitled').split(/[\\/]/).pop().replace(/\.(wbproj|json)$/i, '').trim();
      this.docName = base || 'Untitled';
      const b = $('#doc-name');
      if (b) {
        b.textContent = this.docName;
        b.title = `Project name: ${this.docName} — click to change it. Save, Share and Print use this name.`;
        this.fitToolbar();
      }
      try { localStorage.setItem('wirebench.docName', this.docName); } catch (e) { /* storage unavailable */ }
      this.updateTitle();
    }
    updateTitle() {
      const t = `${this.modified ? '● ' : ''}${this.docName || 'Untitled'} — JumperCraft`;
      if (t === this._title) return;
      this._title = t;
      document.title = t;
      if (this.appWindow) this.appWindow.setTitle(t).catch(() => {});
    }

    // ---------------- unsaved changes
    // The project counts as modified when it differs from the last saved / opened state, so
    // undoing back to that state makes it unmodified again. Shown as a dot in the title and on Save.
    projectSig() {
      const str = JSON.stringify([this.project.parts, this.project.wires, this.project.schWires || [], this.project.schSyms || [], this.project.pcb || null, this.code.value, this.project.simTime || 0]);
      let h = 0x811c9dc5;
      for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
      return (h >>> 0).toString(36) + ':' + str.length;
    }
    markSaved() {
      this.savedSig = this.projectSig();
      try { localStorage.setItem('wirebench.savedSig', this.savedSig); } catch (e) { /* storage unavailable */ }
      this.updateModified();
    }
    updateModified() {
      if (!this.savedSig || !this.code) return;
      const m = this.projectSig() !== this.savedSig;
      if (m === this.modified) return;
      this.modified = m;
      $('#btn-file').classList.toggle('modified', m);
      $('#mi-save').classList.toggle('modified', m);
      $('#btn-file').title = m ? 'New, open, save, export and theme — the project has unsaved changes' : 'New, open, save, export and theme';
      this.updateTitle();
    }
    // Ask for the project's name; resolves true when one was given.
    askName(title, button) {
      let dlg = $('#name-ask');
      if (!dlg) {
        dlg = document.createElement('dialog');
        dlg.id = 'name-ask';
        dlg.innerHTML = `<h3></h3><input type="text" maxlength="80" spellcheck="false" autocomplete="off" aria-label="Project name" placeholder="for example: Traffic light - Anna">
          <div class="sa-actions"><button data-na="ok" class="primary"></button><button data-na="cancel">Cancel</button></div>`;
        document.body.appendChild(dlg);
      }
      if (dlg.open) return Promise.resolve(false);
      const inp = dlg.querySelector('input');
      dlg.querySelector('h3').textContent = title;
      dlg.querySelector('[data-na="ok"]').textContent = button;
      inp.value = this.docName === 'Untitled' ? '' : this.docName;
      return new Promise((resolve) => {
        const done = (ok) => {
          dlg.removeEventListener('click', onClick); dlg.removeEventListener('cancel', onCancel); dlg.removeEventListener('keydown', onKey);
          if (dlg.open) dlg.close();
          if (ok) this.setDocName(fileSafe(inp.value));
          resolve(ok);
        };
        const finish = () => { if (fileSafe(inp.value)) done(true); else inp.focus(); };
        const onCancel = (e) => { e.preventDefault(); done(false); };
        const onKey = (e) => { e.stopPropagation(); if (e.key === 'Enter' && e.target === inp && !e.isComposing) { e.preventDefault(); finish(); } };
        const onClick = (e) => { const b = e.target.closest('[data-na]'); if (b) { if (b.dataset.na === 'ok') finish(); else done(false); } };
        dlg.addEventListener('click', onClick);
        dlg.addEventListener('cancel', onCancel);
        dlg.addEventListener('keydown', onKey);
        dlg.showModal();
        inp.focus();
        inp.select();
      });
    }
    async renameProject() {
      if (await this.askName('Project name', 'OK')) this.toast('The project is now called "' + this.docName + '"');
    }
    // Save the project to a .wbproj file; resolves true when it was saved.
    async saveProject() {
      // the desktop app asks for the name in its Save window; a browser just downloads the file
      if (!WB.isDesktop && this.docName === 'Untitled' && !(await this.askName('Name your project', 'Save'))) return false;
      const name = (this.docName || 'Untitled') + '.wbproj';
      const path = await this.saveAs(name, new Blob([this.projectFileText()], { type: 'application/json' }), 'JumperCraft project', ['wbproj']);
      if (!path) return false;
      this.setDocName(path);
      this.markSaved();
      return true;
    }
    // Before replacing or closing the project: if it has unsaved changes, ask Save / Don't save /
    // Cancel. Resolves true when it is fine to go on.
    askSaveChanges(what) {
      if (!this.modified) return Promise.resolve(true);
      if (this._asking) return this._asking;
      let dlg = $('#save-ask');
      if (!dlg) {
        dlg = document.createElement('dialog');
        dlg.id = 'save-ask';
        dlg.innerHTML = `<div class="sa-body"><div class="sa-icon">●</div><div><h3></h3><p></p></div></div>
          <div class="sa-actions"><button data-sa="save" class="primary">Save</button><button data-sa="discard">Don't save</button><button data-sa="cancel">Cancel</button></div>`;
        document.body.appendChild(dlg);
      }
      dlg.querySelector('h3').textContent = `Save changes to "${this.docName || 'Untitled'}"?`;
      dlg.querySelector('p').textContent = `This project has changes that are not saved to a file. Save them before ${what}?`;
      this._asking = new Promise((resolve) => {
        const done = (v) => { dlg.removeEventListener('click', onClick); dlg.removeEventListener('cancel', onCancel); if (dlg.open) dlg.close(); this._asking = null; resolve(v); };
        const onCancel = (e) => { e.preventDefault(); done(false); };
        const onClick = (e) => {
          const b = e.target.closest('[data-sa]');
          if (!b) return;
          if (b.dataset.sa === 'cancel') done(false);
          else if (b.dataset.sa === 'discard') done(true);
          else { dlg.close(); this.saveProject().then((ok) => done(ok)); }
        };
        dlg.addEventListener('click', onClick);
        dlg.addEventListener('cancel', onCancel);
        dlg.showModal();
        dlg.querySelector('[data-sa="save"]').focus();
      });
      return this._asking;
    }
    // Desktop: the window title follows the document, and closing the window asks about unsaved changes.
    bindDesktopWindow() {
      const w = window.__TAURI__ && window.__TAURI__.window;
      if (!w || !w.getCurrentWindow) return;
      this.appWindow = w.getCurrentWindow();
      this._title = null;
      this.updateTitle();
      this.appWindow.onCloseRequested(async (e) => {
        this.saveLocal();
        if (!(await this.askSaveChanges('closing JumperCraft'))) e.preventDefault();
      }).catch((err) => console.warn('JumperCraft: no close handler', err));
    }

    // ---------------- export / netlist
    // Export → Schematic diagram: preview the generated sheet, save it as SVG or PNG.
    showSchematic() {
      document.querySelectorAll('.menu.open').forEach((m) => m.classList.remove('open'));
      if (!this.project.parts.some((p) => PARTS[p.type] && !PARTS[p.type].holes && !PARTS[p.type].annotation)) { this.toast('Add some parts first — the schematic is drawn from the circuit on the workspace.'); return; }
      // Always opens with wires; Net labels is a choice for this preview only (a remembered
      // "Net labels" looked like the wires had gone missing). Clears the old remembered choice.
      let mode = 'wires';
      try { localStorage.removeItem('wirebench.schMode'); } catch (e) { /* storage unavailable */ }
      let sch;
      const render = () => {
        sch = WB.Schematic.build(this, { mode });
        const how = mode === 'wires'
          ? 'Connections are drawn as wires; a dot marks wires that are joined, wires that cross without a dot are not connected.'
          : 'Connections are shown with net labels: pins that carry the same label are connected.';
        $('#modal-body').innerHTML = `<h2>Schematic</h2>
          <p class="muted small">Drawn from the circuit on the workspace: ${sch.parts} parts, ${sch.nets} nets. ${how} The breadboard itself isn't drawn — only what it connects.</p>
          <div class="sch-actions">
            <span class="muted small">Connections:</span><span class="seg"><button data-mode="wires" class="${mode === 'wires' ? 'on' : ''}">Wires</button><button data-mode="labels" class="${mode === 'labels' ? 'on' : ''}">Net labels</button></span>
            <button data-sch="svg">Save as SVG (vector)</button><button data-sch="png">Save as PNG (image)</button></div>
          <div class="sch-preview">${sch.svg}</div>`;
        $('#modal-body').querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
          mode = b.dataset.mode;
          render();
        }));
        $('#modal-body').querySelectorAll('[data-sch]').forEach((b) => b.addEventListener('click', () => {
          if (b.dataset.sch === 'svg') this.saveAs('jumpercraft-schematic.svg', new Blob([sch.svg], { type: 'image/svg+xml' }), 'SVG image', ['svg']);
          else this.schematicPNG(sch);
        }));
      };
      render();
      $('#modal').classList.remove('help');
      $('#modal').classList.add('wide');
      $('#modal').addEventListener('close', () => { if (!$('#modal').open) $('#modal').classList.remove('wide'); }, { once: true }); // not if another viewer opened meanwhile
      $('#modal').showModal();
    }
    // Export → SPICE netlist for LTspice: preview the .cir text and save it.
    showSpice() {
      document.querySelectorAll('.menu.open').forEach((m) => m.classList.remove('open'));
      if (!this.project.parts.some((p) => PARTS[p.type] && !PARTS[p.type].holes && !PARTS[p.type].annotation)) { this.toast('Add some parts first — the netlist is written from the circuit on the workspace.'); return; }
      const net = WB.Spice.build(this);
      $('#modal-body').innerHTML = `<h2>SPICE netlist for LTspice</h2>
        <p class="muted small">Written from the circuit on the workspace with the same models JumperCraft simulates, plus BJT / MOSFET / op-amp models. Save it as a <b>.cir</b> file and open it in LTspice (File → Open), then press Run. Analysis: <code>${WB.esc(net.analysis)}</code>.${net.skipped ? ` ${net.skipped} digital / behavioural part${net.skipped > 1 ? 's are' : ' is'} listed as comments with their pin nets.` : ''}</p>
        <div class="sch-actions"><button data-spice="save">Save as .cir</button><button data-spice="copy">Copy to clipboard</button></div>
        <pre class="spice-text">${WB.esc(net.text)}</pre>`;
      $('#modal-body').querySelector('[data-spice="save"]').addEventListener('click', () => this.saveAs('jumpercraft.cir', new Blob([net.text], { type: 'text/plain' }), 'SPICE netlist', ['cir', 'net', 'sp']));
      $('#modal-body').querySelector('[data-spice="copy"]').addEventListener('click', () => {
        (navigator.clipboard ? navigator.clipboard.writeText(net.text) : Promise.reject()).then(() => this.toast('Netlist copied'), () => this.toast('Copy failed — select the text and press Ctrl+C'));
      });
      $('#modal').classList.remove('help');
      $('#modal').classList.add('wide');
      $('#modal').addEventListener('close', () => { if (!$('#modal').open) $('#modal').classList.remove('wide'); }, { once: true }); // not if another viewer opened meanwhile
      $('#modal').showModal();
    }
    schematicPNG(sch) {
      const img = new Image();
      const url = URL.createObjectURL(new Blob([sch.svg], { type: 'image/svg+xml' }));
      img.onload = () => {
        const k = 2, c = document.createElement('canvas');
        c.width = sch.width * k; c.height = sch.height * k;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        ctx.scale(k, k); ctx.drawImage(img, 0, 0);
        URL.revokeObjectURL(url);
        c.toBlob((b) => this.saveAs('jumpercraft-schematic.png', b, 'PNG image', ['png']), 'image/png');
      };
      img.src = url;
    }
    exportPNG() {
      const svg = this.editor.exportSVGString();
      const img = new Image();
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = img.width * 2; c.height = img.height * 2;
        const ctx = c.getContext('2d');
        ctx.scale(2, 2);
        ctx.drawImage(img, 0, 0);
        URL.revokeObjectURL(url);
        c.toBlob((b) => this.saveAs('jumpercraft-breadboard.png', b, 'PNG image', ['png']), 'image/png');
      };
      img.src = url;
    }
    // Parts list and netlist as HTML tables (Export → Netlist & parts list, and printing).
    netlistHTML() {
      const topo = this.getTopo();
      const byPart = {};
      for (const p of this.project.parts) byPart[p.id] = p;
      const groups = {};
      for (const p of this.project.parts) {
        const def = PARTS[p.type];
        if (def.annotation) continue; // notes are not components
        const key = def.label + (def.summary ? ' — ' + def.summary(p) : '');
        (groups[key] = groups[key] || []).push(p.name);
      }
      let html = '<h3>Parts list</h3><table><tr><th>Qty</th><th>Part</th><th>Labels</th></tr>';
      for (const k of Object.keys(groups).sort()) html += `<tr><td>${groups[k].length}</td><td>${WB.esc(k)}</td><td>${WB.esc(groups[k].join(', '))}</td></tr>`;
      html += '</table><h3>Netlist</h3><table><tr><th>Net</th><th>Connections</th></tr>';
      let n = 0;
      topo.nets.forEach((keys, idx) => {
        const conns = keys.filter((k) => { const p = byPart[k.split(':')[0]]; return p && !PARTS[p.type].holes; })
          .map((k) => { const [pid, pin] = k.split(':'); return byPart[pid].name + '.' + pin; });
        if (conns.length < 2 && idx !== 0) return;
        if (!conns.length) return;
        html += `<tr><td>${idx === 0 ? 'GND' : 'N' + ++n}</td><td>${WB.esc(conns.join(', '))}</td></tr>`;
      });
      return html + '</table>';
    }
    showNetlist() {
      $('#modal-body').innerHTML = this.netlistHTML();
      $('#modal').classList.remove('help', 'wide'); // each dialog sets its own layout
      $('#modal').showModal();
    }
    // Export → Bill of materials: what to buy to build the circuit, one row per kind of part.
    // Instruments and ideal controlled sources are not components, and notes are not parts.
    bomRows() {
      const groups = new Map();
      for (const p of this.project.parts) {
        const def = PARTS[p.type];
        if (!def || def.annotation || def.category === 'Instruments' || def.category === 'Controlled sources' || BOM_METERS.has(p.type)) continue;
        const value = def.summary ? String(def.summary(p)).split(/\.\s/)[0] : ''; // the first sentence (no usage notes)
        const key = def.label + '\u0000' + value;
        if (!groups.has(key)) groups.set(key, { part: def.label, value, category: def.category || '', refs: [] });
        groups.get(key).refs.push(p.name || '');
      }
      const nat = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });
      const rows = [...groups.values()].sort((a, b) => nat(a.category, b.category) || nat(a.part, b.part) || nat(a.value, b.value));
      for (const r of rows) r.refs.sort(nat);
      const wires = this.project.wires.length;
      if (wires) rows.push({ part: 'Jumper wire', value: '', category: 'Wiring', refs: [], qty: wires });
      return rows;
    }
    saveBom() {
      document.querySelectorAll('.menu.open').forEach((m) => m.classList.remove('open'));
      const rows = this.bomRows();
      if (!rows.length) { this.toast('Add some parts first — the bill of materials is made from the circuit on the workspace.'); return; }
      // a leading = + - @ would make a spreadsheet read the cell as a formula
      const cell = (v) => { let s = String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
      const lines = [['Qty', 'Part', 'Value', 'Category', 'References'].join(',')];
      for (const r of rows) lines.push([r.qty || r.refs.length, r.part, r.value, r.category, r.refs.join(' ')].map(cell).join(','));
      // BOM (byte order mark) first, so Excel reads Ω and µ correctly
      this.saveAs((this.docName || 'Untitled') + ' - BOM.csv', new Blob(['\ufeff' + lines.join('\r\n') + '\r\n'], { type: 'text/csv' }), 'CSV (comma-separated values)', ['csv']);
    }
    // File → Share as a link
    async shareLink() {
      const text = JSON.stringify(JSON.parse(this.projectFileText())); // without the file's line breaks
      const size = new Blob([text]).size;
      if (size > SHARE_MAX) throw new Error(`the project is too big for a link (${(size / 1048576).toFixed(1)} MB; a link holds up to 4 MB — usually a very long sketch is the reason). Share the .wbproj file instead (File → Save).`);
      const base = WB.isDesktop ? SHARE_SITE : location.href.split('#')[0];
      return base + '#p=' + (await packShare(text));
    }
    async showShare() {
      document.querySelectorAll('.menu.open').forEach((m) => m.classList.remove('open'));
      let link;
      try { link = await this.shareLink(); } catch (e) { alert('Could not make a link: ' + (e.message || e)); return; }
      const long = link.length > 8000;
      $('#modal-body').innerHTML = `<h2>Share as a link</h2>
        <p class="muted small">The whole project (parts, wires and sketch) is packed into the link itself. Nothing is uploaded: whoever opens the link gets their own copy in JumperCraft on the web${WB.isDesktop ? '' : ' or, after saving it, in the desktop app'}. Changes you make later are not in the link, so share a new one.</p>
        <label class="share-name">Project name <input type="text" maxlength="80" spellcheck="false" autocomplete="off" placeholder="Untitled"></label>
        <div class="share-row"><input class="share-link" readonly spellcheck="false"><button class="primary" data-share="copy">Copy link</button></div>
        <p class="muted small"><span class="share-len">${link.length.toLocaleString('en-US')}</span> characters.${long ? ' Some chat and e-mail apps cut very long links short: for a big project, share the .wbproj file (File → Save) instead.' : ''}</p>`;
      const inp = $('#modal-body').querySelector('.share-link');
      inp.value = link;
      inp.addEventListener('focus', () => inp.select());
      // the name travels in the link: a new name makes a new link
      const nameInp = $('#modal-body').querySelector('.share-name input'), copy = $('#modal-body').querySelector('[data-share="copy"]');
      nameInp.value = this.docName === 'Untitled' ? '' : this.docName;
      let turn = 0;
      nameInp.addEventListener('input', async () => {
        const n = ++turn;
        copy.disabled = true;
        this.setDocName(fileSafe(nameInp.value));
        const l = await this.shareLink().catch(() => null);
        if (n !== turn) return; // typed on meanwhile
        if (l) { link = l; inp.value = l; $('#modal-body').querySelector('.share-len').textContent = l.length.toLocaleString('en-US'); }
        copy.disabled = false;
      });
      nameInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); inp.focus(); } });
      $('#modal-body').querySelector('[data-share="copy"]').addEventListener('click', () => {
        (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(() => this.toast('Link copied — paste it into a message, an LMS page or a worksheet'), () => { inp.focus(); this.toast('Copy failed — press Ctrl+C to copy the selected link'); });
      });
      $('#modal').classList.remove('help', 'wide');
      $('#modal').showModal();
      inp.focus();
    }
    // A link to a built-in example: #example=<slug>, and &run to start it at once (the website's "Try it now")
    async openExampleLink() {
      const m = /^#example=([\w-]+)(&run\b)?/.exec(location.hash);
      if (!m) return;
      const ex = WB.EXAMPLES.find((x) => x.slug === m[1].toLowerCase());
      const forget = () => history.replaceState(null, '', location.pathname + location.search); // a reload must not open it again
      if (!ex) { forget(); this.toast('This link names an example that does not exist — pick one from the Examples menu.'); return; }
      if (!(await this.askSaveChanges(`opening the example "${ex.name}"`))) return;
      forget();
      if (this.sim) this.stopSim();
      this.loadProject(ex.build());
      this.setDocName(ex.label.replace(/[\\/:*?"<>|]+/g, '-'));
      this.markSaved();
      this.editor.fit();
      const b = this.boardPart();
      if (m[2] && this.engineFor(b && PARTS[b.type].board) === 'quick') this.startSim(); // (a real-ATmega run would ask for a file first)
    }
    async openSharedLink() {
      // (anything after the code, such as a full stop pasted with the link, is ignored)
      const m = /^#p=([\w-]+)/.exec(location.hash);
      if (!m) return;
      const forget = () => history.replaceState(null, '', location.pathname + location.search); // a reload must not open it again
      let text;
      try { text = await unpackShare(m[1]); }
      catch (e) {
        forget();
        alert(e && e.message === 'too large' ? 'This shared project is larger than 4 MB, which is too big to open from a link. Ask for the .wbproj file instead.' : 'This shared link is damaged or incomplete — it may have been cut short when it was copied. Ask for the link again, or for the .wbproj file.');
        return;
      }
      if (!(await this.askSaveChanges('opening the shared project'))) return; // the link stays in the address bar: reload to open it after all
      forget();
      let title = 'Shared project';
      try { const o = JSON.parse(text); if (o && typeof o.title === 'string' && o.title.trim()) title = o.title; } catch (e) { /* openProjectText reports it */ }
      if (this.openProjectText(text, title)) this.toast('Opened the shared project "' + this.docName + '" — File → Save keeps a copy');
    }

    // ---------------- print
    // File → Print: pick what goes on paper, then print it through the system print dialog
    // (which can also save a PDF). Each section starts a new page; drawings are scaled to fit.
    printContent() {
      const parts = this.project.parts.filter((p) => PARTS[p.type] && !PARTS[p.type].annotation);
      const circuit = parts.filter((p) => !PARTS[p.type].holes);
      return {
        breadboard: parts.length > 0,
        schematic: circuit.length > 0,
        instruments: circuit.filter((p) => PARTS[p.type].category === 'Instruments').length,
        sketch: circuit.some((p) => PARTS[p.type].board),
        parts: circuit.length > 0,
      };
    }
    showPrint() {
      document.querySelectorAll('.menu.open').forEach((m) => m.classList.remove('open'));
      const have = this.printContent();
      if (!have.breadboard) { this.toast('Nothing to print yet — add some parts first.'); return; }
      let st = {};
      try { st = JSON.parse(localStorage.getItem('wirebench.print') || '{}') || {}; } catch (e) { /* storage unavailable */ }
      const on = (k) => (st[k] !== undefined ? st[k] : k !== 'parts'); // parts list off unless chosen before
      let dlg = $('#print-dlg');
      if (!dlg) {
        dlg = document.createElement('dialog');
        dlg.id = 'print-dlg';
        document.body.appendChild(dlg);
      }
      const opt = (k, label, note) => `<label class="pr-opt${have[k] ? '' : ' off'}"><input type="checkbox" data-pk="${k}" ${have[k] && on(k) ? 'checked' : ''} ${have[k] ? '' : 'disabled'}><span>${label}<small>${note}</small></span></label>`;
      const n = have.instruments;
      dlg.innerHTML = `<h3>${WB.icon('print')} Print</h3>
        <div class="pr-fields">
          <label>Title <input data-pf="title" value="${WB.esc(st.title && st.forDoc === this.docName ? st.title : (this.docName || 'Untitled'))}"></label>
          <label>Name <input data-pf="name" placeholder="Your name (optional)" value="${WB.esc(st.name || '')}"></label>
        </div>
        <div class="pr-opts">
          ${opt('breadboard', 'Breadboard view', 'the circuit as drawn on the workspace')}
          ${opt('schematic', 'Schematic diagram', 'drawn from the circuit')}
          ${opt('instruments', 'Instrument screens', n ? `${n} instrument${n > 1 ? 's' : ''}, enlarged — shows what they display now` : 'no instruments in this circuit')}
          ${opt('sketch', 'Sketch', have.sketch ? 'the Arduino code, with line numbers' : 'no board in this circuit')}
          ${opt('parts', 'Parts list &amp; netlist', 'tables of parts and connections')}
        </div>
        <div class="pr-fields">
          <label>Paper <select data-pf="paper"><option value="A4">A4</option><option value="letter">Letter</option></select></label>
          <label>Drawings <select data-pf="orient"><option value="landscape">Landscape</option><option value="portrait">Portrait</option></select></label>
          <label>Schematic <select data-pf="schMode"><option value="wires">Wires</option><option value="labels">Net labels</option></select></label>
        </div>
        ${n && !this.sim ? '<p class="muted small">Tip: start the simulation first so the instrument screens show readings.</p>' : ''}
        <p class="muted small">To make a PDF, choose “Save as PDF” (or “Microsoft Print to PDF”) as the printer.</p>
        <div class="sa-actions"><button data-pa="print" class="primary">Print…</button><button data-pa="cancel">Cancel</button></div>`;
      dlg.querySelector('[data-pf="paper"]').value = st.paper || 'A4';
      dlg.querySelector('[data-pf="orient"]').value = st.orient || 'landscape';
      dlg.querySelector('[data-pf="schMode"]').value = 'wires'; // always starts with wires, like the schematic export
      dlg.onclick = (e) => {
        const b = e.target.closest('[data-pa]');
        if (!b) return;
        if (b.dataset.pa === 'cancel') { dlg.close(); return; }
        const o = { forDoc: this.docName };
        dlg.querySelectorAll('[data-pf]').forEach((i) => { o[i.dataset.pf] = i.value.trim(); });
        dlg.querySelectorAll('[data-pk]').forEach((i) => { if (!i.disabled) o[i.dataset.pk] = i.checked; });
        try { localStorage.setItem('wirebench.print', JSON.stringify(Object.assign({}, st, o))); } catch (err) { /* storage unavailable */ }
        if (!['breadboard', 'schematic', 'instruments', 'sketch', 'parts'].some((k) => have[k] && o[k])) { this.toast('Tick at least one thing to print.'); return; }
        dlg.close();
        this.printNow(o);
      };
      dlg.showModal();
      dlg.querySelector('[data-pa="print"]').focus();
    }
    // An SVG drawing as an <img>: isolated from the page's styles, and it stays vector on paper.
    printImg(svg, cls) {
      return `<img class="${cls || 'pr-fig'}" alt="" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}">`;
    }
    // One instrument's front panel as it looks right now, cropped to the part.
    instrumentSVG(p) {
      const g = this.editor.partEls.get(p.id);
      if (!g) return '';
      const [bx, by, bw, bh] = PARTS[p.type].bbox(p.props || {});
      const pad = 4;
      const defs = document.getElementById('wbDefs').outerHTML;
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${bx - pad} ${by - pad} ${bw + pad * 2} ${bh + pad * 2}" width="${bw + pad * 2}" height="${bh + pad * 2}">${defs}${g.querySelector('.body').innerHTML}</svg>`;
    }
    async printNow(o) {
      const have = this.printContent();
      const want = (k) => have[k] && o[k];
      const date = new Date().toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' });
      const meta = [o.name ? `<b>${WB.esc(o.name)}</b>` : '', WB.esc(date), `JumperCraft ${WB.esc(WB.VERSION)}`].filter(Boolean).join(' · ');
      const secs = [];
      if (want('breadboard')) secs.push(['Breadboard view', this.printImg(this.editor.exportSVGString())]);
      if (want('schematic')) secs.push(['Schematic', this.printImg(WB.Schematic.build(this, { mode: o.schMode === 'labels' ? 'labels' : 'wires' }).svg)]);
      if (want('instruments')) {
        const tm = this.sim && ($('#sim-time').textContent.match(/\d+:\d+\.\d/) || [])[0];
        const t = this.sim ? ` <span class="pr-note">— captured ${tm ? tm + ' after the simulation started' : 'while the simulation was running'}</span>` : '';
        const figs = this.project.parts.filter((p) => PARTS[p.type] && PARTS[p.type].category === 'Instruments').map((p) => {
          const def = PARTS[p.type];
          // the Data plotter prints its graph (what its window shows), not a picture of the part
          if (p.type === 'plotter') {
            const png = WB.Plotter.printImage(p.id);
            const info = png ? WB.Plotter.printInfo(p.id) : '';
            const img = png ? `<img class="pr-inst pr-plot" alt="" src="${png}">` : `<div class="pr-plot-empty">No recording yet — run the simulation, then print.</div>`;
            return `<figure class="pr-wide">${img}<figcaption><b>${WB.esc(p.name)}</b> — ${WB.esc(def.label)}${info ? '<br><span class="pr-note">' + WB.esc(info) + '</span>' : ''}</figcaption></figure>`;
          }
          return `<figure>${this.printImg(this.instrumentSVG(p), 'pr-inst')}<figcaption><b>${WB.esc(p.name)}</b> — ${WB.esc(def.label)}${def.summary ? ': ' + WB.esc(def.summary(p)) : ''}</figcaption></figure>`;
        }).join('');
        secs.push(['Instrument screens' + t, `<div class="pr-insts n${Math.min(3, have.instruments)}">${figs}</div>`]);
      }
      if (want('sketch')) {
        const lines = highlight(this.code.value).split('\n');
        const w = String(lines.length).length;
        secs.push(['Sketch', `<pre class="pr-code">${lines.map((l, i) => `<span class="ln">${String(i + 1).padStart(w)}</span>${l}`).join('\n')}</pre>`]);
      }
      if (want('parts')) secs.push(['Parts list &amp; netlist', `<div class="pr-tables">${this.netlistHTML()}</div>`]);

      let area = $('#print-area');
      if (!area) { area = document.createElement('div'); area.id = 'print-area'; document.body.appendChild(area); }
      area.className = o.orient === 'portrait' ? 'portrait' : 'landscape';
      area.innerHTML = secs.map(([h, body], i) => `<section class="pr-sec">
        ${i === 0 ? `<header class="pr-head"><h1>${WB.esc(o.title || this.docName || 'Untitled')}</h1><div>${meta}</div></header>` : ''}
        <h2>${h}</h2>${body}</section>`).join('');
      let page = $('#print-page');
      if (!page) { page = document.createElement('style'); page.id = 'print-page'; document.head.appendChild(page); }
      page.textContent = `@page { size: ${o.paper === 'letter' ? 'letter' : 'A4'} ${o.orient === 'portrait' ? 'portrait' : 'landscape'}; margin: 12mm; }`;
      // wait until the drawings are decoded so none print blank
      await Promise.all([...area.querySelectorAll('img')].map((im) => (im.decode ? im.decode().catch(() => {}) : null)));
      const prevTitle = document.title;
      document.title = o.title || this.docName || 'JumperCraft'; // the suggested PDF file name
      const cleanup = () => { document.title = prevTitle; area.innerHTML = ''; window.removeEventListener('afterprint', cleanup); };
      window.addEventListener('afterprint', cleanup);
      window.print();
    }

    // ---------------- console / serial / toast
    log(msg, kind) {
      const c = $('#console');
      const d = document.createElement('div');
      d.className = 'msg ' + (kind || 'info');
      d.textContent = msg;
      c.appendChild(d);
      while (c.children.length > 60) c.firstChild.remove();
      c.scrollTop = c.scrollHeight;
      c.classList.add('has');
      if (kind === 'error') { this.setCodePanel(true); this.setSection('sketch', true); } // sketch errors must be visible
      return d;
    }
    // Collapsible panel sections: parts, inspector, sketch, serial (▾ / ▸ buttons in their headers).
    setSection(sec, show) {
      const cls = 'hide-' + sec;
      if (show === !document.body.classList.contains(cls)) return;
      document.body.classList.toggle(cls, !show);
      document.querySelectorAll(`.sec-toggle[data-sec="${sec}"]`).forEach((b) => { b.textContent = show ? '▾' : '▸'; });
      this.saveLayout();
    }
    // Phone-sized screen (see the 700 px layout in app.css): side panels cover the circuit.
    narrow() { return !!(window.matchMedia && window.matchMedia('(max-width: 700px)').matches); }
    // Upright tablet (701–900 px): there is room for one side panel next to the circuit.
    tablet() { return !this.narrow() && !!(window.matchMedia && window.matchMedia('(max-width: 900px)').matches); }
    // Show / hide the whole left panel (parts list and inspector). auto = closed by the app itself
    // to make room: the user's own choice stays stored.
    setLeftPanel(show, quiet, auto) {
      if (show === !document.body.classList.contains('left-hidden')) return;
      document.body.classList.toggle('left-hidden', !show);
      $('#btn-left').classList.toggle('active', show);
      if (!auto) this.saveLayout();
      if (show && this.tablet()) this.setCodePanel(false, true, true);
      if (!quiet) this.toast(show ? 'Parts panel shown' : 'Parts panel hidden (Ctrl+Shift+B to show it)');
      this.fitAfterResize();
    }
    // A side panel opened or closed: once the new layout is in place, fit the circuit to the
    // workspace's new size (it would otherwise be cut off, or sit small in a corner).
    fitAfterResize() {
      cancelAnimationFrame(this._fitRaf);
      this._fitRaf = requestAnimationFrame(() => requestAnimationFrame(() => { if (!this.editor) return; this.editor.fit(); this.cmd('fit'); })); // the breadboard, and the tab that is open
    }
    saveLayout() {
      const b = document.body.classList;
      const o = { left: !b.contains('left-hidden') };
      for (const sec of ['parts', 'inspector', 'sketch', 'serial']) o[sec] = !b.contains('hide-' + sec);
      try { localStorage.setItem('wirebench.layout', JSON.stringify(o)); } catch (e) { /* storage unavailable */ }
    }
    loadLayout() {
      let o = null;
      try { o = JSON.parse(localStorage.getItem('wirebench.layout') || 'null'); } catch (e) { /* storage unavailable */ }
      document.querySelectorAll('.sec-toggle').forEach((b) => b.addEventListener('click', (e) => {
        e.stopPropagation();
        const sec = b.dataset.sec;
        this.setSection(sec, document.body.classList.contains('hide-' + sec));
      }));
      if (!o) return;
      if (o.left === false) this.setLeftPanel(false, true);
      for (const sec of ['parts', 'inspector', 'sketch', 'serial']) if (o[sec] === false) this.setSection(sec, false);
    }
    // Show / hide the right-hand code panel (sketch, console, serial monitor).
    setCodePanel(show, quiet, auto) {
      const hidden = document.body.classList.contains('code-hidden');
      if (show === !hidden) return;
      document.body.classList.toggle('code-hidden', !show);
      const b = $('#btn-panel');
      if (b) { b.classList.toggle('active', show); b.classList.remove('news'); }
      if (!auto) try { localStorage.setItem('wirebench.codePanel', show ? 'shown' : 'hidden'); } catch (e) { /* storage unavailable */ }
      if (show && this.tablet()) this.setLeftPanel(false, true, true);
      if (!quiet) this.toast(show ? 'Code panel shown' : 'Code panel hidden — more room for the circuit (Ctrl+B to show it)');
      this.fitAfterResize();
    }
    clearConsole() { const c = $('#console'); c.textContent = ''; c.classList.remove('has'); }
    serialOut(s) {
      this.serialBuf += s;
      // the Data logger gets every printed line, stamped with the simulation time — the same
      // clock as the Data plotter: the circuit's time when capacitors / coils are simulated
      // (it can run slower than real time), otherwise the sketch's millis() / 1000
      const rt = this.runtime;
      const t = !rt || !rt.started ? 0 : this.results && this.results.analog && this.sim ? this.sim.clock : rt.millis() / 1000;
      WB.Logger.feed(s, t);
    }
    flushSerial() {
      if (!this.serialBuf) return;
      WB.SerialPlot.feed(this.serialBuf);
      const el = $('#serial-out');
      let t = el.textContent + this.serialBuf;
      this.serialBuf = '';
      if (t.length > 60000) t = t.slice(-50000);
      el.textContent = t;
      if ($('#autoscroll').checked) el.scrollTop = el.scrollHeight;
      if (document.body.classList.contains('code-hidden')) $('#btn-panel').classList.add('news'); // new serial output while hidden
    }
    toast(msg) {
      const t = $('#toast');
      t.textContent = msg;
      t.classList.add('show');
      clearTimeout(this._toastT);
      this._toastT = setTimeout(() => t.classList.remove('show'), 2600);
    }
    updateBoardLabel() {
      const b = this.boardPart();
      $('#board-label').textContent = b ? PARTS[b.type].board.short : 'no board';
      $('#btn-web').hidden = !(b && PARTS[b.type].board.esp32); // the simulated Wi-Fi's web browser
      this.syncEngineUI();
      // Without a board there is nothing to program: the sketch panel is disabled (its code is kept)
      const off = !b;
      if (document.body.classList.contains('no-board') === off && this._boardSynced) return;
      this._boardSynced = true;
      document.body.classList.toggle('no-board', off);
      const ta = $('#code');
      ta.readOnly = off;
      ta.tabIndex = off ? -1 : 0;
      if (off && document.activeElement === ta) ta.blur();
      $('#btn-verify').disabled = off;
      $('#btn-upload').disabled = off;
      $('#no-board-msg').hidden = !off;
      if (off) { this.clearCodeStatus(); $('#code-pending').hidden = true; $('#btn-upload').classList.remove('pending'); }
    }

    // ---------------- simulation
    markDirty() { this.dirty = true; }
    ensureSolved() { this.catchUp(); if (this.sim && this.dirty) this.solveNow(); }
    // The sketch starts, after compiling and uploading: the simulation time, the ⏱ limit and the
    // recordings count from here. The circuit had power before, so its voltages stay as they are.
    sketchStarts() {
      const an = this.sim.analog;
      an.t = 0; an.ahead = 0; an.lastReal = null; an.between = null;
      if (an.step) an.step.phase = an.step.rem = 0;
      this.sim.clock = 0; this.sim.scope = {}; this.sim.inst = null; this.sim.la = null;
      WB.Plotter.reset(this);
      this.solveNow();
    }
    // The time a circuit with capacitors or signals follows: [ms, which clock]. The emulated ATmega
    // has its own, so both slow down together on a slow computer.
    circuitTime() {
      const rt = this.runtime;
      return rt && rt.exactTime && rt.started && rt.running ? [rt.millis(), 'chip'] : [this.sim.heldAt || performance.now(), 'wall'];
    }
    // Such a circuit normally advances once per frame. When frames take long, bring it up to now
    // before a pin is read or changed, so a change counts from its own moment, not from the last frame.
    catchUp() {
      const an = this.sim && this.sim.analog;
      if (!an || an.lastReal == null || this.sim.heldAt || this.catching || !this.results || !this.results.analog) return;
      const [now, clock] = this.circuitTime();
      if (clock !== an.clock || now - an.lastReal <= 20) return;
      this.catching = true;
      try { this.solveNow(); } finally { this.catching = false; }
    }
    solveNow() {
      this.dirty = false;
      const b = this.boardPart();
      const analog = this.analogRequest();
      this.results = WB.Circuit.solve(this.getTopo(), this.project, this.sim, { boardId: b && b.id, transient: this.transient, analog });
      if (this.results.analog) this.captureAnalog(analog, this.results.analog);
      else { this.captureLogic(); this.capturePlotters(); }
      WB.Flow.update();
      // the schematic view shows lit LEDs / lamps: redraw it a few times a second while running
      if (WB.SchView.on) { const now = performance.now(); if (!this._schT || now - this._schT > 250) { this._schT = now; WB.SchView.render(); } }
      // a part changed its own state (e.g. power supply switched to current limiting): solve again
      if (Object.values(this.results.vis).some((v) => v.again)) this.dirty = true;
      if (this.runtime) this.runtime.onSolved();
      for (const w of this.results.warnings) {
        const k = warnKey(w); // once, however its numbers change
        if (!this.sim.warned.has(k)) { this.sim.warned.add(k); this.log('⚠ ' + w, 'warn'); }
      }
      this.noteWarnings(this.results.warnings);
    }

    // Warnings on the canvas. A problem that only exists part of the time (an LED without a
    // resistor on a blinking pin, a current peak during a PWM pulse) would otherwise flash on and
    // off with every solve. Each warning therefore stays at least WARN_HOLD ms after it last
    // occurred, then fades out; warnings that differ only in their numbers ("42 mA" / "43 mA")
    // count as one and are updated in place. At most WARN_MAX are shown, oldest first.
    noteWarnings(list) {
      const now = performance.now();
      if (!this.warnHold) this.warnHold = new Map();
      for (const w of list) {
        const k = warnKey(w);
        const old = this.warnHold.get(k);
        this.warnHold.set(k, { text: w, first: old ? old.first : now, until: now + WARN_HOLD });
      }
      this.renderWarnings(now);
    }
    renderWarnings(now) {
      if (!this.warnHold) return;
      now = now || performance.now();
      for (const [k, v] of this.warnHold) if (v.until + WARN_FADE < now) this.warnHold.delete(k);
      const shown = [...this.warnHold.values()].sort((a, b) => a.first - b.first).slice(0, WARN_MAX);
      // the text plus whether it is fading decides if the banner needs redrawing
      const key = shown.map((v) => (v.until < now ? '~' : '') + v.text).join('\n');
      if (key === this.warnShown) return;
      this.warnShown = key;
      $('#warnings').innerHTML = shown.map((v) => `<div class="${v.until < now ? 'fading' : ''}">⚠ ${WB.esc(v.text)}</div>`).join('');
    }
    clearWarnings() { this.warnHold = new Map(); this.warnShown = ''; $('#warnings').innerHTML = ''; }
    // Modulino parts of a type that sit on the board's I2C bus (SDA + SCL connected) and have 3.3 V power.
    i2cDevices(type, o) {
      o = o || {};
      const vcc = o.vcc || '3V3', vmin = o.vmin || 2.8;
      const b = this.boardPart();
      if (!b) return [];
      this.ensureSolved();
      const topo = this.getTopo();
      const bus = PARTS[b.type].board.i2c;
      const sda = topo.nodeOf.get(b.id + ':' + bus.sda), scl = topo.nodeOf.get(b.id + ':' + bus.scl);
      const V = (k) => (k && this.results ? this.results.V[k] || 0 : 0);
      return this.project.parts.filter((p) => {
        if (p.type !== type || (o.pred && !o.pred(p))) return false;
        const n = (id) => topo.nodeOf.get(p.id + ':' + id);
        return sda !== undefined && n('SDA') === sda && n('SCL') === scl && V(n(vcc)) - V(n('GND')) > vmin;
      });
    }
    // Parts of a type whose pins are wired to the given board pins, e.g. { RS: 'D12', E: 'D11' }.
    wiredParts(type, map, pred) {
      const b = this.boardPart();
      if (!b) return [];
      const topo = this.getTopo();
      return this.project.parts.filter((p) => p.type === type && (!pred || pred(p)) && Object.entries(map).every(([pin, bpin]) => {
        const a = topo.nodeOf.get(p.id + ':' + pin), bb = topo.nodeOf.get(b.id + ':' + bpin);
        return a !== undefined && a === bb;
      }));
    }
    // Voltage between two pins of a part (0 when not solved yet).
    partVolts(p, pa, pb) {
      const topo = this.getTopo();
      const V = (id) => { const k = topo.nodeOf.get(p.id + ':' + id); return k && this.results ? this.results.V[k] || 0 : 0; };
      return V(pa) - V(pb);
    }
    // Wire a Modulino's GND/3.3V/SDA/SCL to the board's Qwiic connector (or its I2C header pins).
    connectQwiic(part) {
      const b = this.boardPart();
      if (!b) { this.toast('Add a board first.'); return; }
      const spec = PARTS[b.type].board;
      const targets = spec.qwiic ? ['QGND', 'Q3V3', 'QSDA', 'QSCL'] : ['GND', '3V3', spec.i2c.sda, spec.i2c.scl];
      const colors = ['#1f1f1f', '#d62828', '#2f7de1', '#f2c200'];
      this.mutate(() => {
        this.project.wires = this.project.wires.filter((w) => !(w.a.part === part.id || w.b.part === part.id));
        ['GND', '3V3', 'SDA', 'SCL'].forEach((pin, i) => {
          this.project.wires.push({ id: WB.uid('w'), a: { part: part.id, pin }, b: { part: b.id, pin: targets[i] }, pts: [], color: colors[i] });
        });
      });
      this.toast(`${part.name} connected to the ${spec.qwiic ? 'Qwiic connector' : 'I2C pins (SDA/SCL)'} of ${spec.short}.`);
    }

    // Echo pulse length (µs) for pulseIn() on a board pin wired to an HC-SR04 Echo that was triggered.
    echoMicros(pin, lastPulse) {
      const b = this.boardPart();
      const topo = this.getTopo();
      const node = topo.nodeOf.get(b.id + ':' + pin);
      if (node === undefined || !this.results) return 0;
      const V = (k) => (k ? this.results.V[k] || 0 : 0);
      const now = this.runtime ? this.runtime.millis() : 0;
      for (const p of this.project.parts) {
        const n = (id) => topo.nodeOf.get(p.id + ':' + id);
        if (p.type === 'ping') {
          // 3-pin sensor: trigger and echo share the SIG pin
          if (n('SIG') !== node) continue;
          if (V(n('5V')) - V(n('GND')) < 4) { this.runtime && this.runtime.warnOnce('us-power:' + p.id, `${p.name}: the ultrasonic sensor needs 5 V and GND connected.`); continue; }
          if (!(now - (lastPulse[pin] || -1e9) < 100)) { this.runtime && this.runtime.warnOnce('us-trig:' + p.id, `${p.name}: pulse SIG HIGH (OUTPUT) for about 5 µs, then switch the pin to INPUT and call pulseIn().`); continue; }
          return Math.round(Number(p.props.cm) * 58.3);
        }
        if (p.type !== 'hcsr04') continue;
        if (n('ECHO') !== node) continue;
        if (V(n('VCC')) - V(n('GND')) < 4) { this.runtime && this.runtime.warnOnce('us-power:' + p.id, `${p.name}: the ultrasonic sensor needs 5 V on VCC and GND connected.`); continue; }
        const trig = n('TRIG');
        const triggered = Object.keys(lastPulse).some((name) => now - lastPulse[name] < 100 && topo.nodeOf.get(b.id + ':' + name) === trig);
        if (!triggered) { this.runtime && this.runtime.warnOnce('us-trig:' + p.id, `${p.name}: no trigger pulse seen on Trig. Pulse it HIGH for 10 µs before pulseIn().`); continue; }
        return Math.round(Number(p.props.cm) * 58.3);
      }
      return 0;
    }
    // Settings for the time-domain solver (used when the circuit has capacitors or a function
    // generator): real time passed since the last solve, the nodes the scopes probe, and the
    // sample spacing the finest scope time base needs (500 points per screen).
    analogRequest() {
      const an = this.sim.analog;
      const [now, clock] = this.circuitTime(); // no time passes while the debugger holds the sketch
      an.elapsed = an.lastReal == null || clock !== an.clock ? 0 : (now - an.lastReal) / 1000;
      an.lastReal = now; an.clock = clock;
      an.reads = !!this.runtime;
      const topo = this.getTopo();
      an.probes = [];
      an.scopes = [];
      let res = 1e-3;
      an.fine = false;
      for (const p of this.project.parts) {
        const sdef = PARTS[p.type];
        if (!sdef || !sdef.scopeChannels) continue;
        const W = ((+p.props.tdiv || 20) * WB.SCOPE_DIVX) / 1000; // screen width in seconds
        // while AUTO measures, keep every solver step (no decimation) and don't let the
        // current time base shrink the step, so any period can be found quickly
        const fine = !!(WB.scopeAuto && WB.scopeAuto.has(p.id));
        if (fine) an.fine = true;
        else res = Math.min(res, W / 500);
        const idx = {};
        for (const id of sdef.scopeChannels.concat(['GND'])) {
          const k = topo.nodeOf.get(p.id + ':' + id);
          idx[id] = { k, i: an.probes.length };
          an.probes.push(k === undefined ? 0 : k);
        }
        an.scopes.push({ p, idx, W: W * 1000, fine, chans: sdef.scopeChannels });
      }
      // logic analyzers record from the same time-domain samples
      an.las = [];
      for (const p of this.project.parts) {
        if (p.type !== 'logicanalyzer') continue;
        const idx = {};
        for (const id of ['CH1', 'CH2', 'CH3', 'CH4', 'CH5', 'CH6', 'CH7', 'CH8', 'GND']) {
          const k = topo.nodeOf.get(p.id + ':' + id);
          idx[id] = { k, i: an.probes.length };
          an.probes.push(k === undefined ? 0 : k);
        }
        an.las.push({ p, idx });
        res = Math.min(res, (+p.props.tdiv || 1) * 10 / 1000 / 500);
      }
      // data plotters record from the same samples
      an.plots = [];
      for (const p of this.project.parts) {
        if (p.type !== 'plotter') continue;
        const idx = {};
        for (let c = 1; c <= 4; c++) for (const s of ['+', '-']) {
          const k = topo.nodeOf.get(p.id + ':CH' + c + s);
          idx['CH' + c + s] = { k, i: an.probes.length };
          an.probes.push(k === undefined ? 0 : k);
        }
        an.plots.push({ p, idx });
        const lim = this.project.simTime;
        res = Math.min(res, lim ? Math.max(lim / 4000, 1e-6) : 1e-3); // ~4000 points over the run
      }
      // board pins the sketch reads with analogRead(): recorded sample by sample (see pinReading)
      an.ain = [];
      const bp = this.boardPart();
      for (const name of this.sim.ainUsed || []) {
        const k = bp ? topo.nodeOf.get(bp.id + ':' + name) : undefined;
        if (k === undefined) continue;
        an.ain.push({ name, i: an.probes.length });
        an.probes.push(k);
        res = Math.min(res, 1e-4);
      }
      // speakers play the simulated voltage across them: sample it finely enough for sound
      an.speakers = [];
      for (const p of this.project.parts) {
        if (p.type !== 'speaker' || p.props.sound === 'off') continue;
        const idx = {};
        for (const id of ['+', '-']) {
          const k = topo.nodeOf.get(p.id + ':' + id);
          idx[id] = { k, i: an.probes.length };
          an.probes.push(k === undefined ? 0 : k);
        }
        an.speakers.push({ p, idx });
        res = Math.min(res, 1 / 22050);
      }
      // AC meters (wattmeter, power analyzer, phasor diagram): their pins, sample by sample
      an.insts = [];
      for (const p of this.project.parts) {
        const d = PARTS[p.type];
        if (!d || !d.probePins) continue;
        const idx = {};
        for (const id of d.probePins) { const k = topo.nodeOf.get(p.id + ':' + id); idx[id] = an.probes.length; an.probes.push(k === undefined ? 0 : k); }
        an.insts.push({ p, idx });
        res = Math.min(res, 1 / (100 * WB.ACMeasure.supplyFreq(this))); // 100 samples per period
      }
      an.res = res;
      an.watched = !!(an.scopes.length || an.plots.length || an.insts.length || an.las.length);
      return an;
    }
    // Append the time-domain samples of each scope's channels (t in ms of simulated time).
    captureAnalog(an, out) {
      const topo = this.getTopo(), R = this.results;
      const P = out.nProbes + 1, S = out.samples, F = out.all; // F: every solved point
      for (const sc of an.scopes) {
        const buf = (this.sim.scope[sc.p.id] = this.sim.scope[sc.p.id] || []);
        if (buf.length && !buf[buf.length - 1].lin) buf.length = 0;
        const ok = (id) => { const k = sc.idx[id].k; return k !== undefined && topo.nets[k] && topo.nets[k].length > 1 && !(k !== 0 && R.floating.has(k)); };
        const okc = sc.chans.map((id) => ok(id));
        // One sample per 1/500 of the screen, from every solved point in between (like a real scope's
        // peak detection): v the last value, L/H lowest and highest, M/Q average and mean square,
        // N/X number and time of the rising edges so far. So a signal too fast for the time base shows
        // as a band with the right size, average and frequency, not as a slower signal that isn't there.
        const spacing = sc.fine ? 0 : sc.W / 500 * 0.999;
        const chs = (buf.chs = buf.chs || sc.chans.map((id, j) => ({ n: 0, x: null, armed: false, key: [...'vLHMQNX'].map((q) => q + (j + 1)) })));
        // rounded to 10 µV; toFixed() is far too slow for the thousands of points in a frame
        const r5 = (x) => Math.round(x * 1e5) / 1e5;
        chs.forEach((c, j) => {
          let lo = Infinity, hi = -Infinity;
          const k = j + 1;
          for (let i = Math.max(0, buf.length - 1000); i < buf.length; i++) if (buf[i]['v' + k] != null) { lo = Math.min(lo, buf[i]['L' + k]); hi = Math.max(hi, buf[i]['H' + k]); }
          c.mid = hi > lo ? (lo + hi) / 2 : null; c.hyst = (hi - lo) * 0.1;
        });
        for (let o = 0; o + P <= F.length; o += P) {
          const t = F[o] * 1000, dt = buf.tLast == null ? 0 : t - buf.tLast;
          if (dt < 0) continue;
          buf.tLast = t;
          const g = F[o + 1 + sc.idx.GND.i];
          chs.forEach((c, j) => {
            if (!okc[j]) return;
            const v = F[o + 1 + sc.idx[sc.chans[j]].i] - g;
            if (!(c.t > 0)) { c.lo = c.hi = v; c.t = c.s = c.q = 0; }
            c.lo = Math.min(c.lo, v); c.hi = Math.max(c.hi, v);
            const w = dt || 1e-12;
            c.t += w; c.s += v * w; c.q += v * v * w;
            if (c.mid != null) {
              if (v < c.mid - c.hyst) c.armed = true;
              else if (c.armed && v >= c.mid && c.v < c.mid) { c.armed = false; c.n++; c.x = t - dt * (v - c.mid) / (v - c.v || 1); }
            }
            c.v = v;
          });
          if (buf.length && t - buf[buf.length - 1].t < spacing) continue;
          const smp = { t, lin: true };
          chs.forEach((c, j) => {
            const k = c.key;
            if (!okc[j]) { smp[k[0]] = null; return; }
            smp[k[0]] = r5(c.v); smp[k[1]] = r5(c.lo); smp[k[2]] = r5(c.hi);
            smp[k[3]] = c.s / c.t; smp[k[4]] = c.q / c.t; smp[k[5]] = c.n; smp[k[6]] = c.x;
            c.t = 0;
          });
          buf.push(smp);
        }
        const keep = buf.length && !sc.fine ? buf[buf.length - 1].t - 2.2 * sc.W : -Infinity;
        let drop = 0;
        while (drop < buf.length - 2 && buf[drop].t < keep) drop++;
        if (buf.length - drop > 6000) drop = buf.length - 6000;
        if (drop) buf.splice(0, drop);
      }
      for (const pl of an.plots || []) {
        const ok = (id) => { const k = pl.idx[id].k; return k !== undefined && topo.nets[k] && topo.nets[k].length > 1 && !(k !== 0 && R.floating.has(k)); };
        const on = [1, 2, 3, 4].map((c) => [ok('CH' + c + '+'), ok('CH' + c + '-')]);
        const vals = (A, o) => on.map(([a, b], j) => (a ? A[o + 1 + pl.idx['CH' + (j + 1) + '+'].i] - (b ? A[o + 1 + pl.idx['CH' + (j + 1) + '-'].i] : 0) : null));
        // evenly spaced points, and further ones in between where the signal is faster than that
        const wait = (an.between = an.between || {}), id = pl.p.id;
        let f = 0;
        const mid = wait[id] || (wait[id] = []);
        for (let o = 0; o + P <= S.length; o += P) {
          for (; f + P <= F.length && F[f] < S[o] - 1e-12; f += P) mid.push([F[f], vals(F, f)]);
          while (f + P <= F.length && F[f] <= S[o] + 1e-12) f += P;
          WB.Plotter.pushDetail(id, mid, S[o], vals(S, o));
          mid.length = 0;
        }
        for (; f + P <= F.length; f += P) mid.push([F[f], vals(F, f)]);
      }
      if (S.length >= P) this.sim.clock = Math.max(this.sim.clock, S[S.length - P]);
      // a long frame can run past the ⏱ limit (the sketch goes on until the page stops it): the run ends at the limit
      if (this.project.simTime) this.sim.clock = Math.min(this.sim.clock, this.project.simTime);
      if (an.ain && an.ain.length) {
        const v = {};
        for (const a of an.ain) { const arr = []; for (let o = 0; o + P <= S.length; o += P) arr.push(S[o + 1 + a.i]); v[a.name] = arr; }
        this.sim.ain = { v, signals: R.elements.some((e) => e.fn || (e.shape && e.freq > 0)), real: performance.now(), span: Math.max(an.elapsed || 0, 1 / 120) };
      }
      for (const sp of an.speakers || []) {
        const ts = [], vs = [];
        for (let o = 0; o + P <= S.length; o += P) { ts.push(S[o]); vs.push(S[o + 1 + sp.idx['+'].i] - S[o + 1 + sp.idx['-'].i]); }
        WB.Sound.push(sp.p.id, ts, vs, 1);
        const vis = R.vis[sp.p.id];
        if (vis) vis.playing = vs.some((x) => Math.abs(x) > 0.02);
      }
      // AC meters keep the last 12 periods of their pins
      if ((an.insts || []).length) {
        const all = this.sim.inst || (this.sim.inst = {});
        const keep = 12 / WB.ACMeasure.supplyFreq(this);
        for (const it of an.insts) {
          const b = all[it.p.id] || (all[it.p.id] = { t: [], v: {} });
          for (const id in it.idx) if (!b.v[id]) b.v[id] = [];
          for (let o = 0; o + P <= S.length; o += P) { b.t.push(S[o]); for (const id in it.idx) b.v[id].push(S[o + 1 + it.idx[id]]); }
          let drop = 0;
          const tEnd = b.t[b.t.length - 1];
          while (drop < b.t.length && b.t[drop] < tEnd - keep) drop++;
          if (drop) { b.t.splice(0, drop); for (const id in b.v) b.v[id].splice(0, drop); }
        }
      }
      for (const la of an.las || []) {
        const ok = (id) => { const k = la.idx[id].k; return k !== undefined && topo.nets[k] && topo.nets[k].length > 1 && !(k !== 0 && R.floating.has(k)); };
        const conn = [1, 2, 3, 4, 5, 6, 7, 8].map((c) => ok('CH' + c));
        const thr = +la.p.props.thr || 1.4;
        const buf = this.laBuffer(la.p, true);
        for (let o = 0; o + P <= S.length; o += P) {
          const gnd = S[o + 1 + la.idx.GND.i];
          const lv = conn.map((c, j) => (c ? (S[o + 1 + la.idx['CH' + (j + 1)].i] - gnd > thr ? 1 : 0) : null));
          this.laPush(buf, S[o] * 1000, lv, [null, null, null, null, null, null, null, null]);
        }
        if (S.length >= P) buf.tEnd = S[S.length - P] * 1000;
      }
    }
    // ---------------- logic analyzer recording
    laBuffer(p, analog) {
      const all = this.sim.la || (this.sim.la = {});
      let b = all[p.id];
      if (!b || b.analog !== analog) b = all[p.id] = { ev: [], key: null, analog, tEnd: 0 };
      return b;
    }
    laPush(buf, t, lv, pw) {
      const key = lv.join() + '|' + pw.map((x) => (x ? x.d.toFixed(3) + '/' + x.T.toFixed(4) : '')).join();
      if (key === buf.key) return;
      buf.key = key;
      buf.ev.push({ t, lv, pw });
      // keep ~12 s of history (and at most 40000 changes)
      let drop = 0;
      while (drop < buf.ev.length - 2 && buf.ev[drop + 1].t < t - 12000) drop++;
      if (buf.ev.length - drop > 40000) drop = buf.ev.length - 40000;
      if (drop) buf.ev.splice(0, drop);
    }
    // After a DC / digital solve: record the analyzers' channel levels (and PWM) when they change.
    // Each change is stamped with the sketch's time, at least 4 µs after the previous one, so
    // the edges of a fast sequence (shiftOut) are spread out as on a real board.
    captureLogic() {
      const R = this.results;
      if (!R || R.analog) return;
      const topo = this.getTopo();
      for (const p of this.project.parts) {
        if (p.type !== 'logicanalyzer') continue;
        const n = (id) => topo.nodeOf.get(p.id + ':' + id);
        const ng = n('GND'), g0 = ng ? R.V[ng] : 0, thr = +p.props.thr || 1.4;
        const lv = [], pw = [];
        for (let c = 1; c <= 8; c++) {
          const k = n('CH' + c);
          if (k === undefined || !topo.nets[k] || topo.nets[k].length < 2 || (k !== 0 && R.floating.has(k))) { lv.push(null); pw.push(null); continue; }
          const v = (k ? R.V[k] : 0) - g0, wv = R.wave(k);
          if (wv && wv.hi - g0 > thr && wv.lo - g0 < thr) { lv.push(1); pw.push({ d: wv.duty, T: wv.periodMs }); }
          else { lv.push(v > thr ? 1 : 0); pw.push(null); }
        }
        const buf = this.laBuffer(p, false);
        const rt = this.runtime, base = rt ? rt.millis() : this.simNow();
        const prev = buf.ev.length ? buf.ev[buf.ev.length - 1].t : -Infinity;
        // no pause (delay / yield) since the last change: the sketch ran straight on, ~4 µs per call
        const burst = rt && buf.epoch === rt.lastYield && prev > -Infinity;
        const t = burst ? prev + 0.004 : Math.max(base, prev + (rt && rt.exactTime ? 0.00005 : 0.004));
        const before = buf.ev.length;
        this.laPush(buf, t, lv, pw);
        if (buf.ev.length !== before || !burst) buf.epoch = rt ? rt.lastYield : null;
      }
    }
    // Record oscilloscope channel voltages (and PWM waveform) once per frame.
    captureScopes() {
      if (!this.results || this.results.analog) return;
      const topo = this.getTopo(), R = this.results;
      const t = this.simNow();
      for (const p of this.project.parts) {
        const sdef = PARTS[p.type];
        if (!sdef || !sdef.scopeChannels) continue;
        const n = (id) => topo.nodeOf.get(p.id + ':' + id);
        const ng = n('GND');
        const connected = (k) => k !== undefined && topo.nets[k] && topo.nets[k].length > 1 && !(k !== 0 && R.floating.has(k));
        const chan = (id) => {
          const k = n(id);
          if (!connected(k)) return [null, null];
          const v = (k ? R.V[k] : 0) - (ng ? R.V[ng] : 0);
          const w = R.wave(k);
          return [+v.toFixed(4), w && { hi: w.hi - (ng ? R.V[ng] : 0), lo: w.lo - (ng ? R.V[ng] : 0), duty: w.duty, periodMs: w.periodMs }];
        };
        const smp = { t };
        sdef.scopeChannels.forEach((id, j) => { const [v, w] = chan(id); smp['v' + (j + 1)] = v; smp['w' + (j + 1)] = w; });
        const buf = (this.sim.scope[p.id] = this.sim.scope[p.id] || []);
        buf.push(smp);
        while (buf.length > 2 && buf[1].t < t - 10500) buf.shift(); // keep ~10 s (the longest time base)
        if (buf.length > 4000) buf.splice(0, buf.length - 4000);
      }
    }
    // Data plotters in circuits without capacitors: one sample per frame, stamped with the
    // sketch's clock (or the time since Run). Time-domain circuits are recorded in captureAnalog.
    capturePlotters() {
      if (!this.sim) return;
      const R = this.results, rt = this.runtime;
      if (rt && !rt.started) { this.sim.clock = 0; return; } // still compiling / loading the sketch
      const t = (rt ? rt.millis() : this.simNow()) / 1000;
      if (R && R.analog) { WB.Plotter.requestDraw(); return; }
      this.sim.clock = t;
      if (!R) return;
      const topo = this.getTopo();
      let any = false;
      for (const p of this.project.parts) {
        if (p.type !== 'plotter') continue;
        any = true;
        const n = (id) => topo.nodeOf.get(p.id + ':' + id);
        const ok = (k) => k !== undefined && topo.nets[k] && topo.nets[k].length > 1 && !(k !== 0 && R.floating.has(k));
        const volt = (k) => (k ? R.V[k] : 0);
        const vals = [1, 2, 3, 4].map((c) => {
          const a = n('CH' + c + '+'), b = n('CH' + c + '-');
          return ok(a) ? volt(a) - (ok(b) ? volt(b) : 0) : null;
        });
        WB.Plotter.push(p.id, t, vals, true);
      }
      if (any) WB.Plotter.requestDraw();
    }
    // Data plotter: double-click it to open the floating plot window
    showPlotter() { WB.Plotter.open(); }
    // ⏱ simulation time (toolbar): number + unit; stored in the project as seconds
    simTimeSec() { return this.project.simTime || 0; }
    syncSimTimeUI() {
      const s = this.project.simTime || 0, inp = $('#simtime'), unit = $('#simtime-unit');
      if (!inp) return;
      if (!s) { inp.value = ''; return; }
      if (s < 1) { unit.value = 'ms'; inp.value = +(s * 1000).toPrecision(6); } else { unit.value = 's'; inp.value = +s.toPrecision(6); }
    }
    readSimTimeUI() {
      const v = parseFloat($('#simtime').value), k = $('#simtime-unit').value === 'ms' ? 1e-3 : 1;
      const s = Number.isFinite(v) && v > 0 ? Math.min(v * k, 3600) : 0;
      if (Number.isFinite(v) && v * k > 3600) { this.project.simTime = s; this.syncSimTimeUI(); this.toast('The longest simulation time is 1 hour (3600 s).'); }
      if (s === (this.project.simTime || 0) && !(Number.isFinite(v) && v * k > 3600)) return;
      this.project.simTime = s;
      this.saveLocal();
      this.updateModified();
      if (this.sim) WB.Plotter.limit = s;
      WB.Plotter.requestDraw();
    }
    // ↻ Run again: start over from the beginning (also while running)
    rerun() {
      if (this.sim) this.stopSim();
      this.startSim();
    }
    // now: the voltage at this moment (what an analog input measures), not the average since the last frame
    pinReading(name, now) {
      const b = this.boardPart();
      const node = this.getTopo().nodeOf.get(b.id + ':' + name);
      if (node === undefined || !this.results) return { v: 0, floating: true };
      if (node === 0) return { v: 0, floating: false };
      const floating = this.results.floating.has(node);
      // a sound or another signal (a generator somewhere): it would average out over a frame. The pin's samples from the last solve
      // are played back over the next frame, so the sketch sees the waveform (one frame late).
      // Other circuits through time (a capacitor charging) are read as they are at this moment.
      if (this.results.analog && this.sim) {
        const ain = this.sim.ain;
        (this.sim.ainUsed || (this.sim.ainUsed = new Set())).add(name);
        const s = ain && ain.v[name];
        if (s && s.length && ain.signals) {
          const frac = WB.clamp((performance.now() - ain.real) / 1000 / Math.max(1e-3, ain.span), 0, 1);
          return { v: s[Math.min(s.length - 1, Math.floor(frac * s.length))], floating };
        }
      }
      const V = (now && this.results.now) || this.results.V;
      return { v: V[node], floating };
    }
    // ms since the simulation started, without the time spent paused in the debugger
    simNow() { return (this.sim.heldAt || performance.now()) - this.sim.t0; }
    frame() {
      requestAnimationFrame(this.frame);
      if (this.sim && this.sim.heldAt) {
        // paused in the debugger: time stands still, but buttons and knobs still change the circuit
        if (this.dirty) this.solveNow();
        this.editor.applyVisuals();
        this.renderWarnings();
      } else if (this.sim) {
        // time-domain circuits (capacitors, function generators) advance every frame
        if (this.dirty || this.ticking || (this.results && this.results.analog)) this.solveNow();
        this.captureScopes();
        this.capturePlotters();
        this.editor.applyVisuals();
        this.renderWarnings(); // let held warnings expire even when nothing is being solved
        const t = this.simNow() / 1000;
        const an = this.results && this.results.analog;
        // ⏱ simulation time reached: stop (the plot stays)
        const lim = this.project.simTime;
        if (lim && this.sim.clock >= lim - 1e-9) {
          this.stopSim();
          this.toast(`Simulation stopped at ${WB.fmtSimTime(lim)} (simulation time). Press ↻ or Run to run again.`);
          return;
        }
        if (this.sim.uploading) $('#sim-time').textContent = 'Uploading…';
        else $('#sim-time').textContent = 'Running ' + Math.floor(t / 60) + ':' + (t % 60).toFixed(1).padStart(4, '0') + (an && an.speed < 0.95 ? ` · analog slow-motion ${Math.max(1, Math.round(an.speed * 100))}%` : '');
        if (this.results) {
          // tones: buzzers, and speakers driven straight by tone() / PWM. A speaker in a circuit
          // simulated through time plays its simulated waveform instead (captureAnalog).
          const live = new Set(), streaming = this.results.analog ? this.sim.analog.speakers || [] : [];
          for (const id in this.results.vis) {
            const v = this.results.vis[id];
            const snd = v.sound !== undefined ? v.sound : v.on && v.freq ? { freq: v.freq, vol: 0.5, wave: 'square' } : null;
            if (!snd || streaming.some((sp) => sp.p.id === id)) continue;
            WB.Sound.tone(id, snd.freq, snd.vol, snd.wave);
            live.add(id);
          }
          WB.Sound.sync(live);
        }
      }
      this.flushSerial();
    }
    // api: the board's functions and objects (Runtime.makeApi)
    compile(api, debug) {
      const b = this.boardPart();
      const tr = WB.Sketch.transpile(this.code.value, Object.keys(api), { api, board: b ? PARTS[b.type].board : null, debug: !!debug });
      if (tr.error) return Promise.reject(tr.error);
      const load = (js, dbg) => WB.Sketch.load(js).then((r) => Object.assign(r, { tr, debug: dbg }));
      // with the debugger's checks; if that version does not load, the plain one runs (and reports errors)
      return debug && tr.debug ? load(tr.debug.js, tr.debug).catch(() => load(tr.js, null)) : load(tr.js, null);
    }
    // the API of the current board (used by Verify)
    apiFor() {
      const b = this.boardPart();
      const spec = b ? PARTS[b.type].board : WB.BOARDS['board-uno-q'];
      return new WB.Runtime(this, b || { type: 'board-uno-q', x: 0, y: 0, rot: 0, props: {} }, spec).makeApi();
    }
    // "✗ Line 5: message (+2 more)" for the badge above the code
    errorBadge(err) {
      const all = err.all || [err];
      const msg = WB.Sketch.friendlyMessage(err.message);
      return `✗ ${err.line ? 'Line ' + err.line + ': ' : ''}${msg}${all.length > 1 ? ` (+${all.length - 1} more)` : ''}`;
    }
    // The sketch is checked only when the student asks (Verify, Upload, Run), not while typing, so
    // beginners learn to read the compiler's messages instead of relying on a live checker.
    clearCodeStatus() {
      const st = $('#code-status');
      st.className = ''; st.textContent = ''; st.title = '';
      this.code.clearError();
    }
    async verify() {
      if (!this.boardPart()) { this.toast('Add an Arduino board to the circuit first'); return; }
      this.clearConsole();
      const b = this.boardPart();
      const spec = b ? PARTS[b.type].board : WB.BOARDS['board-uno-q'];
      let warnings = [];
      try {
        if (this.engineFor(spec) === 'cli') await this.buildAvr(spec);
        else warnings = (await this.compile(this.apiFor())).tr.warnings || [];
        this.log(`✓ Sketch compiled for ${spec.label} — no errors.`, 'ok');
        for (const w of warnings) this.log(`⚠ Line ${w.line}: ${w.message}`, 'warn');
        const st = $('#code-status'); st.className = 'ok'; st.textContent = '✓ No errors';
        this.toast('✓ No errors');
      } catch (err) { if (!err.cancelled) this.reportCompileError(err); }
    }
    // → Upload, as in the Arduino IDE: check the sketch, then run it on the board. While the
    // simulation runs, the board restarts with the new code (a real board resets after an upload).
    async upload() {
      if (!this.boardPart()) { this.toast('Add an Arduino board to the circuit first'); return; }
      const engine = this.engineFor(PARTS[this.boardPart().type].board);
      if (engine === 'hex') { if (await this.chooseHex()) this.rerun(); return; }
      try { if (engine === 'cli') { this.clearConsole(); await this.buildAvr(PARTS[this.boardPart().type].board); } else await this.compile(this.apiFor()); }
      catch (err) { if (!err.cancelled) this.reportCompileError(err); return; }
      this.rerun(); // compiles again, shows the upload progress, then the board restarts with the new code
    }
    // "Code changed" notice: the simulation keeps running the sketch it started with
    syncCodePending() {
      const pending = !!(this.sim && this.runtime && this.runCode !== undefined && this.code.value !== this.runCode);
      $('#code-pending').hidden = !pending;
      $('#btn-upload').classList.toggle('pending', pending);
    }
    // Every error on its own line below the code (click one to go to its line), all lines marked.
    reportCompileError(err) {
      if (!err || typeof err !== 'object' || (!err.all && !err.message)) err = { message: String((err && err.message) || err || 'The compiler failed.') };
      const all = err.all || [err];
      if (all.length > 1) this.log(`✗ ${all.length} compilation errors:`, 'error');
      for (const e of all) {
        const msg = WB.Sketch.friendlyMessage(e.message);
        const where = all.length > 1 ? (e.line ? `Line ${e.line}: ` : '') : `Compilation error${e.line ? ' on line ' + e.line : ''}: `;
        const d = this.log(`✗ ${where}${msg}`, 'error');
        if (e.line && d) { d.classList.add('goto'); d.title = 'Go to line ' + e.line; d.addEventListener('click', () => this.code.goToLine(e.line)); }
        if (e.hint) this.log('   ' + e.hint, 'info');
      }
      const st = $('#code-status');
      st.className = 'err';
      st.textContent = this.errorBadge(err);
      st.title = all.map((e) => `${e.line ? 'Line ' + e.line + ': ' : ''}${WB.Sketch.friendlyMessage(e.message)}`).join('\n');
      this.code.showError(all.map((e) => e.line));
      $('#console').scrollTop = 0; // start the list at the first error
      this.toast(all.length > 1 ? `✗ ${all.length} compilation errors — see below the code` : `✗ Compilation error${err.line ? ' on line ' + err.line : ''} — see below the code`);
    }
    async startSim() {
      WB.Sound.ensure();
      this.startMicIfNeeded();
      this.clearConsole();
      $('#serial-out').textContent = ''; this.serialBuf = '';
      WB.SerialPlot.reset();
      this.clearWarnings();
      const b = this.boardPart();
      const spec = b ? PARTS[b.type].board : null;
      if (WB.scopeAuto) WB.scopeAuto.clear();
      this.sim = { pins: {}, servos: [], modulino: {}, scope: {}, analog: { t: 0, lastReal: null }, matrix: spec && spec.matrix ? new Uint8Array(spec.matrix.w * spec.matrix.h) : null, partState: {}, warned: new Set(), t0: performance.now(), lcd: {}, neo: {}, irq: [], la: {}, nex: {} };
      this.editor.renderWires(); // a selected wire drops its joint handles while running
      // A number that has grown by at least 1 once a level on the pins has lasted for a while. A sketch sets
      // four pins one after the other; a motor doesn't follow the moments in between.
      this.sim.moment = () => { const rt = this.runtime; return !rt ? null : rt.exactTime ? rt.millis() * 10 : rt.waits; };
      this.sim.clock = 0; // simulation time (s), for the ⏱ limit and the data plotter
      WB.Plotter.reset(this);
      WB.Logger.reset(this);
      // chips that react to clock edges (74HC595): solve after every digitalWrite so no edge is missed
      this.clocked = this.project.parts.some((p) => PARTS[p.type] && PARTS[p.type].clocked);
      // parts that change with time by themselves (the logic clock): solve every frame
      this.ticking = this.project.parts.some((p) => PARTS[p.type] && PARTS[p.type].ticking);
      // stepper motors: solve before the sketch waits; on the emulated ATmega after every pin change
      this.steppers = this.project.parts.some((p) => PARTS[p.type] && PARTS[p.type].steps);
      if (this.steppers && b && this.engineFor(spec) !== 'quick') this.clocked = true;
      this.setRunUI(true);
      this.markDirty();
      if (!b) { this.log('No microcontroller board — simulating the circuit only (batteries, switches, LEDs…).', 'info'); return; }
      if (this.engineFor(spec) !== 'quick') { this.startAvr(b, spec); return; }
      const rt = (this.runtime = new WB.Runtime(this, b, spec));
      this.runCode = this.code.value; // the sketch this run uses (for the "code changed" notice)
      const api = rt.makeApi();
      let compiled;
      try { compiled = await this.compile(api, true); }
      catch (err) { this.reportCompileError(err); this.stopSim(); return; }
      if (!this.sim || this.runtime !== rt) return;
      this.sketchUrl = compiled.url;
      this.log(`✓ Sketch compiled for the ${spec.label} — no errors.`, 'ok');
      for (const w of compiled.tr.warnings || []) this.log(`⚠ Line ${w.line}: ${w.message}`, 'warn');
      { const st = $('#code-status'); st.className = 'ok'; st.textContent = '✓ No errors'; st.title = ''; }
      if (!(await this.uploadProgress(spec, this.sketchBytes(this.code.value))) || this.runtime !== rt) return;
      this.log(`▶ Running on ${spec.label} (${spec.vcc} V logic) · circuit solver: ${WB.Native.kind}.`, 'ok');
      if (compiled.debug) {
        rt.dbg = new WB.Debug.Debugger(this, rt, compiled.debug, WB.STOP);
        api.__dbg = rt.dbg.fn;
      }
      let prog;
      try { prog = await compiled.factory(api); }
      catch (e) { this.onRuntimeError(e); return; }
      if (rt.dbg) {
        rt.dbg.globals = prog.globals;
        this.debugger = rt.dbg;
        this.syncBreakpoints();
        this.syncDebugUI();
      }
      rt.run(prog);
    }
    // ---------------- sketch debugger (web/js/debug.js; quick simulation only)
    // Give the running sketch the breakpoints of the editor. One on a line without a statement
    // (a comment, an empty line, a bracket) moves down to the next line that has one.
    syncBreakpoints(clicked) {
      const d = this.debugger;
      if (!d || this.code.value !== this.runCode) return; // edited since the upload: the next upload takes them
      const lines = new Set();
      let gone = false;
      for (const l of this.code.breakpoints) { const s = d.snap(l); if (s) lines.add(s); else gone = true; }
      this.code.breakpoints = lines;
      this.code.update();
      d.setBreakpoints(lines);
      if (gone && clicked) this.toast('There is no statement from this line on, so the sketch cannot pause here.');
    }
    onDebugPause(d) {
      const now = performance.now();
      this.ensureSolved(); // show the outputs as they are at this line
      this.sim.heldAt = this.runtime.heldAt = now;
      WB.Sound.stopAll();
      document.body.classList.add('dbg-paused');
      $('#sim-time').textContent = 'Paused';
      this.showVariables(d);
      this.syncDebugUI();
      if (this.code.value === this.runCode) this.code.showExec(d.line); // last: the panels above change the editor's height
    }
    debugResume(mode) {
      const d = this.debugger;
      if (!d || !d.paused) return;
      const rt = this.runtime, held = performance.now() - rt.heldAt;
      rt.t0 += held; this.sim.t0 += held;
      if (this.sim.ain) this.sim.ain.real += held;
      if (this.sim.analog.lastReal != null) this.sim.analog.lastReal += held;
      rt.heldAt = this.sim.heldAt = 0;
      rt.lastYield = performance.now();
      document.body.classList.remove('dbg-paused');
      d.resume(mode);
      // a step usually stops again at once: keep the old line and values until then (no flicker)
      setTimeout(() => {
        if (this.debugger !== d || d.paused) return;
        this.code.showExec(null);
        this.syncDebugUI();
      }, mode ? 60 : 0);
    }
    // Parts of this circuit that Real ATmega mode cannot run (their behaviour lives in the quick
    // simulation's libraries and pulseIn), by label
    quickOnlyParts() {
      const only = (p) => ['neopixel', 'nextion', 'irrecv', 'hcsr04', 'ping', 'dht', 'ds18b20'].includes(p.type) || PARTS[p.type].modulino || (p.type === 'lcd' && p.props.iface !== 'i2c');
      return [...new Set(this.project.parts.filter((p) => PARTS[p.type] && only(p)).map((p) => (p.type === 'lcd' ? 'LCD 16×2 with 16 pins' : PARTS[p.type].label)))];
    }
    syncDebugUI() {
      const d = this.debugger, bar = $('#dbg-bar');
      // Real ATmega mode has no debugger: say so where its buttons would be
      const bp = this.boardPart(), real = this.engineFor(bp && PARTS[bp.type].board);
      const note = !d && real !== 'quick';
      bar.classList.toggle('note', note);
      bar.hidden = !d && !note;
      if (note) {
        const off = this.quickOnlyParts();
        $('#dbg-state').innerHTML = (real === 'hex' ? 'The board runs the .hex file, not the code below. No debugger in this mode.' : 'Real ATmega mode: no debugger.')
          + (off.length ? ` <b>Does not work in this mode: ${WB.esc(off.join(', '))}.</b>` : '');
      }
      $('#dbg-vars').hidden = !d || !d.paused;
      if (!d) return;
      const b = bar.querySelector('[data-cmd="dbgPause"]');
      b.innerHTML = d.paused ? '▶ Continue' : '❚❚ Pause';
      b.title = d.paused ? 'Let the sketch run on, to the next breakpoint (F8)' : 'Pause the sketch where it is now (F8)';
      for (const c of ['dbgStep', 'dbgInto']) bar.querySelector(`[data-cmd="${c}"]`).disabled = !d.paused;
      bar.querySelector('[data-cmd="dbgOut"]').disabled = !d.paused || d.stack.length < 2;
      const at = d.stack.length ? ` in ${d.stack[d.stack.length - 1]}()` : '';
      $('#dbg-state').textContent = d.paused ? `Paused ${d.inDelay ? 'during the delay on' : 'before'} line ${d.line}${at}${this.code.value !== this.runCode ? ' of the uploaded code' : ''}`
        : d.want ? 'Pausing…' : d.mode ? 'Running this line…' : this.code.breakpoints.size ? 'Running to the next breakpoint' : 'Click a line number to set a breakpoint';
    }
    showVariables(d) {
      const list = d.variables(), old = d.shown || new Map();
      const row = (v) => `<tr class="${old.has(v.key) && old.get(v.key) !== v.text ? 'changed' : ''}"><td class="v-name">${WB.esc(v.name)}</td><td class="v-val">${WB.esc(v.text)}</td><td class="v-type">${WB.esc(v.type)}</td></tr>`;
      const fn = d.stack[d.stack.length - 1] || '';
      for (const v of list) v.key = (v.local ? fn + '.' : '') + v.name;
      const part = (title, vars) => (vars.length ? `<tr class="v-head"><th colspan="3">${title}</th></tr>` + vars.map(row).join('') : '');
      $('#dbg-vars').innerHTML = list.length
        ? `<table>${part(`In ${WB.esc(fn)}()`, list.filter((v) => v.local))}${part('Global and static variables', list.filter((v) => !v.local))}</table>`
        : '<p>This sketch has no variables to show here.</p>';
      d.shown = new Map([...old, ...list.map((v) => [v.key, v.text])]);
    }
    closeDebugger() {
      this.debugger = null;
      document.body.classList.remove('dbg-paused');
      if (this.code.execLine) this.code.showExec(null);
      this.syncDebugUI();
    }
    // ---------------- upload, as on a real board
    // A rough program size for the quick simulation (only used for how long the upload takes)
    sketchBytes(code) {
      const src = String(code).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').replace(/\s+/g, ' ');
      return 700 + src.length * 4 + (/\bSerial\d?\./.test(src) ? 1500 : 0) + (src.match(/#include/g) || []).length * 1500;
    }
    // "Uploading… ▓▓▓░░ 60 %" in the sketch bar before the board starts, like an upload from the
    // Arduino IDE (about 1–3 s, longer for a bigger program). Click the bar to skip it. Resolves to
    // false if the simulation was stopped meanwhile.
    uploadProgress(spec, bytes) {
      const sim = this.sim;
      if (!sim) return Promise.resolve(false);
      const box = $('#upload-progress'), bar = box.querySelector('.upl-bar > div'), pct = box.querySelector('.upl-pct');
      const ms = Math.round(1000 * WB.clamp(0.9 + bytes / 10000, 1.2, 3.5));
      sim.uploading = true;
      box.hidden = false; $('#code-pending').hidden = true; $('#btn-upload').disabled = true; $('#sketch-bar').classList.add('uploading');
      bar.style.width = '0%'; pct.textContent = '0%';
      this.log(`→ Uploading to the ${spec.label}…`, 'info');
      let skip = false;
      const onSkip = () => { skip = true; };
      box.addEventListener('click', onSkip);
      const t0 = performance.now();
      return new Promise((resolve) => {
        const tick = () => {
          const live = this.sim === sim;
          const f = skip ? 1 : Math.min(1, (performance.now() - t0) / ms);
          // a real upload writes the flash page by page: the bar moves in small steps
          const shown = Math.floor(f * 50) / 50;
          bar.style.width = (shown * 100).toFixed(0) + '%'; pct.textContent = Math.round(shown * 100) + '%';
          if (f < 1 && live) { setTimeout(tick, 40); return; }
          box.removeEventListener('click', onSkip);
          box.hidden = true; $('#btn-upload').disabled = false; $('#sketch-bar').classList.remove('uploading');
          sim.uploading = false;
          if (live) {
            sim.t0 = performance.now(); // the run time counts from when the board starts
            this.log(`✓ Done uploading (${((performance.now() - t0) / 1000).toFixed(1)} s).`, 'ok');
          }
          this.syncCodePending();
          resolve(live);
        };
        tick();
      });
    }
    // ---------------- Real ATmega mode (web/js/avr.js on avr8js; the compiler: src-tauri/src/avr.rs)
    engineFor(spec) { return spec && spec.avr && WB.Avr ? this.engine : 'quick'; }
    syncEngineUI() {
      const b = this.boardPart(), spec = b && PARTS[b.type].board;
      $('#engine-box').hidden = !(spec && spec.avr);
      this.syncDebugUI();
      $('#btn-hex').hidden = this.engine !== 'hex';
      $('#btn-hex').textContent = this.firmware ? this.firmware.name : '.hex…';
      $('#btn-hex').title = (this.firmware ? this.firmware.name + ' — click to choose another .hex file' : 'Choose the .hex file to run') + ' (Arduino IDE: Sketch → Export Compiled Binary)';
    }
    avrFqbn(spec) { return spec.layout === 'mega' ? 'arduino:avr:mega:cpu=atmega2560' : spec.layout === 'nano' ? 'arduino:avr:nano:cpu=atmega328' : 'arduino:avr:uno'; }
    // Pick a .hex file; resolves to true when one was loaded (also checked: Intel HEX, fits the chip)
    chooseHex() {
      return new Promise((resolve) => {
        const inp = document.createElement('input');
        inp.type = 'file'; inp.accept = '.hex,.ihex,text/plain';
        inp.addEventListener('cancel', () => resolve(false));
        inp.addEventListener('change', async () => {
          const f = inp.files && inp.files[0];
          if (!f) { resolve(false); return; }
          try {
            if (f.size > 2e6) throw new Error('The file is too big for a .hex file.');
            const hex = await f.text();
            const vec = WB.Avr.vectorCount(WB.Avr.parseHex(hex, 256 * 1024).prog);
            const b = this.boardPart(), spec = b && PARTS[b.type].board;
            if (spec && spec.avr) {
              const mega = spec.layout === 'mega';
              if ((mega && vec >= 26 && vec < 57) || (!mega && vec >= 57)) throw new Error(`this firmware was built for ${mega ? 'an ATmega328P (Arduino UNO R3 or Nano)' : 'an ATmega2560 (Arduino Mega 2560)'}, not for the ${spec.label}. Choose the right board in the Arduino IDE (Tools → Board) and export the .hex again.`);
            }
            this.firmware = { name: f.name, hex };
            this.syncEngineUI();
            this.toast('Loaded ' + f.name);
            resolve(true);
          } catch (e) { alert(`${f.name}: ${e.message || e}`); resolve(false); }
        });
        inp.click();
      });
    }
    // gcc's messages → the errors reportCompileError lists (line numbers of the sketch)
    gccErrors(log) {
      const all = [];
      const add = (line, message) => { if (!all.some((e) => e.line === line && e.message === message)) all.push({ line, message }); };
      for (const raw of String(log).split(/\r?\n/)) {
        let m = /sketch\.ino:(\d+):(?:\d+:)?\s*(?:fatal )?error:\s*(.*)/.exec(raw);
        if (m) { add(+m[1], m[2]); continue; }
        // the linker: a missing setup() / loop(), or a function declared but never written
        m = /undefined reference to `(setup|loop)'/.exec(raw);
        if (m) { add(0, `the sketch has no ${m[1]}() function. Every Arduino sketch needs both setup() and loop() — check the spelling (lower case) and the brackets.`); continue; }
        m = /sketch\.ino:(\d+):.*undefined reference to `([^'(]+)(\()?/.exec(raw) || /()undefined reference to `([^'(]+)(\()?/.exec(raw);
        if (m) { add(m[1] ? +m[1] : 0, `${m[2]}${m[3] ? '()' : ''} is declared but never defined (there is no code for it)`); continue; }
        m = /sketch\.ino:(\d+):.*multiple definition of `([^'(]+)/.exec(raw) || /()multiple definition of `([^'(]+)/.exec(raw);
        if (m) add(m[1] ? +m[1] : 0, `${m[2]} is defined twice`);
      }
      if (!all.length) {
        const noise = /^(Used|Using|Multiple|Not used|Sketch uses|Global variables|Error during build|exit status|collect2(\.exe)?:)/;
        const lines = String(log).split(/\r?\n/).map((l) => l.trim().replace(/(?:[A-Za-z]:)?[\\/](?:[^\s:\\/]+[\\/])+/g, '')).filter((l) => l && !noise.test(l));
        all.push({ line: 0, message: lines.slice(-3).join(' ') || 'The compiler failed.' });
      }
      return Object.assign({}, all[0], { all });
    }
    // the size report and the compiler's warnings, shown after every build (also a reused one)
    logAvrBuild(b) {
      if (b.usage) this.log(b.usage, 'info');
      for (const w of b.warnings) {
        const d = this.log(`⚠ ${w.line ? 'Line ' + w.line + ': ' : ''}${w.message}`, 'warn');
        if (w.line && d) { d.classList.add('goto'); d.title = 'Go to line ' + w.line; d.addEventListener('click', () => this.code.goToLine(w.line)); }
      }
    }
    // Compile the sketch with arduino-cli (desktop); installs the compiler on first use
    async buildAvr(spec) {
      const fqbn = this.avrFqbn(spec), code = this.code.value;
      if (this.avrBuild && this.avrBuild.code === code && this.avrBuild.fqbn === fqbn) { this.logAvrBuild(this.avrBuild); return this.avrBuild; }
      // Verify and then Run on the same code: wait for the build already running
      if (this.avrPending && this.avrPending.code === code && this.avrPending.fqbn === fqbn) return this.avrPending.promise;
      const promise = this.compileAvr(spec, code, fqbn);
      this.avrPending = { code, fqbn, promise };
      try { return await promise; } finally { if (this.avrPending && this.avrPending.promise === promise) this.avrPending = null; }
    }
    async compileAvr(spec, code, fqbn) {
      if (!WB.isDesktop) throw { message: 'Compiling needs the JumperCraft desktop app. On the web, use "Real ATmega · .hex file".' };
      const call = (cmd, args) => WB.invoke(cmd, args).catch((e) => { throw { message: String((e && e.message) || e) }; });
      if (!(await this.ensureAvrTool(call))) throw { cancelled: true };
      this.log(`Compiling for ${spec.label} with arduino-cli…`, 'info');
      const t0 = performance.now();
      let r = await call('avr_compile', { code, fqbn });
      // a library the simulator supports, missing from an older installation: offer to add it
      const miss = !r.ok && /fatal error: ([\w.]+): No such file/.exec(r.log), lib = miss && AVR_LIBS[miss[1]];
      if (lib && confirm(WB.t(`This sketch needs the "${lib}" library, which is not installed yet.\n\nDownload it now from the Arduino library site (about 20 KB)? It goes into JumperCraft's own compiler folder; your Arduino IDE is not touched.`))) {
        this.log(`Installing the ${lib} library…`, 'info');
        await call('avr_lib_install', { name: lib });
        this.log(`✓ The ${lib} library is installed.`, 'ok');
        r = await call('avr_compile', { code, fqbn });
      }
      if (!r.ok) throw this.gccErrors(r.log);
      const use = /Sketch uses (\d+) bytes \((\d+)%\)/.exec(r.log), ram = /Global variables use (\d+) bytes \((\d+)%\)/.exec(r.log);
      const warnings = [];
      for (const line of r.log.split(/\r?\n/)) {
        const m = /sketch\.ino:(\d+):(?:\d+:)?\s*warning:\s*(.*)/.exec(line);
        if (m && !warnings.some((w) => w.line === +m[1] && w.message === m[2])) warnings.push({ line: +m[1], message: m[2] });
      }
      const usage = use ? `   ${(+use[1]).toLocaleString('en-US')} bytes of flash (${use[2]} %)${ram ? `, ${(+ram[1]).toLocaleString('en-US')} bytes of RAM (${ram[2]} %)` : ''} · compiled in ${((performance.now() - t0) / 1000).toFixed(1)} s` : '';
      const build = { code, fqbn, hex: r.hex, usage, warnings };
      this.avrBuild = build;
      this.logAvrBuild(build);
      return build;
    }
    // First use: ask, then download arduino-cli and the AVR boards with a progress window
    async ensureAvrTool(call) {
      const st = await call('avr_tool_status');
      if (st.installed) return true;
      const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
      const body = $('#modal-body'), dlg = $('#modal');
      body.innerHTML = `<h2>Install the Arduino compiler</h2>
        <p>Real ATmega mode compiles your sketch with the official Arduino compiler, <b>arduino-cli ${esc(st.version)}</b>, and runs the result on an emulated ATmega chip.</p>
        <p class="muted small">JumperCraft downloads it once from GitHub (checked against its SHA-256 checksum), then the Arduino AVR boards with the AVR-GCC compiler and the Servo and I2C LCD libraries: about 90 MB to download, about 370 MB on disk, in<br><code>${esc(st.dir)}</code><br>Your Arduino IDE and its libraries are not touched. It takes a minute or more, depending on your connection.</p>
        <div class="avr-progress" hidden><div class="up-bar"><div style="width:0%"></div></div><p class="muted small avr-msg"></p></div>
        <div class="share-row" style="justify-content:flex-end"><button data-avr="cancel">Cancel</button><button class="primary" data-avr="go">Download and install</button></div>`;
      dlg.classList.remove('help', 'wide');
      if (!dlg.open) dlg.showModal();
      const go = await new Promise((resolve) => {
        body.querySelector('[data-avr="go"]').addEventListener('click', () => resolve(true));
        body.querySelector('[data-avr="cancel"]').addEventListener('click', () => resolve(false));
        dlg.addEventListener('close', () => resolve(false), { once: true });
      });
      if (!go) { if (dlg.open) dlg.close(); this.log('Real ATmega mode needs the Arduino compiler: not installed (choose "Quick simulation" or a .hex file instead).', 'warn'); return false; }
      body.querySelector('.avr-progress').hidden = false;
      body.querySelector('[data-avr="go"]').disabled = true;
      body.querySelector('[data-avr="cancel"]').textContent = 'Hide';
      const bar = body.querySelector('.up-bar > div'), msg = body.querySelector('.avr-msg');
      const ev = window.__TAURI__.event;
      const un = [];
      const ok = await new Promise((resolve) => {
        body.querySelector('[data-avr="cancel"]').onclick = () => dlg.close();
        ev.listen('avr-tool-progress', (e) => {
          const p = e.payload;
          msg.textContent = p.text + (p.total ? ` ${(p.done / 1048576).toFixed(1)} of ${(p.total / 1048576).toFixed(1)} MB` : '');
          bar.style.width = (p.total ? Math.round((100 * p.done) / p.total) : 100) + '%';
          bar.style.opacity = p.total ? '1' : '.5';
        }).then((f) => un.push(f));
        ev.listen('avr-tool-done', (e) => resolve(e.payload)).then((f) => un.push(f));
        WB.invoke('avr_tool_install').catch((e) => resolve({ ok: false, error: String(e) }));
      });
      un.forEach((f) => f());
      if (!ok.ok) {
        msg.textContent = '✗ ' + ok.error;
        if (!dlg.open) dlg.showModal();
        this.log('✗ Installing the Arduino compiler failed: ' + ok.error, 'error');
        return false;
      }
      if (dlg.open) dlg.close();
      this.log('✓ The Arduino compiler is installed.', 'ok');
      return true;
    }
    async startAvr(b, spec) {
      const sim = this.sim;
      if (this.code.breakpoints.size) this.log('Breakpoints and stepping work in the Quick simulation; Real ATmega mode runs without them.', 'info');
      // stands in for the runner while compiling (the app reads these)
      const wait = (this.runtime = { started: false, running: false, stop() {}, millis: () => 0, warnOnce() {}, onSolved() {}, serialInput() {} });
      let hex, source;
      try {
        if (this.engine === 'hex') {
          if (!this.firmware && (!navigator.userActivation || navigator.userActivation.isActive)) { this.toast('Choose the .hex file to run'); await this.chooseHex(); }
          if (!this.firmware) { this.log('No .hex file chosen — the simulation stopped. Choose one with the .hex… button above the sketch (Arduino IDE: Sketch → Export Compiled Binary makes one).', 'warn'); if (this.sim === sim) this.stopSim(); return; }
          hex = this.firmware.hex; source = this.firmware.name;
          this.runCode = undefined;
        } else {
          this.runCode = this.code.value;
          hex = (await this.buildAvr(spec)).hex; source = 'sketch';
          this.log(`✓ Sketch compiled for the ${spec.label} — no errors.`, 'ok');
          const st = $('#code-status'); st.className = 'ok'; st.textContent = '✓ No errors'; st.title = '';
        }
        if (this.sim !== sim || this.runtime !== wait) return;
        const rt = new WB.Avr.AvrRunner(this, b, spec, hex, source);
        if (!(await this.uploadProgress(spec, WB.Avr.parseHex(hex, rt.chip.flash).used)) || this.runtime !== wait) return;
        this.runtime = rt;
        this.log(`▶ Running ${source === 'sketch' ? 'the compiled sketch' : source} on an emulated ${rt.chip.name} (${spec.label}, 16 MHz) · circuit solver: ${WB.Native.kind}.`, 'ok');
        rt.start();
      } catch (err) {
        if (this.sim !== sim) return;
        if (err && err.cancelled) { /* already reported */ } else if (err && (err.all || err.line !== undefined)) this.reportCompileError(err);
        else this.log(`✗ ${err && err.message ? err.message : err}`, 'error');
        this.stopSim();
      }
    }
    stopSim() {
      WB.Flow.stop();
      if (this.runtime) this.runtime.stop();
      this.flushSerial(); // what the sketch printed last
      this.closeDebugger();
      this.runtime = null;
      this.sim = null;
      this.results = null;
      this.transient = {};
      WB.Sound.stopAll();
      WB.Sound.micStop();
      this.clearWarnings();
      this.setRunUI(false);
      this.syncCodePending();
      WB.Plotter.requestDraw();
      this.editor.render();
    }
    onRuntimeError(e) {
      const line = WB.Sketch.errorLine(e, this.sketchUrl);
      let msg = e && e.message ? e.message : String(e);
      if (/is not defined/.test(msg)) msg += ' (unsupported library or a typo?)';
      this.log(`✗ Runtime error${line ? ' on line ' + line : ''}: ${msg}`, 'error');
      if (line) this.code.showError(line);
      if (this.runtime) this.runtime.running = false;
      this.closeDebugger();
    }
    setRunUI(on) {
      const b = $('#btn-run');
      b.innerHTML = on ? '■ <span class="lbl-long">Stop simulation</span><span class="lbl-short">Stop</span>' : '▶ <span class="lbl-long">Start simulation</span><span class="lbl-short">Run</span>';
      b.classList.toggle('stop', on);
      document.body.classList.toggle('simulating', on);
      $('#sim-time').textContent = on ? 'Running' : 'Stopped';
      if (this.editor.drawing) this.editor.cancelDraw();
      this.editor.hideMenu();
      this.refreshInspector();
      this.refreshPropDialog();
    }
  }

  // the new-sketch template of the Arduino IDE
  WB.DEFAULT_CODE = `void setup() {
  // put your setup code here, to run once:

}

void loop() {
  // put your main code here, to run repeatedly:

}
`;

  window.addEventListener('DOMContentLoaded', () => { WB.app = new App(); });
})(window.WB);
