'use strict';
// CYD — "Cheap Yellow Display" (ESP32-2432S028R): an ESP32 with a 2.8" 320 x 240 colour
// TFT (ILI9341), XPT2046 resistive touch, an RGB LED, a light sensor (LDR) and a BOOT button,
// all on one board. Simulated:
//   - the screen, drawn with the TFT_eSPI library (shapes, text in fonts 1/2/4/6/7/8, rotation);
//     GPIO21 is the backlight, as on the real board (tft.init() switches it on);
//   - the touch screen with the XPT2046_Touchscreen library (raw readings like the real panel);
//   - RGB LED on GPIO 4 / 16 / 17 (active LOW), LDR on GPIO34, BOOT button on GPIO0,
//     speaker connector driven by GPIO26 (tone());
//   - the connectors P1 (VIN, TX, RX, GND), P3 (GND, IO35, IO22, IO21) and CN1 (GND, IO22, IO27, 3.3V);
//   - ESP32 functions: ledc PWM, 12-bit analogRead, Serial2 on any pins, ESP.* basics.
(function (WB) {
  const W = 320, H = 240, K = 0.75;          // screen pixels; part units per pixel
  const SX = 16, SY = 14;                      // screen top-left on the board
  const BW = 336, BH = 252;                    // board outline

  // ---------------------------------------------------------------- the board spec
  const spec = {
    label: 'CYD — ESP32 Cheap Yellow Display (ESP32-2432S028R)', short: 'CYD', layout: 'cyd', vcc: 3.3, esp32: true, cyd: true,
    digitalCount: 40, analogCount: 0, analogBase: 100, adcBits: 12,
    adcPins: [0, 2, 4, 12, 13, 14, 15, 25, 26, 27, 32, 33, 34, 35, 36, 39],
    adc2: [0, 2, 4, 12, 13, 14, 15, 25, 26, 27],
    inputOnly: [34, 35, 36, 39],
    pwm: [0, 1, 3, 4, 16, 17, 21, 22, 26, 27],
    reserved: { 2: 'the display (DC)', 12: 'the display (MISO)', 13: 'the display (MOSI)', 14: 'the display (SCK)', 15: 'the display (CS)',
      25: 'the touch controller (CLK)', 32: 'the touch controller (MOSI)', 33: 'the touch controller (CS)', 36: 'the touch controller (IRQ)', 39: 'the touch controller (MISO)',
      5: 'the SD card (CS)', 18: 'the SD card (SCK)', 19: 'the SD card (MISO)', 23: 'the SD card (MOSI)', 6: 'the flash memory', 7: 'the flash memory', 8: 'the flash memory', 9: 'the flash memory', 10: 'the flash memory', 11: 'the flash memory' },
    serialPins: ['D3', 'D1'],
    i2c: { sda: 'D27', scl: 'D22' },
    pcb: '#e8c21c', silk: '#3a3000',
    info: 'ESP32 (240 MHz; Wi-Fi: the simulated web server, Bluetooth not simulated), 3.3 V logic, 12-bit ADC. 2.8" 320×240 touch screen (TFT_eSPI + XPT2046_Touchscreen libraries; GPIO21 = backlight), RGB LED on 4/16/17 (LOW = on), light sensor on 34, BOOT button on 0, speaker on 26. Free pins on the connectors: IO35 (input only), IO22, IO27, IO21 (shared with the backlight), TX/RX.',
  };
  WB.BOARDS['board-cyd'] = spec;

  // Connectors along the bottom edge; on-board parts as hidden pins (off the 0.1" grid so
  // nothing on the breadboard can touch them).
  const CONN = [
    { name: 'P1', x: 40, pins: [['VIN', 'VIN (5 V in)'], ['D1', 'TX · GPIO1 (Serial)'], ['D3', 'RX · GPIO3 (Serial)'], ['GND', 'GND']] },
    { name: 'P3', x: 120, pins: [['GND2', 'GND'], ['D35', 'IO35 (input only, analog)'], ['D22', 'IO22'], ['D21', 'IO21 (also the screen backlight)']] },
    { name: 'CN1', x: 200, pins: [['GND3', 'GND'], ['D22_2', 'IO22'], ['D27', 'IO27 (analog)'], ['3V3', '3.3 V out']] },
  ];
  const HIDDEN = [['D0', 'BOOT button (GPIO0)'], ['D4', 'RGB LED red (GPIO4, LOW = on)'], ['D16', 'RGB LED green (GPIO16, LOW = on)'],
    ['D17', 'RGB LED blue (GPIO17, LOW = on)'], ['D34', 'light sensor (GPIO34)'], ['D26', 'speaker (GPIO26)']];
  const PINS = [];
  for (const c of CONN) c.pins.forEach(([id, label], i) => PINS.push({ id, label, x: c.x + i * 10, y: 240, short: id.replace(/^D(\d+).*/, 'IO$1').replace(/^GND\d/, 'GND'), side: 'bot',
    kind: /^GND/.test(id) ? 'gnd' : id === 'VIN' || id === '3V3' ? 'pwr' : undefined }));
  HIDDEN.forEach(([id, label], i) => PINS.push({ id, label, x: 303 + i, y: 7, hidden: true }));

  const css565 = (c) => {
    c = Math.trunc(Number(c)) & 0xffff;
    return `rgb(${Math.round((((c >> 11) & 31) * 255) / 31)},${Math.round((((c >> 5) & 63) * 255) / 63)},${Math.round(((c & 31) * 255) / 31)})`;
  };

  // ---------------------------------------------------------------- screen device
  // A screen is drawn on a canvas of its own size (W x H) in the panel's landscape orientation;
  // `base` is the rotation number that draws without turning: 1 for TFT_eSPI on the 2.8" CYD,
  // 0 for Arduino_GFX on the 7" one.
  const SCREEN28 = { W: 320, H: 240, base: 1 }, SCREEN7 = { W: 800, H: 480, base: 0 };
  function screenOf(sim, S) {
    if (!sim.cyd) {
      const cv = document.createElement('canvas');
      cv.width = S.W; cv.height = S.H;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, S.W, S.H);
      sim.cyd = { cv, ctx, ver: 1, url: null, urlVer: 0, invert: false };
    }
    return sim.cyd;
  }
  function screenURL(d) {
    if (d.urlVer !== d.ver) { d.url = d.cv.toDataURL('image/png'); d.urlVer = d.ver; }
    return d.url;
  }

  // rotation -> canvas transform and logical size (quarter turns counted from the screen's base rotation)
  const turns = (S, r) => (((r - S.base) % 4) + 4) % 4;
  function rotOf(S, r) {
    const k = turns(S, r);
    return k === 0 ? { w: S.W, h: S.H, m: [1, 0, 0, 1, 0, 0] } : k === 2 ? { w: S.W, h: S.H, m: [-1, 0, 0, -1, S.W, S.H] }
      : k === 1 ? { w: S.H, h: S.W, m: [0, 1, -1, 0, S.W, 0] } : { w: S.H, h: S.W, m: [0, -1, 1, 0, 0, S.H] };
  }
  // panel point -> logical point for a rotation (inverse of the transforms above)
  function toLogical(S, r, X, Y) {
    const k = turns(S, r);
    return k === 0 ? [X, Y] : k === 2 ? [S.W - 1 - X, S.H - 1 - Y] : k === 3 ? [S.H - 1 - Y, X] : [Y, S.W - 1 - X];
  }

  // TFT_eSPI fonts: height in pixels at size 1, and how they are drawn here
  const FONTS = {
    1: { h: 8, mono: true },
    2: { h: 16, px: 14, fam: 'Arial, Helvetica, sans-serif' },
    4: { h: 26, px: 23, fam: 'Arial, Helvetica, sans-serif' },
    6: { h: 48, px: 44, fam: 'Arial, Helvetica, sans-serif' },
    7: { h: 48, px: 46, fam: '"Courier New", monospace', bold: true },
    8: { h: 75, px: 70, fam: 'Arial, Helvetica, sans-serif' },
  };

  const TFT_COLORS = {
    TFT_BLACK: 0x0000, TFT_NAVY: 0x000f, TFT_DARKGREEN: 0x03e0, TFT_DARKCYAN: 0x03ef, TFT_MAROON: 0x7800, TFT_PURPLE: 0x780f,
    TFT_OLIVE: 0x7be0, TFT_LIGHTGREY: 0xd69a, TFT_DARKGREY: 0x7bef, TFT_BLUE: 0x001f, TFT_GREEN: 0x07e0, TFT_CYAN: 0x07ff,
    TFT_RED: 0xf800, TFT_MAGENTA: 0xf81f, TFT_YELLOW: 0xffe0, TFT_WHITE: 0xffff, TFT_ORANGE: 0xfda0, TFT_GREENYELLOW: 0xb7e0,
    TFT_PINK: 0xfe19, TFT_BROWN: 0x9a60, TFT_GOLD: 0xfea0, TFT_SILVER: 0xc618, TFT_SKYBLUE: 0x867d, TFT_VIOLET: 0x915c, TFT_TRANSPARENT: 0x0120,
  };
  const DATUMS = { TL_DATUM: 0, TC_DATUM: 1, TR_DATUM: 2, ML_DATUM: 3, CL_DATUM: 3, MC_DATUM: 4, CC_DATUM: 4, MR_DATUM: 5, CR_DATUM: 5,
    BL_DATUM: 6, BC_DATUM: 7, BR_DATUM: 8, L_BASELINE: 9, C_BASELINE: 10, R_BASELINE: 11 };

  // ---------------------------------------------------------------- sketch API
  function extendApi(api, rt) {
    const fmt = WB.rtFmt.fmtNum, cprintf = WB.rtFmt.cprintf;
    const num = (v) => Math.trunc(Number(v)) || 0;
    const spec28 = !!rt.spec.cyd, spec7 = !!rt.spec.cyd7;
    const touchNow = () => { const t = rt.app.transient[rt.board.id]; return t && t.touch; };
    if (spec28) Object.assign(api, TFT_COLORS, DATUMS, { TFT_WIDTH: 240, TFT_HEIGHT: 320 });
    Object.assign(api, { VSPI: 3, HSPI: 2, FSPI: 1, SPI_MODE0: 0, SPI_MODE1: 1, SPI_MODE2: 2, SPI_MODE3: 3 });

    class TFT {
      constructor(S) {
        this.S = S || SCREEN28;
        this.rot = 0; this.cx = 0; this.cy = 0; this.fg = 0xffff; this.bg = 0xffff; this.size = 1; this.font = 1;
        this.datum = 0; this.wrapX = true; this.pad = 0;
      }
      get d() { return screenOf(rt.sim, this.S); }
      get ctx() {
        if (!rt.running) throw WB.STOP;
        const c = this.d.ctx;
        c.setTransform(...rotOf(this.S, this.rot).m);
        return c;
      }
      done() { this.d.ver++; rt.dirty(); }
      // lifecycle
      init() {
        const st = rt.pinState('D21');      // backlight on (TFT_BL = 21, TFT_BACKLIGHT_ON = HIGH)
        st.mode = 'OUTPUT'; st.value = 1; st.duty = null;
        this.done();
      }
      begin() { this.init(); }
      setRotation(r) { this.rot = ((num(r) % 4) + 4) % 4; }
      getRotation() { return this.rot; }
      width() { return rotOf(this.S, this.rot).w; }
      height() { return rotOf(this.S, this.rot).h; }
      invertDisplay(i) { this.d.invert = !!i; this.done(); }
      setSwapBytes() {} getSwapBytes() { return false; } startWrite() {} endWrite() {} setViewport() {} resetViewport() {}
      color565(r, g, b) { return ((num(r) & 0xf8) << 8) | ((num(g) & 0xfc) << 3) | (num(b) >> 3); }
      color24to16(c) { c = num(c); return this.color565((c >> 16) & 255, (c >> 8) & 255, c & 255); }
      // pixels and shapes
      fill(c) { const x = this.ctx; x.fillStyle = css565(c); return x; }
      fillScreen(c) { this.fill(c).fillRect(0, 0, this.width(), this.height()); this.done(); }
      drawPixel(x, y, c) { this.fill(c).fillRect(num(x), num(y), 1, 1); this.done(); }
      readPixel(x, y) {
        const X = num(x) + 0.5, Y = num(y) + 0.5, m = rotOf(this.S, this.rot).m;
        const p = this.d.ctx.getImageData(Math.floor(m[0] * X + m[2] * Y + m[4]), Math.floor(m[1] * X + m[3] * Y + m[5]), 1, 1).data;
        return this.color565(p[0], p[1], p[2]);
      }
      fillRect(x, y, w, h, c) { if (num(w) > 0 && num(h) > 0) this.fill(c).fillRect(num(x), num(y), num(w), num(h)); this.done(); }
      drawFastHLine(x, y, w, c) { this.fillRect(x, y, w, 1, c); }
      drawFastVLine(x, y, h, c) { this.fillRect(x, y, 1, h, c); }
      drawRect(x, y, w, h, c) {
        [x, y, w, h] = [x, y, w, h].map(num);
        if (w <= 0 || h <= 0) return;
        const g = this.fill(c);
        g.fillRect(x, y, w, 1); g.fillRect(x, y + h - 1, w, 1); g.fillRect(x, y, 1, h); g.fillRect(x + w - 1, y, 1, h);
        this.done();
      }
      linePx(g, x0, y0, x1, y1) {
        [x0, y0, x1, y1] = [x0, y0, x1, y1].map(num);
        const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
        let e = dx + dy, n = 0;
        for (;;) {
          g.fillRect(x0, y0, 1, 1);
          if ((x0 === x1 && y0 === y1) || ++n > 4000) break;
          const e2 = 2 * e;
          if (e2 >= dy) { e += dy; x0 += sx; }
          if (e2 <= dx) { e += dx; y0 += sy; }
        }
      }
      drawLine(x0, y0, x1, y1, c) { this.linePx(this.fill(c), x0, y0, x1, y1); this.done(); }
      drawWideLine(x0, y0, x1, y1, w, c) {
        const g = this.ctx;
        g.strokeStyle = css565(c); g.lineWidth = Math.max(1, Number(w) || 1); g.lineCap = 'round';
        g.beginPath(); g.moveTo(Number(x0) + 0.5, Number(y0) + 0.5); g.lineTo(Number(x1) + 0.5, Number(y1) + 0.5); g.stroke();
        this.done();
      }
      drawCircle(x0, y0, r, c) {
        [x0, y0, r] = [x0, y0, r].map(num);
        const g = this.fill(c);
        let x = r, y = 0, err = 1 - r;
        while (x >= y) {
          for (const [a, b] of [[x, y], [y, x], [-y, x], [-x, y], [-x, -y], [-y, -x], [y, -x], [x, -y]]) g.fillRect(x0 + a, y0 + b, 1, 1);
          y++;
          if (err < 0) err += 2 * y + 1; else { x--; err += 2 * (y - x) + 1; }
        }
        this.done();
      }
      fillCircle(x0, y0, r, c) {
        [x0, y0, r] = [x0, y0, r].map(num);
        const g = this.fill(c);
        for (let y = -r; y <= r; y++) { const w = Math.floor(Math.sqrt(r * r - y * y) + 0.5); g.fillRect(x0 - w, y0 + y, 2 * w + 1, 1); }
        this.done();
      }
      fillSmoothCircle(x, y, r, c) { this.fillCircle(x, y, r, c); }
      drawSmoothCircle(x, y, r, c) { this.drawCircle(x, y, r, c); }
      path(build, c, fill) {
        const g = this.ctx;
        g.beginPath(); build(g);
        if (fill) { g.fillStyle = css565(c); g.fill(); } else { g.strokeStyle = css565(c); g.lineWidth = 1; g.stroke(); }
        this.done();
      }
      drawEllipse(x, y, rx, ry, c) { this.path((g) => g.ellipse(num(x) + 0.5, num(y) + 0.5, Math.abs(num(rx)), Math.abs(num(ry)), 0, 0, Math.PI * 2), c, false); }
      fillEllipse(x, y, rx, ry, c) { this.path((g) => g.ellipse(num(x) + 0.5, num(y) + 0.5, Math.abs(num(rx)) + 0.5, Math.abs(num(ry)) + 0.5, 0, 0, Math.PI * 2), c, true); }
      drawTriangle(x0, y0, x1, y1, x2, y2, c) { const g = this.fill(c); this.linePx(g, x0, y0, x1, y1); this.linePx(g, x1, y1, x2, y2); this.linePx(g, x2, y2, x0, y0); this.done(); }
      fillTriangle(x0, y0, x1, y1, x2, y2, c) {
        this.path((g) => { g.moveTo(num(x0) + 0.5, num(y0) + 0.5); g.lineTo(num(x1) + 0.5, num(y1) + 0.5); g.lineTo(num(x2) + 0.5, num(y2) + 0.5); g.closePath(); }, c, true);
        this.drawTriangle(x0, y0, x1, y1, x2, y2, c);
      }
      rrect(g, x, y, w, h, r) {
        r = Math.max(0, Math.min(r, w / 2, h / 2));
        g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
      }
      drawRoundRect(x, y, w, h, r, c) { this.path((g) => this.rrect(g, num(x) + 0.5, num(y) + 0.5, num(w) - 1, num(h) - 1, num(r)), c, false); }
      fillRoundRect(x, y, w, h, r, c) { this.path((g) => this.rrect(g, num(x), num(y), num(w), num(h), num(r)), c, true); }
      fillSmoothRoundRect(x, y, w, h, r, c) { this.fillRoundRect(x, y, w, h, r, c); }
      // TFT_eSPI arcs: angles in degrees, 0 = straight down (6 o'clock), clockwise
      drawArc(x, y, r, ir, a0, a1, fg, bg) {
        const s = ((Number(a0) + 90) * Math.PI) / 180, e = ((Number(a1) + 90) * Math.PI) / 180;
        this.path((g) => { g.arc(num(x) + 0.5, num(y) + 0.5, num(r), s, e); g.arc(num(x) + 0.5, num(y) + 0.5, Math.max(0, num(ir)), e, s, true); g.closePath(); }, fg, true);
      }
      drawSmoothArc(x, y, r, ir, a0, a1, fg, bg) { this.drawArc(x, y, r, ir, a0, a1, fg, bg); }
      fillRectVGradient(x, y, w, h, c1, c2) { this.grad(x, y, w, h, c1, c2, true); }
      fillRectHGradient(x, y, w, h, c1, c2) { this.grad(x, y, w, h, c1, c2, false); }
      grad(x, y, w, h, c1, c2, vert) {
        [x, y, w, h] = [x, y, w, h].map(num);
        const g = this.ctx;
        const gr = vert ? g.createLinearGradient(0, y, 0, y + h) : g.createLinearGradient(x, 0, x + w, 0);
        gr.addColorStop(0, css565(c1)); gr.addColorStop(1, css565(c2));
        g.fillStyle = gr; g.fillRect(x, y, w, h);
        this.done();
      }
      // text
      F(f) { return FONTS[f === undefined ? this.font : num(f)] || FONTS[1]; }
      setCursor(x, y, f) { this.cx = num(x); this.cy = num(y); if (f !== undefined) this.setTextFont(f); }
      getCursorX() { return this.cx; }
      getCursorY() { return this.cy; }
      setTextColor(fg, bg) { this.fg = num(fg) & 0xffff; this.bg = bg === undefined ? this.fg : num(bg) & 0xffff; }
      setTextSize(s) { this.size = WB.clamp(num(s), 1, 20); }
      setTextFont(f) {
        f = num(f);
        if (!FONTS[f]) { rt.warnOnce('tftfont' + f, `TFT_eSPI: font ${f} is not loaded — the fonts are 1, 2, 4, 6, 7 and 8 (font 1 is used).`); f = 1; }
        this.font = f;
      }
      setTextDatum(d) { this.datum = WB.clamp(num(d), 0, 11); }
      getTextDatum() { return this.datum; }
      setTextWrap(x) { this.wrapX = !!x; }
      setTextPadding(p) { this.pad = Math.max(0, num(p)); }
      setFreeFont() { rt.warnOnce('freefont', 'TFT_eSPI: FreeFonts are not simulated — use setTextFont(1, 2, 4, 6, 7 or 8).'); }
      fontHeight(f) { return this.F(f).h * this.size; }
      textWidth(s, f) {
        s = fmt(s);
        const F = this.F(f);
        if (F.mono) return s.length * 6 * this.size;
        const g = this.d.ctx;
        g.font = `${F.bold ? 'bold ' : ''}${F.px * this.size}px ${F.fam}`;
        return Math.round(g.measureText(s).width);
      }
      glyphs(s, x, y, f) {
        // text with its top-left corner at x, y in font f; background filled if a background colour is set
        const F = this.F(f), g = this.ctx, sz = this.size, h = F.h * sz, w = this.textWidth(s, f);
        if (this.bg !== this.fg) { g.fillStyle = css565(this.bg); g.fillRect(x, y, Math.max(w, this.pad), h); }
        g.fillStyle = css565(this.fg);
        g.textBaseline = 'top';
        if (F.mono) {
          g.font = `bold ${9 * sz}px "Courier New", monospace`;
          for (let i = 0; i < s.length; i++) g.fillText(s[i], x + i * 6 * sz, y);
        } else {
          g.font = `${F.bold ? 'bold ' : ''}${F.px * sz}px ${F.fam}`;
          g.fillText(s, x, y + (F.h - F.px) * sz * 0.5);
        }
        return w;
      }
      emit(s) {
        const F = this.F(), sz = this.size, lh = F.h * sz;
        for (const part of String(s).split(/(\n)/)) {
          if (part === '\n') { this.cx = 0; this.cy += lh; continue; }
          if (part === '\r' || !part) continue;
          let rest = part.replace(/\r/g, '');
          while (rest.length) {
            let n = rest.length;
            if (this.wrapX) {
              while (n > 1 && this.cx + this.textWidth(rest.slice(0, n)) > this.width()) n--;
              if (this.cx > 0 && this.cx + this.textWidth(rest[0]) > this.width()) { this.cx = 0; this.cy += lh; continue; }
            }
            this.cx += this.glyphs(rest.slice(0, n), this.cx, this.cy);
            rest = rest.slice(n);
            if (rest.length) { this.cx = 0; this.cy += lh; }
          }
        }
        this.done();
      }
      print(v, f) { const s = fmt(v, f); this.emit(s); return s.length; }
      println(v, f) { const s = (v === undefined ? '' : fmt(v, f)) + '\n'; this.emit(s); return s.length; }
      printf(f, ...a) { const s = cprintf(f, a); this.emit(s); return s.length; }
      write(c) { this.emit(typeof c === 'number' ? String.fromCharCode(c) : fmt(c)); return 1; }
      drawString(s, x, y, f) {
        s = fmt(s);
        const F = this.F(f), w = this.textWidth(s, f), h = F.h * this.size;
        x = num(x); y = num(y);
        const d = this.datum, col = d % 3 === 1 || d === 10 ? 1 : d % 3 === 2 || d === 11 ? 2 : 0;
        if (d >= 9) { x -= col === 1 ? w / 2 : col === 2 ? w : 0; y -= Math.round(h * 0.75); }
        else { x -= col === 1 ? w / 2 : col === 2 ? w : 0; y -= d >= 6 ? h : d >= 3 ? h / 2 : 0; }
        // padding: clears the area a longer old string may have left (centre/right datums pad around)
        if (this.pad > w && this.bg !== this.fg) {
          const g = this.ctx;
          g.fillStyle = css565(this.bg);
          const px = col === 1 ? x - (this.pad - w) / 2 : col === 2 ? x - (this.pad - w) : x;
          g.fillRect(Math.round(px), Math.round(y), this.pad, h);
        }
        this.glyphs(s, Math.round(x), Math.round(y), f);
        this.done();
        return w;
      }
      drawCentreString(s, x, y, f) { const d = this.datum; this.datum = 1; const w = this.drawString(s, x, y, f); this.datum = d; return w; }
      drawCenterString(s, x, y, f) { return this.drawCentreString(s, x, y, f); }
      drawRightString(s, x, y, f) { const d = this.datum; this.datum = 2; const w = this.drawString(s, x, y, f); this.datum = d; return w; }
      drawNumber(n, x, y, f) { return this.drawString(String(Math.trunc(Number(n) || 0)), x, y, f); }
      drawFloat(v, dp, x, y, f) { return this.drawString((Number(v) || 0).toFixed(WB.clamp(num(dp), 0, 7)), x, y, f); }
      drawChar(a, b, c, color, bg, size) {
        if (size !== undefined) {   // Adafruit-style drawChar(x, y, char, color, bg, size)
          const keep = [this.fg, this.bg, this.size, this.font];
          this.fg = num(color) & 0xffff; this.bg = num(bg) & 0xffff; this.size = WB.clamp(num(size), 1, 7); this.font = 1;
          this.glyphs(typeof c === 'number' ? String.fromCharCode(c) : String(c)[0] || ' ', num(a), num(b), 1);
          [this.fg, this.bg, this.size, this.font] = keep;
          this.done(); return 6 * num(size);
        }
        const ch = typeof a === 'number' ? String.fromCharCode(a) : String(a)[0] || ' ';
        const keep = this.datum; this.datum = 0;
        const w = this.drawString(ch, b, c, color); this.datum = keep;
        return w;
      }
    }
    const tftFactory = function () { return new TFT(SCREEN28); };
    if (spec28) api.TFT_eSPI = tftFactory;

    // ---------------- XPT2046 touch controller
    class TSPoint { constructor(x, y, z) { this.x = num(x); this.y = num(y); this.z = num(z); } }
    api.TS_Point = function (x, y, z) { return new TSPoint(x, y, z); };
    class Touch {
      constructor() { this.rot = 1; }
      begin() { return true; }
      setRotation(r) { this.rot = ((num(r) % 4) + 4) % 4; }
      touched() { if (!rt.running) throw WB.STOP; return !!touchNow(); }
      tirqTouched() { return this.touched(); }
      bufferEmpty() { return !this.touched(); }
      bufferSize() { return this.touched() ? 1 : 0; }
      getPoint() {
        const t = touchNow();
        if (!t) return new TSPoint(0, 0, 0);
        // raw 12-bit readings across the panel, as the CYD's XPT2046 gives them (about 200…3700 / 240…3800)
        const r = rotOf(SCREEN28, this.rot), [x, y] = toLogical(SCREEN28, this.rot, t[0], t[1]);
        const jit = () => Math.round((Math.random() - 0.5) * 16);
        return new TSPoint(200 + Math.round((x / r.w) * 3500) + jit(), 240 + Math.round((y / r.h) * 3560) + jit(), 900 + Math.round(Math.random() * 300));
      }
    }
    if (spec28) api.XPT2046_Touchscreen = function () { return new Touch(); };

    // ---------------- Arduino_GFX ("GFX Library for Arduino") on the 7" CYD's 800 x 480 RGB panel
    class GFX extends TFT {
      constructor(rot) { super(SCREEN7); this.rot = ((num(rot) % 4) + 4) % 4; this.began = 0; this.hinted = false; }
      begin() { this.began = rt.millis() || 1; this.done(); return true; }
      init() { return this.begin(); }
      done() {
        super.done();
        // the panel stays dark until the sketch switches the backlight (GPIO2) on — say so once
        if (!this.hinted && this.began && rt.millis() - this.began > 1500) {
          this.hinted = true;
          const st = rt.sim.pins.D2;
          if (!st || st.mode !== 'OUTPUT' || (!st.value && st.duty == null))
            rt.warnOnce('gfxbl', 'The screen stays dark: its backlight is GPIO2. Add pinMode(2, OUTPUT); digitalWrite(2, HIGH); after gfx->begin() (or dim it with ledcAttach(2, 5000, 8); ledcWrite(2, 128);).');
        }
      }
      setTextSize(sx) { super.setTextSize(sx); }
      setTextFont() { this.setFont(); }
      setFont() { rt.warnOnce('gfxfont', 'Arduino_GFX: setFont() (u8g2 / GFX fonts) is not simulated — the built-in 6×8 font is used; make it bigger with setTextSize().'); }
      setUTF8Print() {} flush() {} displayOn() {} displayOff() {}
      // Arduino_GFX arcs: angles in degrees, 0 = 3 o'clock, clockwise; r1 / r2 = outer / inner radius
      arcPath(x, y, r1, r2, a0, a1) {
        const s0 = (Number(a0) * Math.PI) / 180, s1 = (Number(a1) * Math.PI) / 180;
        return (g) => { g.arc(num(x) + 0.5, num(y) + 0.5, Math.max(num(r1), num(r2)), s0, s1); g.arc(num(x) + 0.5, num(y) + 0.5, Math.min(num(r1), num(r2)), s1, s0, true); g.closePath(); };
      }
      fillArc(x, y, r1, r2, a0, a1, c) { this.path(this.arcPath(x, y, r1, r2, a0, a1), c, true); }
      drawArc(x, y, r1, r2, a0, a1, c) { this.path(this.arcPath(x, y, r1, r2, a0, a1), c, false); }
    }
    const GFX_COLORS = { BLACK: 0x0000, NAVY: 0x000f, DARKGREEN: 0x03e0, DARKCYAN: 0x03ef, MAROON: 0x7800, PURPLE: 0x780f, OLIVE: 0x7be0,
      LIGHTGREY: 0xc618, DARKGREY: 0x7bef, BLUE: 0x001f, GREEN: 0x07e0, CYAN: 0x07ff, RED: 0xf800, MAGENTA: 0xf81f, YELLOW: 0xffe0,
      WHITE: 0xffff, ORANGE: 0xfd20, GREENYELLOW: 0xafe5, PINK: 0xfc18 };
    if (spec7) {
      for (const [k, v] of Object.entries(GFX_COLORS)) { api[k] = v; api['RGB565_' + k] = v; }
      api.GFX_NOT_DEFINED = -1;
      // the panel bus only has to exist: its pins and timing are fixed on this board
      api.Arduino_ESP32RGBPanel = function () { return { rgbPanel: true }; };
      api.Arduino_RGB_Display = function (w, h, bus, rot) {
        if (num(w) !== 800 || num(h) !== 480) rt.warnOnce('gfxsize', `Arduino_RGB_Display(${w}, ${h}, …): the 7" CYD's panel is 800 × 480.`);
        return new GFX(rot);
      };
      api.Arduino_GFX = api.Arduino_RGB_Display;
      // ---------------- TAMC_GT911 capacitive touch (I2C 19/20, INT 18, RST 38 on this board)
      Object.assign(api, { ROTATION_LEFT: 0, ROTATION_INVERTED: 1, ROTATION_RIGHT: 2, ROTATION_NORMAL: 3, GT911_ADDR1: 0x5d, GT911_ADDR2: 0x14 });
      class GT911 {
        constructor(sda, scl, irq, rst, w, h) { this.w = num(w) || 800; this.h = num(h) || 480; this.rot = 3; this.isTouched = false; this.touches = 0; this.points = [0, 1, 2, 3, 4].map(() => ({ x: 0, y: 0, size: 0 })); }
        begin() { if (!rt.running) throw WB.STOP; }
        setRotation(r) { this.rot = num(r); }
        setResolution(w, h) { this.w = num(w); this.h = num(h); }
        read() {
          if (!rt.running) throw WB.STOP;
          const t = touchNow();
          this.isTouched = !!t; this.touches = t ? 1 : 0;
          if (!t) return;
          // the GT911 reports panel pixels (scaled to the resolution given to the constructor);
          // TAMC_GT911 then turns them for its rotation — ROTATION_NORMAL mirrors both axes
          let x = Math.round((t[0] * this.w) / 800), y = Math.round((t[1] * this.h) / 480);
          if (this.rot === 3) { x = this.w - x; y = this.h - y; }
          else if (this.rot === 0) [x, y] = [y, this.w - x];
          else if (this.rot === 2) [x, y] = [this.h - y, x];
          this.points[0] = { x, y, size: 20 + Math.round(Math.random() * 10) };
        }
      }
      api.TAMC_GT911 = function (...a) { return new GT911(...a); };
    }

    // ---------------- SPI (the screen and touch buses are internal, so this only needs to exist)
    const spiObj = () => ({ begin() {}, end() {}, transfer() { return 0; }, transfer16() { return 0; }, beginTransaction() {}, endTransaction() {}, setFrequency() {}, setDataMode() {}, setBitOrder() {} });
    api.SPIClass = function () { return spiObj(); };
    api.SPI = spiObj();
    api.SPISettings = function () { return {}; };

    // ---------------- ESP32 extras
    const chans = {};            // LEDC channel -> { res, pins:Set }
    const pinRes = {};           // pin -> PWM resolution (ledcAttach, core 3.x)
    const duties = {};           // pin or channel -> the last ledcWrite value, for ledcRead
    const setDuty = (p, duty, res) => {
      const n = rt.needOutput(p, 'ledcWrite'), st = rt.pinState(n), max = Math.pow(2, res) - 1;
      duty = WB.clamp(num(duty), 0, max);
      st.mode = 'OUTPUT'; st.tone = null;
      if (duty === 0) { st.duty = null; st.value = 0; } else if (duty >= max) { st.duty = null; st.value = 1; } else { st.duty = duty / max; st.value = 1; }
      rt.dirty();
    };
    api.ledcSetup = (ch, freq, res) => { chans[num(ch)] = { res: num(res) || 8, freq: num(freq), pins: new Set() }; return freq; };
    api.ledcAttachPin = (p, ch) => { rt.needOutput(p, 'ledcAttachPin'); ch = num(ch); (chans[ch] = chans[ch] || { res: 8, pins: new Set() }).pins.add(num(p)); rt.pinState(rt.pinName(p)).ledcFreq = chans[ch].freq; };
    api.ledcAttach = (p, freq, res) => { rt.needOutput(p, 'ledcAttach'); pinRes[num(p)] = num(res) || 8; rt.pinState(rt.pinName(p)).ledcFreq = num(freq); duties[num(p)] = 0; return true; };
    api.ledcAttachChannel = (p, freq, res, ch) => { api.ledcSetup(ch, freq, res); api.ledcAttachPin(p, ch); return true; };
    api.ledcDetach = (p) => { delete pinRes[num(p)]; return true; };
    api.ledcDetachPin = (p) => { for (const c of Object.values(chans)) c.pins.delete(num(p)); };
    api.ledcWrite = (x, duty) => {
      x = num(x);
      duties[x] = num(duty);
      if (pinRes[x] !== undefined) return setDuty(x, duty, pinRes[x]);
      const c = chans[x];
      if (c && c.pins.size) { for (const p of c.pins) setDuty(p, duty, c.res); return; }
      rt.warnOnce('ledc' + x, `ledcWrite(${x}, …): attach the pin first — ledcAttach(pin, freq, bits) (ESP32 core 3) or ledcSetup + ledcAttachPin (core 2).`);
    };
    api.ledcRead = (x) => duties[num(x)] || 0;
    api.ledcReadFreq = (x) => { x = num(x); const p = pinRes[x] !== undefined ? x : chans[x] && [...chans[x].pins][0]; return p === undefined ? 0 : rt.pinState(rt.pinName(p)).ledcFreq || 0; };
    api.ledcWriteTone = (x, f) => { x = num(x); const pins = pinRes[x] !== undefined ? [x] : chans[x] ? [...chans[x].pins] : []; for (const p of pins) (f ? api.tone(p, f) : api.noTone(p)); return f; };
    const dacPins = rt.spec.dacPins || (rt.spec.cyd7 ? [] : [25, 26]);
    api.dacWrite = (p, v) => {
      if (!dacPins.length) throw new Error(`dacWrite(): the ${rt.spec.chip || 'ESP32-S3'} has no DAC — use analogWrite() (PWM) instead`);
      if (!dacPins.includes(num(p))) throw new Error(`dacWrite(${p}): the ESP32's DAC is on pins 25 and 26 only`);
      setDuty(p, v, 8);
    };
    // the board's RGB LED (ESP32-S3 DevKitC-1): digitalWrite(RGB_BUILTIN, …), rgbLedWrite / neopixelWrite
    const rgb = rt.spec.rgbLed;
    if (rgb) {
      const isRgb = (p) => num(p) === rgb.builtin || num(p) === rgb.pin;
      const setRgb = (r, g, b) => { rt.sim.rgb = [r, g, b].map((v) => Math.max(0, Math.min(255, num(v)))); rt.dirty(); };
      const pm = api.pinMode, dw = api.digitalWrite;
      api.pinMode = (p, m) => { if (num(p) === rgb.builtin) return; pm(p, m); };
      api.digitalWrite = (p, v) => { if (num(p) === rgb.builtin) { const b = v ? 64 : 0; setRgb(b, b, b); return; } dw(p, v); };
      const aw = api.analogWrite; // analogWrite(LED_BUILTIN, v): the RGB LED in white, v = brightness
      api.analogWrite = (p, v) => { if (num(p) === rgb.builtin) { const b = WB.clamp(num(v), 0, 255); setRgb(b, b, b); return; } aw(p, v); };
      api.rgbLedWrite = api.neopixelWrite = (p, r, g, b) => {
        if (!rt.running) throw WB.STOP;
        if (!isRgb(p)) { rt.warnOnce('rgbw' + p, `rgbLedWrite(${p}, …): the board's RGB LED is on GPIO${rgb.pin} (RGB_BUILTIN). For a NeoPixel strip use the Adafruit_NeoPixel library.`); return; }
        setRgb(r, g, b);
      };
    }
    // ---------------- ADC extras: attenuation, millivolts, the ADC2-and-Wi-Fi rule
    // full scale of each attenuation (Espressif's figures; 11 dB is taken as the whole 3.3 V, as analogRead does)
    const FS = [0.95, 1.25, 1.75, 3.3];
    Object.assign(api, { ADC_0db: 0, ADC_2_5db: 1, ADC_6db: 2, ADC_11db: 3, ADC_12db: 3, ADC_ATTEN_DB_0: 0, ADC_ATTEN_DB_2_5: 1, ADC_ATTEN_DB_6: 2, ADC_ATTEN_DB_11: 3, ADC_ATTEN_DB_12: 3 });
    const atten = {};
    let attenAll = 3;
    const gpioOf = (p) => { const m = /^D(\d+)$/.exec(rt.need(p)); return m ? +m[1] : -1; };
    const adcRead = api.analogRead;
    const volts = (p) => { const max = Math.pow(2, rt.adcBits) - 1; return (adcRead(p) / max) * rt.spec.vcc; };
    const adc2Check = (p, fn) => {
      const g = gpioOf(p), a2 = rt.spec.adc2 || [];
      if (!a2.includes(g)) return;
      const lbl = rt.pinLabel('D' + g);
      // the ADC1 pins this board has on its header, named as printed on it
      const adc1 = (rt.spec.adcPins || []).filter((x) => !a2.includes(x) && WB.worldPin(rt.board, 'D' + x) && !(rt.spec.reserved || {})[x]).map((x) => rt.pinShort(x)).join(', ');
      if (rt.spec.chip === 'ESP32-C3') { rt.warnOnce('c3adc2', `${fn}(${lbl}): GPIO${g} is on the ESP32-C3's ADC2, which the ESP32 core 3 doesn't read (a hardware erratum) — on a real board use ${adc1}.`); return; }
      const net = WB.WIFI && WB.WIFI.net;
      if (net && net.rt === rt && (net.sta || net.ap)) rt.warnOnce('adc2wifi', `${fn}(${lbl}): GPIO${g} is an ADC2 pin, and a real ${rt.spec.chip || 'ESP32'} can't use ADC2 while Wi-Fi is on — the reading fails. Use an ADC1 pin (${adc1}) in Wi-Fi sketches.`);
    };
    const attOf = (p) => { const g = gpioOf(p); return atten[g] !== undefined ? atten[g] : attenAll; };
    api.analogRead = (p) => {
      const v = adcRead(p);
      adc2Check(p, 'analogRead');
      const a = attOf(p);
      if (a === 3) return v;
      const max = Math.pow(2, rt.adcBits) - 1;
      return Math.round(WB.clamp(((v / max) * rt.spec.vcc) / FS[a], 0, 1) * max);
    };
    api.analogReadMilliVolts = (p) => { const v = volts(p); adc2Check(p, 'analogReadMilliVolts'); return Math.round(Math.min(v, FS[attOf(p)]) * 1000); };
    api.analogReadRaw = (p) => api.analogRead(p);
    api.analogSetAttenuation = (a) => { attenAll = WB.clamp(num(a), 0, 3); };
    api.analogSetPinAttenuation = (p, a) => { atten[gpioOf(p)] = WB.clamp(num(a), 0, 3); };
    api.analogSetWidth = (b) => { rt.adcBits = WB.clamp(num(b), 9, 12); };
    api.analogSetClockDiv = () => {}; api.adcAttachPin = () => true; api.analogSetCycles = () => {}; api.analogSetSamples = () => {};

    // ---------------- capacitive touch: touchRead(T0). In the simulation a touch is the pin pulled to GND
    // (a pushbutton from the pin to GND); an unconnected pin is untouched.
    const classicTouch = [4, 0, 2, 15, 13, 12, 14, 27, 33, 32]; // T0 … T9 on the ESP32
    const s3 = rt.spec.chip === 'ESP32-S3' || rt.spec.cyd7;
    const touchPins = rt.spec.touchPins || classicTouch;
    if (rt.spec.touchPins) touchPins.forEach((g) => { api['T' + g] = g; }); else classicTouch.forEach((g, i) => { api['T' + i] = g; });
    const touchVal = (p, fn) => {
      const n = rt.need(p), g = +n.slice(1);
      if (!touchPins.length) throw new Error(`${fn}(): the ${rt.spec.chip || 'ESP32'} has no touch pins`);
      if (!touchPins.includes(g)) throw new Error(`${fn}(${p}): ${rt.pinLabel(n)} is not a touch pin (touch pins: ${rt.spec.touchPins ? touchPins.map((x) => rt.pinShort(x)).join(', ') : 'T0–T9 = ' + classicTouch.map((x) => rt.pinLabel('D' + x)).join(', ')})`);
      rt.app.ensureSolved();
      const r = rt.reading(n), touched = !r.floating && r.v < rt.spec.vcc / 2;
      rt.warnOnce('touchsim', 'touchRead(): in the simulation a touch is the pin connected to GND — wire a pushbutton from the touch pin to GND and press it.');
      // the ESP32 reads less when touched (about 70 → 15); the S3 reads more (about 25000 → 60000)
      return s3 ? (touched ? 60000 : 25000) + Math.floor(Math.random() * 600) : (touched ? 14 : 70) + Math.floor(Math.random() * 4);
    };
    api.touchRead = (p) => touchVal(p, 'touchRead');
    api.touchAttachInterrupt = (p, fn, thr) => {
      touchVal(p, 'touchAttachInterrupt');
      let was = false;
      const t = setInterval(() => {
        if (!rt.running) return;
        let v; try { v = touchVal(p, 'touchAttachInterrupt'); } catch (e) { return; }
        const on = s3 ? v > num(thr) : v < num(thr);
        // the ESP32 calls the handler again and again while the pad is touched; the S3 once per touch
        if (on && (!was || (!s3 && !rt.pendingIsr.includes(fn)))) rt.pendingIsr.push(fn);
        was = on;
      }, 20);
      rt.timers.add(t);
    };
    api.touchSetCycles = () => {}; api.touchInterruptSetThresholdDirection = () => {};

    // ---------------- hardware timers: timerBegin(1000000) + timerAttachInterrupt + timerAlarm (core 3),
    // or timerBegin(0, 80, true) + timerAlarmWrite + timerAlarmEnable (core 2). Counted on the simulation clock.
    const hwTimers = [];
    let timerPoll = null;
    const tCount = (t) => t.acc + (t.running ? ((rt.millis() - t.t0) * t.freq) / 1000 : 0);
    const tSet = (t, v) => { t.acc = v; t.t0 = rt.millis(); };
    const pollTimers = () => {
      if (!rt.running) return;
      for (const t of hwTimers) {
        if (!t.alarmOn || !t.fn || !t.running || !(t.alarm > 0)) continue;
        for (let k = 0; k < 20 && tCount(t) >= t.alarm; k++) {
          if (rt.pendingIsr.length < 64) rt.pendingIsr.push(t.fn);
          if (!t.reload) { t.alarmOn = false; break; }
          tSet(t, tCount(t) - t.alarm);
          if (t.reloadCount && ++t.fired >= t.reloadCount) { t.alarmOn = false; break; }
        }
      }
    };
    const needTimer = (t, fn) => { if (!t || t.kind !== 'hwtimer') throw new Error(`${fn}(): give the timer made by timerBegin(), e.g. timer = timerBegin(1000000);`); return t; };
    api.hw_timer_t = function () { return null; };
    api.timerBegin = (a, divider, up) => {
      if (!rt.running) throw WB.STOP;
      const freq = divider !== undefined ? 80e6 / Math.max(1, num(divider)) : num(a); // core 2: (number, divider, countUp)
      if (!(freq > 0)) throw new Error('timerBegin(frequency): give the counting frequency in Hz, e.g. timerBegin(1000000) for 1 MHz (1 tick = 1 µs)');
      const t = { kind: 'hwtimer', freq, acc: 0, t0: rt.millis(), running: true, fn: null, alarm: 0, reload: false, reloadCount: 0, fired: 0, alarmOn: false };
      hwTimers.push(t);
      if (!timerPoll) { timerPoll = setInterval(pollTimers, 2); rt.timers.add(timerPoll); }
      return t;
    };
    api.timerAttachInterrupt = (t, fn) => { needTimer(t, 'timerAttachInterrupt').fn = fn; };
    api.timerDetachInterrupt = (t) => { needTimer(t, 'timerDetachInterrupt').fn = null; };
    api.timerAlarm = (t, alarm, reload, count) => { needTimer(t, 'timerAlarm'); Object.assign(t, { alarm: num(alarm), reload: !!reload, reloadCount: num(count), fired: 0, alarmOn: true }); };
    api.timerAlarmWrite = (t, alarm, reload) => { needTimer(t, 'timerAlarmWrite'); Object.assign(t, { alarm: num(alarm), reload: !!reload, fired: 0 }); };
    api.timerAlarmEnable = (t) => { needTimer(t, 'timerAlarmEnable').alarmOn = true; };
    api.timerAlarmDisable = (t) => { needTimer(t, 'timerAlarmDisable').alarmOn = false; };
    api.timerStart = (t) => { needTimer(t, 'timerStart'); if (!t.running) { t.t0 = rt.millis(); t.running = true; } };
    api.timerStop = (t) => { needTimer(t, 'timerStop'); if (t.running) { t.acc = tCount(t); t.running = false; } };
    api.timerRestart = (t) => tSet(needTimer(t, 'timerRestart'), 0);
    api.timerWrite = (t, v) => tSet(needTimer(t, 'timerWrite'), num(v));
    api.timerRead = (t) => Math.floor(tCount(needTimer(t, 'timerRead')));
    api.timerReadMicros = (t) => Math.floor((tCount(needTimer(t, 'timerReadMicros')) * 1e6) / t.freq);
    api.timerReadMillis = (t) => Math.floor((tCount(needTimer(t, 'timerReadMillis')) * 1e3) / t.freq);
    api.timerReadSeconds = (t) => tCount(needTimer(t, 'timerReadSeconds')) / t.freq;
    api.timerGetFrequency = (t) => needTimer(t, 'timerGetFrequency').freq;
    api.timerEnd = (t) => { const i = hwTimers.indexOf(t); if (i >= 0) hwTimers.splice(i, 1); };
    // critical sections (one core in the simulation: nothing to lock)
    api.portMUX_TYPE = function () { return {}; };
    api.portMUX_INITIALIZER_UNLOCKED = {};
    api.portENTER_CRITICAL = api.portEXIT_CRITICAL = api.portENTER_CRITICAL_ISR = api.portEXIT_CRITICAL_ISR = () => {};
    api.noInterrupts = api.noInterrupts || (() => {}); api.interrupts = api.interrupts || (() => {});
    if (dacPins.includes(25)) Object.assign(api, { DAC1: 25, DAC2: 26 });
    if (api.LED_BUILTIN !== undefined) api.BUILTIN_LED = api.LED_BUILTIN;

    // ---------------- FreeRTOS tasks: each runs beside loop(), giving way in vTaskDelay() / delay()
    const TASK_END = { wbTaskEnd: true };
    api.portTICK_PERIOD_MS = 1; api.portTICK_RATE_MS = 1; api.configTICK_RATE_HZ = 1000; api.portMAX_DELAY = 4294967295; api.tskIDLE_PRIORITY = 0;
    api.pdTRUE = api.pdPASS = 1; api.pdFALSE = api.pdFAIL = 0;
    api.pdMS_TO_TICKS = (ms) => Math.trunc(num(ms));
    api.vTaskDelay = (ticks) => rt.delay(num(ticks));
    api.xTaskGetTickCount = () => Math.floor(rt.millis());
    api.xPortGetCoreID = () => 1;
    api.taskYIELD = () => rt.delay(0);
    // xTaskCreate(function, "name", stack, parameter, priority, &handle); the translator passes the handle as a setter
    api.xTaskCreate = (fn, name, stack, param, prio, handle) => {
      if (typeof fn !== 'function') throw new Error('xTaskCreate(): the first argument is the name of the task function, e.g. xTaskCreate(blinkTask, "blink", 2048, NULL, 1, NULL)');
      const task = { name: String(name) };
      if (typeof handle === 'function') handle(task);
      Promise.resolve().then(() => fn(param)).then(
        () => { if (rt.running) rt.app.onRuntimeError(new Error(`The task "${task.name}" returned. A FreeRTOS task never ends by itself: use for (;;) { … } or finish with vTaskDelete(NULL);`)); },
        (e) => { if (e !== TASK_END && e !== WB.STOP && rt.running) rt.app.onRuntimeError(e); });
      return 1;
    };
    api.xTaskCreatePinnedToCore = api.xTaskCreate;
    api.vTaskDelete = (h) => {
      if (h) throw new Error('vTaskDelete(handle): stopping another task is not simulated. Let the task check a variable and end itself with vTaskDelete(NULL).');
      throw TASK_END;
    };

    // ---------------- Preferences: values kept in flash, so they survive a restart of the sketch
    api.Preferences = class {
      begin(ns, ro) { const all = rt.app.nvs || (rt.app.nvs = {}), key = rt.board.id + '/' + ns; this.m = all[key] || (all[key] = new Map()); this.ro = !!ro; return true; }
      end() { this.m = null; }
      _put(k, v, n) {
        if (!this.m) { rt.warnOnce('prefs', 'Preferences: call begin("name", false) before reading or writing values.'); return 0; }
        if (this.ro) { rt.warnOnce('prefsro', 'Preferences: opened read-only (begin("name", true)), so nothing is saved.'); return 0; }
        if (String(k).length > 15) { rt.warnOnce('prefskey', `Preferences: the key "${k}" is longer than 15 characters, so the ESP32 doesn't save it.`); return 0; }
        this.m.set(String(k), v);
        return n;
      }
      _get(k, d) { if (!this.m) { rt.warnOnce('prefs', 'Preferences: call begin("name", false) before reading or writing values.'); return d; } return this.m.has(String(k)) ? this.m.get(String(k)) : d; }
      isKey(k) { return !!this.m && this.m.has(String(k)); }
      remove(k) { return !!this.m && !this.ro && this.m.delete(String(k)); }
      clear() { if (!this.m || this.ro) return false; this.m.clear(); return true; }
      freeEntries() { return 500; }
      getString(k, d) { return this._get(k, d === undefined ? '' : d); }
      putString(k, v) { return this._put(k, WB.rtFmt.fmtNum(v, undefined, true), String(v).length); }
    };
    for (const [t, kind, size] of [['Char', 2, 1], ['UChar', 1, 1], ['Short', 4, 2], ['UShort', 3, 2], ['Int', 8, 4], ['UInt', 7, 4], ['Long', 8, 4], ['ULong', 7, 4], ['Long64', 9, 8], ['ULong64', 9, 8], ['Float', 0, 4], ['Double', 0, 8], ['Bool', 10, 1]]) {
      api.Preferences.prototype['put' + t] = function (k, v) { return this._put(k, kind ? api.__w(v, kind) : Number(v), size); };
      api.Preferences.prototype['get' + t] = function (k, d) { return this._get(k, d === undefined ? 0 : d); };
    }

    api.esp_random = () => Math.floor(Math.random() * 4294967296);
    api.esp_timer_get_time = () => Math.floor(rt.millis() * 1000);
    api.temperatureRead = () => 45 + Math.random();
    api.ESP = {
      getFreeHeap: () => 250000 + Math.floor(Math.random() * 2000), getHeapSize: () => 327680, getChipModel: () => rt.spec.chip || (rt.spec.cyd7 ? 'ESP32-S3' : 'ESP32-D0WD-V3'), getChipRevision: () => 3,
      getCpuFreqMHz: () => rt.spec.mhz || 240, getFlashChipSize: () => 4194304, getEfuseMac: () => 0x1234567890ab, getSdkVersion: () => 'v4.4 (simulated)',
      restart: () => { rt.warnOnce('esprestart', 'ESP.restart(): the sketch stops here — press Run to start it again.'); throw WB.STOP; },
    };
  }

  // ---------------------------------------------------------------- drawing the board
  const T = (x, y, s, txt, fill, extra) => `<text x="${x}" y="${y}" font-size="${s}" text-anchor="middle" fill="${fill}" font-family="sans-serif"${extra || ''}>${txt}</text>`;
  const LIVE = { d: null };
  // connector housings along the bottom edge, pins at height y, pin names above them
  // realistic details shared by both CYD boards
  const cHole = (x, y) => `<circle cx="${x}" cy="${y}" r="4.6" fill="#c9a04a"/><circle cx="${x}" cy="${y}" r="3.8" fill="#e3c57a"/><circle cx="${x}" cy="${y}" r="2.5" fill="#2a2a2a"/>`;
  const cBtn = (x, y, pressed) => `<rect x="${x}" y="${y}" width="16" height="16" rx="1.5" fill="url(#wbMetalV)" stroke="#6d737a" stroke-width=".5"/><circle cx="${x + 8}" cy="${y + 8}" r="5" fill="${pressed ? '#555' : '#2b2b2b'}"/><circle cx="${x + 7}" cy="${y + 7}" r="1.6" fill="#666" opacity="${pressed ? 0.3 : 0.8}"/>`;
  const cBoard = (w, h, color, edge) => `<rect x="0" y="0" width="${w}" height="${h}" rx="5" fill="${color}"/><rect x="0" y="0" width="${w}" height="${h}" rx="5" fill="url(#wbShadeV)" opacity=".25"/><rect x="0" y="0" width="${w}" height="${h}" rx="5" fill="none" stroke="${edge}" stroke-width="1.2"/>`;
  // screen bezel with a soft glass reflection on top of the picture
  const cBezel = (x, y, w, h, pad) => `<rect x="${x - pad}" y="${y - pad}" width="${w + pad * 2}" height="${h + pad * 2 + 6}" rx="3" fill="#121418"/><rect x="${x - pad}" y="${y - pad}" width="${w + pad * 2}" height="${h + pad * 2 + 6}" rx="3" fill="url(#wbShadeV)" opacity=".35"/>`;
  const cGlass = (x, y, w, h) => `<path d="M${x},${y} H${x + w * 0.55} L${x + w * 0.25},${y + h} H${x} Z" fill="#fff" opacity=".045" pointer-events="none"/>`;
  const cUsb = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2.5" fill="url(#wbMetal)" stroke="#6d737a" stroke-width=".6"/><rect x="${x + w - 5}" y="${y + h * 0.28}" width="4" height="${h * 0.44}" rx="1.5" fill="#26292d"/>`;
  function connSVG(conns, pins, y, S) {
    let s = '';
    for (const cn of conns) {
      s += `<rect x="${cn.x - 6}" y="${y - 6}" width="${(cn.pins.length - 1) * 10 + 12}" height="12" rx="1.5" fill="#f4f2ea" stroke="#9a968a"/><rect x="${cn.x - 6}" y="${y - 6}" width="${(cn.pins.length - 1) * 10 + 12}" height="12" rx="1.5" fill="url(#wbShadeV)" opacity=".3"/><text x="${cn.x - 9}" y="${y + 3}" font-size="5.5" text-anchor="end" fill="${S}" font-family="sans-serif" font-weight="700">${cn.name}</text>`;
      cn.pins.forEach(([id], i) => {
        const p = pins.find((q) => q.id === id);
        s += `<rect x="${cn.x + i * 10 - 2.5}" y="${y - 2.5}" width="5" height="5" fill="#000"/><text transform="translate(${cn.x + i * 10 + 1.8},${y - 9}) rotate(-90)" font-size="4.6" fill="${S}" font-family="monospace">${p.short}</text>`;
      });
    }
    return s;
  }

  WB.defPart('board-cyd', {
    keywords: 'esp32 wifi wi-fi bluetooth cheap yellow display tft touch screen 2432s028',
    label: spec.label, category: 'Boards', prefix: 'U', dynamic: true, layer: 1, board: spec, interact: 'touch',
    defaults: { light: 60 },
    knob: { key: 'light', min: 0, max: 100, fmt: (v) => 'light ' + Math.round(v) + '%' },
    pins: () => PINS,
    groundPins: ['GND', 'GND2', 'GND3'],
    groups: () => [['D22', 'D22_2']],
    bbox: () => [-4, 0, BW + 10, BH + 2],
    summary: () => '3.3 V logic · 320×240 touch screen',
    // what is under the pointer (part coordinates): the screen, the BOOT button or the light sensor
    hit(lx, ly) {
      if (lx >= SX && ly >= SY && lx <= SX + W * K && ly <= SY + H * K) return { k: 'screen', x: WB.clamp(Math.floor((lx - SX) / K), 0, W - 1), y: WB.clamp(Math.floor((ly - SY) / K), 0, H - 1) };
      if (Math.hypot(lx - 284, ly - 168) < 10) return { k: 'boot' };
      if (Math.hypot(lx - 296, ly - 44) < 12) return { k: 'ldr' };
      return null;
    },
    elements(c) {
      const els = [];
      els.push({ t: 'V', a: c.n('VIN'), b: 0, v: 5, r: 0.05, tag: '5V' });
      els.push({ t: 'V', a: c.n('3V3'), b: 0, v: 3.3, r: 0.1, tag: '3V3' });
      for (const name in c.sim.pins) {
        const st = c.sim.pins[name];
        const node = c.n(name);
        if (node < 0) continue;
        if (st.mode === 'OUTPUT') {
          if (st.duty != null) els.push({ t: 'V', a: node, b: 0, v: 3.3, r: 30, duty: st.duty, freq: st.tone || 1000, tag: 'pin:' + name });
          else els.push({ t: 'V', a: node, b: 0, v: st.value ? 3.3 : 0, r: 30, tag: 'pin:' + name });
        } else if (st.mode === 'INPUT_PULLUP') els.push({ t: 'V', a: node, b: 0, v: 3.3, r: 45000, tag: 'pull:' + name });
        else if (st.mode === 'INPUT_PULLDOWN') els.push({ t: 'V', a: node, b: 0, v: 0, r: 45000, tag: 'pull:' + name });
      }
      // RGB LED: common anode on 3.3 V, each cathode through a resistor to its pin (LOW = on)
      const v33 = c.n('3V3');
      [['D4', 1.8, 'R'], ['D16', 2.4, 'G'], ['D17', 2.4, 'B']].forEach(([pin, vf, tag]) => {
        const m = c.newNode();
        els.push({ t: 'D', a: v33, b: m, vf, rs: 10, tag: 'rgb' + tag });
        els.push({ t: 'R', a: m, b: c.n(pin), r: 1000 });
      });
      // light sensor: 100 kΩ from 3.3 V, LDR to ground — more light, lower reading
      const light = WB.clamp(Number(c.props.light), 0, 100);
      els.push({ t: 'R', a: v33, b: c.n('D34'), r: 100000 });
      els.push({ t: 'R', a: c.n('D34'), b: 0, r: 1e6 * Math.pow(10, (-2.3 * (Number.isFinite(light) ? light : 60)) / 100) });
      // BOOT button on GPIO0 with its 10 kΩ pull-up
      els.push({ t: 'R', a: v33, b: c.n('D0'), r: 10000 });
      if (c.ui.pressed) els.push({ t: 'R', a: c.n('D0'), b: 0, r: 50 });
      return els;
    },
    visualize(c) {
      const vis = { on: true };
      for (const e of c.els) {
        if (e.tag && e.tag.startsWith('rgb')) vis[e.tag] = +WB.clamp(Math.sqrt(Math.max(0, e.i) / 0.0012), 0, 1).toFixed(2);
        else if (e.tag && e.tag.startsWith('pin:') && Math.abs(e.ipk) > 0.03)
          c.warn(`${c.name} pin ${e.tag.slice(4)} is carrying ${Math.round(Math.abs(e.ipk) * 1000)} mA — above the safe I/O current. Add a series resistor.`);
        else if ((e.tag === '5V' || e.tag === '3V3') && Math.abs(e.i) > 0.8) c.warn(`Short circuit on the ${e.tag} supply of ${c.name}!`);
      }
      const bl = c.sim.pins.D21;
      vis.bl = bl && bl.mode === 'OUTPUT' ? (bl.duty != null ? +bl.duty.toFixed(2) : bl.value) : 0;
      const sp = c.sim.pins.D26;
      if (sp && sp.tone) vis.freq = sp.tone;
      if (c.sim.cyd) { vis.ver = c.sim.cyd.ver; vis.inv = c.sim.cyd.invert; if (WB.app && c.sim === WB.app.sim) LIVE.d = c.sim.cyd; }
      return vis;
    },
    render(part, vis) {
      vis = vis || {};
      const S = spec.silk;
      const sw = W * K, sh = H * K;
      const lit = vis.bl || 0;
      const d = vis.ver !== undefined ? LIVE.d : null;
      let screen = `<rect x="${SX}" y="${SY}" width="${sw}" height="${sh}" fill="#07080a"/>`;
      if (d && lit > 0) {
        screen += `<image x="${SX}" y="${SY}" width="${sw}" height="${sh}" href="${screenURL(d)}" preserveAspectRatio="none" style="image-rendering:pixelated${vis.inv ? ';filter:invert(1)' : ''}"/>`;
        if (lit < 1) screen += `<rect x="${SX}" y="${SY}" width="${sw}" height="${sh}" fill="#000" opacity="${(1 - lit).toFixed(2)}"/>`;
      } else if (!d) screen += `<path d="M${SX + 10},${SY + sh - 10} L${SX + sw * 0.45},${SY + 10}" stroke="#ffffff10" stroke-width="40"/>${T(SX + sw / 2, SY + sh / 2 + 3, 9, '320 × 240 touch screen', '#3b4048')}`;
      const led = (x, y, r, g, b) => {
        const on = r + g + b > 0.03, col = `rgb(${Math.round(255 * Math.min(1, r * 1.2))},${Math.round(255 * Math.min(1, g * 1.2))},${Math.round(255 * Math.min(1, b * 1.2))})`;
        return `${on ? `<circle cx="${x}" cy="${y}" r="${7 + 5 * Math.max(r, g, b)}" fill="${col}" opacity=".55" filter="url(#wbGlow)"/>` : ''}
          <rect x="${x - 4}" y="${y - 4}" width="8" height="8" rx="1" fill="${on ? col : '#f2f0ea'}" stroke="#0005" stroke-width=".5"/>`;
      };
      const conn = connSVG(CONN, PINS, 240, S);
      const pressed = vis.pressed;
      return `${cBoard(BW, BH, spec.pcb, '#8a7210')}
        ${cHole(8, 8)}${cHole(BW - 8, 8)}${cHole(8, BH - 8)}${cHole(BW - 8, BH - 8)}
        ${cBezel(SX, SY, sw, sh, 6)}
        ${screen}${cGlass(SX, SY, sw, sh)}
        ${cUsb(BW - 6, 95, 14, 26)}
        <circle cx="296" cy="44" r="7" fill="#c9673a" stroke="#6b3a1d"/><path d="M291,41 h10 M291,44 h10 M291,47 h10" stroke="#f2d08a" stroke-width="1"/>
        ${T(296, 61, 5, 'LDR · IO34', S)}
        ${led(296, 88, vis.rgbR || 0, vis.rgbG || 0, vis.rgbB || 0)}
        ${T(296, 104, 5, 'RGB · 4/16/17', S)}
        ${cBtn(276, 160, pressed)}${T(284, 186, 5, 'BOOT', S)}
        ${cBtn(300, 160, false)}${T(308, 186, 5, 'RST', S)}
        <text transform="translate(${BW - 14},140) rotate(-90)" font-size="6" fill="${S}" font-family="sans-serif" font-weight="700">ESP32-2432S028R</text>
        ${T(296, 136, 5, 'P4 SPK · IO26', S)}
        ${conn}
        ${T(300, 228, 9, 'CYD', S, ' font-weight="700"')}`;
    },
  });

  // ---------------------------------------------------------------- the 7" CYD (ESP32-8048S070C)
  // ESP32-S3 with an 800 x 480 RGB-parallel panel (Arduino_GFX library), GT911 capacitive touch
  // (TAMC_GT911), backlight on GPIO2. Connectors: P1 (5 V, TX 43, RX 44, GND), P2 (IO19, IO11–13),
  // P3 (IO17–20) and P4 (3.3 V, IO17, IO18, GND).
  const W7 = 800, H7 = 480, K7 = 0.75, SX7 = 20, SY7 = 20, BW7 = 640, BH7 = 444;
  const panelPins = [1, 3, 4, 5, 6, 7, 8, 9, 14, 15, 16, 21, 39, 40, 41, 42, 45, 46, 47, 48];
  const spec7 = {
    label: 'CYD 7" — ESP32-S3 Cheap Yellow Display (ESP32-8048S070C)', short: 'CYD 7"', layout: 'cyd7', vcc: 3.3, esp32: true, cyd7: true,
    digitalCount: 49, analogCount: 0, analogBase: 100, adcBits: 12,
    adcPins: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20],
    pwm: [0, 2, 11, 12, 13, 17, 18, 19, 20, 43, 44],
    reserved: Object.assign(Object.fromEntries(panelPins.map((g) => [g, 'the display (RGB panel)'])), { 38: 'the touch controller (RST)', 10: 'the SD card (CS)', 35: 'the PSRAM', 36: 'the PSRAM', 37: 'the PSRAM' }),
    constants: { A0: 1, A1: 2, A2: 3, A3: 4, A4: 5, A5: 6, A6: 7, A7: 8, A8: 9, A9: 10, A10: 11, A11: 12, A12: 13, A13: 14, A14: 15, A15: 16, A16: 17, A17: 18, A18: 19, A19: 20, SDA: 19, SCL: 20, LED_BUILTIN: 2, TX: 43, RX: 44 },
    adc2: [11, 12, 13, 14, 15, 16, 17, 18, 19, 20], touchPins: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14],
    serialPins: ['D44', 'D43'],
    i2c: { sda: 'D19', scl: 'D20' },
    pcb: '#1b1d22', silk: '#d8dde4',
    info: 'ESP32-S3 (240 MHz, 8 MB PSRAM; Wi-Fi: the simulated web server, Bluetooth not simulated), 3.3 V logic, 12-bit ADC. 7" 800×480 capacitive touch screen (Arduino_GFX + TAMC_GT911 libraries; GPIO2 = backlight), BOOT button on 0. Pins on the connectors: IO17, IO18 (also the touch INT), IO19/IO20 (I2C, shared with the touch controller), IO11–13 (SD card SPI), TX 43 / RX 44.',
  };
  WB.BOARDS['board-cyd7'] = spec7;
  const CONN7 = [
    { name: 'P1', x: 40, pins: [['VIN', '5V (power in)'], ['D43', 'TX · GPIO43 (Serial)'], ['D44', 'RX · GPIO44 (Serial)'], ['GND', 'GND']] },
    { name: 'P2', x: 140, pins: [['D19_2', 'IO19 (I2C SDA)'], ['D11', 'IO11 (SD MOSI)'], ['D12', 'IO12 (SD SCK)'], ['D13', 'IO13 (SD MISO)']] },
    { name: 'P3', x: 240, pins: [['D17', 'IO17'], ['D18', 'IO18 (also the touch INT)'], ['D19', 'IO19 (I2C SDA, shared with the touch)'], ['D20', 'IO20 (I2C SCL, shared with the touch)']] },
    { name: 'P4', x: 340, pins: [['3V3', '3.3 V out'], ['D17_2', 'IO17'], ['D18_2', 'IO18'], ['GND2', 'GND']] },
  ];
  const PINS7 = [];
  for (const c of CONN7) c.pins.forEach(([id, label], i) => PINS7.push({ id, label, x: c.x + i * 10, y: 434, short: id.replace(/^D(\d+).*/, 'IO$1').replace(/^GND\d/, 'GND').replace('VIN', '5V'), side: 'bot',
    kind: /^GND/.test(id) ? 'gnd' : id === 'VIN' || id === '3V3' ? 'pwr' : undefined }));
  [['D0', 'BOOT button (GPIO0)'], ['D2', 'screen backlight (GPIO2)']].forEach(([id, label], i) => PINS7.push({ id, label, x: 623 + i, y: 7, hidden: true }));

  WB.defPart('board-cyd7', {
    keywords: 'esp32 esp32-s3 wifi wi-fi bluetooth cheap yellow display touch screen 8048s070',
    label: spec7.label, category: 'Boards', prefix: 'U', dynamic: true, layer: 1, board: spec7, interact: 'touch',
    pins: () => PINS7,
    groundPins: ['GND', 'GND2'],
    groups: () => [['D19', 'D19_2'], ['D17', 'D17_2'], ['D18', 'D18_2']],
    bbox: () => [-2, 0, BW7 + 4, BH7 + 2],
    summary: () => '3.3 V logic · 800×480 touch screen',
    hit(lx, ly) {
      if (lx >= SX7 && ly >= SY7 && lx <= SX7 + W7 * K7 && ly <= SY7 + H7 * K7) return { k: 'screen', x: WB.clamp(Math.floor((lx - SX7) / K7), 0, W7 - 1), y: WB.clamp(Math.floor((ly - SY7) / K7), 0, H7 - 1) };
      if (Math.hypot(lx - 568, ly - 420) < 10) return { k: 'boot' };
      return null;
    },
    elements(c) {
      const els = [];
      els.push({ t: 'V', a: c.n('VIN'), b: 0, v: 5, r: 0.05, tag: '5V' });
      els.push({ t: 'V', a: c.n('3V3'), b: 0, v: 3.3, r: 0.1, tag: '3V3' });
      for (const name in c.sim.pins) {
        const st = c.sim.pins[name];
        const node = c.n(name);
        if (node < 0) continue;
        if (st.mode === 'OUTPUT') {
          if (st.duty != null) els.push({ t: 'V', a: node, b: 0, v: 3.3, r: 30, duty: st.duty, freq: st.tone || 1000, tag: 'pin:' + name });
          else els.push({ t: 'V', a: node, b: 0, v: st.value ? 3.3 : 0, r: 30, tag: 'pin:' + name });
        } else if (st.mode === 'INPUT_PULLUP') els.push({ t: 'V', a: node, b: 0, v: 3.3, r: 45000, tag: 'pull:' + name });
        else if (st.mode === 'INPUT_PULLDOWN') els.push({ t: 'V', a: node, b: 0, v: 0, r: 45000, tag: 'pull:' + name });
      }
      // I2C pull-ups (4.7 kΩ on the board, for the touch controller), BOOT button with its pull-up
      els.push({ t: 'R', a: c.n('3V3'), b: c.n('D19'), r: 4700 }, { t: 'R', a: c.n('3V3'), b: c.n('D20'), r: 4700 });
      els.push({ t: 'R', a: c.n('3V3'), b: c.n('D0'), r: 10000 });
      if (c.ui.pressed) els.push({ t: 'R', a: c.n('D0'), b: 0, r: 50 });
      return els;
    },
    visualize(c) {
      const vis = { on: true };
      for (const e of c.els) {
        if (e.tag && e.tag.startsWith('pin:') && Math.abs(e.ipk) > 0.03)
          c.warn(`${c.name} pin ${e.tag.slice(4)} is carrying ${Math.round(Math.abs(e.ipk) * 1000)} mA — above the safe I/O current. Add a series resistor.`);
        else if ((e.tag === '5V' || e.tag === '3V3') && Math.abs(e.i) > 0.8) c.warn(`Short circuit on the ${e.tag} supply of ${c.name}!`);
      }
      const bl = c.sim.pins.D2;
      vis.bl = bl && bl.mode === 'OUTPUT' ? (bl.duty != null ? +bl.duty.toFixed(2) : bl.value) : 0;
      if (c.sim.cyd) { vis.ver = c.sim.cyd.ver; vis.inv = c.sim.cyd.invert; if (WB.app && c.sim === WB.app.sim) LIVE.d = c.sim.cyd; }
      return vis;
    },
    render(part, vis) {
      vis = vis || {};
      const S = spec7.silk, sw = W7 * K7, sh = H7 * K7, lit = vis.bl || 0;
      const d = vis.ver !== undefined ? LIVE.d : null;
      let screen = `<rect x="${SX7}" y="${SY7}" width="${sw}" height="${sh}" fill="#07080a"/>`;
      if (d && lit > 0) {
        screen += `<image x="${SX7}" y="${SY7}" width="${sw}" height="${sh}" href="${screenURL(d)}" preserveAspectRatio="none"${vis.inv ? ' style="filter:invert(1)"' : ''}/>`;
        if (lit < 1) screen += `<rect x="${SX7}" y="${SY7}" width="${sw}" height="${sh}" fill="#000" opacity="${(1 - lit).toFixed(2)}"/>`;
      } else if (!d) screen += `<path d="M${SX7 + 20},${SY7 + sh - 20} L${SX7 + sw * 0.45},${SY7 + 20}" stroke="#ffffff0d" stroke-width="80"/>${T(SX7 + sw / 2, SY7 + sh / 2 + 4, 14, '7" 800 × 480 touch screen', '#3b4048')}`;
      return `${cBoard(BW7, BH7, spec7.pcb, '#000')}
        ${cHole(10, 10)}${cHole(BW7 - 10, 10)}${cHole(10, BH7 - 10)}${cHole(BW7 - 10, BH7 - 10)}
        ${cBezel(SX7, SY7, sw, sh, 8)}
        ${screen}${cGlass(SX7, SY7, sw, sh)}
        ${cUsb(BW7 - 5, 149, 12, 28)}
        ${cBtn(560, 412, vis.pressed)}${T(568, 438, 5, 'BOOT', S)}
        ${cBtn(590, 412, false)}${T(598, 438, 5, 'RST', S)}
        ${connSVG(CONN7, PINS7, 434, S)}
        ${T(490, 410, 8, 'ESP32-8048S070C', S, ' font-weight="700"')}${T(490, 424, 6, 'CYD 7" · ESP32-S3 · BL = IO2', S)}`;
    },
  });

  WB.CYD = { extendApi, spec, spec7 };
})(window.WB);
