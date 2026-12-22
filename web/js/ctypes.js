'use strict';
// Two helpers of the sketch translator (sketch.js):
//   preprocess()  #if / #ifdef / #ifndef / #elif / #else / #endif / #undef, before anything else
//   arith()       C's types in expressions: results wrap to the width of their type, unsigned stays
//                 unsigned, int / int truncates, chars count as their code, sizeof, overloads.
// Both keep the line structure, so errors still point to the right sketch line.
(function (WB) {
  // ------------------------------------------------------------------ preprocessor
  // The macros the Arduino core defines for a board (for #ifdef ESP32, #if defined(__AVR__) …)
  function boardMacros(b) {
    const M = { ARDUINO: '10819', __cplusplus: '201703' };
    const on = (...names) => { for (const n of names) M[n] = '1'; };
    if (!b) return M;
    if (b.avr) {
      on('__AVR__', 'ARDUINO_ARCH_AVR');
      if (b.layout === 'mega') on('__AVR_ATmega2560__', 'ARDUINO_AVR_MEGA2560');
      else on('__AVR_ATmega328P__', b.layout === 'nano' ? 'ARDUINO_AVR_NANO' : 'ARDUINO_AVR_UNO');
      M.F_CPU = '16000000';
    } else if (b.esp32) {
      on('ESP32', 'ARDUINO_ARCH_ESP32', 'ESP_PLATFORM', b.chip === 'ESP32-S3' || b.cyd7 ? 'CONFIG_IDF_TARGET_ESP32S3' : b.chip === 'ESP32-C3' ? 'CONFIG_IDF_TARGET_ESP32C3' : 'CONFIG_IDF_TARGET_ESP32');
      M.ESP_ARDUINO_VERSION_MAJOR = '3';
    } else if (b.layout === 'pico') on('ARDUINO_ARCH_RP2040', 'PICO_RP2040', 'ARDUINO_RASPBERRY_PI_PICO');
    else if (/R4/.test(b.short)) on('ARDUINO_ARCH_RENESAS', 'ARDUINO_ARCH_RENESAS_UNO', /WiFi/.test(b.short) ? 'ARDUINO_UNOR4_WIFI' : 'ARDUINO_UNOR4_MINIMA');
    else if (/UNO Q/.test(b.short)) on('ARDUINO_ARCH_ZEPHYR', 'ARDUINO_UNO_Q');
    return M;
  }

  // The value of an #if expression (a small evaluator; an unknown name counts as 0, as in C)
  function ifValue(text, macros) {
    text = text.replace(/\bdefined\s*(?:\(\s*([A-Za-z_]\w*)\s*\)|([A-Za-z_]\w*))/g, (m, a, b) => (macros.has(a || b) ? ' 1 ' : ' 0 '));
    for (let i = 0; i < 20 && /[A-Za-z_]\w*/.test(text.replace(/\b0[xXbB][0-9a-fA-F]+|\b\d+[uUlL]*/g, '')); i++) {
      text = text.replace(/(?<![\w.])[A-Za-z_]\w*/g, (n) => (n === 'true' ? '1' : n === 'false' || !macros.has(n) ? '0' : ` (${macros.get(n) || '0'}) `));
    }
    const toks = text.match(/0[xX][0-9a-fA-F]+|0[bB][01]+|\d+|\|\||&&|[=!<>]=|<<|>>|[-+*/%<>!~&|^()?:]|\S/g) || [];
    let i = 0;
    const PREC = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];
    const bad = () => { throw new Error('bad #if'); };
    const unary = () => {
      const t = toks[i++];
      if (t === '!') return unary() ? 0 : 1;
      if (t === '-') return -unary();
      if (t === '+') return unary();
      if (t === '~') return ~unary();
      if (t === '(') { const v = tern(); if (toks[i++] !== ')') bad(); return v; }
      if (t === undefined || !/^\d/.test(t)) return bad();
      while (/^[uUlL]+$/.test(toks[i] || '')) i++;
      return Number(t);
    };
    const bin = (lvl) => {
      if (lvl === PREC.length) return unary();
      let a = bin(lvl + 1);
      while (PREC[lvl].includes(toks[i])) {
        const op = toks[i++], b = bin(lvl + 1);
        a = { '||': () => +(!!a || !!b), '&&': () => +(!!a && !!b), '|': () => a | b, '^': () => a ^ b, '&': () => a & b, '==': () => +(a === b), '!=': () => +(a !== b), '<': () => +(a < b), '>': () => +(a > b),
          '<=': () => +(a <= b), '>=': () => +(a >= b), '<<': () => a << b, '>>': () => a >> b, '+': () => a + b, '-': () => a - b, '*': () => a * b, '/': () => (b ? Math.trunc(a / b) : bad()), '%': () => (b ? a % b : bad()) }[op]();
      }
      return a;
    };
    const tern = () => { const c = bin(0); if (toks[i] !== '?') return c; i++; const a = tern(); if (toks[i++] !== ':') bad(); const b = tern(); return c ? a : b; };
    const v = tern();
    if (i < toks.length) bad();
    return v;
  }

  // Lines in a part that is switched off become empty. Returns { code, errors: [{ line, message, hint }] }.
  function preprocess(code, board) {
    if (!/^[ \t]*#/m.test(code)) return { code, errors: [] };
    const macros = new Map(Object.entries(boardMacros(board)));
    const errors = [], stack = [], out = [];
    const lines = code.split('\n');
    const live = () => stack.every((s) => s.on);
    for (let i = 0; i < lines.length; i++) {
      let t = lines[i].trim();
      if (!t.startsWith('#')) { out.push(live() ? lines[i] : ''); continue; }
      const no = i + 1;
      let blank = 0;
      while (t.endsWith('\\') && i + 1 < lines.length) { t = t.slice(0, -1).trimEnd() + ' ' + lines[++i].trim(); blank++; } // continued on the next line
      const m = /^#\s*([a-z]*)\s*([\s\S]*)$/.exec(t), dir = m ? m[1] : '', arg = m ? m[2].trim() : '';
      const err = (message, hint) => errors.push({ line: no, message, hint });
      const cond = () => {
        if (!arg) { err(`#${dir} with no expression`, `Write what to test, e.g.  #${dir} DEBUG`); return false; }
        try { return !!ifValue(arg, macros); } catch (e) { err(`#${dir}: this expression can't be evaluated`, 'Use numbers, #defined names, defined(NAME) and the operators == != < > && || !.'); return false; }
      };
      const name = (/^[A-Za-z_]\w*/.exec(arg) || [''])[0];
      let keep = '';
      if (dir === 'if' || dir === 'ifdef' || dir === 'ifndef') {
        const outer = live();
        if (dir !== 'if' && !name) err(`#${dir} with no macro name`, `Write the name to test, e.g.  #${dir} DEBUG`);
        const on = outer && (dir === 'if' ? cond() : dir === 'ifdef' ? macros.has(name) : !macros.has(name));
        stack.push({ on, done: on || !outer, line: no, dir });
      } else if (dir === 'elif' || dir === 'else') {
        const s = stack[stack.length - 1];
        if (!s) err(`#${dir} without #if`, 'Remove it, or add the missing #if / #ifdef above.');
        else if (s.els) err(`#${dir} after #else`, 'An #if has only one #else, and it comes last.');
        else {
          s.on = !s.done && (dir === 'else' || cond());
          if (s.on) s.done = true;
          if (dir === 'else') s.els = true;
        }
      } else if (dir === 'endif') {
        if (!stack.pop()) err('#endif without #if', 'Remove it, or add the missing #if / #ifdef above.');
      } else if (live()) {
        const d = dir === 'define' && /^([A-Za-z_]\w*)(\([^)]*\))?\s*([\s\S]*)$/.exec(arg);
        if (d) macros.set(d[1], d[2] ? '' : d[3].replace(/;+\s*$/, ''));
        if (dir === 'undef') macros.delete(name);
        else if (dir === 'error') err(`#error ${arg}`, 'The sketch itself stops the compilation here (#error).');
        else keep = blank ? t : lines[i];
      }
      out.push(keep);
      for (; blank > 0; blank--) out.push('');
    }
    for (const s of stack) errors.push({ line: s.line, message: `unterminated #${s.dir}`, hint: 'Add the missing #endif.' });
    return { code: out.join('\n'), errors };
  }

  // ------------------------------------------------------------------ types
  // A type is an object: { i: bits, u: unsigned, lo, hi } for integers (lo … hi: the values it can
  // have here; ch: a char, kept as a 1-character string; bl: a bool), { f: 1 } float, { s: 1 }
  // String, { c: 1 } text (const char *), { arr: element type, n: dimensions, ptr } an array.
  // null: not known. Then nothing is changed.
  const I = (i, u, lo, hi, x) => ({ i, u: !!u, lo: lo === undefined ? (u ? 0 : -(2 ** (i - 1))) : lo, hi: hi === undefined ? (u ? 2 ** i - 1 : 2 ** (i - 1) - 1) : hi, ...x });
  const FLOAT = { f: 1 }, STR = { s: 1 }, TEXT = { c: 1 }, BOOL = I(8, false, 0, 1, { bl: 1 }), CHAR = I(8, false, -128, 255, { ch: 1 });
  const KEYWORD = new Set('return let const async function if while for switch case default else do break continue new of in typeof await'.split(' '));
  const PREC = { '||': 1, '&&': 2, '|': 3, '^': 4, '&': 5, '==': 6, '!=': 6, '<': 7, '>': 7, '<=': 7, '>=': 7, '<<': 8, '>>': 8, '+': 9, '-': 9, '*': 10, '/': 10, '%': 10 };
  const ASSIGN = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=']);
  const TOKEN = /0[xX][0-9a-fA-F]+[uUlL]*|0[bB][01]+[uUlL]*|(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?[fFuUlL]*|[A-Za-z_$][\w$]*|\u0003\d+\u0003|\u0004[^\u0004]*\u0004|\.\.\.|<<=|>>=|=>|->|::|\+\+|--|&&|\|\||[=!<>]=|[-+*/%&|^]=|<<|>>|[\s\S]/y;
  const FLOAT_FN = new Set('sqrt pow sin cos tan asin acos atan atan2 exp log log10 fmod fabs floor ceil trunc atof float double degrees radians'.split(' '));
  const METHOD = { length: 'len', indexOf: 'int', lastIndexOf: 'int', available: 'int', compareTo: 'int', toInt: 's32', parseInt: 's32', toFloat: 'f', toDouble: 'f', parseFloat: 'f', substring: 's', readString: 's', readStringUntil: 's', charAt: 'char', c_str: 'c',
    equals: 'bool', equalsIgnoreCase: 'bool', startsWith: 'bool', endsWith: 'bool', isEmpty: 'bool' };

  // env: { vars: Map name -> Set of type descriptions, fnRet, overloads, defs, enums, lits, avr,
  //        isFloatText(text), warn(line, message) }
  function arith(code, env) {
    const INT = env.avr ? 16 : 32;
    const kindT = (k) => {
      switch (k) {
        case 'u8': return I(8, 1); case 's8': return I(8); case 'u16': return I(16, 1); case 's16': return I(16);
        case 'uint': return I(INT, 1); case 'int': return I(INT); case 'u32': return I(32, 1); case 's32': return I(32); case 'i64': return I(64);
        case 'bool': return BOOL; case 'char': return CHAR; case 'float': return FLOAT; case 'double': return { f: 1, dbl: 1 }; case 'str': return STR; case 'text': return TEXT;
        default: return null;
      }
    };
    const codeT = (c) => kindT({ 1: 'u8', 2: 's8', 3: 'u16', 4: 's16', 5: 'uint', 6: 'int', 7: 'u32', 8: 's32', 9: 'i64', 10: 'bool' }[c]);
    const norm = (c) => (c === 5 ? (INT === 16 ? 3 : 7) : c === 6 ? (INT === 16 ? 4 : 8) : c);
    // "A2:int" = an int array with 2 dimensions, "P:int" = an array parameter or pointer
    const descT = (d) => {
      const m = /^(A(\d)|P):(.*)$/.exec(d);
      return m ? { arr: kindT(m[3]) || { unknown: 1 }, n: m[2] ? +m[2] : 1, ptr: !m[2], kind: m[3] } : kindT(d);
    };
    const promote = (t) => (t.i < INT ? I(INT, false, t.lo, t.hi) : I(t.i, t.u, t.lo, t.hi));
    const common = (a, b) => { // the usual arithmetic conversions of C
      a = promote(a); b = promote(b);
      const i = Math.max(a.i, b.i);
      return { i, u: (a.i === i && a.u) || (b.i === i && b.u) };
    };
    const wcode = (K) => (K.i === 16 ? (K.u ? 3 : 4) : K.i === 32 ? (K.u ? 7 : 8) : 0);
    const fits = (K, lo, hi) => { const r = I(K.i, K.u); return lo >= r.lo && hi <= r.hi; };

    // ---- tokens: { t: text, w: white space before it, p: position }
    const toks = [];
    for (let p = 0, w = ''; p < code.length;) {
      TOKEN.lastIndex = p;
      const t = TOKEN.exec(code)[0];
      if (/^\s$/.test(t)) w += t;
      else { toks.push({ t, w, p }); w = ''; }
      p += t.length;
      if (p >= code.length && w) toks.push({ t: '', w, p });
    }
    let i = 0;
    const peek = () => (i < toks.length ? toks[i].t : undefined);
    const peek2 = () => (i + 1 < toks.length ? toks[i + 1].t : undefined);
    const fail = () => { throw new Error('arith: unexpected code'); };
    const lineOf = (p) => WB.countNL(code.slice(0, p)) + 1;
    const lead = (s) => /^\s*/.exec(s)[0];
    const around = (pre, s, post) => { const l = lead(s); return l + pre + s.slice(l.length) + post; };
    const N = (t, k, x) => ({ t, k: k || null, ...x });
    const cc = (n) => (n.k && n.k.ch ? N(around('__cc(', n.t, ')'), I(INT, false, n.k.lo, n.k.hi)) : n);
    const isInt = (n) => !!(n.k && n.k.i);
    // the value as type K: only marked when it can be outside K's range
    const wrap = (t, K, lo, hi, p) => {
      const c = wcode(K);
      if (!c || fits(K, lo, hi)) return N(t, I(K.i, K.u, lo, hi));
      if (lo === hi && !K.u && p !== undefined) env.warn(lineOf(p), `integer overflow in expression '${t.trim().replace(/\s+/g, ' ')}': ${lo} does not fit in ${K.i === 16 ? `an int on this board (−32768 to 32767). Add L to a number (e.g. 1000L) to calculate with long` : 'a 32-bit integer'}.`);
      const one = lo === hi ? (() => { const m = 2 ** K.i, v = ((lo % m) + m) % m; return K.u || v < m / 2 ? v : v - m; })() : undefined;
      return N(around('__w(', t, `, ${c})`), one !== undefined ? I(K.i, K.u, one, one) : I(K.i, K.u), { raw: t, wc: c });
    };
    const toU = (n, K) => (n.k.lo < 0 && K.u && wcode(K) ? N(around('__w(', n.t, `, ${wcode(K)})`), I(K.i, true)) : n);

    // the variables declared so far, block by block; a declaration is marked \u0004type\u0004name
    let scopes = [new Map()];
    const scoped = (name) => { for (let k = scopes.length - 1; k >= 0; k--) if (scopes[k].has(name)) return scopes[k].get(name); return null; };
    function varT(name) {
      const own = scoped(name);
      if (own) return descT(own);
      const d = env.vars.get(name);
      if (d) { if (d.size !== 1) return null; return descT([...d][0]); }
      if (env.enums.has(name)) return I(INT);
      if (env.defs.has(name)) {
        const text = env.defs.get(name);
        env.defs.set(name, ''); // (a macro that uses itself)
        let k = null;
        if (text) { try { const r = arith('(' + text + ')', { ...env, warn() {}, one: true }); k = r; } catch (e) { k = null; } }
        env.defs.set(name, text);
        return k;
      }
      if (/^(true|false)$/.test(name)) return BOOL;
      if (/^(HIGH|LOW)$/.test(name)) return I(INT, false, 0, 1);
      if (/^(A\d+|LED_BUILTIN|SDA|SCL|INPUT|OUTPUT|INPUT_PULLUP|INPUT_PULLDOWN|RISING|FALLING|CHANGE)$/.test(name)) return I(INT, false, 0, 255);
      if (/^(PI|HALF_PI|TWO_PI|DEG_TO_RAD|RAD_TO_DEG|EULER)$/.test(name)) return FLOAT;
      if (/^B[01]{1,8}$/.test(name)) { const v = parseInt(name.slice(1), 2); return I(INT, false, v, v); }
      return null;
    }
    function numT(t) {
      const hex = /^0[xXbB]/.test(t);
      if (!hex && /[.eE]|[fF]$/.test(t)) return FLOAT;
      const suf = (/[uUlL]*$/.exec(t) || [''])[0].toLowerCase(), body = t.slice(0, t.length - suf.length);
      const v = /^0\d+$/.test(body) ? parseInt(body, 8) : Number(body);
      const u = suf.includes('u'), l = suf.replace('u', '').length;
      for (const b of [INT, 32, 64]) {
        if ((l >= 1 && b < 32) || (l === 2 && b < 64)) continue;
        if (!u && v <= 2 ** (b - 1) - 1) return I(b, false, v, v);
        if ((u || hex) && v <= 2 ** b - 1) return I(b, true, v, v);
      }
      return I(64, u, v, v);
    }
    const apiT = (name, args) => {
      const a = args.map((x) => x.k);
      if (FLOAT_FN.has(name)) return FLOAT;
      switch (name) {
        case 'millis': case 'micros': case 'pulseIn': case 'pulseInLong': case 'bit': case 'analogReadMilliVolts': return I(32, 1);
        case 'analogRead': return I(INT, false, 0, env.avr ? 1023 : 65535);
        case 'digitalRead': case 'bitRead': return I(INT, false, 0, 1);
        case 'map': case 'random': case 'atol': case 'long': case '__i': return I(32);
        case 'round': return env.avr ? I(32) : FLOAT;
        case 'int': case 'atoi': case 'strcmp': case 'strncmp': case '__cc': case '__div': return I(INT);
        case 'strlen': return I(INT, true, 0, 32767);
        case 'lowByte': case 'highByte': case 'byte': return I(8, 1);
        case 'word': return I(16, 1);
        case 'char': case '__chr': return CHAR;
        case 'bool': case 'boolean': case 'isDigit': case 'isAlpha': case 'isAlphaNumeric': case 'isSpace': case 'isUpperCase': case 'isLowerCase': return BOOL;
        case 'String': return STR;
        case 'min': case 'max': case 'constrain': case 'abs': {
          if (!a.length || a.some((k) => !k || !(k.i || k.f) || k.ch)) return null;
          if (a.some((k) => k.f)) return FLOAT;
          const K = a.reduce(common, a[0]);
          if (K.u && a.some((k) => k.lo < 0)) return null;
          const lo = Math.min(...a.map((k) => k.lo)), hi = Math.max(...a.map((k) => k.hi));
          return name === 'abs' ? I(K.i, K.u, 0, Math.max(Math.abs(lo), Math.abs(hi))) : I(K.i, K.u, lo, hi);
        }
        default: return null;
      }
    };

    // ---- overloaded functions: the definition that suits the arguments best
    function pickOverload(list, args) {
      let best = list[0], bs = -1;
      for (const o of list) {
        if (args.length < o.min || args.length > o.params.length) continue;
        let s = 1;
        for (let j = 0; j < args.length && s >= 0; j++) {
          const a = args[j].k, d = o.params[j], p = descT(d);
          if (!a || !p) { s += 1; continue; }
          const text = (k) => !!(k.s || k.c), num = (k) => !!((k.i || k.f) && !k.arr);
          if (a.arr || p.arr) { s = a.arr && p.arr ? s + (a.kind === p.kind ? 6 : 2) : a.arr && a.kind === 'char' && text(p) ? s + 4 : -1; continue; }
          if (text(a) || text(p)) { s = text(a) && text(p) ? s + (!!a.s === !!p.s ? 6 : 4) : p.s && a.ch ? s + 1 : -1; continue; }
          if (!num(a) || !num(p)) { s += 1; continue; }
          if (!!a.f !== !!p.f) s += 1;
          else if (a.f) s += 6;
          else if (!!a.ch !== !!p.ch || !!a.bl !== !!p.bl) s += 2;
          else s += a.i === p.i && a.u === p.u ? 6 : p.i > a.i ? 4 : 3;
        }
        if (s > bs) { bs = s; best = o; }
      }
      return best;
    }

    const sizeOf = (k) => (!k ? 0 : k.arr ? (k.ptr ? INT / 8 : 0) : k.i ? k.i / 8 : k.f ? (k.dbl && !env.avr ? 8 : 4) : k.s ? (env.avr ? 6 : 16) : k.c ? INT / 8 : 0);
    function sizeofExpr(w, parts) {
      const n = parts[0], k = n && n.k;
      if (parts.length === 1 && n.lit) return N(`${w}(strlen(${n.t}) + 1)`, I(INT, true, 1, 32767));
      if (k && k.arr && !k.ptr) { const s = sizeOf(k.arr); if (s) return N(`${w}(sizeof(${n.t}) * ${s})`, I(INT, true, 0, 32767)); }
      const s = sizeOf(k);
      return s ? N(w + s, I(INT, true, s, s)) : N(`${w}sizeof(${parts.map((x) => x.t).join(',')})`, I(INT, true, 0, 32767));
    }

    // a value printed or put into a String: a float shows 2 decimals also when it is whole
    const shown = (n) => {
      if (!n.k) return n;
      if (n.k.f && !env.isFloatText(n.t)) return N(around('float(', n.t, ')'), FLOAT);
      if (n.k.i && !n.k.ch && env.isFloatText(n.t)) return N(around('__i(', n.t, ')'), n.k);
      return n;
    };
    // … + n and … += n on a String
    const joined = (n) => (n.k && (n.k.s || n.k.c || n.k.ch || (n.k.i && !n.k.bl)) ? n : n.lit ? n : N(around('String(', shown(n).t, ')'), STR));

    // ---- expressions
    function primary() {
      const tk = toks[i++];
      if (!tk) return fail();
      const { t, w } = tk;
      let n;
      if (/^[\d.]/.test(t) && t !== '.') n = N(w + t, numT(t));
      else if (t[0] === '\u0003') {
        const lit = env.lits[+t.slice(1, -1)];
        n = N(w + t, lit[0] === "'" ? CHAR : TEXT, { lit: true, zero: lit === "'\\0'" });
      } else if (t === '(' || t === '[') {
        const parts = group(t === '(' ? ')' : ']');
        const one = t === '(' && parts.length === 1 && parts[0].single ? parts[0] : null;
        n = N(w + t + parts.map((x) => x.t).join(',') + (t === '(' ? ')' : ']'), one && one.k, { elem: undefined });
      } else if (t === '{') { // the {} of an enum class
        n = N(w + '{' + group('}').map((x) => x.t).join(',') + '}');
      } else if (/^[A-Za-z_$]/.test(t)) {
        if (peek() === '(' && !KEYWORD.has(t)) n = call(tk);
        else n = N(w + t, varT(t), { id: t });
      } else return fail();
      // postfix: [i]  .name  .name(…)  ++ --
      for (;;) {
        const q = toks[i];
        if (!q) break;
        if (q.t === '[') {
          i++;
          const parts = group(']'), ix = parts.map((x) => x.t).join(',');
          const a = n.k;
          let k = null, elem = null;
          if (a && a.arr) {
            if (a.n > 1) k = { arr: a.arr, n: a.n - 1, kind: a.kind };
            else { k = a.arr.unknown ? null : a.arr; if (k) elem = { base: n.t, ix, kind: a.kind }; }
          } else if (a && (a.s || a.c)) k = CHAR;
          n = N(n.t + q.w + '[' + ix + ']', k && k.ch ? { ...k, el: 1 } : k, { elem });
        } else if ((q.t === '.' || q.t === '->' || q.t === '::') && toks[i + 1]) {
          const nm = toks[i + 1];
          i += 2;
          let text = n.t + q.w + q.t + nm.w + nm.t, k = null;
          if (peek() === '(') {
            const o = toks[i++], parts = group(')');
            if (/^print(ln)?$/.test(nm.t) && parts.length && parts[0].single) parts[0] = shown(parts[0]);
            text += o.w + '(' + parts.map((x) => x.t).join(',') + ')';
            const r = Object.prototype.hasOwnProperty.call(METHOD, nm.t) ? METHOD[nm.t] : '';
            k = r === 'len' ? I(INT, true, 0, 32767) : r === 'f' ? FLOAT : r === 's' ? STR : r === 'c' ? TEXT : r ? kindT(r) : null;
          }
          n = N(text, k);
        } else if ((q.t === '++' || q.t === '--') && !/\n/.test(q.w)) {
          i++;
          if (n.elem) n = N(`${lead(n.elem.base)}__ix(${n.elem.base.trim()}, ${n.elem.ix.trim()}, ${q.t === '++' ? 1 : -1}, ${env.kcode(n.elem.kind)}, 1)`, n.k);
          else n = N(n.t + q.w + q.t, n.k);
        } else if (q.t === '(') { // a call of something that isn't a plain name
          i++;
          const parts = group(')');
          n = N(n.t + q.w + '(' + parts.map((x) => x.t).join(',') + ')', null);
        } else break;
      }
      return n;
    }
    function call(tk) {
      const name = tk.t, o = toks[i++];
      const parts = group(')');
      const args = parts.length === 1 && !parts[0].t.trim() ? [] : parts;
      const text = (nm, ps) => tk.w + nm + o.w + '(' + (ps || parts).map((x) => x.t).join(',') + ')';
      if (name === 'sizeof') return sizeofExpr(tk.w, parts);
      if (env.overloads.has(name)) {
        const f = pickOverload(env.overloads.get(name), args);
        return N(text(f.js), kindT(f.ret));
      }
      if (env.fnRet.has(name)) return N(text(name), kindT(env.fnRet.get(name)));
      if (env.lambdaRet.has(name)) return N(text(name), kindT(env.lambdaRet.get(name)));
      if (env.vars.has(name)) return N(text(name), null);
      if (name === '__w' && parts.length === 2) {
        const c = +parts[1].t, a = parts[0];
        // the same width twice: x = __w(__w(x + 1, 4), 4)
        if (a.single && a.wc && a.wc === norm(c)) return N(text(name, [N(a.raw), parts[1]]), codeT(c));
        return N(text(name), codeT(c), { raw: a.t, wc: norm(c) });
      }
      if (name === 'String' && parts.length && parts[0].single) { parts[0] = shown(parts[0]); return N(text(name), STR); }
      if (name === 'sq' && args.length === 1 && isInt(args[0]) && !args[0].k.ch) {
        const K = promote(args[0].k), m = Math.max(Math.abs(K.lo), Math.abs(K.hi)) ** 2;
        return m > 2 ** 53 ? N(text(name), null) : wrap(text(name), K, 0, m);
      }
      return N(text(name), apiT(name, args));
    }
    function unary() {
      const tk = toks[i];
      if (!tk) return fail();
      if (!/^(-|\+|!|~|\*|&|\+\+|--)$/.test(tk.t)) return primary();
      i++;
      let n = unary();
      const pre = tk.w + tk.t;
      if (tk.t === '++' || tk.t === '--') {
        if (n.elem) return N(`${tk.w}__ix(${n.elem.base.trim()}, ${n.elem.ix.trim()}, ${tk.t === '++' ? 1 : -1}, ${env.kcode(n.elem.kind)}, 0)`, n.k);
        return N(pre + n.t, n.k);
      }
      if (tk.t === '*' || tk.t === '&') return N(pre + n.t, null);
      if (tk.t === '!') { n = cc(n); return N(pre + n.t, BOOL); }
      if (!n.k || !(n.k.i || n.k.f)) return N(pre + n.t, null);
      if (n.k.f) return N(pre + n.t, FLOAT);
      n = cc(n);
      const K = promote(n.k);
      if (tk.t === '+') return N(pre + n.t, K);
      if (tk.t === '~') return K.i === 64 ? N(pre + n.t, K) : wrap(pre + n.t, K, -1 - n.k.hi, -1 - n.k.lo);
      return K.u ? wrap(pre + n.t, K, -n.k.hi, -n.k.lo) : N(pre + n.t, I(K.i, false, -n.k.hi, -n.k.lo));
    }
    function binary(min) {
      let L = unary();
      for (;;) {
        const tk = toks[i];
        if (!tk || !(PREC[tk.t] >= min)) return L;
        i++;
        L = combine(L, tk, binary(PREC[tk.t] + 1));
      }
    }
    function combine(L, tk, R) {
      const op = tk.t, sep = tk.w + op;
      const plain = (k) => N(L.t + sep + R.t, k);
      if (op === '&&' || op === '||') {
        L = cc(L); R = cc(R);
        // C gives true / false here, JavaScript one of the two values
        return (L.k && L.k.bl) && (R.k && R.k.bl) ? plain(BOOL) : N(around('!!(', L.t + sep + R.t, ')'), BOOL);
      }
      const cmp = PREC[op] === 6 || PREC[op] === 7;
      if (cmp) {
        if (isInt(L) && isInt(R)) {
          // characters are compared as text, except with a number or the end of a char array
          if (L.k.ch !== R.k.ch || L.k.el || R.k.el || L.zero || R.zero) { L = cc(L); R = cc(R); }
          if (!L.k.ch) { const K = common(L.k, R.k); L = toU(L, K); R = toU(R, K); }
        } else if (L.k && R.k && ((L.k.ch && R.k.f) || (R.k.ch && L.k.f))) { L = cc(L); R = cc(R); }
        return plain(BOOL);
      }
      if (op === '+' && ((L.k && L.k.s) || (R.k && R.k.s))) {
        if (L.k && L.k.s) R = joined(R); else L = joined(L);
        return plain(STR);
      }
      const num = (n) => n.k && (n.k.i || n.k.f);
      if (!num(L) || !num(R)) {
        return plain(((L.k && L.k.f) || (R.k && R.k.f)) && op !== '+' && PREC[op] >= 9 ? FLOAT : null);
      }
      L = cc(L); R = cc(R);
      if (L.k.f || R.k.f) {
        if (op === '/' && !env.isFloatText(L.t) && !env.isFloatText(R.t)) { if (L.k.f) L = N(around('float(', L.t, ')'), FLOAT); else R = N(around('float(', R.t, ')'), FLOAT); }
        return plain(FLOAT);
      }
      const a = L.k, b = R.k;
      if (op === '<<' || op === '>>') {
        const K = promote(a);
        if (K.i === 64) return N(`${lead(L.t)}__sh(${L.t.trim()}, ${op === '<<' ? '' : '-'}(${R.t}))`, I(64, K.u));
        if (op === '>>') return N(K.u ? L.t + tk.w + '>>>' + R.t : L.t + sep + R.t, a.lo >= 0 ? I(K.i, K.u, 0, a.hi) : K);
        const max = b.hi <= 31 && b.lo >= 0 ? 2 ** b.hi : 2 ** 31;
        const lo = Math.min(a.lo * max, a.lo), hi = Math.max(a.hi * max, a.hi);
        if (a.lo === a.hi && b.lo === b.hi) return wrap(L.t + sep + R.t, K, a.lo * max, a.lo * max);
        return wrap(L.t + sep + R.t, K, lo, hi);
      }
      const K = common(a, b);
      if (op === '&' || op === '|' || op === '^') {
        if (K.i === 64) return plain(I(64, K.u));
        const nonNeg = a.lo >= 0 && b.lo >= 0;
        if (op === '&' && (a.lo >= 0 || b.lo >= 0)) {
          const hi = Math.min(a.lo >= 0 ? a.hi : Infinity, b.lo >= 0 ? b.hi : Infinity);
          return hi < 2 ** 31 ? plain(I(K.i, K.u, 0, hi)) : wrap(L.t + sep + R.t, K, -1, hi);
        }
        const top = 2 ** Math.ceil(Math.log2(Math.max(a.hi, b.hi, 1) + 1)) - 1;
        if (nonNeg && top < 2 ** 31) return plain(I(K.i, K.u, 0, top));
        return K.u ? wrap(L.t + sep + R.t, K, -1, 2 ** K.i) : plain(I(K.i));
      }
      if (op === '/' || op === '%') {
        L = toU(L, K); R = toU(R, K);
        const m = Math.max(Math.abs(L.k.lo), Math.abs(L.k.hi)), r = I(K.i, K.u, L.k.lo < 0 || R.k.lo < 0 ? -m : 0, m);
        if (op === '%') return plain(r);
        return N(`${lead(L.t)}__div(${L.t.trim()},${tk.w || ' '}${R.t.trimEnd()})`, r);
      }
      let lo, hi;
      if (op === '+') { lo = a.lo + b.lo; hi = a.hi + b.hi; } else if (op === '-') { lo = a.lo - b.hi; hi = a.hi - b.lo; } else {
        const c = [a.lo * b.lo, a.lo * b.hi, a.hi * b.lo, a.hi * b.hi];
        lo = Math.min(...c); hi = Math.max(...c);
        if (K.i === 32 && Math.max(-lo, hi) > 2 ** 53) return N(`${lead(L.t)}__mul(${L.t.trim()},${tk.w}${R.t}, ${wcode(K)})`, I(32, K.u));
      }
      return wrap(L.t + sep + R.t, K, lo, hi, tk.p);
    }
    // a whole expression: binary operators, a ? b : c, and assignments
    function expr() {
      const n = binary(1);
      const tk = toks[i];
      if (!tk) return n;
      if (tk.t === '?') {
        i++;
        const a = expr(), c = toks[i++];
        if (!c || c.t !== ':') return fail();
        const b = expr(), cond = cc(n);
        let k = null;
        if (a.k && b.k) {
          if (a.k.s && b.k.s) k = STR; else if (a.k.c && b.k.c) k = TEXT; else if (a.k.ch && b.k.ch) k = CHAR; else if (a.k.bl && b.k.bl) k = BOOL;
          else if ((a.k.f || a.k.i) && (b.k.f || b.k.i) && !a.k.ch && !b.k.ch) {
            if (a.k.f || b.k.f) k = FLOAT;
            else { const K = common(a.k, b.k), lo = Math.min(a.k.lo, b.k.lo); k = K.u && lo < 0 ? null : I(K.i, K.u, lo, Math.max(a.k.hi, b.k.hi)); }
          }
        }
        return N(cond.t + tk.w + '?' + a.t + c.w + ':' + b.t, k);
      }
      if (ASSIGN.has(tk.t)) {
        i++;
        let r = expr();
        if (n.k && n.k.s && tk.t === '+=') r = joined(r);
        const e = n.elem;
        if (e && !n.k.f && !n.k.s && !n.k.c) {
          const kc = env.kcode(e.kind);
          if (tk.t === '=') return N(n.t + tk.w + '=' + around(kc ? '__w(' : '__chr(', r.t, kc ? `, ${kc})` : ')'), n.k);
          return N(`${lead(e.base)}__as(${e.base.trim()}, ${e.ix.trim()}, "${tk.t.slice(0, -1)}", ${kc},${tk.w}${r.t})`, n.k);
        }
        // an integer variable whose name has another type elsewhere in the sketch
        const own = n.id && !n.decl && env.vars.has(n.id) && env.vars.get(n.id).size > 1 ? scoped(n.id) : null, kc = own ? env.kcode(own) : -1;
        if (kc > 0 && !(r.wc && r.wc === norm(kc))) {
          return N(`${n.t}${tk.w}= ${tk.t === '=' ? around('__w(', r.t, `, ${kc})`) : `__w(${n.id} ${tk.t.slice(0, -1)} (${r.t}), ${kc})`}`, n.k);
        }
        return N(n.t + tk.w + tk.t + r.t, n.k);
      }
      return n;
    }

    // ---- everything between brackets (or the whole sketch): expressions and what is around them.
    // Returns the comma-separated parts; single: the part is one expression (then k is its type).
    let fn = null, sw = null;
    function group(close) {
      const parts = [];
      let text = '', count = 0, last = null;
      const flush = () => { parts.push(count === 1 && last ? { ...last, t: text, single: true } : N(text)); text = ''; count = 0; last = null; };
      let nextFn, nextSw = null, params = null;
      for (;;) {
        const tk = toks[i];
        if (!tk) { if (close) fail(); flush(); return parts; }
        const { t, w } = tk;
        if (t === close) { i++; text += w; flush(); return parts; }
        if (t === ',') { i++; text += w; flush(); continue; }
        if (t === '') { i++; text += w; continue; }
        if (t === ')' || t === ']' || t === '}') fail();
        if (t === '{') {
          i++;
          const oldFn = fn, oldSw = sw;
          if (nextFn !== undefined) fn = nextFn;
          sw = nextSw; nextFn = undefined; nextSw = null;
          scopes.push(params || new Map()); params = null;
          text += w + '{' + group('}').map((x) => x.t).join(',') + '}';
          fn = oldFn; sw = oldSw; count += 2;
          scopes.pop();
          continue;
        }
        if (t === '\u0002') { // async function \u0002name(…) {
          const nm = toks[i + 1], o = toks[i + 2];
          i += 3;
          scopes.push(new Map());
          text += w + t + nm.w + nm.t + o.w + '(' + group(')').map((x) => x.t).join(',') + ')';
          params = scopes.pop();
          nextFn = nm.t; count += 2;
          continue;
        }
        if (t === '=>') { i++; text += w + t; nextFn = null; count += 2; continue; }
        if (t[0] === '\u0004') { // a declaration: name = value
          const nm = toks[i + 1], eq = toks[i + 2];
          i += 2;
          text += w + nm.w + nm.t; count += 2; // (int x = …: its value was already converted)
          if (eq && eq.t === '=') { i++; text += eq.w + '=' + expr().t; }
          scopes[scopes.length - 1].set(nm.t, t.slice(1, -1));
          continue;
        }
        if (t === 'async' && peek2() === '(') { // a lambda: async (…) => {
          const o = toks[i + 1];
          i += 2;
          scopes.push(new Map());
          text += w + t + o.w + '(' + group(')').map((x) => x.t).join(',') + ')';
          params = scopes.pop(); count += 2;
          continue;
        }
        if (KEYWORD.has(t)) {
          i++;
          text += w + t; count += 2;
          if (t === 'return' && peek() !== ';' && peek() !== '}') {
            let r = expr();
            const ret = fn && env.fnRet.has(fn) ? env.fnRet.get(fn) : null, kc = ret ? env.kcode(ret) : 0;
            if (kc > 0) r = N(around('__w(', r.wc && r.wc === norm(kc) ? r.raw : r.t, `, ${kc})`));
            else if (ret === 'char') r = N(around('__chr(', r.t, ')'));
            text += r.t;
          } else if (t === 'if' || t === 'while' || t === 'switch' || t === 'for') {
            if (peek() !== '(') continue;
            const o = toks[i++], ps = group(')');
            if (t !== 'for' && ps.length === 1 && ps[0].single) {
              if (t === 'switch') nextSw = ps[0].k; else ps[0] = cc(ps[0]);
            }
            text += o.w + '(' + ps.map((x) => x.t).join(',') + ')';
          } else if (t === 'case') {
            let n = binary(1);
            if (n.k && sw && sw.i) { if (!sw.ch) n = cc(n); else if (n.k.i && !n.k.ch) n = N(around('__chr(', n.t, ')')); }
            text += n.t;
          }
          continue;
        }
        if (/^[\w$\u0003([]/.test(t) || (t[0] === '.' && t.length > 1 && t !== '...') || /^(-|\+|!|~|\*|&|\+\+|--)$/.test(t)) { last = expr(); text += last.t; count++; continue; }
        i++; text += w + t; count += 2; // ; : … and the rest
      }
    }
    const parts = group(null);
    if (env.one) return parts.length === 1 && parts[0].single ? parts[0].k : null;
    return parts.map((x) => x.t).join(',');
  }

  WB.CTypes = { preprocess, arith };
})(window.WB);
