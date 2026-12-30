'use strict';
(function (WB) {
  // ------------------------------------------------------------------
  // Arduino C++ (common subset) -> JavaScript transpiler.
  // Line numbers are preserved so errors point at the right sketch line.
  // ------------------------------------------------------------------
  const BASE_TYPES = ['bool', 'boolean', 'char', 'short', 'int', 'long', 'float', 'double', 'byte', 'word', 'String', 'size_t',
    'uint8_t', 'int8_t', 'uint16_t', 'int16_t', 'uint32_t', 'int32_t', 'uint64_t', 'int64_t', 'unsigned', 'signed', 'auto'];
  const CLASSES = ['Servo', 'WebServer', 'WiFiServer', 'WiFiClient', 'IPAddress', 'Arduino_LED_Matrix', 'ArduinoLEDMatrix', 'ModulinoButtons', 'ModulinoBuzzer', 'ModulinoPixels', 'ModulinoKnob',
    'ModulinoDistance', 'ModulinoMovement', 'ModulinoThermo', 'ModulinoColor', 'LiquidCrystal', 'LiquidCrystal_I2C', 'Adafruit_NeoPixel', 'Keypad', 'DHT', 'OneWire', 'DallasTemperature', 'Stepper', 'IRrecv', 'decode_results', 'SoftwareSerial', 'TFT_eSPI', 'XPT2046_Touchscreen', 'TS_Point', 'SPIClass', 'Arduino_ESP32RGBPanel', 'Arduino_RGB_Display', 'Arduino_GFX', 'Arduino_DataBus', 'TAMC_GT911', 'hw_timer_t', 'portMUX_TYPE', 'Preferences'];
  const QUAL = '(?:(?:const|static|volatile|unsigned|signed|inline|constexpr)\\s+)*';
  const TYPE_ALT = '(?:' + ['void'].concat(BASE_TYPES, CLASSES).join('|') + ')\\b';
  const VTYPE = '(' + BASE_TYPES.concat(CLASSES).join('|') + ')\\b';
  const NUMTYPE = '(?:' + BASE_TYPES.filter((t) => t !== 'String' && t !== 'auto').join('|') + ')\\b';
  const MORE = '(?:\\s+(?:long|int|char|short|double)\\b)*';
  const KEYWORDS = new Set(['if', 'else', 'while', 'for', 'do', 'switch', 'case', 'return', 'break', 'continue', 'sizeof', 'new', 'delete', 'default', 'goto']);
  // sizeof(type); 0: depends on the board (int is 2 bytes on AVR boards, 4 on the others)
  const SIZES = { char: 1, byte: 1, bool: 1, boolean: 1, int8_t: 1, uint8_t: 1, short: 2, int: 0, word: 2, int16_t: 2, uint16_t: 2, long: 4, float: 4, double: 0, int32_t: 4, uint32_t: 4, size_t: 0, int64_t: 8, uint64_t: 8, unsigned: 0, signed: 0, String: 0 };

  const countNL = WB.countNL;

  function protect(src) {
    const lits = [], open = []; // open: comments and texts that are never closed
    let pendingNL = 0;
    let out = '', i = 0;
    const n = src.length;
    while (i < n) {
      const c = src[i], d = src[i + 1];
      if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '/' && d === '*') {
        const start = i;
        i += 2;
        while (i < n && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] === '\n') out += '\n'; i++; }
        if (i >= n) open.push({ line: countNL(src.slice(0, start)) + 1, comment: true });
        i += 2; out += ' '; continue;
      }
      // raw string literal R"delim( … )delim" (web pages in ESP32 sketches): becomes an ordinary
      // string literal; the newlines inside it come after the statement's ';', so the line numbers stay right
      if (c === 'R' && d === '"' && !/[\w$]/.test(src[i - 1] || '')) {
        const open = src.indexOf('(', i + 2), delim = open > 0 ? src.slice(i + 2, open) : null;
        const close = delim !== null && /^[^\s()\\]{0,16}$/.test(delim) ? src.indexOf(')' + delim + '"', open + 1) : -1;
        if (close > 0) {
          const body = src.slice(open + 1, close);
          lits.push(JSON.stringify(body).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029'));
          out += '\u0003' + (lits.length - 1) + '\u0003';
          pendingNL += countNL(body);
          i = close + delim.length + 2;
          continue;
        }
      }
      if (c === '"' || c === "'") {
        let j = i + 1;
        while (j < n && src[j] !== c && src[j] !== '\n') { if (src[j] === '\\') j++; j++; }
        let lit = src.slice(i, j + (src[j] === c ? 1 : 0));
        if (src[j] !== c) { lit += c; open.push({ line: countNL(src.slice(0, i)) + 1, quote: c, lit: lits.length }); }
        lits.push(lit);
        out += '\u0003' + (lits.length - 1) + '\u0003';
        i = src[j] === c ? j + 1 : j;
        continue;
      }
      out += c; i++;
      if (pendingNL && (c === ';' || c === '{' || c === '}')) { out += '\n'.repeat(pendingNL); pendingNL = 0; }
    }
    if (pendingNL) out += '\n'.repeat(pendingNL);
    return { code: out, lits, open };
  }

  // Names declared by the sketch (variables, parameters, functions, #defines), collected while translating.
  let DECLARED = new Set();
  let FLOATS = new Set(); // float / double variables and parameters (for integer division)
  let CHARS = new Set();   // char variables (stored as 1-character strings; arithmetic uses their code)
  let STRINGS = new Set(); // String variables and String arrays (for String methods that change the string)
  let TYPES = {};          // variable name -> its C++ type, for the debugger's list of variables
  let VARS = new Map();    // variable name -> Set of its types in the sketch, for ctypes.js ("int", "A1:u8" = array, "P:int" = array parameter)
  let ENUMS = new Set();   // enum constants
  let NOSIZE = new Set();  // arrays declared with [] and no values
  let DYN = new Set();     // names that are a char in one place and an integer in another
  let REFFNS = new Map();  // user functions with reference parameters (int &x): name -> { idx, names }

  // Integer kinds, so stored values wrap like on the board (int is 16-bit on AVR boards such as the UNO R3).
  // Passed to the runtime's __w(value, code) as a number.
  const KCODE = { u8: 1, s8: 2, u16: 3, s16: 4, uint: 5, int: 6, u32: 7, s32: 8, i64: 9, bool: 10 };
  const KIND_OF = { byte: 'u8', uint8_t: 'u8', int8_t: 's8', int16_t: 's16', uint16_t: 'u16', word: 'u16', int32_t: 's32', uint32_t: 'u32', size_t: 'uint', int64_t: 'i64', uint64_t: 'i64', bool: 'bool', boolean: 'bool' };
  function intKind(words) {
    const has = (x) => words.includes(x), un = has('unsigned');
    for (const k in KIND_OF) if (has(k)) return KIND_OF[k];
    if (has('char')) return un ? 'u8' : has('signed') ? 's8' : '';
    if (words.filter((x) => x === 'long').length >= 2) return 'i64';
    if (has('long')) return un ? 'u32' : 's32';
    if (has('short')) return un ? 'u16' : 's16';
    if (has('int') || has('unsigned') || has('signed')) return un ? 'uint' : 'int';
    return '';
  }
  const noteVar = (name, desc) => { if (!VARS.has(name)) VARS.set(name, new Set()); VARS.get(name).add(desc); };
  // the type of a declaration (its words) as ctypes.js writes it
  const typeDesc = (words, dims, ptr) => {
    const k = intKind(words), one = k || (words.includes('char') ? 'char' : words.includes('float') ? 'float' : words.includes('double') ? 'double' : words.includes('String') ? 'str' : words.includes('void') && !ptr ? 'void' : 'other');
    if (dims) return `A${dims}:${ptr ? (one === 'char' ? 'text' : 'other') : one}`;
    return ptr ? (one === 'char' ? 'text' : 'P:' + one) : one;
  };
  // the runtime call that stores value E into integer variable `name` (or char variable)
  const wrapInt = (kind, e) => (kind === 'mixed' ? `__i(${e})` : `__w(${e}, ${KCODE[kind]})`);

  const chrInto = (name, e) => (DYN.has(name) ? `__lk(${name}, ${e})` : `__chr(${e})`);

  const MAX_ERRORS = 20; // a sketch full of mistakes still gives a readable list
  class CompileError {
    constructor(line, message, hint) { this.line = line; this.message = message; this.hint = hint || ''; }
  }

  // ------------------------------------------------------------------
  // Arduino-style checks on the sketch (comments and strings already removed,
  // line structure preserved): bracket balance and missing semicolons.
  // ------------------------------------------------------------------
  const OPEN = { '(': ')', '[': ']', '{': '}' };
  const CLOSE = { ')': '(', ']': '[', '}': '{' };
  const TYPE_LINE = new RegExp('^' + QUAL + TYPE_ALT + MORE + '$');
  // Mistakes that JavaScript would only call "Unexpected number" or "Unexpected identifier"
  const C_TYPES = 'void|bool|boolean|char|short|int|long|float|double|byte|word|unsigned|signed|String|size_t|u?int(?:8|16|32|64)_t';
  const C_WORDS = 'if|else|for|while|do|switch|case|default|break|continue|return|goto|new|delete|class|struct|union|enum|template|typename|operator|namespace|public|private|protected|friend|virtual|throw|try|catch|sizeof|static|const|volatile|true|false|this';
  function checkTokens(code) {
    const errs = [], T = '(?:' + C_TYPES + ')';
    const isType = (w) => new RegExp('^' + T + '$').test(w) || CLASSES.includes(w) || /^(const|static|volatile|constexpr|inline|extern|register|mutable|auto|typedef|PROGMEM|\w+_ATTR)$/.test(w);
    const what = (t) => (t[0] === '\u0003' ? 'string constant' : 'numeric constant');
    code.split('\n').forEach((L, i) => {
      if (/^\s*#/.test(L)) return;
      const n0 = errs.length, err = (m, h) => { if (errs.length === n0) errs.push(new CompileError(i + 1, m, h)); };
      let m;
      // 3.5.2 and 2nd
      if ((m = /(?<![\w.])(\d+\.\d*\.\d[\w.]*)/.exec(L))) err(`too many decimal points in number '${m[1]}'`, 'A number has one decimal point at most.');
      for (const w of L.matchAll(/(?<![\w.$\u0003])\d\w*/g)) {
        const t = w[0], next = L[w.index + t.length];
        if (/^(0[xX][0-9a-fA-F]+|0[bB][01]+|\d+)([uU]?[lL]{0,2}|[lL]{1,2}[uU]?)$/.test(t) || /^\d+[eE](\d+[fFlL]?)?$/.test(t) || next === '\u0003' || (next === '.' && /^\d+$/.test(t))) continue;
        err(`'${t}' is not a number`, 'A number has only digits, and a name must start with a letter: motor2 instead of 2motor.');
      }
      // int for = 3;  int int = 3;
      if ((m = new RegExp('(?:^|[;{}(])\\s*(?:(?:const|static|volatile)\\s+)*' + T + '(?:\\s+' + T + ')*\\s+(' + C_WORDS + ')\\s*(=(?!=)|[;,\\[])').exec(L))
        || (m = new RegExp('(?:^|[;{}])\\s*(?:(?:const|static|volatile)\\s+)*(?:' + T + '\\s+)*(void|bool|char|short|int|long|float|double|unsigned|signed)\\s*(=(?!=)|\\[)').exec(L))) err(`expected unqualified-id before '${m[2]}' token`, `${m[1]} is a word of the C++ language, so a variable can't have this name. Choose another one.`);
      // float x = 3,5;
      if ((m = new RegExp('(?:^|[;{}])\\s*(?:(?:const|static|volatile)\\s+)*' + T + '(?:\\s+' + T + ')*\\s+[A-Za-z_]\\w*\\s*=\\s*(-?\\d+)\\s*,\\s*(\\d+)\\s*[;,]').exec(L))) err('expected unqualified-id before numeric constant', `A decimal number is written with a point:  ${m[1]}.${m[2]}`);
      // int a = 5 int b = 6;
      if ((m = new RegExp('(?:(?<![\\w.])\\d[\\w.]*|\\u0003\\d+\\u0003|[=+*/%<>,-]\\s*([A-Za-z_]\\w*))[ \\t]+(' + T + ')\\s+[A-Za-z_]\\w*').exec(L)) && !(m[1] && (isType(m[1]) || KEYWORDS.has(m[1])))) err(`expected ',' or ';' before '${m[2]}'`, 'A semicolon is missing between the two statements.');
      // delay 1000;  Serial.println "hello";
      for (const w of L.matchAll(/(?<![\w$\u0003])([A-Za-z_][\w.]*)[ \t]+(\d[\w.]*|\u0003\d+\u0003)/g)) {
        if (KEYWORDS.has(w[1]) || /^(throw|extern|and|or|not|asm|__asm__)$/.test(w[1])) continue;
        if (isType(w[1])) err(`expected unqualified-id before ${what(w[2])}`, 'The name of a variable is missing here (a name starts with a letter).');
        else err(`expected ';' before ${what(w[2])}`, `The parentheses are missing:  ${w[1]}(…);`);
      }
      // void setup() delay(1);
      if ((m = /^\s*void\s+([A-Za-z_]\w*)\s*\([^()]*\)[ \t]*([A-Za-z_]\w*)/.exec(L)) && !/^(const|override|noexcept|final|__attribute__)$/.test(m[2])) { err(`expected initializer before '${m[2]}'`, `The code of ${m[1]}() has to be between curly braces:  void ${m[1]}() { … }`); errs.noBody = (errs.noBody || []).concat(m[1]); }
    });
    return errs;
  }
  function checkStructure(code) {
    const lines = code.split('\n');
    const stack = []; // {ch, line, init}
    const info = []; // per line: paren depth at end, inside initializer at end
    let lastSig = '', lastWord = '';
    for (let li = 0; li < lines.length; li++) {
      const L = lines[li];
      for (let k = 0; k < L.length; k++) {
        const ch = L[k];
        if (/[A-Za-z_]/.test(ch)) { const w = L.slice(k).match(/^[A-Za-z_]\w*/)[0]; lastWord = w; lastSig = w[w.length - 1]; k += w.length - 1; continue; }
        if (OPEN[ch]) {
          // if (x == 1 {  — the condition's ) is missing (not: a lambda or a list in the brackets)
          const at = ch === '{' && stack.length && stack[stack.length - 1];
          if (at && at.ch === '(' && stack.some((q) => q.cond) && !L.includes('->') && (at.cond ? /[\w)\]\u0003+-]/ : /[\w\u0003]/).test(lastSig)) {
            return new CompileError(li + 1, "expected ')' before '{' token", at.line !== li + 1 ? `The '(' opened on line ${at.line} is never closed.` : "A '(' on this line is never closed: every ( needs its ).");
          }
          const init = ch === '{' && (lastSig === '=' || ((lastSig === ',' || lastSig === '{') && stack.length && stack[stack.length - 1].init));
          stack.push({ ch, line: li + 1, init, isFor: ch === '(' && lastWord === 'for' && /[A-Za-z_]/.test(lastSig), cond: ch === '(' && /^(if|for|while|switch)$/.test(lastWord) && /[A-Za-z_]/.test(lastSig) });
        } else if (ch === ';' && stack.length && stack[stack.length - 1].ch === '(' && !stack[stack.length - 1].isFor) {
          const ol = stack[stack.length - 1].line;
          return new CompileError(li + 1, "expected ')' before ';'", ol !== li + 1 ? `The '(' opened on line ${ol} is never closed.` : `A '(' on this line is never closed.`);
        } else if (CLOSE[ch]) {
          const top = stack.pop();
          if (!top) return new CompileError(li + 1, `expected ';' or an expression before '${ch}' — there is an extra '${ch}' here`, 'Remove it, or add the missing opening bracket.');
          if (top.ch !== CLOSE[ch]) {
            return new CompileError(li + 1, `expected '${OPEN[top.ch]}' before '${ch}'`, `The '${top.ch}' opened on line ${top.line} is closed with '${ch}'.`);
          }
        }
        if (!/\s/.test(ch)) lastSig = ch;
      }
      const parens = stack.filter((s) => s.ch !== '{').length;
      const top = stack[stack.length - 1];
      info.push({ parens, init: !!(top && top.init) });
    }
    if (stack.length) {
      const s = stack[stack.length - 1];
      const missing = OPEN[s.ch];
      return new CompileError(s.line, `expected '${missing}' at end of input — the '${s.ch}' on this line is never closed`, `Add a matching '${missing}'.`);
    }
    // Missing semicolons (all of them)
    const semis = [];
    const nextLine = (i) => { for (let j = i + 1; j < lines.length; j++) { const t = lines[j].trim(); if (t) return t; } return ''; };
    for (let i = 0; i < lines.length; i++) {
      const t = lines[i].trim();
      if (!t || t.startsWith('#')) continue;
      if (info[i].parens > 0 || info[i].init) continue; // statement continues on the next line
      const c = t[t.length - 1];
      if (';{},:'.includes(c)) continue;
      if ('([=+-*/%<>&|!?^~.'.includes(c)) continue;
      const n = nextLine(i);
      if (n.startsWith('{') || /^([.)?:+\-*/%&|=<>^,\]]|&&|\|\|)/.test(n)) continue;
      if (/[A-Za-z_]\w*$/.test(t) && n.startsWith('(')) continue; // void setup ⏎ ()
      if (TYPE_LINE.test(t) && /^[A-Za-z_]/.test(n)) continue; // void ⏎ setup()
      if (/^(\}\s*)?(else|do)$/.test(t)) continue;
      if (/^(\}\s*)?(else\s+)?(if|for|while|switch)\s*\(.*\)$/.test(t)) continue;
      const nextTok = (n.match(/^[A-Za-z_]\w*|^\S/) || [''])[0];
      semis.push(new CompileError(i + 1, `expected ';' at end of line${nextTok && nextTok !== '}' ? ` (before '${nextTok}')` : ''}`, 'Every statement must end with a semicolon.'));
    }
    return semis.length ? semis : null;
  }

  // ------------------------------------------------------------------
  // Undeclared names, checked on the translated code (strings are placeholders).
  // ------------------------------------------------------------------
  const JS_WORDS = new Set('let const var async function await return if else for while do switch case default break continue new typeof instanceof true false null undefined of in this void delete try catch throw class NaN Infinity Math Number Array Object'.split(' '));
  function editDistance(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1].toLowerCase() === b[j - 1].toLowerCase() ? 0 : 1));
    return d[a.length][b.length];
  }
  // ------------------------------------------------------------------
  // #include checks: library exists in the simulator, is spelled right,
  // suits the selected board, and is included when its classes are used.
  // ------------------------------------------------------------------
  const MODULINO_CLASSES = ['ModulinoButtons', 'ModulinoBuzzer', 'ModulinoPixels', 'ModulinoKnob', 'ModulinoDistance', 'ModulinoMovement', 'ModulinoThermo', 'ModulinoColor', 'Modulino'];
  const LIBRARIES = {
    'Servo.h': { provides: ['Servo'] },
    'Arduino_LED_Matrix.h': { provides: ['Arduino_LED_Matrix', 'ArduinoLEDMatrix'], needs: 'matrix', boards: 'UNO Q and UNO R4 WiFi (boards with a built-in LED matrix)' },
    'Modulino.h': { provides: MODULINO_CLASSES },
    'Arduino_RouterBridge.h': { provides: ['Bridge', 'Monitor'], needs: 'bridge', boards: 'UNO Q' },
    'Arduino.h': { provides: [] },
    'LiquidCrystal.h': { provides: ['LiquidCrystal'] },
    'LiquidCrystal_I2C.h': { provides: ['LiquidCrystal_I2C'] },
    'Wire.h': { provides: [] },
    'Adafruit_NeoPixel.h': { provides: ['Adafruit_NeoPixel'] },
    'Keypad.h': { provides: ['Keypad', 'makeKeymap'] },
    'DHT.h': { provides: ['DHT'] },
    'OneWire.h': { provides: ['OneWire'] },
    'DallasTemperature.h': { provides: ['DallasTemperature'] },
    'Stepper.h': { provides: ['Stepper'] },
    'IRremote.h': { provides: ['IrReceiver', 'IRrecv', 'decode_results'], alias: 'IRremote.hpp' },
    'IRremote.hpp': { provides: ['IrReceiver', 'IRrecv', 'decode_results'], alias: 'IRremote.h' },
    'SoftwareSerial.h': { provides: ['SoftwareSerial'] },
    'SPI.h': { provides: ['SPIClass', 'SPISettings'] },
    'TFT_eSPI.h': { provides: ['TFT_eSPI'], needs: 'cyd', boards: 'CYD (ESP32 Cheap Yellow Display) — the simulator draws on its built-in screen' },
    'XPT2046_Touchscreen.h': { provides: ['XPT2046_Touchscreen', 'TS_Point'], needs: 'cyd', boards: 'CYD (ESP32 Cheap Yellow Display) — its built-in touch screen' },
    'Arduino_GFX_Library.h': { provides: ['Arduino_ESP32RGBPanel', 'Arduino_RGB_Display'], needs: 'cyd7', boards: 'CYD 7" (ESP32-8048S070C) — the simulator draws on its 800×480 screen' },
    'TAMC_GT911.h': { provides: ['TAMC_GT911'], needs: 'cyd7', boards: 'CYD 7" (ESP32-8048S070C) — its built-in touch screen' },
    'WiFi.h': { provides: ['WiFi', 'IPAddress', 'WiFiServer', 'WiFiClient'], needs: 'esp32', boards: 'ESP32 boards (simulated Wi-Fi: the Web browser window shows the pages)' },
    'WebServer.h': { provides: ['WebServer'], needs: 'esp32', boards: 'ESP32 boards (simulated Wi-Fi: the Web browser window shows the pages)' },
    'ESPmDNS.h': { provides: ['MDNS'], needs: 'esp32', boards: 'ESP32 boards' },
    'Preferences.h': { provides: ['Preferences'], needs: 'esp32', boards: 'ESP32 boards' },
    // parts of the ESP32 core that WiFi.h already brings (HelloServer starts with #include <WiFiClient.h>)
    'WiFiClient.h': { provides: [], needs: 'esp32', boards: 'ESP32 boards' },
    'WiFiServer.h': { provides: [], needs: 'esp32', boards: 'ESP32 boards' },
    'WiFiAP.h': { provides: [], needs: 'esp32', boards: 'ESP32 boards' },
    'NetworkClient.h': { provides: [], needs: 'esp32', boards: 'ESP32 boards' },
    'NetworkServer.h': { provides: [], needs: 'esp32', boards: 'ESP32 boards' },
  };
  // well-known libraries that aren't simulated, with what to use instead
  const INSTEAD = {
    'ESPAsyncWebServer.h': 'The asynchronous web server (ESPAsyncWebServer) isn\'t simulated. Use the ESP32\'s built-in <WebServer.h>: WebServer server(80); server.on("/", handler); server.send(200, "text/html", page); and server.handleClient(); in loop() — see the example "ESP32 DevKit · Wi-Fi web server".',
    'AsyncTCP.h': 'AsyncTCP (used by ESPAsyncWebServer) isn\'t simulated. Use the built-in <WebServer.h> instead (see the example "ESP32 DevKit · Wi-Fi web server").',
    'ESP8266WiFi.h': 'This library is for the ESP8266. On the ESP32 boards use #include <WiFi.h> — the functions are the same.',
    'ESP8266WebServer.h': 'This library is for the ESP8266. On the ESP32 boards use #include <WebServer.h> and WebServer server(80); — the functions are the same.',
    'ESP8266mDNS.h': 'This library is for the ESP8266. On the ESP32 boards use #include <ESPmDNS.h>.',
  };
  // Standard headers that need nothing extra in the simulator
  const STD_HEADERS = ['math.h', 'stdlib.h', 'string.h', 'stdint.h', 'stdbool.h', 'stdio.h', 'ctype.h', 'limits.h', 'avr/pgmspace.h', 'avr/io.h', 'avr/interrupt.h', 'avr/power.h', 'cmath', 'cstdint', 'cstring', 'cstdlib', 'cstdio', 'functional', 'freertos/FreeRTOS.h', 'freertos/task.h'];
  const LIB_LIST = 'Servo.h, LiquidCrystal.h, LiquidCrystal_I2C.h, Wire.h, Adafruit_NeoPixel.h, Keypad.h, DHT.h, OneWire.h + DallasTemperature.h, Stepper.h, IRremote.h, SoftwareSerial.h, SPI.h, WiFi.h + WebServer.h + ESPmDNS.h + Preferences.h (ESP32), TFT_eSPI.h + XPT2046_Touchscreen.h (CYD), Arduino_GFX_Library.h + TAMC_GT911.h (CYD 7"), Arduino_LED_Matrix.h, Modulino.h, Arduino_RouterBridge.h (UNO Q)';

  function checkIncludes(code, lits, board) {
    const errs = [];
    const lines = code.split('\n');
    const included = new Set();
    const err = (...a) => { errs.push(new CompileError(...a)); };
    for (let i = 0; i < lines.length; i++) {
      const t = lines[i].trim();
      if (!/^#\s*include\b/.test(t)) continue;
      const raw = t.replace(/\u0003(\d+)\u0003/g, (m, k) => lits[+k]);
      const m = raw.match(/^#\s*include\s*(?:<\s*([^>]+?)\s*>|"\s*([^"]+?)\s*")\s*$/);
      if (!m) { err(i + 1, '#include expects "FILENAME" or <FILENAME>', 'Example: #include <Servo.h>'); continue; }
      const name = m[1] || m[2];
      if (STD_HEADERS.includes(name)) continue;
      if (LIBRARIES[name]) {
        const lib = LIBRARIES[name];
        if (board && lib.needs === 'matrix' && !board.matrix) { err(i + 1, `${name} can't be used with the ${board.label}`, `This library is only for the ${lib.boards}. Change the board or remove the include.`); continue; }
        if (board && lib.needs === 'bridge' && board.short !== 'UNO Q') { err(i + 1, `${name} can't be used with the ${board.label}`, `The Bridge library is only for the ${lib.boards}.`); continue; }
        if (board && lib.needs === 'esp32' && !board.esp32) { err(i + 1, `${name} can't be used with the ${board.label} in the simulator`, `The simulated Wi-Fi works with the ${lib.boards}. Change the board, or remove the include.`); continue; }
        if (board && (lib.needs === 'cyd' || lib.needs === 'cyd7') && !board[lib.needs]) { err(i + 1, `${name} can't be used with the ${board.label} in the simulator`, `It works with the ${lib.boards}. Change the board, or remove the include.`); continue; }
        included.add(name);
        continue;
      }
      if (INSTEAD[name]) { err(i + 1, `fatal error: ${name}: No such file or directory`, INSTEAD[name]); continue; }
      // Not available: suggest the closest supported name (case / typo / missing .h)
      let best = null, bd = 4;
      for (const k of Object.keys(LIBRARIES)) {
        const d = editDistance(name.toLowerCase(), k.toLowerCase());
        if (d < bd) { bd = d; best = k; }
      }
      err(i + 1, `fatal error: ${name}: No such file or directory`,
        best ? `Did you mean <${best}>? (Library names are case-sensitive.)` : `This library isn't supported by the simulator. Supported libraries: ${LIB_LIST}.`);
    }
    // Library classes used without their #include
    for (const [hdr, lib] of Object.entries(LIBRARIES)) {
      if (included.has(hdr) || !lib.provides.length) continue;
      if (lib.alias && included.has(lib.alias)) continue;
      const re = new RegExp('(?<![\\w.$])(' + lib.provides.join('|') + ')\\b', 'g');
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].trim().startsWith('#')) continue;
        const mm = re.exec(lines[i]);
        re.lastIndex = 0;
        if (mm) {
          if (board && lib.needs === 'matrix' && !board.matrix) err(i + 1, `'${mm[1]}' was not declared in this scope`, `The ${board.label} has no built-in LED matrix (only the ${lib.boards} do).`);
          else if (board && lib.needs === 'bridge' && board.short !== 'UNO Q') err(i + 1, `'${mm[1]}' was not declared in this scope`, `${mm[1]} is part of the UNO Q Bridge library. On this board use Serial instead.`);
          else err(i + 1, `'${mm[1]}' was not declared in this scope`, `Add #include <${hdr}> at the top of the sketch.`);
          break; // once per library
        }
      }
    }
    return errs.length ? errs : null;
  }

  const SUPPORTED_LIBS = ['Servo', 'WiFi', 'WebServer', 'ESPmDNS', 'WiFiClient', 'WiFiServer', 'WiFiAP', 'NetworkClient', 'NetworkServer', 'functional', 'Arduino_LED_Matrix', 'Modulino', 'Arduino_RouterBridge', 'Arduino', 'LiquidCrystal', 'LiquidCrystal_I2C', 'Wire', 'Adafruit_NeoPixel', 'Keypad', 'DHT', 'OneWire', 'DallasTemperature', 'Stepper', 'IRremote', 'SoftwareSerial', 'SPI', 'TFT_eSPI', 'XPT2046_Touchscreen', 'Arduino_GFX_Library', 'TAMC_GT911', 'Preferences', 'freertos/FreeRTOS', 'freertos/task'];
  // The sketch runs as JavaScript in the page, so a sketch from a shared project must not reach
  // anything outside the simulator. Names starting with "__" are the simulator's own (and reserved
  // in C++ too), and the JavaScript object internals below lead out of the sandbox — none of them
  // exist in Arduino C++. Checked on the user's own code: comments and strings already removed.
  const FORBIDDEN_MEMBERS = /\.\s*(constructor|prototype|__proto__|__defineGetter__|__defineSetter__|__lookupGetter__|__lookupSetter__|caller|callee)\b/;
  function checkSafety(code) {
    const lineOf = (i) => WB.countNL(code.slice(0, i)) + 1;
    let m = /(?<![\w$])(__\w*|this)\b/.exec(code);
    if (m && !/^(this)$/.test(m[1])) return new CompileError(lineOf(m.index), `'${m[1]}' is not allowed in a sketch`, 'Names starting with two underscores are reserved — rename it.');
    if (m) return new CompileError(lineOf(m.index), "'this' is not supported in the simulator", 'Use the variable or object name directly.');
    m = FORBIDDEN_MEMBERS.exec(code);
    if (m) return new CompileError(lineOf(m.index), `'.${m[1]}' is not allowed in a sketch`, 'This is not part of Arduino C++.');
    return null;
  }

  function checkIdentifiers(code, known, libs, board) {
    const unsupported = (libs || []).map((l) => (l.match(/[<\u0003"]\s*([\w./-]+?)(?:\.h)?\s*[>"\u0003]?$/) || [])[1]).filter((n) => n && !SUPPORTED_LIBS.includes(n));
    const re = /(?<![\w.$\u0003])[A-Za-z_]\w*/g;
    const errs = [], seen = new Set();
    let m;
    while ((m = re.exec(code))) {
      const name = m[0];
      if (known.has(name) || JS_WORDS.has(name) || name.startsWith('__') || seen.has(name)) continue;
      seen.add(name);
      const line = WB.countNL(code.slice(0, m.index)) + 1;
      let best = null, bd = name.length < 3 ? 1 : 3; // (for a short name every other short name is "near")
      for (const k of known) {
        if (k.startsWith('__') || Math.abs(k.length - name.length) > 2) continue;
        const dd = editDistance(name, k);
        if (dd < bd) { bd = dd; best = k; }
      }
      const isCall = /^\s*\(/.test(code.slice(re.lastIndex));
      const isType = /^\s+[A-Za-z_]/.test(code.slice(re.lastIndex));
      let hint;
      if (board && board.noLed && /^(LED_BUILTIN|BUILTIN_LED)$/.test(name)) hint = `The ${board.label} has no user LED, so it has no ${name}. Wire an LED (with a resistor) to a free pin and use that pin's number.`;
      else if (unsupported.length) hint = `The library ${unsupported.map((u) => '<' + u + '.h>').join(', ')} isn't supported by the simulator. Supported: ${LIB_LIST}.`;
      else if (best) hint = `Did you mean '${best}'?`;
      else if (isType) hint = `'${name}' is not a known type. Supported libraries: ${LIB_LIST}.`;
      else if (isCall) hint = 'This function does not exist (or its library is not supported).';
      else hint = 'Declare the variable first, e.g. int ' + name + ' = 0;';
      errs.push(new CompileError(line, `'${name.replace(/__j$/, '')}' was not declared in this scope`, hint));
    }
    return errs.length ? errs : null;
  }

  function splitTop(s, sep) {
    const parts = [];
    let depth = 0, cur = '';
    for (const ch of s) {
      if (ch === '(' || ch === '[' || ch === '{') depth++;
      else if (ch === ')' || ch === ']' || ch === '}') depth--;
      if (ch === sep && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
    }
    parts.push(cur);
    return parts;
  }

  // the reference parameters of a parameter list: "int &x", "String &s" (not "&&")
  function refsOf(params) {
    const idx = [], names = [];
    (params.trim() && params.trim() !== 'void' ? splitTop(params, ',') : []).forEach((q, i) => {
      const decl = q.split('=')[0];
      if (!/(^|[^&])&(?!&)/.test(decl)) return;
      const mm = decl.replace(/\[[^\]]*\]/g, '').match(/([A-Za-z_]\w*)\s*$/);
      if (mm) { idx.push(i); names.push(mm[1]); }
    });
    return { idx, names };
  }

  function convParams(p) {
    p = p.trim();
    if (!p || p === 'void') return '';
    const conv = [];
    const list = splitTop(p, ',').map((x) => {
      let def = '';
      const eq = x.indexOf('=');
      if (eq >= 0) { def = ' = ' + x.slice(eq + 1).trim(); x = x.slice(0, eq); }
      const raw = x;
      let mark = '';
      x = x.replace(/\[[^\]]*\]/g, '');
      const m = x.match(/([A-Za-z_]\w*)\s*$/);
      if (m && raw.trim() !== m[1]) {
        const words = x.slice(0, m.index).replace(/[&*]/g, ' ').split(/\s+/).filter(Boolean), arr = /[[*]/.test(raw);
        const desc = typeDesc(words, 0, arr);
        const own = /\[/.test(raw) && desc === 'text' ? 'P:char' : desc;
        noteVar(m[1], own);
        mark = `\u0004${own}\u0004`;
        // an argument is converted to the parameter's type: f(2.9) on an int gives 2
        if (!arr && !/&/.test(raw)) {
          if (KCODE[desc]) conv.push(`${m[1]} = ${wrapInt(desc, m[1])}`);
          else if (desc === 'char') conv.push(`${m[1]} = __chr(${m[1]})`);
        }
      }
      if (m) { DECLARED.add(m[1]); TYPES[m[1]] = x.slice(0, m.index).replace(/&/g, ' ').replace(/\s+/g, ' ').trim(); }
      if (m && /\b(float|double)\b/.test(x)) FLOATS.add(m[1]);
      return (m ? mark + m[1] : '_') + def;
    });
    // in an extra parameter with a default value, so it isn't a statement the debugger stops at
    if (conv.length) list.push('__conv = (' + conv.join(', ') + ')');
    return list.join(', ');
  }

  const INT_TYPES = new Set(['short', 'int', 'long', 'byte', 'word', 'size_t', 'uint8_t', 'int8_t', 'uint16_t', 'int16_t', 'uint32_t', 'int32_t', 'uint64_t', 'int64_t', 'unsigned', 'signed']);

  function convertDeclarators(body, type, vars, kind, full, firstPtr) {
    const isClass = CLASSES.includes(type);
    const isInt = !!kind;
    return splitTop(body, ',').map((raw, nth) => {
      const star = /^\s*\*[\s*]*/.exec(raw), ptr = nth ? !!star : firstPtr; // int *a, b, *c;  (b is an int)
      if (star) raw = raw.slice(star[0].length);
      const m = raw.match(/^\s*([A-Za-z_]\w*)\s*((?:\[[^\]]*\]\s*)*)(?:\(([\s\S]*)\))?\s*(?:=\s*([\s\S]*))?$/);
      if (!m) return raw.trim();
      const name = m[1], dimsRaw = m[2], ctor = m[3], init = m[4];
      DECLARED.add(name);
      if (type === 'float' || type === 'double') FLOATS.add(name);
      TYPES[name] = (full || type) + dimsRaw.replace(/\s+/g, '');
      const dims = [...dimsRaw.matchAll(/\[([^\]]*)\]/g)].map((x) => x[1].trim() || '0');
      noteVar(name, typeDesc((full || type).split(' '), dims.length, ptr));
      if (type === 'String') STRINGS.add(name);
      if (type === 'char' && !isInt && !dims.length && !ptr) CHARS.add(name);
      if (vars && !dims.length) {
        if (isInt && !ptr) vars.ints.set(name, vars.ints.has(name) && vars.ints.get(name) !== kind ? 'mixed' : kind);
        else vars.others.add(name);
      }
      let val;
      if (init !== undefined) {
        let v = init.trim();
        if (v.startsWith('{')) v = v.replace(/\{/g, '[').replace(/\}/g, ']');
        const isLit = /^\d+$/.test(v);
        val = dims.length && (v.startsWith('[') || (type === 'char' && isLit)) ? `__arr([${dims.join(',')}], ${v}${type === 'char' && !ptr ? ', 1' : isInt && !ptr ? ', 0, ' + KCODE[kind] : ''})`
          : ptr ? v : isInt && !dims.length ? wrapInt(kind, v) : type === 'char' && !dims.length ? `__chr(${v})`
          : type === 'String' && !dims.length && !isLit ? `String(${v})` : v;
      } else if (ctor !== undefined) val = isClass ? `new ${type}(${ctor})` : `(${ctor})`;
      else if (dims.length) { if (/^\[\s*\]/.test(dimsRaw)) NOSIZE.add(name); val = `__arr([${dims.join(',')}], null${type === 'char' && !ptr ? ', 1' : ''})`; }
      else if (isClass) val = `new ${type}()`;
      else if (type === 'String') val = '""';
      else val = '0';
      return `\u0004${typeDesc((full || type).split(' '), dims.length, ptr)}\u0004${name} = ${val}`; // (its type, for ctypes.js)
    }).join(', ');
  }

  // Wrap assignments to integer variables so they truncate and wrap like C (x = a / b; x += 0.5;
  // b <<= 1 on a byte ...), and assignments to char variables so they stay characters.
  function intAssignments(code, ints) {
    const names = [...ints.keys(), ...[...CHARS].filter((n) => !ints.has(n))];
    if (!names.length) return code;
    const re = new RegExp('(?<![\\w.$])(' + names.join('|') + ')\\s*(<<=|>>=|[-+*/%&|^]?=)(?!=)', 'g');
    let out = '', last = 0, m;
    while ((m = re.exec(code))) {
      const before = prevNonSpace(code, m.index);
      if (!/[;{}()\n]/.test(before) && !/\belse\s*$/.test(code.slice(Math.max(0, m.index - 8), m.index))) continue;
      let j = re.lastIndex, d = 0;
      for (; j < code.length; j++) {
        const c = code[j];
        if (c === '(' || c === '[' || c === '{') d++;
        else if (c === ')' || c === ']' || c === '}') { if (d === 0) break; d--; }
        else if ((c === ';' || c === ',') && d === 0) break;
      }
      const expr = code.slice(re.lastIndex, j);
      const name = m[1], op = m[2], bin = op.slice(0, -1);
      let val;
      if (ints.has(name)) val = wrapInt(ints.get(name), op === '=' ? expr : name + ' ' + bin + ' (' + expr + ')');
      else val = chrInto(name, op === '=' ? expr : '__cc(' + name + ') ' + bin + ' (' + expr + ')');
      out += code.slice(last, m.index) + name + ' = ' + val;
      last = j;
      re.lastIndex = j;
    }
    return out + code.slice(last);
  }

  function processDecls(code) {
    const hoisted = [];
    const vars = { ints: new Map(), others: new Set() };
    const code0 = code;
    let statics = 0;
    const out = run(code, 0);
    for (const n of vars.others) vars.ints.delete(n);
    // parameters count too: an int parameter wraps like a variable; the same name with another type elsewhere doesn't
    for (const [n, set] of VARS) {
      const kinds = [...set].filter((d) => !/^A\d:/.test(d));
      if (!kinds.length) continue;
      if (kinds.every((d) => KCODE[d])) vars.ints.set(n, kinds.length === 1 ? kinds[0] : 'mixed');
      else {
        vars.ints.delete(n);
        if (kinds.every((d) => KCODE[d] || d === 'char')) { CHARS.add(n); if (kinds.length > 1) DYN.add(n); }
      }
    }
    return { code: out, hoisted, ints: vars.ints };

    function run(code, depth) {
    let out = '', i = 0;
    while (i < code.length) {
      const ch = code[i];
      if (ch === '\u0001') {
        const end = code.indexOf('\u0001', i + 1);
        const tag = code.slice(i + 1, end);
        const isStatic = tag[1] === 'S';
        // a static local is stored outside its function, so its name must be free there: two
        // functions with "static int n" (or a global n) get one of their own each
        if (isStatic && depth > 0) {
          const nm = (/^\s*([A-Za-z_]\w*)/.exec(code.slice(end + 1)) || [])[1];
          if (nm && (code0.match(new RegExp('\\u0001[^\\u0001]*\\u0001\\s*' + nm + '(?![\\w$])', 'g')) || []).length > 1) {
            let d = 0, z = end + 1;
            for (; z < code.length; z++) { if (code[z] === '{') d++; else if (code[z] === '}' && --d < 0) break; }
            const nn = nm + '__s' + ++statics;
            code = code.slice(0, end + 1) + code.slice(end + 1, z).replace(new RegExp('(?<![\\w.$])' + nm + '(?![\\w$])', 'g'), nn) + code.slice(z);
          }
        }
        const [type, kind, full, ptr, amp] = tag.slice(3).split('#');
        let j = end + 1, d = 0;
        for (; j < code.length; j++) {
          const c = code[j];
          if (c === '(' || c === '[' || c === '{') d++;
          else if (c === ')' || c === ']' || c === '}') { if (d === 0) break; d--; }
          else if (c === ';' && d === 0) break;
        }
        let body = code.slice(end + 1, j);
        // a lambda in the value (auto f = [](…) { int t = …; }) has declarations of its own
        if (body.includes('\u0001')) body = run(body, depth + 1);
        let decl;
        const colon = splitTop(body, ':');
        if (code[j] === ')' && colon.length === 2) {
          const nm = colon[0].trim(), list = colon[1].trim(), end = amp ? stmtEnd(code, j + 1) : 0;
          let desc = typeDesc((full || type).split(' '));
          // for (int &x : list) x = 0;  x is the element itself: a pointer to it, with x[0] in the loop
          const el = type !== 'auto' ? desc : ((/^A1:(\w+)$/.exec([...(VARS.get(list) || [])].join()) || [])[1] || 'other');
          const uses = new RegExp('(?<![\\w.$])' + nm + '(?![\\w$])', 'g');
          const writes = new RegExp('(?<![\\w.$])' + nm + '\\s*(?:=(?!=)|[-+*/%&|^]=|<<=|>>=|\\+\\+|--|\\.\\s*(?:toUpperCase|toLowerCase|trim|replace|remove|setCharAt|concat)\\b)|(?:\\+\\+|--)\\s*' + nm + '(?![\\w$])');
          const byRef = amp && el !== 'other' && writes.test(code.slice(j + 1, end));
          if (byRef) {
            code = code.slice(0, j + 1) + code.slice(j + 1, end).replace(uses, nm + '[0]') + code.slice(end);
            if (el === 'str') STRINGS.add(nm);
            desc = el === 'str' ? 'A1:str' : 'P:' + el;
          }
          decl = 'let \u0004' + desc + '\u0004' + nm + ' of ' + (byRef ? `__refs(${list})` : list); // range-based for
          DECLARED.add(nm); TYPES[nm] = full || type; noteVar(nm, desc);
        } else decl = (tag[0] === 'C' ? 'const' : 'let') + ' ' + convertDeclarators(body, type, vars, kind, full, ptr);
        const pad = '\n'.repeat(Math.max(0, countNL(body) - countNL(decl)));
        if (isStatic && depth > 0) {
          hoisted.push(decl.replace(/\n/g, ' ')+ ';');
          out += '\n'.repeat(countNL(body));
          i = code[j] === ';' ? j + 1 : j;
          continue;
        }
        out += decl + pad;
        i = j;
        continue;
      }
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      out += ch; i++;
    }
    return out;
    }
  }

  // the end of the statement that starts at k (of a loop: { … }, or up to its ;)
  function stmtEnd(s, k) {
    let d = 0;
    for (; k < s.length; k++) {
      const c = s[k];
      if ('([{'.includes(c)) d++;
      else if (')]}'.includes(c)) { d--; if (d < 0) return k; }
      if (d === 0 && (c === ';' || c === '}') && !/^\s*else\b/.test(s.slice(k + 1, k + 40))) return k + 1;
    }
    return k;
  }

  function matchClose(s, k) {
    let d = 0;
    for (; k < s.length; k++) {
      const c = s[k];
      if (c === '(' || c === '[') d++;
      else if (c === ')' || c === ']') { d--; if (d === 0) return k + 1; }
    }
    return k;
  }

  function convertCasts(code) {
    const re = new RegExp('\\(\\s*' + QUAL + '(' + NUMTYPE.slice(3, -3) + ')\\b' + MORE + '\\s*(\\**)\\s*\\)(?=\\s*[\\w(\\u0003.!~-])', 'g');
    let out = '', last = 0, m;
    while ((m = re.exec(code))) {
      out += code.slice(last, m.index);
      if (/\w$/.test(out)) out += ' '; // return(int)x
      let j = re.lastIndex;
      while (/\s/.test(code[j])) j++;
      const t = m[1];
      if (m[2]) { last = re.lastIndex; continue; }
      let k = j;
      if (code[k] === '(') k = matchClose(code, k);
      else {
        if ('-!~'.includes(code[k])) k++;
        while (k < code.length && /[\w.\u0003]/.test(code[k])) k++;
        while (code[k] === '(' || code[k] === '[') k = matchClose(code, k);
      }
      const kind = intKind(m[0].replace(/[()*]/g, ' ').split(/\s+/));
      if (kind && kind !== 'bool') { out += wrapInt(kind, convertCasts(code.slice(j, k))); last = k; re.lastIndex = k; continue; } // (int)x, (unsigned long)y: wraps to the type
      const fn = /^(float|double)$/.test(t) ? 'float' : t === 'char' ? 'char' : 'bool';
      out += fn + '(' + convertCasts(code.slice(j, k)) + ')';
      last = k;
      re.lastIndex = k;
    }
    return out + code.slice(last);
  }


  // x++ / --x on integer and char variables: the new value wraps like on the board (byte 255 + 1 = 0).
  // As a statement (or a for-loop step) it becomes a plain assignment; inside an expression the
  // value of x++ is still the old one.
  function incDec(code, ints) {
    const names = [...ints.keys(), ...[...CHARS].filter((n) => !ints.has(n))];
    if (!names.length) return code;
    const N = names.join('|');
    const re = new RegExp('(?<![\\w.$\\]])(' + N + ')\\s*(\\+\\+|--)|(\\+\\+|--)\\s*(' + N + ')(?![\\w$\\[.])', 'g');
    return code.replace(re, (m, n1, op1, op2, n2, off, src) => {
      const name = n1 || n2, d = (op1 || op2) === '++' ? '+ 1' : '- 1';
      const nx = (src.slice(off + m.length).match(/^\s*(\S)/) || [])[1] || '';
      const pv = prevNonSpace(src, off);
      const stmt = (/[;{})\n]/.test(pv) || /\belse\s*$/.test(src.slice(Math.max(0, off - 8), off))) && /[;)]/.test(nx);
      const val = ints.has(name) ? wrapInt(ints.get(name), name + ' ' + d) : chrInto(name, `__cc(${name}) ${d}`);
      if (stmt) return `${name} = ${val}`;
      if (op2) return `(${name} = ${val})`;
      return `((__o) => (${name} = ${val}, __o))(${name})`;
    });
  }

  // 'A' + 2, c - 'a', c + 1: chars are 1-character strings here, so in + and - they are turned
  // into their character code (__cc) — for + only when the other side is clearly a number, so
  // "text" + c and String + c still append the character.
  function charArith(code, lits, ints) {
    const isCharLit = (t) => { const m = /^\u0003(\d+)\u0003$/.exec(t); return !!m && lits[+m[1]][0] === "'"; };
    const numericTok = (t) => /^\d/.test(t) || isCharLit(t) || CHARS.has(t) || ints.has(t) || FLOATS.has(t);
    const tokBefore = (j) => {
      if (code[j] === '\u0003') { const a = code.lastIndexOf('\u0003', j - 1); return code.slice(a, j + 1); }
      let a = j; while (a >= 0 && /[\w$.]/.test(code[a])) a--;
      return code.slice(a + 1, j + 1);
    };
    const tokAfter = (r) => {
      if (code[r] === '\u0003') { const b = code.indexOf('\u0003', r + 1); return code.slice(r, b + 1); }
      let b = r; while (b < code.length && /[\w$.]/.test(code[b])) b++;
      return code[b] === '(' ? '' : code.slice(r, b);
    };
    const charVars = [...CHARS].filter((n) => !ints.has(n));
    const tokRe = new RegExp('\\u0003\\d+\\u0003' + (charVars.length ? '|(?<![\\w.$])(?:' + charVars.join('|') + ')(?![\\w$(\\[.])' : ''), 'g');
    const wraps = [];
    let m;
    while ((m = tokRe.exec(code))) {
      const t = m[0];
      if (t[0] === '\u0003' && !isCharLit(t)) continue;
      const s0 = m.index, e0 = s0 + t.length;
      let ok = false;
      let i = s0 - 1; while (i >= 0 && /[ \t]/.test(code[i])) i--;
      if ((code[i] === '+' || code[i] === '-') && code[i - 1] !== code[i]) {
        let j = i - 1; while (j >= 0 && /[ \t]/.test(code[j])) j--;
        if (j >= 0 && /[\w$\u0003)\]]/.test(code[j])) ok = code[i] === '-' || numericTok(tokBefore(j));
      }
      if (!ok) {
        let k = e0; while (k < code.length && /[ \t]/.test(code[k])) k++;
        if ((code[k] === '+' || code[k] === '-') && code[k + 1] !== code[k] && code[k + 1] !== '=') {
          let r = k + 1; while (r < code.length && /[ \t]/.test(code[r])) r++;
          ok = code[k] === '-' || numericTok(tokAfter(r));
        }
      }
      if (ok) wraps.push([s0, e0]);
    }
    for (const [a, b] of wraps.reverse()) code = code.slice(0, a) + '__cc(' + code.slice(a, b) + ')' + code.slice(b);
    return code;
  }

  // String methods that change the string itself: s.toUpperCase(); s.trim(); s.replace(a, b); ...
  // (JavaScript strings can't change, so the result is stored back into the variable).
  function stringInPlace(code) {
    if (!STRINGS.size) return code;
    const tgt = '((?:' + [...STRINGS].join('|') + ')(?:\\[[^\\]]*\\])?)';
    const pre = '(^|[;{}\\n)]|\\belse\\b)(\\s*)';
    code = code.replace(new RegExp(pre + tgt + '\\.(toUpperCase|toLowerCase|trim)\\s*\\(\\s*\\)(?=\\s*;)', 'g'), (m, p, ws, x, fn) => `${p}${ws}${x} = ${x}.${fn}()`);
    code = code.replace(new RegExp(pre + tgt + '\\.(replace|remove|setCharAt|concat)\\s*\\(', 'g'), (m, p, ws, x, fn) => `${p}${ws}${x} = __s_${fn}(${x}, `);
    return code;
  }

  // Wrap code ranges [a, b) in pre ... post. Ranges may be nested (a print inside a print):
  // the innermost are wrapped first and the outer ones grow by what was inserted inside them.
  function wrapRanges(code, ranges, pre, post) {
    const done = [];
    for (const [a, b0] of [...ranges].sort((x, y) => y[0] - x[0] || x[1] - y[1])) {
      const b = b0 + done.filter(([s, e]) => s >= a && e <= b0).length * (pre.length + post.length);
      code = code.slice(0, a) + pre + code.slice(a, b) + post + code.slice(b);
      done.push([a, b0]);
    }
    return code;
  }

  // Serial.print(x) / lcd.print(x) / String(x) of a float or double prints 2 decimals, also when the
  // value happens to be whole (sqrt(16.0) -> 4.00): the argument is marked with __fl().
  // (what is inside int(…), __div(…) and so on doesn't count: 7 / 2 * 2.0 is a float, int(2.9) + 1 isn't)
  function withoutInts(s) {
    const re = /(?<![\w.$])(?:int|long|byte|word|char|bool|__div|__i|__w|__cc)\s*\(/g;
    let out = '', last = 0, m;
    while ((m = re.exec(s))) {
      out += s.slice(last, m.index) + '0';
      last = re.lastIndex = matchClose(s, re.lastIndex - 1);
    }
    return out + s.slice(last);
  }
  function floatPrints(code) {
    const re = /(\.(?:print|println)|(?<![\w.$])String)\s*\(/g;
    const edits = [];
    let m;
    while ((m = re.exec(code))) {
      const open = re.lastIndex - 1, close = matchClose(code, open);
      const first = splitTop(code.slice(open + 1, close - 1), ',')[0];
      if (!first.trim() || /^\s*String\s*\(/.test(first) || !isFloatOperand(withoutInts(first))) continue;
      edits.push([open + 1, open + 1 + first.length]);
    }
    return wrapRanges(code, edits, '__fl(', ')');
  }

  // Reference parameters (void swap(int &a, int &b)): the function gets a small object whose .v
  // reads and writes the caller's variable, so changes inside the function reach the caller.
  function refParams(code, ints) {
    for (const [name, info] of REFFNS) {
      let d = code.indexOf('async function \u0002' + name + '(');
      if (d < 0) { // a lambda stored in a variable: name = … async (…) => {
        const lm = new RegExp('(?<![\\w.$])' + name + '\\s*=\\s*[^;]*?async \\(').exec(code);
        if (!lm) continue;
        d = lm.index + lm[0].length - 'async ('.length;
      }
      const k = code.indexOf('{', matchClose(code, code.indexOf('(', d)));
      let depth = 0, e = k;
      for (; e < code.length; e++) { if (code[e] === '{') depth++; else if (code[e] === '}') { depth--; if (depth === 0) break; } }
      const body = code.slice(k, e).replace(new RegExp('(?<![\\w.$\\u0002])(' + info.names.join('|') + ')(?![\\w$])', 'g'), '$1.v');
      code = code.slice(0, k) + body + code.slice(e);
    }
    for (const [name, info] of REFFNS) {
      const re = new RegExp('(?<![\\w.$\\u0002])' + name + '\\s*\\(', 'g');
      const edits = [];
      let m;
      while ((m = re.exec(code))) {
        const open = re.lastIndex - 1, close = matchClose(code, open);
        const args = splitTop(code.slice(open + 1, close - 1), ',');
        let changed = false;
        const out = args.map((a, i) => {
          if (!info.idx.includes(i) || !a.trim()) return a;
          changed = true;
          const t = a.trim();
          const lv = /^[A-Za-z_$][\w$]*(?:\s*\[[^\]]*\]|\.[A-Za-z_$][\w$]*)*$/.test(t);
          const set = !lv ? 'void 0' : ints.has(t) ? `${t} = ${wrapInt(ints.get(t), '__v')}` : CHARS.has(t) ? `${t} = ${chrInto(t, '__v')}` : `${t} = __v`;
          return a.match(/^\s*/)[0] + `__ref(() => (${t}), (__v) => (${set}))`;
        });
        if (changed && !edits.some(([a, b]) => open + 1 < b && close - 1 > a)) edits.push([open + 1, close - 1, out.join(',')]);
      }
      for (const [a, b, txt] of edits.sort((x, y) => y[0] - x[0])) code = code.slice(0, a) + txt + code.slice(b);
    }
    return code;
  }

  // typedef unsigned long ulong;  /  using u8 = uint8_t;  the new name is replaced by the type
  // typedef void (*Handler)(int);  becomes std::function<void(int)>, which is known further on
  function convertTypedefs(code) {
    const put = (rest, name, type) => rest.replace(new RegExp('(?<![\\w.$])' + name + '(?![\\w$])', 'g'), type);
    const re = /\btypedef\s+(?!enum\b|struct\b|class\b|union\b)([^;{}]+);|\busing\s+([A-Za-z_]\w*)\s*=\s*([^;{}]+);/;
    for (let guard = 0, from = 0; guard < 200; guard++) {
      const m = re.exec(code.slice(from));
      if (!m) break;
      const at = from + m.index, rest = code.slice(at + m[0].length);
      let name = m[2], type = m[3];
      if (m[1] !== undefined) {
        const fp = /^([\s\S]*?)\(\s*\*\s*([A-Za-z_]\w*)\s*\)\s*\(([\s\S]*)\)\s*$/.exec(m[1]);
        const plain = /^([\s\S]*[\s*&>])([A-Za-z_]\w*)\s*$/.exec(m[1]);
        if (fp) { name = fp[2]; type = `std::function<${fp[1].trim()}(${fp[3].trim()})>`; } else if (plain) { name = plain[2]; type = plain[1]; } else { from = at + 7; continue; } // (an array type: not supported)
      } else {
        const fp = /^([\s\S]*?)\(\s*\*\s*\)\s*\(([\s\S]*)\)\s*$/.exec(type);
        if (fp) type = `std::function<${fp[1].trim()}(${fp[2].trim()})>`;
      }
      code = code.slice(0, at) + '\n'.repeat(countNL(m[0])) + put(rest, name, type.trim().replace(/\s+/g, ' '));
      from = at;
    }
    return code;
  }

  // enum Color { RED, GREEN = 5, BLUE };   -> const RED = 0; const GREEN = (5); const BLUE = (GREEN) + 1;
  // enum class Mode : uint8_t { OFF, ON };   -> const Mode = { OFF: 0, ON: 1 };  (Mode::ON -> Mode.ON)
  // typedef enum { ... } Name;  /  enum T { ... } var;   The enum's name then works as a type (an int).
  function convertEnums(code) {
    const types = [];
    code = code.replace(/(?:\btypedef\s+)?\benum\s+(class\s+|struct\s+)?([A-Za-z_]\w*)?\s*(?::\s*[\w\s]+?)?\{([^{}]*)\}\s*([A-Za-z_]\w*)?\s*;/g, (m, cls, name, body, after) => {
      const isTypedef = /^\s*typedef\b/.test(m);
      const items = splitTop(body, ',').map((x) => x.trim()).filter(Boolean);
      let prev = null;
      const vals = items.map((it) => {
        const [n, v] = it.split('=').map((x) => x.trim());
        const val = v !== undefined ? `(${v})` : prev === null ? '0' : `(${cls ? (name + '.') : ''}${prev}) + 1`;
        prev = n;
        return [n, val];
      });
      let out;
      if (cls && name) {
        DECLARED.add(name); ENUMS.add('class ' + name);
        // values may refer to earlier ones: build the object step by step
        out = `const ${name} = {}; ` + vals.map(([n, v]) => `${name}.${n} = ${v.replace(new RegExp('(?<![\\w.$])(' + vals.map((x) => x[0]).join('|') + ')(?![\\w$])', 'g'), name + '.$1')};`).join(' ');
      } else {
        vals.forEach(([n]) => { DECLARED.add(n); ENUMS.add(n); });
        out = vals.map(([n, v]) => `const ${n} = ${v};`).join(' ');
      }
      if (name) types.push(name);
      if (after) { if (isTypedef) types.push(after); else { DECLARED.add(after); out += ` let ${after} = 0;`; } }
      return out + '\n'.repeat(countNL(m));
    });
    // the enum's name used as a type, e.g. "Color c = RED;", "enum Color c;", "void paint(Color c)"
    for (const t of types) {
      code = code.replace(new RegExp('(?<![\\w.$])(?:enum\\s+)?' + t + '(?=\\s*[&*]?\\s+[A-Za-z_]|\\s*[&*]\\s*[A-Za-z_])', 'g'), 'int');
      code = code.replace(new RegExp('(?<![\\w.$])' + t + '\\s*::\\s*', 'g'), t + '.');
      // State(x) and (State)x make a value of the enum from a number
      code = code.replace(new RegExp('\\(\\s*(?:enum\\s+)?' + t + '\\s*\\)(?=\\s*[\\w(])', 'g'), '(int)').replace(new RegExp('(?<![\\w.$])' + t + '(?=\\s*\\()', 'g'), 'int');
    }
    return code;
  }

  // ------------------------------------------------------------------
  // Integer division like C: a / b becomes __div(a, b) unless an operand is clearly a float
  // (a float literal, a float/double variable or parameter, a float cast or a maths function).
  // __div truncates when both values are whole numbers at run time.
  // ------------------------------------------------------------------
  const FLOAT_FNS = ['sqrt', 'pow', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'exp', 'log', 'log10', 'cbrt', 'hypot', 'sinh', 'cosh', 'tanh', 'strtod', 'fmod', 'fabs', 'degrees', 'radians', 'float', 'double', 'toFloat', 'toDouble', 'parseFloat'];
  const FLOAT_CONSTS = ['PI', 'HALF_PI', 'TWO_PI', 'DEG_TO_RAD', 'RAD_TO_DEG', 'EULER'];
  function isFloatOperand(s) {
    if (/(^|[^\w.$])(\d+\.\d*|\.\d+|\d+[eE][-+]?\d+)/.test(s)) return true;
    if (new RegExp('(?<![\\w.$])(' + FLOAT_FNS.join('|') + ')\\s*\\(').test(s)) return true;
    if (new RegExp('(?<![\\w.$])(' + FLOAT_CONSTS.join('|') + ')\\b').test(s)) return true;
    for (const n of FLOATS) if (new RegExp('(?<![\\w.$])' + n + '\\b').test(s)) return true;
    return false;
  }
  function matchOpen(s, k) { // k at ')' or ']' -> index of the matching opener
    let d = 0;
    for (; k >= 0; k--) {
      const c = s[k];
      if (c === ')' || c === ']') d++;
      else if (c === '(' || c === '[') { d--; if (d === 0) return k; }
    }
    return 0;
  }
  const isWord = (c) => c !== undefined && /[\w.$\u0003]/.test(c);
  function intDivisions(code) {
    let i = 0;
    for (let guard = 0; guard < 100000; guard++) {
      let k = code.indexOf('/', i);
      if (k < 0) break;
      if (code[k + 1] === '=' || code[k + 1] === '/' || code[k + 1] === '*' || code[k - 1] === '*') { i = k + 1; continue; }
      // left operand: the whole * / % chain before the operator (C evaluates left to right)
      let j = k - 1;
      for (;;) {
        while (j >= 0 && /[ \t]/.test(code[j])) j--;
        const end = j;
        for (;;) {
          if (code[j] === ')' || code[j] === ']') { j = matchOpen(code, j) - 1; continue; }
          if (isWord(code[j])) { j--; continue; }
          break;
        }
        if (j === end) break; // no term
        while (j >= 0 && /[!~]/.test(code[j])) j--;
        let q = j;
        while (q >= 0 && /[ \t]/.test(code[q])) q--;
        if ((code[q] === '*' || code[q] === '%' || code[q] === '/') && code[q - 1] !== '*' && code[q - 1] !== '/') { j = q - 1; continue; }
        break;
      }
      let L = j + 1;
      while (L < k && /\s/.test(code[L])) L++;
      // right operand: one unary / postfix expression
      let r = k + 1;
      while (/[ \t]/.test(code[r])) r++;
      const rs = r;
      while (/[-+!~ \t]/.test(code[r])) r++;
      if (code[r] === '(') r = matchClose(code, r);
      else {
        const t0 = r;
        while (r < code.length) {
          if (isWord(code[r])) { r++; continue; }
          if ((code[r] === '+' || code[r] === '-') && /^\d[\d.]*[eE]$/.test(code.slice(t0, r))) { r++; continue; }
          break;
        }
      }
      while (code[r] === '(' || code[r] === '[') { r = matchClose(code, r); while (isWord(code[r])) r++; }
      const left = code.slice(L, k), right = code.slice(rs, r);
      if (!left.trim() || !right.trim() || isFloatOperand(left) || isFloatOperand(right)) { i = k + 1; continue; }
      code = code.slice(0, L) + '__div(' + left.replace(/\s+$/, '') + ', ' + right + ')' + code.slice(r);
      i = L + 6;
    }
    return code;
  }

  function prevNonSpace(s, i) { i--; while (i >= 0 && /\s/.test(s[i])) i--; return i >= 0 ? s[i] : ''; }

  // index after the statement at k (if … else …, a loop, a block, or up to its ';')
  function statementEnd(s, k) {
    const ws = (j) => { while (j < s.length && /\s/.test(s[j])) j++; return j; };
    const skip = (j) => { let d = 0; for (; j < s.length; j++) { if ('([{'.includes(s[j])) d++; else if (')]}'.includes(s[j]) && --d <= 0) return j + 1; } return j; };
    k = ws(k);
    if (s[k] === '{') return skip(k);
    const w = (/^(?:if|for|while|switch|do)\b/.exec(s.slice(k, k + 7)) || [''])[0];
    if (w === 'do') { const e = ws(statementEnd(s, k + 2)); return s.indexOf(';', skip(ws(e + 5))) + 1; }
    if (w) {
      const e = statementEnd(s, skip(ws(k + w.length))), n = ws(e);
      return w === 'if' && /^else\b/.test(s.slice(n, n + 5)) ? statementEnd(s, n + 4) : e;
    }
    for (; k < s.length; k++) { if (s[k] === ';') return k + 1; if ('([{'.includes(s[k])) k = skip(k) - 1; }
    return k;
  }

  function injectTicks(s) {
    const ins = [];
    const re = /\b(while|for)\s*\(|\bdo\s*\{/g;
    let m;
    while ((m = re.exec(s))) {
      if (m[0].startsWith('do')) { ins.push({ pos: m.index + m[0].length, text: ' await __tick();' }); continue; }
      let j = m.index + m[0].length, depth = 1;
      while (j < s.length && depth > 0) { if (s[j] === '(') depth++; else if (s[j] === ')') depth--; j++; }
      let k = j;
      while (k < s.length && /\s/.test(s[k])) k++;
      if (s[k] === '{') ins.push({ pos: k + 1, text: ' await __tick();' });
      else if (s[k] === ';') {
        if (!(m[1] === 'while' && prevNonSpace(s, m.index) === '}')) ins.push({ pos: k, text: '{ await __tick(); }', del: 1 });
      } else {
        ins.push({ pos: k, text: '{ await __tick(); ' });
        ins.push({ pos: statementEnd(s, k), text: ' }' });
      }
    }
    ins.sort((a, b) => b.pos - a.pos);
    for (const it of ins) s = s.slice(0, it.pos) + it.text + s.slice(it.pos + (it.del || 0));
    return s;
  }

  // setup() and loop() must both be defined. A near miss (Setup, LOOP, setp, void loop without
  // its braces...) gets a hint and its line, so a beginner sees what to fix.
  function checkSetupLoop(src, userFns) {
    const errs = [];
    const plain = src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/\/\/.*$/gm, '');
    const lines = plain.split('\n');
    for (const name of ['setup', 'loop']) {
      if (userFns.has(name)) continue;
      let line = null, hint = '';
      const near = [...userFns].find((f) => f.toLowerCase() === name || (f.length > 2 && editDistance(f.toLowerCase(), name) === 1));
      if (near) {
        hint = near.toLowerCase() === name
          ? `Your function is called ${near}() — it must be written exactly ${name}() (all lower-case).`
          : `Your function is called ${near}() — did you mean ${name}()? It must be spelled exactly ${name}().`;
        const re = new RegExp('\\b' + near + '\\s*\\(');
        const i = lines.findIndex((l) => re.test(l));
        if (i >= 0) line = i + 1;
      } else {
        const i = lines.findIndex((l) => new RegExp('\\b' + name + '\\s*\\(').test(l));
        if (i >= 0) { line = i + 1; hint = `${name}() is used but not defined. Write it as  void ${name}() { … }  with its curly braces.`; }
        else hint = name === 'setup'
          ? 'Every Arduino sketch needs  void setup() { … }  — it runs once at the start.'
          : 'Every Arduino sketch needs  void loop() { … }  — it runs over and over after setup().';
      }
      errs.push(new CompileError(line, `undefined reference to \`${name}'`, hint));
    }
    return errs.length ? errs : null;
  }

  function transpile(src, apiNames, opts) {
    opts = opts || {};
    const libs = [];
    DECLARED = new Set();
    FLOATS = new Set();
    CHARS = new Set();
    STRINGS = new Set();
    REFFNS = new Map();
    VARS = new Map();
    ENUMS = new Set();
    NOSIZE = new Set();
    DYN = new Set();
    TYPES = {};
    let { code, lits, open } = protect(src.replace(/\r\n?/g, '\n'));

    // #include lines, then Arduino-style structure checks (brackets, semicolons)
    // Independent problems are all reported (as the Arduino IDE lists several errors); a later
    // stage runs only when the earlier ones found nothing, since it relies on what they check.
    let preErrs = []; // wrong uses of a #define: reported together with what the later stages find
    const fail = (list) => {
      const all = preErrs.concat(list).sort((a, b) => (a.line || 1e9) - (b.line || 1e9)).slice(0, MAX_ERRORS);
      all[0].all = all;
      return { error: all[0], errors: all };
    };
    const cut = open.find((o) => o.comment);
    if (cut) return fail([new CompileError(cut.line, 'unterminated comment', 'The /* on this line starts a comment that never ends, so the rest of the sketch belongs to it. Add */ where the comment ends.')]);
    const pre = WB.CTypes.preprocess(code, opts.board, lits); // #define, #if … #else … #endif
    preErrs = pre.errors.map((e) => new CompileError(e.line, e.message, e.hint));
    if (pre.errors.some((e) => !e.soft)) return fail([]);
    code = pre.code;
    // (a single ' in a part that #if switches off, or in an #error line, is no mistake)
    const texts = open.filter((o) => o.quote && code.includes('\u0003' + o.lit + '\u0003')).map((o) => new CompileError(o.line, `missing terminating ${o.quote} character`, `The text that starts with ${o.quote} on this line has no closing ${o.quote}.`));
    if (texts.length) return fail(texts);
    for (const n of pre.names) DECLARED.add(n);
    const words = checkTokens(code);
    const early = [].concat(checkIncludes(code, lits, opts.board) || [], checkStructure(code) || []);
    for (const e of words) if (!early.some((x) => x.line === e.line)) early.push(e);
    // a missing setup() / loop() is reported along with them (found from the function headers;
    // the full translation that collects user functions only runs on code without these errors)
    const hasCode = /\S/.test(code); // comments are already removed here
    const needMain = (board) => board || hasCode;
    if (early.length) {
      const fns = new Set(words.noBody);
      const hdr = /\b[A-Za-z_]\w*[\s*&]+([A-Za-z_]\w*)\s*\([^()]*\)\s*\{/g;
      let mm;
      while ((mm = hdr.exec(code))) if (!KEYWORDS.has(mm[1])) fns.add(mm[1]);
      return fail(early.concat((needMain(opts.board) && checkSetupLoop(src, fns)) || []));
    }
    const safeErr = checkSafety(code);
    if (safeErr) return fail([safeErr]);

    // names that are ordinary in C++ but reserved in JavaScript: String in;  int var;  and names that
    // lead out of the simulator (window, document …): with __j added they are only the sketch's own
    code = code.replace(/(?<![\w.$\u0003])(?:in|let|var|of|function|typeof|instanceof|export|super|with|yield|await|async|debugger|arguments|null|undefined|extends|globalThis|window|self|document|eval|Function|Object|Reflect|Proxy|import)(?![\w$])/g, '$&__j');
    code = code.replace(/^[ \t]*#[^\n]*/gm, (t) => { libs.push(t.trim()); return ''; }); // only #include lines are left
    code = convertTypedefs(code);
    // const char *const x  /  char const *x  /  int const x: the const where the next steps expect it
    code = code.replace(/\*[ \t]*const\b(?=\s*[A-Za-z_,)])/g, '*');
    code = code.replace(new RegExp('(?<![\\w.$])(' + BASE_TYPES.join('|') + ')[ \\t]+const\\b(?=[ \\t]*[*&A-Za-z_])', 'g'), 'const $1');
    // sizeof a, sizeof a[0], sizeof(*a)
    code = code.replace(/\bsizeof[ \t]+([A-Za-z_]\w*(?:\[[^\]]*\])*)/g, 'sizeof($1)').replace(/\bsizeof(\s*\(\s*|[ \t]*)\*\s*([A-Za-z_]\w*)(\s*\))?/g, (m, a, n, b) => (a.includes('(') === !!b ? `sizeof(${n}[0])` : m));
    // FreeRTOS (ESP32): xTaskCreate(…, &handle) stores the new task in the handle
    code = code.replace(/\b(?:TaskHandle_t|SemaphoreHandle_t|QueueHandle_t)\b(?=\s+[A-Za-z_])/g, 'auto').replace(/\b(?:TickType_t|BaseType_t|UBaseType_t)\b/g, (t) => (t === 'BaseType_t' ? 'int' : 'uint32_t'));

    // static_cast<int>(x) is (int)(x)
    code = code.replace(/\b(?:static|reinterpret|const)_cast\s*<([^<>;(){}]*)>\s*(?=\()/g, '($1)');
    code = convertEnums(code);
    code = code.replace(/\bPROGMEM\b/g, ''); // before the declarations: const char page[] PROGMEM = "…";
    // ESP32 attributes that only place code or data in memory: void IRAM_ATTR isr() { … }
    code = code.replace(/\b(?:IRAM_ATTR|ARDUINO_ISR_ATTR|DRAM_ATTR|RTC_DATA_ATTR|RTC_NOINIT_ATTR|ICACHE_RAM_ATTR)\b/g, '');

    // Lambdas: [](…) { … } and [&](int x) { … } -> async (…) => { … } (handlers for WebServer.on, attachInterrupt …)
    // A lambda stored in a variable (auto add = [](int a, int b) { … };) is async too, so its
    // calls are awaited like user functions. Names captured by value ([x], [x, &y]) are copied
    // when the lambda is made: ((x) => async (…) => { … })(x).
    const lambdaVars = new Set(), lambdaRet = new Map();
    // std::function<int(int)> f and int (*f)(int): a variable or parameter holding a function
    // (an auto in JavaScript; its calls are awaited, since a lambda or user function is async)
    code = code.replace(/\bstd::function\s*<(?:[^<>;{}]|<[^<>;{}]*>)*>\s*(?=([A-Za-z_]\w*))/g, (m, n) => { lambdaVars.add(n); return 'auto '; });
    code = code.replace(/(?<![\w.])((?:const\s+|unsigned\s+)*)([A-Za-z_]\w*)\s*\(\s*\*\s*([A-Za-z_]\w*)\s*\)\s*\([^()]*\)/g, (m, q, t, n) => {
      if (KEYWORDS.has(t)) return m;
      lambdaVars.add(n);
      return 'auto ' + n;
    });
    code = code.replace(/\(\s*\*\s*([A-Za-z_]\w*)\s*\)\s*\(/g, (m, n) => (lambdaVars.has(n) ? n + '(' : m)); // (*fn)(x) -> fn(x)
    {
      const lre = /(?<=[(,=]\s*)\[([\w\s&=,*]*)\]\s*(?:\(([^()]*)\))?\s*(?:mutable\s*)?(?:->\s*((?:(?:unsigned|signed|const|long|short)\s+)*[\w:<>*&]+)\s*)?\{/g;
      const typeAlt = BASE_TYPES.concat(CLASSES).join('|');
      const found = [];
      let lm;
      while ((lm = lre.exec(code))) found.push({ i: lm.index, m: lm[0], caps: lm[1], params: lm[2] || '', ret: lm[3] || '' });
      for (let f = found.length - 1; f >= 0; f--) {
        const { i, m, caps, params, ret } = found[f];
        const before = code.slice(Math.max(0, i - 80), i).match(/([A-Za-z_]\w*)\s*=\s*$/);
        const varName = before && before[1] !== 'this' ? before[1] : null;
        if (varName) lambdaVars.add(varName);
        // the body: up to its closing brace (strings and comments are already placeholders here)
        let depth = 0, end = -1;
        for (let k = i + m.length - 1; k < code.length; k++) {
          if (code[k] === '{') depth++;
          else if (code[k] === '}' && --depth === 0) { end = k; break; }
        }
        const head = 'async (' + convParams(params) + ') =>' + '\n'.repeat(countNL(m)) + ' {';
        if (end < 0) { code = code.slice(0, i) + head + code.slice(i + m.length); continue; }
        const body = code.slice(i + m.length, end);
        // reference parameters (int &x) change the caller's variable, as for user functions
        const refs = refsOf(params);
        if (varName && refs.idx.length) REFFNS.set(varName, refs);
        // captured by value: the names listed ([x, &y] -> x), or with [=] every outer variable used
        const capList = caps.split(',').map((c) => c.trim()).filter(Boolean);
        const byRef = new Set(capList.filter((c) => c.startsWith('&')).map((c) => c.slice(1).trim()));
        const byVal = new Set(capList.filter((c) => /^[A-Za-z_]\w*$/.test(c) && c !== 'this'));
        if (capList.includes('=')) {
          const own = new Set(splitTop(params, ',').map((x) => (x.split('=')[0].replace(/\[[^\]]*\]/g, '').match(/([A-Za-z_]\w*)\s*$/) || [])[1]).filter(Boolean));
          for (const d of body.matchAll(new RegExp('\\b(?:' + typeAlt + '|auto)\\b[\\s*&]+([A-Za-z_]\\w*)', 'g'))) own.add(d[1]);
          const outer = code.slice(0, i);
          for (const u of body.matchAll(/(?<![\w.$\u0003])([A-Za-z_]\w*)\b(?!\s*\()/g)) {
            const n = u[1];
            if (own.has(n) || byRef.has(n) || byVal.has(n) || KEYWORDS.has(n)) continue;
            if (new RegExp('\\b(?:' + typeAlt + '|auto)\\b[^;(){}=]*?(?<![\\w.])' + n + '\\s*(?:[=;,\\[)]|$)').test(outer)) byVal.add(n);
          }
        }
        let fn = head + body + '}';
        if (byVal.size) { const list = [...byVal].join(', '); fn = '((' + list + ') => ' + fn + ')(' + list + ')'; }
        // a declared return type: -> int truncates like C, -> bool gives true / false
        const rw = ret.split(/\s+/).filter(Boolean), rk = intKind(rw);
        if (rk && varName) lambdaRet.set(varName, rk);
        if (rk) fn = '((__f) => async (...__a) => ' + wrapInt(rk, '(await __f(...__a))') + ')(' + fn + ')';
        code = code.slice(0, i) + fn + code.slice(end + 1);
      }
    }

    // Adjacent string literals "a" "b"
    code = code.replace(/(\u0003\d+\u0003)(\s*)(?=\u0003\d+\u0003)/g, '$1+$2');

    // sizeof(type), sizeof(type *)
    code = code.replace(new RegExp('sizeof\\s*\\(\\s*' + QUAL + TYPE_ALT + MORE + '\\s*\\*+\\s*\\)', 'g'), opts.board && opts.board.avr ? '2' : '4');
    code = code.replace(new RegExp('sizeof\\s*\\(\\s*' + QUAL + '(' + Object.keys(SIZES).join('|') + ')\\b' + MORE + '\\s*\\)', 'g'), (m, t) => {
      const avr = !!(opts.board && opts.board.avr);
      if (/\blong\s+long\b/.test(m)) return '8';
      if (/\bshort\b/.test(m)) return '2';
      if (/\blong\b/.test(m) && t !== 'double') return '4';
      return String(SIZES[t] || (t === 'double' ? (avr ? 4 : 8) : t === 'String' ? (avr ? 6 : 16) : avr ? 2 : 4));
    });

    // Function definitions and prototypes
    const userFns = new Set();
    const fnRet = new Map();     // user function -> the type it returns
    const fnParams = new Map();  // user function -> its definitions [{ js, params, min, ret }] (more than one: overloaded)
    const fnRe = new RegExp('(^|[;{}\\n])([ \\t]*)' + QUAL + TYPE_ALT + MORE + '(?:\\s*[*&]+\\s*|\\s+)([A-Za-z_]\\w*)\\s*\\(([^()]*)\\)(\\s*)([{;])', 'g');
    const KNOWN = new Set(apiNames); // (a class of a library as an unnamed parameter)
    const dupErrs = [], code0 = code, protoDefs = new Map();
    code = code.replace(fnRe, (m, pre, ind, name, params, ws, end, off) => {
      if (KEYWORDS.has(name)) return m;
      const nl = countNL(m) - countNL(pre);
      if (end === ';') {
        const p = params.trim();
        const proto = p === '' || p === 'void' || new RegExp('^' + QUAL + TYPE_ALT).test(p);
        if (proto && p.includes('=')) protoDefs.set(name, splitTop(p, ',').map((q) => (/=([\s\S]*)$/.exec(q) || [])[1]));
        return proto ? pre + ind + '\n'.repeat(nl) + ';' : m;
      }
      // default values given in the prototype: void beep(int ms = 100);
      const pdef = protoDefs.get(name);
      if (pdef && pdef.length === splitTop(params, ',').length) params = splitTop(params, ',').map((q, i) => (pdef[i] !== undefined && !q.includes('=') ? q + ' =' + pdef[i] : q)).join(',');
      const plist = params.trim() && params.trim() !== 'void' ? splitTop(params, ',') : [];
      const here = countNL(code0.slice(0, off + pre.length)) + 1;
      for (const q of plist) {
        const w = /^\s*&?\s*([A-Za-z_]\w*)\s*(?:\[\s*\]\s*)?(?:=[\s\S]*)?$/.exec(q);
        if (w && !new RegExp('^' + QUAL + TYPE_ALT).test(w[1]) && !KNOWN.has(w[1])) dupErrs.push(new CompileError(here, `'${w[1].replace(/__j$/, '')}' was not declared in this scope`, `Every parameter needs a type:  ${name}(int ${w[1].replace(/__j$/, '')})`));
      }
      const pdesc = plist.map((q) => {
        const d = q.split('=')[0], nm = d.replace(/\[[^\]]*\]/g, '').match(/([A-Za-z_]\w*)\s*$/);
        const words = (nm ? d.slice(0, nm.index) : d).replace(/[&*]/g, ' ').split(/\s+/).filter(Boolean);
        return typeDesc(words, 0, /[[*]/.test(d));
      });
      const head = m.slice(pre.length + ind.length, m.indexOf('(', pre.length + ind.length));
      const rwords = head.slice(0, head.lastIndexOf(name)).replace(/[&*]/g, ' ').split(/\s+/).filter(Boolean);
      const ret = typeDesc(rwords, 0, /\*/.test(head));
      if ((name === 'setup' || name === 'loop') && ret !== 'void') dupErrs.push(new CompileError(here, `ambiguating new declaration of '${head.trim().replace(/\s+/g, ' ')}()'`, `${name}() gives nothing back, so it has to be written  void ${name}()`));
      // the same name with other parameters (overloading): each definition gets a name of its own
      const same = fnParams.get(name) || [], sig = pdesc.join(',');
      const cname = name;
      if (same.length && !same.some((o) => o.params.join(',') === sig)) name = cname + '__o' + (same.length + 1);
      if (same.some((o) => o.js === name && o.params.join(',') === sig)) dupErrs.push(new CompileError(countNL(code0.slice(0, off + pre.length)) + 1, `redefinition of '${head.trim().replace(/\s+/g, ' ')}(${params.trim()})'`, `The function ${cname}() is written twice in the sketch. Remove one, or give it another name.`));
      else same.push({ js: name, params: pdesc, min: plist.filter((q) => !q.includes('=')).length, ret });
      fnParams.set(cname, same);
      fnRet.set(name, ret);
      userFns.add(name);
      // reference parameters: "int &x", "String &s" (not "&&")
      const refs = refsOf(params);
      if (refs.idx.length) REFFNS.set(name, refs);
      return pre + ind + 'async function \u0002' + name + '(' + convParams(params) + ')' + '\n'.repeat(nl) + ' {';
    });

    // Variable declarations -> marked, then converted
    const declRe = new RegExp('(^|[;{}(\\n:])([ \\t]*)((?:(?:const|static|volatile|unsigned|signed|constexpr)\\s+)*)' + VTYPE + MORE + '(\\s*[*&]+\\s*|\\s+)(?=[A-Za-z_])(?!(?:long|int|char|short|double)\\b)', 'g');
    code = code.replace(declRe, (m, pre, ind, quals, type, sep, off) => {
      const isPtr = sep.includes('*');
      const ref = pre !== '(' && sep.includes('&') && /^([A-Za-z_]\w*)\s*=/.exec(code.slice(off + m.length));
      if (ref) dupErrs.push(new CompileError(countNL(code.slice(0, off + pre.length)) + 1, `the reference '${ref[1]}' is not supported in the Quick simulation`, `Use the variable itself, or a pointer:  int *p = &x;  (int &x as a parameter of a function works.)`));
      const isConst = /\bconst\b|\bconstexpr\b/.test(quals) && !isPtr; // const char *p: p itself can change
      const isStatic = /\bstatic\b/.test(quals);
      const words = m.slice(pre.length + ind.length, m.length - sep.length).split(/\s+/).filter(Boolean);
      const kind = intKind(words);
      return pre + ind + '\u0001' + (isConst ? 'C' : 'L') + (isStatic ? 'S' : '_') + ':' + (type === 'char' && kind ? 'int' : type) + '#' + kind + '#' + words.filter((x) => !/^(static|const|constexpr|volatile)$/.test(x)).join(' ').replace(/[*&]/g, '').trim() + '#' + (isPtr ? '1' : '') + (sep.includes('&') ? '#&' : '') + '\u0001';
    });
    const pd = processDecls(code);
    // static locals live outside their function; at the end, where every #define and global they use exists
    code = intAssignments(pd.code + ' \u0005' + pd.hoisted.join(' '), pd.ints);
    code = incDec(code, pd.ints);

    code = code.replace(/(?<=[;{}]\s*)\(\s*void\s*\)(?=\s*[A-Za-z_])/g, ''); // (void)x; only says that x isn't used
    // C-style casts: (int)x, (float)(a+b), (unsigned long)y
    // (byte *)&x of a longer number: its bytes in memory, which the simulation doesn't have
    for (const m of code.matchAll(/\(\s*(?:const\s+)?(byte|uint8_t|int8_t|char|unsigned\s+char)\s*\*\s*\)\s*&\s*([A-Za-z_]\w*)(?!\s*[\w.[(])/g)) {
      const t = VARS.get(m[2]);
      if (t && [...t].every((d) => /^(u16|s16|uint|int|u32|s32|i64|float|double)$/.test(d))) dupErrs.push(new CompileError(countNL(code.slice(0, m.index)) + 1, `reading the bytes of '${m[2]}' with a pointer is not supported in the Quick simulation`, `Use highByte(${m[2]}), lowByte(${m[2]}) or (${m[2]} >> 8) & 0xFF, or run the sketch in Real ATmega mode.`));
    }
    code = code.replace(new RegExp('\\(\\s*' + QUAL + TYPE_ALT + MORE + '\\s*\\*+\\s*\\)(?=\\s*[\\w(&\\u0003])', 'g'), ''); // pointer casts: (void *)x
    code = code.replace(/(?<![\w.$][ \t]*|[*&>])\b(u?int(?:8|16|32|64)_t)(?=[ \t]*\()/g, '($1)').replace(/\breturn[ \t]+(u?int(?:8|16|32|64)_t)(?=[ \t]*\()/g, 'return ($1)'); // uint8_t(x)
    code = convertCasts(code);
    // C's types in expressions: overflow, unsigned, int division, sizeof, overloaded functions
    const warnings = [], typeErrs = [];
    try {
      code = WB.CTypes.arith(code, {
        vars: VARS, enums: ENUMS, lits, fnRet, lambdaRet,
        fns: fnParams,
        overloads: new Map([...fnParams].filter(([, list]) => list.length > 1)),
        api: opts.api || null, apiNames: new Set(apiNames),
        error: (line, message, hint) => { if (!typeErrs.some((e) => e.line === line && e.message === message)) typeErrs.push(new CompileError(line, message.replace(/__(?:[so]\d+|j)\b/g, ''), (hint || '').replace(/__(?:[so]\d+|j)\b/g, ''))); },
        closest: (name, list) => { let best = null, bd = 3; for (const k of list) { const dd = editDistance(name, k); if (dd < bd) { bd = dd; best = k; } } return best; },
        avr: !!(opts.board && opts.board.avr),
        typeOf: (n) => TYPES[n], noSize: NOSIZE,
        rename: (n) => {
          let k = 1;
          while (DECLARED.has(n + '__s9' + k)) k++;
          const name = n + '__s9' + k;
          DECLARED.add(name); TYPES[name] = TYPES[n];
          for (const set of [FLOATS, CHARS, STRINGS]) if (set.has(n)) set.add(name);
          if (pd.ints.has(n)) pd.ints.set(name, pd.ints.get(n));
          return name;
        },
        isFloatText: isFloatOperand,
        kcode: (k) => KCODE[k] || (k === 'char' ? 0 : -1),
        warn: (line, message) => { if (!warnings.some((w) => w.line === line)) warnings.push({ line, message }); },
      });
    } catch (e) { typeErrs.length = 0; if (WB.debugTypes) throw e; } // code it can't follow: the simpler steps below still apply
    code = code.replace(/\u0004[^\u0004]*\u0004|\u0005/g, '');
    code = intDivisions(code);
    code = charArith(code, lits, pd.ints);
    code = stringInPlace(code);
    code = floatPrints(code);
    code = refParams(code, pd.ints);

    // bitSet(x, n) & friends modify their first argument
    code = code.replace(/\b(bitSet|bitClear|bitWrite|bitToggle)\s*\(\s*([A-Za-z_][\w.]*(?:\[[^\]]*\])*)\s*,/g, (m, f, v) => `${v} = __${f}(${v},`);

    code = code
      .replace(/\.length\s*\(\s*\)/g, '.length')
      .replace(/->/g, '.')
      .replace(/\b(?:NULL|nullptr)\b/g, 'null')
      .replace(/\bPROGMEM\b/g, '')
      .replace(/\b(0[xX][0-9a-fA-F]+|\d+)(?:[uU][lL]{0,2}|[lL]{1,2}[uU]?)\b/g, '$1')
      .replace(/(?<![\w.$])(\d+\.\d*(?:[eE][-+]?\d+)?|\.\d+(?:[eE][-+]?\d+)?|\d+[eE][-+]?\d+)[fFlL]\b/g, '$1')
      .replace(/\bB([01]{1,8})\b/g, '0b$1')
      .replace(/(\bxTaskCreate(?:PinnedToCore)?\s*\([^;]*?,\s*)&\s*([A-Za-z_]\w*)(?=\s*[,)])/g, '$1(__v) => { $2 = __v; }')
      .replace(/([(,=]\s*)&(?=[A-Za-z_])/g, '$1');

    code = injectTicks(code);

    // Await sleeping functions and every user function (they are async).
    const asyncNames = [...userFns, ...lambdaVars, 'delay', 'delayMicroseconds', 'vTaskDelay', 'taskYIELD'];
    code = code.replace(new RegExp('(?<![\\w.$\\u0002])(' + asyncNames.join('|') + ')\\s*\\(', 'g'), 'await $1(');
    // … and the library functions that take time (stepper.step(n), sensors.requestTemperatures(), keypad.waitForKey())
    code = code.replace(/(?<![\w.$])([A-Za-z_]\w*(?:\[[^\]]*\])?\.(?:step|requestTemperatures|waitForKey)\s*\()/g, 'await $1');
    code = code.replace(/\u0002/g, '');

    // Every name used must be declared somewhere (sketch, Arduino API or a supported library).
    const known = new Set([...apiNames, ...DECLARED, ...userFns]);
    const idErrs = checkIdentifiers(code, known, libs.map((l) => l.replace(/\u0003(\d+)\u0003/g, (m, k) => lits[+k])), opts.board) || [];

    // Every sketch needs setup() and loop(), as on the real board (there it is a link error).
    // Skipped only when there is no board and no code at all (a circuit-only project whose
    // sketch is empty or just comments); any real code must have both, board or not.
    const mainErrs = (needMain(opts.board) ? checkSetupLoop(src, userFns) : null) || [];
    // (a sketch with its own classes or structs: only say that these aren't supported)
    const own = /\b(?:struct|class|template|union|namespace)\b/.test(code);
    if (idErrs.length || mainErrs.length || typeErrs.length || dupErrs.length || preErrs.length) return fail(idErrs.concat(mainErrs, dupErrs, own && idErrs.length ? [] : typeErrs));

    const unlit = (c) => c.replace(/\u0003(\d+)\u0003/g, (m, k) => lits[+k]);
    // The same program with the debugger's checks (see debug.js), for running it
    let debug = null;
    if (opts.debug && WB.Debug) {
      try { debug = WB.Debug.instrument(code, TYPES); debug.types = TYPES; } catch (e) { debug = null; }
    }
    code = unlit(code);

    const header = `window.__wbFactory = function(__api){ const {${apiNames.join(',')}} = __api; return (async function(){ `;
    const wrap = (body, extra) => header + '\n' + body + `\n;return { setup: (typeof setup === 'function') ? setup : null, loop: (typeof loop === 'function') ? loop : null, serialEvent: (typeof serialEvent === 'function') ? serialEvent : null${extra || ''} };\n})(); };`;
    const js = wrap(code);
    if (debug) {
      const names = debug.globals; // (static locals too)
      debug.js = wrap(unlit(debug.code), `, globals: () => ({${names.map((n) => n + ':()=>' + n).join(',')}})`);
    }
    return { js, debug, libs, warnings, userFns: [...userFns], lineOffset: 1 };
  }

  // Load the generated JS through a blob <script> so syntax errors report a line number.
  function load(js) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(new Blob([js], { type: 'text/javascript' }));
      let failed = false;
      const onErr = (e) => {
        if (e.filename !== url) return;
        e.preventDefault();
        failed = true;
        reject({ message: e.message, line: Math.max(1, (e.lineno || 2) - 1) });
      };
      window.addEventListener('error', onErr);
      const sc = document.createElement('script');
      sc.src = url;
      const done = () => { window.removeEventListener('error', onErr); sc.remove(); };
      sc.onload = () => {
        done();
        if (failed) return;
        const f = window.__wbFactory;
        window.__wbFactory = null;
        if (typeof f === 'function') resolve({ factory: f, url });
        else reject({ message: 'Could not compile the sketch.' });
      };
      sc.onerror = () => { done(); if (!failed) reject({ message: 'Could not load the compiled sketch.' }); };
      document.head.appendChild(sc);
    });
  }

  function errorLine(err, url) {
    if (!err || !err.stack || !url) return null;
    const idx = err.stack.indexOf(url);
    if (idx < 0) return null;
    const m = err.stack.slice(idx + url.length).match(/^:(\d+)/);
    return m ? Math.max(1, +m[1] - 1) : null;
  }

  // Friendlier wording for the few JavaScript syntax errors that can still slip through.
  function friendlyMessage(msg) {
    return String(msg || '')
      .replace(/^Uncaught\s+/, '')
      .replace(/^SyntaxError:\s*Unexpected token '(.+)'$/, "expected an expression before '$1'")
      .replace(/^SyntaxError:\s*Unexpected identifier '(.+)'$/, "unexpected '$1' — check the line above for a missing ';', ')' or operator")
      .replace(/^SyntaxError:\s*Unexpected end of input$/, "expected '}' at end of input")
      .replace(/^SyntaxError:\s*/, '')
      .replace(/__(?:[so]\d+|j)\b/g, '')
      .replace(/^(?:TypeError:\s*)?([\w.]+)\.(\w+) is not a function$/, "'$1' has no function '$2()' — check its spelling and capital letters")
      .replace(/^(?:TypeError:\s*)?Assignment to constant variable\.$/, 'assignment of a read-only (const) variable');
  }

  WB.Sketch = { transpile, load, errorLine, friendlyMessage };
})(window.WB);
