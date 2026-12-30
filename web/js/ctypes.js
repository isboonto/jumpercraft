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

  // ---- #define: the name is replaced by its text, as C does it
  // macros: Map name -> { body, params: [names] or null, va: takes '...' }
  function argsAt(s, k) { // s[k] is '(' -> { args, end }, or null when the ')' isn't in s
    const args = [];
    let d = 0, cur = '';
    for (; k < s.length; k++) {
      const c = s[k];
      if ('([{'.includes(c)) { if (d++) cur += c; } else if (')]}'.includes(c)) { if (--d === 0) { args.push(cur); return { args, end: k + 1 }; } cur += c; } else if (c === ',' && d === 1) { args.push(cur); cur = ''; } else cur += c;
    }
    return null;
  }
  function expand(text, macros, lits, note, hide) {
    if (!macros.size) return text;
    const re = /[A-Za-z_]\w*|\u0003\d+\u0003|\d[\w.]*/g;
    let out = '', last = 0, m;
    while ((m = re.exec(text))) {
      const name = m[0], def = macros.get(name);
      if (!def || (hide && hide.has(name)) || text[m.index - 1] === '.') continue;
      let end = re.lastIndex, body = def.body;
      if (def.params) {
        const gap = /^\s*/.exec(text.slice(end))[0].length;
        if (text[end + gap] !== '(') continue; // a macro with parameters is only used with ( )
        const call = argsAt(text, end + gap);
        if (!call) { note('open', name); continue; }
        let args = call.args.map((a) => a.trim());
        if (!def.params.length && args.length === 1 && !args[0]) args = [];
        const n = def.params.length;
        if (args.length < n || (args.length > n && !def.va)) { note('args', name, args.length, n); continue; }
        const val = (p) => (p === '__VA_ARGS__' ? args.slice(n).join(', ') : args[def.params.indexOf(p)]);
        const known = (p) => p === '__VA_ARGS__' || def.params.includes(p);
        body = body.replace(/(^|[^#])#\s*([A-Za-z_]\w*)/g, (x, pre, p) => { // #x: the argument as text
          if (!known(p)) return x;
          lits.push(JSON.stringify(val(p).replace(/\u0003(\d+)\u0003/g, (y, k) => lits[+k])));
          return pre + '\u0003' + (lits.length - 1) + '\u0003';
        });
        body = body.replace(/\s*##\s*(?=__VA_ARGS__)/g, ' ').replace(/([A-Za-z_]\w*)?\s*##\s*([A-Za-z_]\w*)?/g, (x, a, b) => (a ? (known(a) ? val(a) : a) : '') + (b ? (known(b) ? val(b) : b) : ''));
        if (def.va && args.length === n) body = body.replace(/,\s*__VA_ARGS__/g, '');
        body = body.replace(/[A-Za-z_]\w*/g, (p) => (known(p) ? expand(val(p), macros, lits, note, hide) : p));
        end = call.end;
      } else if (/^\s*=(?!=)/.test(text.slice(end))) note('assign', name);
      if (/;\s*$/.test(body)) { // #define LED 13;  … pinMode(LED, OUTPUT)
        const before = text.slice(0, m.index);
        if ((before.match(/\(/g) || []).length > (before.match(/\)/g) || []).length) { note('semi', name); body = body.replace(/;\s*$/, ''); }
      }
      out += text.slice(last, m.index) + expand(body, macros, lits, note, new Set([...(hide || []), name]));
      last = end;
      re.lastIndex = end;
    }
    return out + text.slice(last);
  }

  // Lines in a part that is switched off become empty. Returns { code, names: [#defined names],
  // errors: [{ line, message, hint, soft }] }; soft: one wrong line, the rest can still be checked.
  function preprocess(code, board, lits) {
    const defs = new Map(), names = [];
    if (!/^[ \t]*#/m.test(code)) return { code, errors: [], names };
    const macros = new Map(Object.entries(boardMacros(board)));
    const errors = [], stack = [], out = [];
    const lines = code.split('\n');
    const live = () => stack.every((s) => s.on);
    for (let i = 0; i < lines.length; i++) {
      let t = lines[i].trim();
      const no = i + 1;
      if (!t.startsWith('#')) {
        if (!live()) { out.push(''); continue; }
        let text = lines[i], more = 0, open = false;
        const note = (kind, name, a, n) => {
          if (kind === 'open') { open = true; return; }
          if (kind === 'assign') errors.push({ soft: true, line: no, message: 'lvalue required as left operand of assignment', hint: `${name} is a #define (a fixed value), so it can't be changed. Use a variable:  int ${name} = …;` });
          else if (kind === 'semi') errors.push({ soft: true, line: no, message: "expected ')' before ';' token", hint: `The line  #define ${name} …;  ends with a semicolon, which becomes part of ${name}. Remove that ';'.` });
          else errors.push({ soft: true, line: no, message: `macro "${name}" ${a < n ? `requires ${n} arguments, but only ${a} given` : `passed ${a} arguments, but takes just ${n}`}`, hint: `Check the arguments of ${name}(…) against its #define.` });
        };
        const before = errors.length, first = lits.length;
        let res = expand(text, defs, lits, note);
        while (open && i + 1 < lines.length && !lines[i + 1].trim().startsWith('#')) { // the arguments go on in the next line
          text += ' ' + lines[++i]; more++; open = false;
          errors.length = before; lits.length = first;
          res = expand(text, defs, lits, note);
        }
        if (errors.length > before) { // a wrong line is left out, except its blocks; what it declares still counts as known
          names.push(...(text.match(/[A-Za-z_]\w*/g) || []));
          res = res.replace(/[^{}]+/g, ' ');
        }
        out.push(res);
        for (; more > 0; more--) out.push('');
        continue;
      }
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
        if (d) {
          const ps = d[2] ? d[2].slice(1, -1).split(',').map((x) => x.trim()).filter(Boolean) : null, va = !!ps && ps[ps.length - 1] === '...';
          if (va) ps.pop();
          macros.set(d[1], d[2] ? '' : d[3].replace(/;+\s*$/, ''));
          defs.set(d[1], { body: d[3].trim(), params: ps, va });
          names.push(d[1]);
        } else if (dir === 'define') err('macro names must be identifiers', 'Write  #define NAME value  — the name starts with a letter and has no spaces.');
        if (dir === 'undef') { macros.delete(name); defs.delete(name); }
        else if (dir === 'error') err(`#error ${arg}`, 'The sketch itself stops the compilation here (#error).');
        else if (dir === 'include') keep = blank ? t : lines[i];
      }
      out.push(keep);
      for (; blank > 0; blank--) out.push('');
    }
    for (const s of stack) errors.push({ line: s.line, message: `unterminated #${s.dir}`, hint: 'Add the missing #endif.' });
    return { code: out.join('\n'), errors, names };
  }

  // ------------------------------------------------------------------ types
  // A type is an object: { i: bits, u: unsigned, lo, hi } for integers (lo … hi: the values it can
  // have here; ch: a char, kept as a 1-character string; bl: a bool), { f: 1 } float, { s: 1 }
  // String, { c: 1 } text (const char *), { arr: element type, n: dimensions, ptr } an array.
  // null: not known. Then nothing is changed.
  const I = (i, u, lo, hi, x) => ({ i, u: !!u, lo: lo === undefined ? (u ? 0 : -(2 ** (i - 1))) : lo, hi: hi === undefined ? (u ? 2 ** i - 1 : 2 ** (i - 1) - 1) : hi, ...x });
  const CODES = { u8: 1, s8: 2, u16: 3, s16: 4, uint: 5, int: 6, u32: 7, s32: 8, i64: 9, bool: 10 };
  const FLOAT = { f: 1 }, STR = { s: 1 }, TEXT = { c: 1 }, BOOL = I(8, false, 0, 1, { bl: 1 }), CHAR = I(8, false, -128, 255, { ch: 1 });
  // the Arduino functions checked for their number of arguments [least, most]; all of them are numbers
  const ARGS = { pinMode: [2, 2], digitalWrite: [2, 2], digitalRead: [1, 1], analogRead: [1, 1], analogWrite: [2, 2], delay: [1, 1], delayMicroseconds: [1, 1], millis: [0, 0], micros: [0, 0], tone: [2, 3], noTone: [1, 1], map: [5, 5],
    constrain: [3, 3], min: [2, 2], max: [2, 2], abs: [1, 1], sq: [1, 1], sqrt: [1, 1], pow: [2, 2], random: [0, 2], randomSeed: [1, 1], attachInterrupt: [3, 3], detachInterrupt: [1, 1], digitalPinToInterrupt: [1, 1], pulseIn: [2, 3], shiftOut: [4, 4], shiftIn: [3, 3],
    bitRead: [2, 2], interrupts: [0, 0], noInterrupts: [0, 0] };
  const VOID_FN = new Set('pinMode digitalWrite analogWrite delay delayMicroseconds noTone randomSeed attachInterrupt detachInterrupt shiftOut interrupts noInterrupts'.split(' '));
  const STRING_FN = new Set(('length indexOf lastIndexOf compareTo toInt toFloat toDouble substring charAt c_str equals equalsIgnoreCase startsWith endsWith isEmpty replace remove setCharAt concat trim toUpperCase toLowerCase toCharArray getBytes reserve').split(' '));
  const CNAME = { u8: 'byte', s8: 'int8_t', u16: 'uint16_t', s16: 'int16_t', uint: 'unsigned int', int: 'int', u32: 'unsigned long', s32: 'long', i64: 'int64_t', bool: 'bool', char: 'char', float: 'float', double: 'double', str: 'String', text: 'const char*', void: 'void' };
  const KEYWORD = new Set('return let const async function if while for switch case default else do break continue new of in typeof await'.split(' '));
  const PREC = { '||': 1, '&&': 2, '|': 3, '^': 4, '&': 5, '==': 6, '!=': 6, '<': 7, '>': 7, '<=': 7, '>=': 7, '<<': 8, '>>': 8, '+': 9, '-': 9, '*': 10, '/': 10, '%': 10 };
  const ASSIGN = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=']);
  const TOKEN = /0[xX][0-9a-fA-F]+[uUlL]*|0[bB][01]+[uUlL]*|(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?[fFuUlL]*|[A-Za-z_$][\w$]*|\u0003\d+\u0003|\u0004[^\u0004]*\u0004|""|\.\.\.|<<=|>>=|=>|->|::|\+\+|--|&&|\|\||[=!<>]=|[-+*/%&|^]=|<<|>>|[\s\S]/y;
  const FLOAT_FN = new Set('sqrt pow sin cos tan asin acos atan atan2 exp log log10 cbrt hypot sinh cosh tanh strtod fmod fabs floor ceil trunc atof float double degrees radians'.split(' '));
  const METHOD = { length: 'len', indexOf: 'int', lastIndexOf: 'int', available: 'int', compareTo: 'int', toInt: 's32', parseInt: 's32', toFloat: 'f', toDouble: 'f', parseFloat: 'f', substring: 's', readString: 's', readStringUntil: 's', charAt: 'char', c_str: 'c',
    equals: 'bool', equalsIgnoreCase: 'bool', startsWith: 'bool', endsWith: 'bool', isEmpty: 'bool',
    readTemperature: 'f', readHumidity: 'f', computeHeatIndex: 'f', convertCtoF: 'f', convertFtoC: 'f', getTempCByIndex: 'f', getTempFByIndex: 'f', toFahrenheit: 'f', toCelsius: 'f', getDeviceCount: 'int' };

  // env: { vars: Map name -> Set of type descriptions, fnRet, overloads, enums, lits, avr,
  //        isFloatText(text), warn(line, message) }
  function arith(code, env) {
    const INT = env.avr ? 16 : 32;
    const kindT = (k) => {
      switch (k) {
        case 'u8': return I(8, 1); case 's8': return I(8); case 'u16': return I(16, 1); case 's16': return I(16);
        case 'uint': return I(INT, 1); case 'int': return I(INT); case 'u32': return I(32, 1); case 's32': return I(32); case 'i64': return I(64);
        case 'bool': return BOOL; case 'char': return CHAR; case 'float': return FLOAT; case 'double': return { f: 1, dbl: 1 }; case 'str': return STR; case 'text': return TEXT;
        case 'void': return { v: 1 };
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
    // ---- mistakes C++ refuses and JavaScript doesn't
    let tail = Infinity; // from here on: static locals, moved to the end of the sketch
    const error = (p, message, hint) => { const l = lineOf(p); env.error(p >= tail ? null : l, message, hint); };
    const cname = (d) => { const m = /^(?:A\d|P):(.*)$/.exec(d || ''); return m ? `${CNAME[m[1]] || m[1]} []` : CNAME[d] || (d === 'other' ? 'object' : d); };
    const isText = (k) => !!(k && (k.s || k.c));
    const noVoid = (n, p) => { if (n && n.k && n.k.v) { error(p, 'void value not ignored as it ought to be', `${n.t.trim().replace(/\s*\([\s\S]*$/, '')}() gives nothing back (it is a void function), so its result can't be used here.`); } return n; };
    // Arduino compiles for the ATmega boards with -fpermissive: these mistakes are only warnings there
    const lenient = (p, message, hint) => { if (env.avr) env.warn(lineOf(p), `${message}. ${hint}`); else error(p, message, hint); return env.avr; };
    // n is stored in (or passed as) a number of this kind; gives the node to use
    const intoNumber = (n, kind, p) => {
      if (!n || n.single === false || !isText(n.k) || (n.k.c && kind === 'bool')) return n; // (text as a bool: "is there any text", valid C++)
      const to = CNAME[kind] || 'int';
      if (n.k.s) error(p, `cannot convert 'String' to '${to}'`, 'To get the number in a String, use .toInt() or .toFloat().');
      else {
        const hint = kind === 'char' ? "One character is written with single quotes: 'A'. Text needs a String or a char array." : 'Text in double quotes is not a number. Leave out the quotes, or use a String variable for text.';
        if (/^(float|double)$/.test(kind)) error(p, `cannot convert 'const char*' to '${to}'`, hint);
        else if (lenient(p, `invalid conversion from 'const char*' to '${to}'`, env.avr ? hint + ' The sketch still runs, but gets the place of the text in memory as its number.' : hint)) return N(lead(n.t) + '256', I(INT, false, 256, 256), { single: n.single }); // where the ATmega's RAM starts
      }
      return n;
    };
    // text stored in a single char variable (a char pointer may hold text)
    const oneChar = (n, p) => (n.inner ? N(around('__chr(', intoNumber(n.inner, 'char', p).t, ')'), CHAR) : n);
    const N = (t, k, x) => ({ t, k: k || null, ...x });
    const cc = (n) => (n.k && n.k.ch ? N(around('__cc(', n.t, ')'), I(INT, false, n.k.lo, n.k.hi)) : n);
    const isInt = (n) => !!(n.k && n.k.i);
    // a pointer: text (char *), or an array parameter / int *p
    const isPtr = (k) => !!(k && (k.c || (k.arr && k.n === 1 && k.ptr)));
    // s[i] = c of a String s: JavaScript's strings can't change, so s gets a new one
    const charInto = (n, v) => `${lead(n.t)}${n.sc.base.trim()} = __s_setCharAt(${n.sc.base.trim()}, ${n.sc.ix.trim()}, ${v})`;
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
    const isConst = (name) => { for (let k = scopes.length - 1; k >= 0; k--) if (scopes[k].has(name)) return !!scopes[k].cs && scopes[k].cs.has(name); return false; };
    // the variables declared outside every function
    const globals = new Set();
    { let d = 0; for (let k = 0; k < toks.length; k++) { const t = toks[k].t; if ('([{'.includes(t) && t) d++; else if (')]}'.includes(t) && t) d--; else if (t === '\u0005') tail = toks[k].p; else if (t[0] === '\u0004' && d === 0) globals.add(toks[k + 1].t); } }
    function varT(name) {
      const own = scoped(name);
      if (own) return descT(own);
      const d = env.vars.get(name);
      if (d) { if (d.size !== 1) return null; return descT([...d][0]); }
      if (env.enums.has(name)) return I(INT);
      if (/^(true|false)$/.test(name)) return BOOL;
      if (/^(HIGH|LOW)$/.test(name)) return I(INT, false, 0, 1);
      if (/^(A\d+|LED_BUILTIN|SDA|SCL|INPUT|OUTPUT|INPUT_PULLUP|INPUT_PULLDOWN|RISING|FALLING|CHANGE)$/.test(name)) return I(INT, false, 0, 255);
      if (/^(PI|HALF_PI|TWO_PI|DEG_TO_RAD|RAD_TO_DEG|EULER|NAN|INFINITY)$/.test(name)) return FLOAT;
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
      if (VOID_FN.has(name)) return { v: 1 };
      if (FLOAT_FN.has(name)) return FLOAT;
      switch (name) {
        case 'strtoul': case 'millis': case 'micros': case 'pulseIn': case 'pulseInLong': case 'bit': case 'analogReadMilliVolts': return I(32, 1);
        case 'analogRead': return I(INT, false, 0, env.avr ? 1023 : 65535);
        case 'digitalRead': case 'bitRead': return I(INT, false, 0, 1);
        case 'lround': case 'map': case 'random': case 'strtol': case 'atol': case 'long': case '__i': return I(32);
        case 'round': return env.avr ? I(32) : FLOAT;
        case 'int': case 'atoi': case 'memcmp': case 'sscanf': case 'strcmp': case 'strncmp': case 'strcasecmp': case 'toupper': case 'tolower': case '__cc': case '__cu': case '__div': return I(INT);
        case 'strlen': return I(INT, true, 0, 32767);
        case 'lowByte': case 'highByte': case 'byte': return I(8, 1);
        case 'word': case 'makeWord': return I(16, 1);
        case 'char': case '__chr': return CHAR;
        case 'isnan': case 'isinf': case 'isfinite': case 'bool': case 'boolean': case 'isDigit': case 'isAlpha': case 'isAlphaNumeric': case 'isSpace': case 'isUpperCase': case 'isPunct': case 'isHexadecimalDigit': case 'isAscii': case 'isPrintable': case 'isLowerCase': return BOOL;
        case 'String': return STR;
        case 'strtok': case 'strstr': case 'strchr': case 'strrchr': case 'strcpy': case 'strcat': return TEXT;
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
    // … + n and … += n on a String (a char stays a character: marked, so charArith doesn't make it a number)
    const joined = (n) => (n.k && n.k.ch ? N(around('__chr(', n.t, ')'), CHAR) : n.k && (n.k.s || n.k.c || (n.k.i && !n.k.bl)) ? n : n.lit ? n : N(around('String(', shown(n).t, ')'), STR));

    // ---- expressions
    function primary() {
      const tk = toks[i++];
      if (!tk) return fail();
      const { t, w } = tk;
      let n;
      if (t === '""') return N(w + t, STR); // String s;  (its start value)
      if (t === 'new') return N(w + t + unary().t);
      if (/^[\d.]/.test(t) && t !== '.') n = N(w + t, numT(t));
      else if (t[0] === '\u0003') {
        const lit = env.lits[+t.slice(1, -1)];
        if (lit[0] === "'") {
          const chars = lit.slice(1, -1).match(/\\x[0-9a-fA-F]+|\\[0-7]{1,3}|\\[\s\S]|[\s\S]/gu) || [];
          if (!chars.length) error(tk.p, 'empty character constant', "Write one character between the single quotes, e.g. ' '.");
          else if (chars.length > 1) { // 'hello' is a number in C++ (its last characters), a well-known puzzle
            let v = 0;
            for (const c of chars.slice(-(INT / 8))) v = v * 256 + ((c.length > 1 && c[0] === '\\' ? { n: 10, r: 13, t: 9, 0: 0 }[c[1]] || c.charCodeAt(1) : c.charCodeAt(0)) & 255);
            if (v >= 2 ** (INT - 1)) v -= 2 ** INT;
            env.warn(lineOf(tk.p), `multi-character character constant ${lit}: single quotes are for one character, so this is the number ${v}. Text needs double quotes: "${lit.slice(1, -1)}".`);
            return postfix(N(w + v, I(INT, false, v, v)));
          }
        }
        n = N(w + t, lit[0] === "'" ? CHAR : TEXT, { lit: true, zero: lit === "'\\0'" });
      } else if (t === '(' || t === '[') {
        const parts = group(t === '(' ? ')' : ']');
        const one = t === '(' && parts.length === 1 && parts[0].single ? parts[0] : null;
        n = N(w + t + parts.map((x) => x.t).join(',') + (t === '(' ? ')' : ']'), one && one.k, { elem: one && one.elem && one.star ? one.elem : undefined, at: one && one.at, inner1: one && (one.id || one.elem) });
      } else if (t === '{') { // the {} of an enum class
        n = N(w + '{' + group('}').map((x) => x.t).join(',') + '}');
      } else if (/^[A-Za-z_$]/.test(t)) {
        if (peek() === '(' && !KEYWORD.has(t)) n = call(tk);
        else {
          if (env.vars.has(t) && !globals.has(t) && !scoped(t) && !env.apiNames.has(t) && !env.fns.has(t) && !env.enums.has(t)) {
            error(tk.p, `'${t}' was not declared in this scope`, `${t} is declared inside other curly braces { } (or in a for), and exists only there. Declare it before them, or outside the functions, to use it here.`);
          }
          n = N(w + t, varT(t), { id: t });
        }
      } else return fail();
      return postfix(n, tk);
    }
    // objects with read() and peek() of a serial port or network connection
    const reader = (id) => (env.vars.has(id) ? /^(SoftwareSerial|WiFiClient)$/.test(env.typeOf(id)) : /^(Serial\d?|Monitor|Wire)$/.test(id));
    // the functions of a library's class, null when they aren't known
    const membersOf = (type) => {
      const c = env.api && /^[A-Z]\w+$/.test(type || '') && env.api[type], cls = c && (c.members || (c.prototype && /^class\b/.test(String(c)) ? c : null));
      if (!cls) return null;
      const list = new Set();
      for (let p = cls.prototype; p && p !== Object.prototype; p = Object.getPrototypeOf(p)) for (const k of Object.getOwnPropertyNames(p)) if (!/^_|^constructor$/.test(k)) list.add(k);
      for (const m of String(cls).matchAll(/\bthis\.([A-Za-z]\w*)/g)) list.add(m[1]);
      return list;
    };
    // [i]  .name  .name(…)  ++ --
    function postfix(n, tk) {
      for (;;) {
        const q = toks[i];
        if (!q) break;
        if (q.t === '[') {
          i++;
          const parts = group(']'), ix = parts.map((x) => x.t).join(',');
          const a = n.k;
          let k = null, elem = null, sc = null;
          if (a && a.arr) {
            if (a.n > 1) k = { arr: a.arr, n: a.n - 1, kind: a.kind };
            else { k = a.arr.unknown ? null : a.arr; if (k) elem = { base: n.t, ix, kind: a.kind }; }
          } else if (a && (a.s || a.c)) {
            k = CHAR;
            if (a.c) elem = { base: n.t, ix, kind: 'char' };
            else if (n.id || n.elem) sc = { base: n.t, ix, name: n.id || n.elem.base.trim().replace(/\[[\s\S]*$/, '') };
          }
          n = N(n.t + q.w + '[' + ix + ']', k && k.ch ? { ...k, el: 1 } : k, { elem, sc });
        } else if ((q.t === '.' || q.t === '->' || q.t === '::') && toks[i + 1]) {
          const nm = toks[i + 1], isCall = (toks[i + 2] || {}).t === '(';
          i += 2;
          if (q.t === '.' && n.k && !n.k.v) {
            if (!n.k.s) {
              const d = n.id && (scoped(n.id) || [...(env.vars.get(n.id) || [])][0]);
              error(nm.p, `request for member '${nm.t}' in '${n.t.trim().replace(/\u0003\d+\u0003/g, 'text')}', which is of non-class type '${d ? cname(d) : n.k.arr ? 'array' : n.k.f ? 'float' : n.k.c ? 'const char*' : n.k.ch ? 'char' : 'int'}'`, n.k.arr && /^(length|size)$/.test(nm.t) ? `An array has no ${nm.t}(). Its number of elements is  sizeof(${n.t.trim()}) / sizeof(${n.t.trim()}[0]).` : /^length$/.test(nm.t) && n.k.c ? 'Use strlen(…) for this kind of text, or a String variable.' : 'Numbers and arrays have no functions of their own; only objects such as String or Serial have.');
            } else if (env.avr && nm.t === 'isEmpty') {
              error(nm.p, "'class String' has no member named 'isEmpty'", `The String of the UNO R3, Nano and Mega doesn't have isEmpty() (newer boards do). Write  ${n.t.trim().replace(/__j$/, '')}.length() == 0  instead.`);
            } else if (!STRING_FN.has(nm.t)) {
              const near = env.closest(nm.t, STRING_FN);
              error(nm.p, `'class String' has no member named '${nm.t}'`, near ? `Did you mean '${near}'?` : `A String has: ${[...STRING_FN].slice(0, 22).join(', ')}.`);
            } else if (!isCall) error(nm.p, `invalid use of member function 'String::${nm.t}' (did you forget the '()' ?)`, `Write .${nm.t}() with its parentheses.`);
          } else if (q.t === '.' && n.id && env.api && !env.vars.has(n.id) && isCall) {
            const o = env.api[n.id];
            if (o && typeof o === 'object' && !(nm.t in o)) {
              const list = new Set();
              for (let c = o; c && c !== Object.prototype; c = Object.getPrototypeOf(c)) for (const k of Object.getOwnPropertyNames(c)) if (!/^_|^constructor$/.test(k)) list.add(k);
              const near = env.closest(nm.t, list);
              error(nm.p, `'${n.id}' has no member named '${nm.t}'`, near ? `Did you mean '${n.id}.${near}'? (Capital and small letters count.)` : 'This function does not exist, or the simulator does not have it.');
            }
          } else if (q.t === '.' && n.id && isCall && !n.k && env.vars.has(n.id) && env.vars.get(n.id).size === 1 && env.vars.get(n.id).has('other')) {
            const type = env.typeOf(n.id), list = membersOf(type);
            if (list && !list.has(nm.t)) {
              const near = env.closest(nm.t, list) || [...list].find((x) => x.length > 2 && nm.t.toLowerCase().startsWith(x.toLowerCase()));
              error(nm.p, `'class ${type}' has no member named '${nm.t}'`, near ? `Did you mean '${n.id}.${near}'? (Capital and small letters count.)` : `This function does not exist, or the simulator does not have it. It has: ${[...list].filter((x) => typeof env.api[type].prototype?.[x] === 'function' || env.api[type].members).slice(0, 14).join(', ')}.`);
            }
          }
          let text = n.t + q.w + q.t + nm.w + nm.t, k = null;
          if (peek() === '(') {
            const o = toks[i++], parts = group(')');
            for (const x of parts) if (x.single) noVoid(x, nm.p);
            if (/^print(ln)?$/.test(nm.t) && parts.length && parts[0].single) {
              const number = parts.length === 2 && isInt(parts[0]);
              if (number) parts[0] = cc(parts[0]); // print('A', HEX) gives 41
              parts[0] = shown(parts[0]);
              if (number && !/^\s*(DEC|HEX|OCT|BIN|10|16|8)\s*$/.test(parts[1].t)) parts[1] = N(around('__base(', parts[1].t, ')')); // print(5, 2) gives 101
            }
            if (n.k && n.k.s && /^(substring|indexOf|lastIndexOf)$/.test(nm.t)) text = n.t + q.w + q.t + nm.w + '__' + nm.t;
            text += o.w + '(' + parts.map((x) => x.t).join(',') + ')';
            const r = Object.prototype.hasOwnProperty.call(METHOD, nm.t) ? METHOD[nm.t] : '';
            k = r === 'len' ? I(INT, true, 0, 32767) : r === 'f' ? FLOAT : r === 's' ? STR : r === 'c' ? TEXT : r ? kindT(r) : null;
            // the byte that was read, as a number (-1: nothing there)
            if (/^(read|peek)$/.test(nm.t) && !(n.k && n.k.s) && !parts.some((x) => x.t.trim()) && n.id && (reader(n.id))) { text = around('__cu(', text, ')'); k = I(INT, false, -1, 255); }
          }
          n = N(text, k);
        } else if ((q.t === '++' || q.t === '--') && !/\n/.test(q.w)) {
          i++;
          if (n.sc) n = N(around('(', charInto(n, `__cc(${n.t.trim()}) ${q.t[0]} 1`), ')'), CHAR);
          else if (n.id && isPtr(n.k)) n = N(`${lead(n.t)}__old(${n.id}, ${n.id} = __tp(${n.id}, ${q.t === '++' ? 1 : -1}))`, n.k);
          else if (n.elem) n = N(`${lead(n.elem.base)}__ix(${n.elem.base.trim()}, ${n.elem.ix.trim()}, ${q.t === '++' ? 1 : -1}, ${env.kcode(n.elem.kind)}, 1)`, n.k);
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
      if (/^mem(set|cpy|move|cmp)$/.test(name) && parts.length === 3 && parts[0].k && parts[0].k.arr) { // sizes are in bytes
        const a = parts[0].k, sz = sizeOf(a.arr);
        if (sz) parts.push(N(` ${sz}`), N(` ${env.kcode(a.kind)}`));
      }
      // &x passed to a function that stores a value there
      if (/^(sscanf|strto(l|ul|d))$/.test(name)) args.forEach((x, j) => { if (x.amp) parts[j] = N(`${lead(x.t)}(__v) => { ${x.amp.t.trim()} = __v; }`); });
      // pgm_read_byte(&table[i]), pgm_read_byte(table + i)
      if (/^pgm_read_/.test(name) && args.length === 1) {
        const x = args[0], e = x.amp || x.at;
        if (e) return N(`${tk.w}${name}(${e.t.trim()})`, /byte/.test(name) ? I(8, true) : /float/.test(name) ? FLOAT : /dword/.test(name) ? I(32, true) : /word/.test(name) && e.k && e.k.i ? I(16, true) : /ptr|word/.test(name) ? TEXT : null);
      }
      if (name === '__arr' && parts.length > 1) {
        const size = /^\s*\[\s*(\d+)/.exec(parts[0].t), init = parts[1].t.trim(), lit = /^\u0003(\d+)\u0003$/.exec(init);
        if (size && +size[1] && init[0] === '[') {
          let d = 0, n = 0, full = false;
          for (const c of init.slice(1, -1)) { if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--; if (c === ',' && !d) { n++; full = false; } else if (/\S/.test(c)) full = true; }
          if (full) n++;
          if (n > +size[1]) error(tk.p, `too many initializers for an array of ${size[1]}`, `The array has ${size[1]} element${size[1] === '1' ? '' : 's'}, but gets ${n} values. Leave the brackets empty to fit the size to the values:  [] = { … }`);
        } else if (size && +size[1] && lit && env.lits[+lit[1]][0] === '"') {
          const n = (env.lits[+lit[1]].slice(1, -1).match(/\\x[0-9a-fA-F]+|\\[0-7]{1,3}|\\[\s\S]|[\s\S]/g) || []).length;
          if (n + 1 > +size[1]) lenient(tk.p, 'initializer-string for array of chars is too long', `This text needs ${n + 1} characters (one for the end of the text), the array has ${size[1]}.`);
        }
      }
      if (/^bit(Set|Clear|Write|Toggle)$/.test(name) && args.length > 1 && (args[0].id || args[0].elem)) { // changes its first argument
        const a = args[0], d = a.elem ? a.elem.kind : scoped(a.id) || (env.vars.has(a.id) && env.vars.get(a.id).size === 1 ? [...env.vars.get(a.id)][0] : ''), kc = env.kcode(d);
        if (kc > 0) return N(`${tk.w}(${a.t.trim()} = __w(__${name}(${parts.map((x) => x.t).join(',')}), ${kc}))`, a.k);
      }
      const text = (nm, ps) => tk.w + nm + o.w + '(' + (ps || parts).map((x) => x.t).join(',') + ')';
      if (name === 'sizeof') return sizeofExpr(tk.w, parts);
      if (!/^__/.test(name)) for (const x of args) if (x.single) noVoid(x, tk.p);
      const own = scoped(name);
      if (own && !env.lambdaRet.has(name) && descT(own)) error(tk.p, `'${name}' cannot be used as a function`, `${name} is a variable (${cname(own)}), so it can't be followed by ( ). Is an operator missing, or does a function have the same name?`);
      if (!own && env.fns.has(name)) {
        const list = env.fns.get(name);
        if (!list.some((f) => args.length >= f.min && args.length <= f.params.length)) {
          const f = list[0], few = args.length < f.min;
          error(tk.p, `too ${few ? 'few' : 'many'} arguments to function '${cname(f.ret)} ${name}(${f.params.map(cname).join(', ')})'`, `${name}() needs ${f.min === f.params.length ? f.min : f.min + ' to ' + f.params.length} argument${f.params.length === 1 ? '' : 's'}, but gets ${args.length}.`);
        } else if (list.length === 1) args.forEach((x, j) => { const d = list[0].params[j]; if (x.single && (CODES[d] || /^(float|double|char)$/.test(d))) parts[j] = intoNumber(x, d, tk.p); });
      } else if (!own && Object.prototype.hasOwnProperty.call(ARGS, name)) {
        const [lo, hi] = ARGS[name];
        if (args.length < lo || args.length > hi) error(tk.p, `too ${args.length < lo ? 'few' : 'many'} arguments to function '${name}'`, `${name}() needs ${lo === hi ? lo : lo + ' to ' + hi} argument${hi === 1 ? '' : 's'}, but gets ${args.length}.${name === 'digitalWrite' && args.length === 1 ? ' Write digitalWrite(pin, HIGH) or digitalWrite(pin, LOW).' : name === 'pinMode' && args.length === 1 ? ' Write pinMode(pin, OUTPUT), INPUT or INPUT_PULLUP.' : ''}`);
        else args.forEach((x, j) => { if (!x.single) return; parts[j] = intoNumber(x, /^(sqrt|pow)$/.test(name) ? 'double' : 'int', tk.p); if (parts[j] !== x && j === 0 && /^(pinMode|digital|analog|tone|noTone|pulseIn)/.test(name)) parts[j] = N(lead(x.t) + '0', I(INT, false, 0, 0)); }); // a pin number is one byte: 256 is 0
      }
      // abs(c), map(c, …) of a char calculate with its number (min('a', c) stays a char)
      if (!own && !env.fns.has(name) && (Object.prototype.hasOwnProperty.call(ARGS, name) || FLOAT_FN.has(name)) && !(/^(min|max|constrain)$/.test(name) && args.every((x) => x.k && x.k.ch))) args.forEach((x, j) => { if (x.single && x.k && x.k.ch && parts[j] === x) parts[j] = { ...cc(x), single: true }; });
      if (env.overloads.has(name)) {
        const f = pickOverload(env.overloads.get(name), args);
        return N(text(f.js), kindT(f.ret));
      }
      if (env.fnRet.has(name)) return N(text(name), kindT(env.fnRet.get(name)));
      if (env.lambdaRet.has(name)) return N(text(name), kindT(env.lambdaRet.get(name)));
      if (env.vars.has(name)) return N(text(name), null);
      if (name === '__chr' && parts.length === 1 && parts[0].single && isText(parts[0].k)) return N(text(name), CHAR, { inner: parts[0] }); // (a char, or a char pointer: see oneChar)
      if (name === '__w' && parts.length === 2) {
        const c = +parts[1].t;
        if (parts[0].single) { noVoid(parts[0], tk.p); parts[0] = intoNumber(parts[0], Object.keys(CODES).find((k) => CODES[k] === c), tk.p); }
        const a = parts[0];
        // the same width twice: x = __w(__w(x + 1, 4), 4)
        if (a.single && a.wc && a.wc === norm(c)) return N(text(name, [N(a.raw), parts[1]]), codeT(c));
        return N(text(name), codeT(c), { raw: a.t, wc: norm(c) });
      }
      if (name === 'String' && parts.length && parts[0].single) {
        // String(-7, HEX) of an int: the 16 bits of the int
        if (parts.length === 2 && isInt(parts[0]) && !/^\s*(DEC|10)\s*$/.test(parts[1].t)) { const a = cc(parts[0]), K = promote(a.k); parts[0] = K.i === 16 && a.k.lo < 0 ? N(around('__w(', a.t, ', 3)'), I(16, true)) : a; if (!/^\s*(HEX|OCT|BIN|16|8)\s*$/.test(parts[1].t)) parts[1] = N(around('__base(', parts[1].t, ')')); }
        parts[0] = shown(parts[0]); return N(text(name), STR); }
      if (name === 'sq' && args.length === 1 && isInt(args[0]) && !args[0].k.ch) {
        const K = promote(args[0].k), m = Math.max(Math.abs(K.lo), Math.abs(K.hi)) ** 2;
        return m > 2 ** 53 ? N(text(name), null) : wrap(text(name), K, 0, m);
      }
      if (name === '_BV' && args.length === 1 && isInt(args[0])) return wrap(text(name), I(INT), args[0].k.lo >= 0 && args[0].k.hi < INT - 1 ? 1 : -(2 ** 31), 2 ** Math.min(31, Math.max(0, args[0].k.hi)));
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
        if (n.sc) return N(around('(', charInto({ ...n, t: tk.w + n.t.trim() }, `__cc(${n.t.trim()}) ${tk.t[0]} 1`), ')'), CHAR);
        if (n.id && isPtr(n.k)) return N(`${tk.w}(${n.id} = __tp(${n.id}, ${tk.t === '++' ? 1 : -1}))`, n.k);
        if (n.elem) return N(`${tk.w}__ix(${n.elem.base.trim()}, ${n.elem.ix.trim()}, ${tk.t === '++' ? 1 : -1}, ${env.kcode(n.elem.kind)}, 0)`, n.k);
        return N(pre + n.t, n.k);
      }
      // *a of an array is its first element, *(a + i) is a[i]
      if (tk.t === '*' && n.id && n.k && n.k.arr && n.k.n === 1) return N(`${tk.w}${n.t.trim()}[0]`, n.k.arr.unknown ? null : n.k.arr.ch ? { ...n.k.arr, el: 1 } : n.k.arr, { star: 1, elem: n.k.arr.unknown ? null : { base: tk.w + n.t.trim(), ix: '0', kind: n.k.kind } });
      if (tk.t === '*' && n.at) return { ...n.at, t: tk.w + n.at.t.trim(), star: 1, elem: n.at.elem && { ...n.at.elem, base: tk.w + n.at.elem.base.trim() } };
      // *p++, *text
      if (tk.t === '*' && isPtr(n.k) && !(n.k.arr && n.k.arr.unknown)) { const b = tk.w + n.t.trim(), k = n.k.c ? CHAR : n.k.arr; return N(b + '[0]', k.ch ? { ...k, el: 1 } : k, { star: 1, elem: { base: b, ix: '0', kind: n.k.c ? 'char' : n.k.kind } }); }
      // &a[i]: the array from there on;  &x: a place that holds the number x
      if (tk.t === '&' && n.k && (n.k.i || n.k.f)) {
        const own = n.id && !n.decl && (scoped(n.id) || (env.vars.has(n.id) && env.vars.get(n.id).size === 1 ? [...env.vars.get(n.id)][0] : ''));
        const kind = n.elem ? n.elem.kind : own, k = kindT(kind);
        if (k && (k.i || k.f)) {
          const v = env.kcode(kind), x = n.t.trim();
          return N(tk.w + (n.elem ? `__tp(${n.elem.base.trim()}, ${n.elem.ix.trim()})` : `__rp(() => ${x}, (__v) => { ${x} = ${v > 0 ? `__w(__v, ${v})` : kind === 'char' ? '__chr(__v)' : '__v'}; })`), k.ch ? TEXT : { arr: k, n: 1, ptr: true, kind }, { amp: n });
        }
      }
      if (tk.t === '*' || tk.t === '&') return N(pre + n.t, null, tk.t === '&' && (n.id || n.elem || n.inner1) ? { amp: n } : undefined);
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
      noVoid(L, tk.p); noVoid(R, tk.p);
      const plain = (k) => N(L.t + sep + R.t, k);
      if (op === '&&' || op === '||') {
        L = cc(L); R = cc(R);
        // C gives true / false here, JavaScript one of the two values
        return (L.k && L.k.bl) && (R.k && R.k.bl) ? plain(BOOL) : N(around('!!(', L.t + sep + R.t, ')'), BOOL);
      }
      const cmp = PREC[op] === 6 || PREC[op] === 7;
      if (PREC[op] === 7 && [L, R].every((n) => n.k && (n.k.c || n.k.arr)) && [L, R].some((n) => isPtr(n.k) && !n.lit)) return N(`${lead(L.t)}__td(${L.t.trim()}, ${R.t.trim()})${sep} 0`, BOOL); // p < end
      if (cmp) {
        if (isInt(L) && isInt(R)) {
          // characters are compared as text, except with a number or the end of a char array
          if (L.k.ch !== R.k.ch || L.k.el || R.k.el || L.zero || R.zero || PREC[op] === 7) { L = cc(L); R = cc(R); }
          if (!L.k.ch) { const K = common(L.k, R.k); L = toU(L, K); R = toU(R, K); }
        } else if (L.k && R.k && ((L.k.ch && R.k.f) || (R.k.ch && L.k.f))) { L = cc(L); R = cc(R); }
        return plain(BOOL);
      }
      if (op === '+' && ((L.k && L.k.s) || (R.k && R.k.s))) {
        if (L.k && L.k.s) R = joined(R); else L = joined(L);
        return plain(STR);
      }
      // array + number: the place of an element (used by *(a + i) and pgm_read_byte(a + i))
      if (op === '+' && L.id && L.k && L.k.arr && L.k.n === 1 && isInt(R)) {
        const k = L.k.arr.unknown ? null : L.k.arr, base = L.t.trim(), ix = R.t.trim();
        return N(`${lead(L.t)}__tp(${base}, ${cc(R).t.trim()})`, { ...L.k, ptr: true }, { at: N(`${base}[${ix}]`, k && k.ch ? { ...k, el: 1 } : k, { elem: k && { base, ix, kind: L.k.kind } }) });
      }
      // the same for text and other pointers: atoi(cmd + 3), p - 1
      const ptr = (n) => isPtr(n.k) || !!(n.k && n.k.arr && n.k.n === 1);
      if ((op === '+' || op === '-') && ptr(L) && isInt(R) && !R.k.ch) {
        const base = L.t.trim(), ix = `${op === '-' ? '-' : ''}(${R.t.trim()})`, k = L.k.c ? CHAR : L.k.arr.unknown ? null : L.k.arr;
        return N(`${lead(L.t)}__tp(${base}, ${ix})`, L.k.c ? TEXT : { ...L.k, ptr: true }, op === '+' ? { at: N(`${base}[${ix}]`, k && k.ch ? { ...k, el: 1 } : k, { elem: k && { base, ix, kind: L.k.c ? 'char' : L.k.kind } }) } : undefined);
      }
      if (op === '-' && ptr(L) && ptr(R)) return N(`${lead(L.t)}__td(${L.t.trim()}, ${R.t.trim()})`, I(INT));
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
        let a = expr();
        const c = toks[i++];
        if (!c || c.t !== ':') return fail();
        let b = expr(), k = null;
        const cond = cc(n);
        if (a.k && b.k && isInt(a) && isInt(b)) { // both sides get one type: x ? 'A' : 0 is a number
          if (!!a.k.ch !== !!b.k.ch) { a = cc(a); b = cc(b); }
          if (!a.k.ch) { const K = common(a.k, b.k); a = toU(a, K); b = toU(b, K); }
        }
        if (a.k && b.k) {
          if (a.k.s && b.k.s) k = STR; else if (a.k.c && b.k.c) k = TEXT; else if (a.k.ch && b.k.ch) k = CHAR; else if (a.k.bl && b.k.bl) k = BOOL;
          else if ((a.k.f || a.k.i) && (b.k.f || b.k.i) && !a.k.ch && !b.k.ch) {
            if (a.k.f || b.k.f) k = FLOAT;
            else { const K = common(a.k, b.k), lo = Math.min(a.k.lo, b.k.lo); k = I(K.i, K.u, lo, Math.max(a.k.hi, b.k.hi)); }
          }
        }
        return N(cond.t + tk.w + '?' + a.t + c.w + ':' + b.t, k);
      }
      if (ASSIGN.has(tk.t)) {
        i++;
        let r = expr();
        noVoid(r, tk.p);
        const base = n.id || (n.sc && n.sc.name) || (n.elem && n.elem.base.trim().replace(/\[[\s\S]*$/, ''));
        if (base && isConst(base)) error(tk.p, n.id ? `assignment of read-only variable '${base}'` : `assignment of read-only location '${base}[…]'`, `${base} is const, so its value is fixed. Remove const if the sketch has to change it.`);
        else if (n.id && !scoped(n.id) && !env.vars.has(n.id) && env.fns.has(n.id)) error(tk.p, `assignment of function '${cname(env.fns.get(n.id)[0].ret)} ${n.id}()'`, `${n.id} is a function, so nothing can be stored in it. Use a variable with another name.`);
        else if (n.id && !scoped(n.id) && env.enums.has(n.id)) error(tk.p, 'lvalue required as left operand of assignment', `${n.id} is a constant of an enum, so it can't be changed.`);
        else if (n.id && n.k && n.k.arr && !n.k.ptr) error(tk.p, `incompatible types in assignment to the array '${n.id}'`, n.k.kind === 'char' ? `Text is copied into a char array with strcpy(${n.id}, …), or use a String.` : `Set one element: ${n.id}[0] = …;  (an array can't be changed as a whole).`);
        else if (n.k && n.k.f && r.k && !r.elem) intoNumber(r, 'float', tk.p);
        if (n.sc) {
          if (tk.t === '=') return N(charInto(n, intoNumber(r, 'char', tk.p).t.trim()), CHAR);
          return N(charInto(n, `__cc(${n.t.trim()}) ${tk.t.slice(0, -1)} (${cc(r).t.trim()})`), CHAR);
        }
        if (n.id && isPtr(n.k) && (tk.t === '+=' || tk.t === '-=')) return N(`${n.t}${tk.w}= __tp(${n.id}, ${tk.t === '-=' ? '-' : ''}(${cc(r).t.trim()}))`, n.k);
        if (n.id && n.k && n.k.ch) r = r.inner ? oneChar(r, tk.p) : tk.t === '=' ? intoNumber(r, 'char', tk.p) : r;
        if (n.k && n.k.s && tk.t === '+=') r = joined(r);
        const e = n.elem;
        if (e && !n.k.f && !n.k.s && !n.k.c) {
          const kc = env.kcode(e.kind);
          if (tk.t === '=' && (kc > 0 || e.kind === 'char')) r = intoNumber(r, e.kind, tk.p);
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
    let fn = null, sw = null, depth = 0;
    // index of the token after the statement that starts at token k (for the variable of a for)
    function stmtEnd(k) {
      const skip = (j) => { let d = 0; for (; j < toks.length; j++) { const t = toks[j].t; if (t && '([{'.includes(t)) d++; else if (t && ')]}'.includes(t) && --d <= 0) return j + 1; } return j; };
      const t = toks[k] && toks[k].t;
      if (t === '{') return skip(k);
      if (t === 'if' || t === 'while' || t === 'for' || t === 'switch') {
        let e = stmtEnd(skip(k + 1));
        if (t === 'if' && toks[e] && toks[e].t === 'else') e = stmtEnd(e + 1);
        return e;
      }
      if (t === 'do') { const e = stmtEnd(k + 1); return skip(e + 1) + 1; }
      for (; k < toks.length; k++) { const x = toks[k].t; if (x === ';') return k + 1; if (x && '([{'.includes(x)) k = skip(k) - 1; else if (x === '}') return k; }
      return k;
    }
    function group(close) {
      const parts = [], begin = i;
      let text = '', count = 0, last = null;
      const flush = () => { parts.push(count === 1 && last ? { ...last, t: text, single: true } : N(text)); text = ''; count = 0; last = null; };
      let nextFn, nextSw = null, params = null;
      const fors = []; // where the scopes of the for loops in this block end
      let isDecl = '', stmt0 = false; // stmt0: a statement starts here
      for (;;) {
        while (fors.length && i >= fors[fors.length - 1]) { fors.pop(); scopes.pop(); }
        const tk = toks[i];
        if (tk && tk.t === '\u0005') { i++; continue; }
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
          scopes.push(params || new Map()); params = null; depth++;
          text += w + '{' + group('}').map((x) => x.t).join(',') + '}';
          fn = oldFn; sw = oldSw; count += 2; depth--; stmt0 = true;
          scopes.pop();
          continue;
        }
        if (t === '\u0002') { // async function \u0002name(…) {
          const nm = toks[i + 1], o = toks[i + 2];
          i += 3;
          if (depth > 0) error(nm.p, "a function-definition is not allowed here before '{' token", `${nm.t}() starts inside another function. Is a closing } missing above it?`);
          scopes.push(new Map());
          text += w + t + nm.w + nm.t + o.w + '(' + group(')').map((x) => x.t).join(',') + ')';
          params = scopes.pop();
          nextFn = nm.t; count += 2;
          continue;
        }
        if (t === '=>') { i++; text += w + t; nextFn = null; count += 2; continue; }
        if (t[0] === '\u0004') { // a declaration: name = value
          const nm = toks[i + 1], eq = toks[i + 2];
          if (close === '}' && tk.p < tail && (globals.has(nm.t) || scoped(nm.t)) && !scopes[scopes.length - 1].has(nm.t)) {
            // x++; int x = 10;  the first x is the outer one. JavaScript would take both for the new
            // one, so the new one gets another name up to the end of its block
            const old = nm.t;
            let used = false;
            for (let j = begin; j < i && !used; j++) used = toks[j].t === old && !/^(\.|->)$/.test(toks[j - 1].t);
            if (used) {
              const name = env.rename(old);
              for (let j = i, d = 0; j < toks.length && d >= 0; j++) { const x = toks[j].t; if (x === old && !/^(\.|->)$/.test(toks[j - 1].t)) toks[j].t = name; else if (x && '([{'.includes(x)) d++; else if (x && ')]}'.includes(x)) d--; }
            }
          }
          if (env.noSize.has(nm.t.replace(/__s\d+$/, '')) && eq && /^__arr\(\[0\],null/.test(toks.slice(i + 3, i + 10).map((x) => x.t).join(''))) error(nm.p, depth > 0 ? `storage size of '${nm.t}' isn't known` : `array size missing in '${nm.t}'`, `Write the number of elements in the brackets:  ${nm.t}[10]`);
          i += 2;
          text += w + nm.w + nm.t; count += 2; // (int x = …: its value was already converted)
          const d = t.slice(1, -1), sc = scopes[scopes.length - 1];
          stmt0 = false;
          if (eq && eq.t === '=') {
            i++;
            let v = expr();
            if (d === 'char') v = oneChar(v, eq.p);
            noVoid(v, eq.p);
            if (/^(float|double)$/.test(d)) intoNumber(v, d, eq.p);
            text += eq.w + '=' + v.t;
          }
          if (sc.has(nm.t) && tk.p < tail) error(nm.p, `redeclaration of '${cname(d)} ${nm.t}'`, `${nm.t} is already declared in this block. To change its value, leave out the type:  ${nm.t} = …;`);
          sc.set(nm.t, d);
          if (isDecl === 'const') (sc.cs || (sc.cs = new Set())).add(nm.t);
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
          if (!close && depth === 0 && /^(if|for|while|do|switch|return|else)$/.test(t)) error(tk.p, `expected unqualified-id before '${t}'`, `${t} must be inside a function, such as setup() or loop(). Is there an extra } above it?`);
          if (t === 'let' || t === 'const') isDecl = t;
          stmt0 = false;
          i++;
          text += w + t; count += 2;
          if (t === 'const' && /^[A-Za-z_]/.test(peek() || '')) { const nm = toks[i++]; text += nm.w + nm.t; continue; } // a constant of an enum
          if (t === 'return' && peek() === ';' && fn && env.fnRet.has(fn) && env.fnRet.get(fn) !== 'void' && lenient(tk.p, `return-statement with no value, in function returning '${cname(env.fnRet.get(fn))}'`, `${fn}() has to give a value back:  return …;`) && CODES[env.fnRet.get(fn)]) text += ' 0';
          if (t === 'return' && peek() !== ';' && peek() !== '}') {
            let r = expr();
            if (fn && env.fnRet.get(fn) === 'void') { if (r.k && !r.k.v) lenient(tk.p, "return-statement with a value, in function returning 'void'", `${fn}() is a void function, so it can't give a value back. Write its type instead of void, e.g.  int ${fn}() { … }`); } else noVoid(r, tk.p);
            const ret = fn && env.fnRet.has(fn) ? env.fnRet.get(fn) : null, kc = ret ? env.kcode(ret) : 0;
            if (kc > 0 || /^(float|double|char)$/.test(ret)) r = intoNumber(r, ret, tk.p);
            if (kc > 0) r = N(around('__w(', (lead(r.t) || ' ') + (r.wc && r.wc === norm(kc) ? r.raw : r.t).trimStart(), `, ${kc})`)); // (the space: return (int)x)
            else if (ret === 'char') r = N(around('__chr(', r.t, ')'));
            text += r.t;
          } else if (t === 'if' || t === 'while' || t === 'switch' || t === 'for') {
            if (peek() !== '(') continue;
            const o = toks[i++];
            if (t === 'for') scopes.push(new Map());
            const ps = group(')');
            if (t === 'for') fors.push(stmtEnd(i));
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
        if (/^[\w$\u0003([]/.test(t) || (t[0] === '.' && t.length > 1 && t !== '...') || /^(-|\+|!|~|\*|&|\+\+|--)$/.test(t)) {
          const first = !close && depth === 0 && tk.p < tail && count === 0;
          last = expr(); text += last.t; count++;
          if (first || (!close && depth === 0 && tk.p < tail && stmt0)) {
            const id = /^[A-Za-z_]/.test(t) ? t : '';
            if (id && !env.enums.has('class ' + id)) error(tk.p, `'${id}' does not name a type`, 'Only declarations can be outside the functions. Put this statement inside setup() or loop().');
          }
          stmt0 = false;
          continue;
        }
        i++; text += w + t; count += 2; // ; : … and the rest
        stmt0 = t === ';';
      }
    }
    const parts = group(null);
    return parts.map((x) => x.t).join(',');
  }

  WB.CTypes = { preprocess, arith };
})(window.WB);
