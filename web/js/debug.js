'use strict';
// Sketch debugger for the quick simulation: breakpoints, pause / continue, step, and the values
// of the variables.
//
// The translated sketch gets a check in front of every statement:
//     if(__dbg(12,()=>({i:()=>i})))await __dbg.hit();
// __dbg() remembers where the sketch is and says whether to stop there (breakpoint, step, pause
// button); hit() waits until the user continues. The line structure stays as it was, so runtime
// errors still point to the right sketch line.
(function (WB) {
  // ------------------------------------------------------------------ adding the checks
  // code: translated sketch (strings still \u0003n\u0003 placeholders, loops already have braces).
  // types: variable name -> C++ type; only these names are shown (no #define or enum constants).
  // Returns { code, hooks: [{ line, fn }], globals: [names] }; throws when it can't follow the code.
  function instrument(code, types) {
    const ins = [];      // { pos, text }
    const hooks = [];
    const globals = [];
    const known = (n) => Object.prototype.hasOwnProperty.call(types, n);
    const starts = [0];
    for (let i = 0; i < code.length; i++) if (code[i] === '\n') starts.push(i + 1);
    const lineAt = (pos) => { let a = 0, b = starts.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (starts[m] <= pos) a = m; else b = m - 1; } return a + 1; };
    const ws = (k) => { while (k < code.length && /\s/.test(code[k])) k++; return k; };
    const word = (k) => { const m = /^[A-Za-z_$][\w$]*/.exec(code.slice(k, k + 40)); return m ? m[0] : ''; };
    const fail = () => { throw new Error('debugger: unexpected code'); };
    const closing = (k) => { // k at ( [ or { -> index after its partner
      let d = 0;
      for (; k < code.length; k++) {
        if ('([{'.includes(code[k])) d++;
        else if (')]}'.includes(code[k]) && --d === 0) return k + 1;
      }
      return fail();
    };
    const toSemi = (k) => {
      for (; k < code.length; k++) {
        if ('([{'.includes(code[k])) k = closing(k) - 1;
        else if (code[k] === ';') return k;
        else if (code[k] === '}') break;
      }
      return fail();
    };
    // names declared by "let a = 1, b = 2" or "let x of list"
    const declared = (text) => {
      const out = [];
      let d = 0, cur = '';
      for (const c of text + ',') {
        if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--;
        if (c === ',' && d === 0) { const m = /^\s*([A-Za-z_$][\w$]*)/.exec(cur); if (m && known(m[1])) out.push(m[1]); cur = ''; } else cur += c;
      }
      return out;
    };
    let fn = '';
    const hook = (pos, scope) => {
      const names = [...new Set(scope)];
      hooks.push({ line: lineAt(pos), fn });
      return `if(__dbg(${hooks.length - 1},()=>({${names.map((n) => n + ':()=>' + n).join(',')}})))await __dbg.hit();`;
    };
    // One statement at k; returns the index after it. In a block the check goes in front of it, a
    // single statement after if / else gets its own braces.
    function statement(k, scope, inBlock) {
      k = ws(k);
      if (code[k] === '{') return block(k, scope);
      if (code[k] === ';') return k + 1;
      const w = word(k);
      if (w === 'case' || w === 'default') {
        for (; k < code.length; k++) { if ('([{'.includes(code[k])) k = closing(k) - 1; else if (code[k] === ':') return k + 1; }
        return fail();
      }
      if (code.startsWith('await __tick();', k)) {
        const e = k + 15;
        if (code[ws(e)] === '}') ins.push({ pos: e, text: hook(e, scope) }); // empty loop: while (!ready);
        return e;
      }
      if (w === 'else') return fail();
      const text = hook(k, scope);
      ins.push({ pos: k, text: inBlock ? text : '{' + text });
      let e;
      if (w === 'if') {
        e = statement(closing(ws(k + 2)), scope, false);
        const n = ws(e);
        if (word(n) === 'else') e = statement(n + 4, scope, false);
      } else if (w === 'for' || w === 'while') {
        const p = ws(k + w.length), q = closing(p);
        const m = w === 'for' && /^\s*(?:let|const)\s/.exec(code.slice(p + 1, q));
        let inner = scope;
        if (m) { const head = code.slice(p + 1 + m[0].length, q - 1), semi = head.indexOf(';'); inner = scope.concat(declared(semi < 0 ? head : head.slice(0, semi))); }
        e = statement(q, inner, false);
      } else if (w === 'do') {
        e = ws(statement(k + 2, scope, false));
        if (word(e) !== 'while') fail();
        e = toSemi(e) + 1;
      } else if (w === 'switch') e = block(ws(closing(ws(k + 6))), scope);
      else {
        e = toSemi(k) + 1;
        if (w === 'let' || w === 'const') for (const n of declared(code.slice(k + w.length, e - 1))) scope.push(n);
      }
      if (!inBlock) ins.push({ pos: e, text: '}' });
      return e;
    }
    function block(k, outer) {
      if (code[k] !== '{') fail();
      const scope = outer.slice();
      k++;
      for (;;) {
        k = ws(k);
        if (k >= code.length) fail();
        if (code[k] === '}') return k + 1;
        k = statement(k, scope, true);
      }
    }
    for (let k = ws(0); k < code.length; k = ws(k)) {
      if (code[k] === ';') { k++; continue; }
      const m = /^async function ([\w$]+)\(/.exec(code.slice(k, k + 200));
      if (m) {
        const p = k + m[0].length - 1, q = closing(p), b = ws(q);
        fn = m[1].replace(/__o\d+$/, ''); // (an overloaded function: its name in the sketch)
        ins.push({ pos: b + 1, text: `__dbg.enter("${fn}");try{` });
        const e = block(b, declared(code.slice(p + 1, q - 1)));
        ins.push({ pos: e - 1, text: '}finally{__dbg.leave();}' });
        k = e;
        continue;
      }
      const w = word(k), e = toSemi(k) + 1;
      if (w === 'let' || w === 'const') globals.push(...declared(code.slice(k + w.length, e - 1)));
      k = e;
    }
    // insert from the end; at the same position the later insertion goes after the earlier one
    let out = '', last = 0;
    ins.map((x, i) => ({ ...x, i })).sort((a, b) => a.pos - b.pos || a.i - b.i).forEach((x) => { out += code.slice(last, x.pos) + x.text; last = x.pos; });
    return { code: out + code.slice(last), hooks, globals: [...new Set(globals)] };
  }

  // ------------------------------------------------------------------ running
  // One per run. `fn` is the __dbg function the sketch calls.
  class Debugger {
    constructor(app, rt, info, stopToken) {
      this.app = app; this.rt = rt;
      this.hooks = info.hooks; this.types = info.types; this.globals = null;
      this.bps = new Set();   // hook ids with a breakpoint
      this.stack = [];        // names of the functions running now
      this.id = -1; this.scope = null;
      this.want = false;      // pause button
      this.mode = null;       // 'over' | 'into' | 'out' while stepping
      this.paused = false;
      this.armed = false;     // anything to look for?
      const fn = (id, scope) => { this.id = id; this.scope = scope; return this.armed && this.check(id); };
      fn.hit = () => this.hit();
      fn.enter = (name) => { this.stack.push(name); };
      fn.leave = () => { this.stack.pop(); };
      this.fn = fn;
      this.stopToken = stopToken;
    }
    get line() { return this.id >= 0 ? this.hooks[this.id].line : 0; }
    arm() { this.armed = this.want || !!this.mode || this.bps.size > 0; }
    // the line a breakpoint really stops at: the first line with a statement from there on
    snap(line) {
      let best = 0;
      for (const h of this.hooks) if (h.line >= line && (!best || h.line < best)) best = h.line;
      return best;
    }
    setBreakpoints(lines) {
      this.bps = new Set();
      for (const l of lines) { const i = this.hooks.findIndex((h) => h.line === l); if (i >= 0) this.bps.add(i); }
      this.arm();
    }
    check(id) {
      if (this.want || this.bps.has(id)) return true;
      const s = this.from;
      if (!this.mode || (this.rt.inIsr && !s.isr)) return false; // don't step into interrupts
      const d = this.stack.length, line = this.hooks[id].line;
      if (this.mode === 'out') return d < s.depth;
      if (this.mode === 'over' && d > s.depth) return false;
      return d !== s.depth || line !== s.line || id <= s.id; // not twice on one line, except in a loop
    }
    // The sketch waits here until Continue or a step. The clock (millis) and the circuit stand still.
    async hit(inDelay) {
      if (!this.rt.running) throw this.stopToken;
      this.want = false; this.mode = null; this.arm();
      this.paused = true;
      this.inDelay = !!inDelay; // paused in the middle of a delay()
      this.app.onDebugPause(this);
      await new Promise((r) => { this.release = r; });
      if (!this.rt.running) throw this.stopToken;
    }
    resume(mode) {
      if (!this.paused) return;
      this.paused = false;
      this.mode = mode || null;
      this.from = { id: this.id, line: this.line, depth: this.stack.length, isr: this.rt.inIsr };
      this.arm();
      this.release();
    }
    pause() { if (!this.paused) { this.want = true; this.arm(); } }
    stop() { if (this.release) this.release(); }
    // [{ name, type, text, local }] — locals first (a local hides a global with the same name)
    variables() {
      const out = [], seen = new Set();
      const add = (obj, local) => {
        for (const n of Object.keys(obj || {})) {
          if (seen.has(n)) continue;
          let v;
          try { v = obj[n](); } catch (e) { continue; } // declared further down, not yet there
          const type = this.types[n] || '';
          const text = show(v, type);
          if (text === null) continue;
          seen.add(n);
          out.push({ name: plainName(n), type, text, local });
        }
      };
      add(this.scope && this.scope(), true);
      add(this.globals && this.globals(), false);
      return out;
    }
  }

  // a value as C++ would write it; null: not shown (Servo, LiquidCrystal and other objects)
  const plainName = (n) => n.replace(/__(?:s\d+|j)$/, ''); // a static local's name in the sketch
  function show(v, type) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const d = Object.getOwnPropertyDescriptor(v, 'v');
      if (d && d.get) return show(v.v, type); // reference parameter (int &x)
      if (!ArrayBuffer.isView(v)) return null;
    }
    if (v === undefined || v === null || typeof v === 'function') return null;
    if (typeof v === 'object') {
      const a = Array.from(v);
      if (a.length && /\bchar\b/.test(type) && a.every((x) => typeof x === 'string')) {
        const t = a.join(''), z = t.indexOf('\0');
        return JSON.stringify(z < 0 ? t : t.slice(0, z));
      }
      const parts = a.slice(0, 24).map((x) => { const t = show(x, type.replace(/\[.*$/, '')); return t === null ? '…' : t; });
      return '{' + parts.join(', ') + (a.length > 24 ? `, … ${a.length} in all` : '') + '}';
    }
    if (/\bbool(ean)?\b/.test(type)) return v ? 'true' : 'false';
    if (typeof v === 'string') {
      if (/\bchar\b/.test(type)) return `'${v === '\0' ? '\\0' : v === '\n' ? '\\n' : v}' (${v.charCodeAt(0) || 0})`;
      return JSON.stringify(v);
    }
    if (typeof v === 'number' && /\b(float|double)\b/.test(type)) return Number.isInteger(v) && Math.abs(v) < 1e7 ? v.toFixed(1) : String(+v.toPrecision(7));
    return String(v);
  }

  WB.Debug = { instrument, Debugger, show };
})(window.WB);
