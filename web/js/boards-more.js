'use strict';
// More microcontroller boards (own artwork after the real boards, no logos). Further ESP32 boards
// (DevKitC 38 pins, ESP32-S3-DevKitC-1, ESP32-C3 SuperMini, XIAO ESP32-C3) are made by espBoard() below.
//  - ESP32 DevKit V1 (the common 30-pin "DOIT" board): ESP32-WROOM-32, 3.3 V logic, 12-bit ADC,
//    blue LED on GPIO2. Its two pin rows are 1" apart: on a breadboard it covers all but one row,
//    as the real one does. The sketch API is the CYD's (ledc PWM, Serial2 on any pins, ESP.*).
//  - Raspberry Pi Pico (RP2040) with the Arduino-Pico core: GP0–GP28, ADC on GP26–28 (A0–A2,
//    10-bit by default), green LED on GP25 (LED_BUILTIN), Serial = USB, Serial1 on GP0 (TX) /
//    GP1 (RX), Wire on GP4 (SDA) / GP5 (SCL). Plugs across the breadboard's centre gap.
(function (WB) {
  const FONT = 'Arial, Helvetica, sans-serif';
  const T = (x, y, s, t, fill, extra = '') => `<text x="${x}" y="${y}" font-size="${s}" fill="${fill}" font-family="${FONT}"${extra}>${t}</text>`;
  const vText = (x, y, s, t, fill, up) => `<text transform="translate(${x},${y}) rotate(${up ? -90 : 90})" font-size="${s}" fill="${fill}" font-family="${FONT}" font-weight="700">${t}</text>`;
  const smdLed = (x, y, b, color) => {
    const on = b > 0.02;
    return `${on ? `<circle cx="${x}" cy="${y}" r="${5 + 4 * b}" fill="${color}" opacity="${(0.3 + 0.5 * b).toFixed(2)}" filter="url(#wbGlow)"/>` : ''}
      <rect x="${x - 3.2}" y="${y - 1.8}" width="6.4" height="3.6" fill="#e6e1d3"/><rect x="${x - 1.8}" y="${y - 1.8}" width="3.6" height="3.6" fill="${on ? color : '#f4efe0'}"/>`;
  };
  const button = (x, y, label, S, round) => `<rect x="${x - 7}" y="${y - 6}" width="14" height="12" rx="1.5" fill="url(#wbMetalV)" stroke="#6d737a" stroke-width=".6"/>
    <circle cx="${x}" cy="${y}" r="${round ? 4 : 3.4}" fill="${round ? '#f1f1ee' : '#2a2a2a'}" stroke="#0006" stroke-width=".5"/>${label ? T(x, y + 13, 4.6, label, S, ' text-anchor="middle" font-weight="700"') : ''}`;
  const usbMicro = (x, y) => `<rect x="${x}" y="${y}" width="22" height="20" rx="1.5" fill="url(#wbMetalV)" stroke="#6d737a" stroke-width=".8"/>
    <rect x="${x}" y="${y + 6}" width="5" height="8" rx="1" fill="#26292d"/>`;

  // shared electrical model: a board's pins driven by the sketch, its supplies and on-board LEDs
  function driveElements(c, vcc, rOut, extra) {
    const els = [];
    for (const name in c.sim.pins) {
      const st = c.sim.pins[name];
      const node = c.n(name);
      if (node < 0) continue;
      if (st.mode === 'OUTPUT') {
        if (st.duty != null) els.push({ t: 'V', a: node, b: 0, v: vcc, r: rOut, duty: st.duty, freq: st.tone || 1000, tag: 'pin:' + name });
        else els.push({ t: 'V', a: node, b: 0, v: st.value ? vcc : 0, r: rOut, tag: 'pin:' + name });
      } else if (st.mode === 'INPUT_PULLUP') els.push({ t: 'V', a: node, b: 0, v: vcc, r: 45000, tag: 'pull:' + name });
      else if (st.mode === 'INPUT_PULLDOWN') els.push({ t: 'V', a: node, b: 0, v: 0, r: 45000, tag: 'pull:' + name });
    }
    return els.concat(extra || []);
  }
  function boardVisualize(c, supplies) {
    const vis = { on: true };
    for (const e of c.els) {
      if (e.tag === 'L') vis.L = +WB.clamp(Math.sqrt(Math.max(0, e.i) / 0.0012), 0, 1).toFixed(2);
      else if (e.tag && e.tag.startsWith('pin:') && Math.abs(e.ipk) > 0.03)
        c.warn(`${c.name} pin ${e.tag.slice(4)} is carrying ${Math.round(Math.abs(e.ipk) * 1000)} mA — above the safe I/O current. Add a series resistor.`);
      else if (supplies.includes(e.tag) && Math.abs(e.i) > 0.8) c.warn(`Short circuit on the ${e.tag} supply of ${c.name}!`);
    }
    return vis;
  }
  const holes = (pins) => pins.filter((p) => !p.hidden).map((p) => `<circle cx="${p.x}" cy="${p.y}" r="3.3" fill="#d4a017"/><circle cx="${p.x}" cy="${p.y}" r="1.9" fill="#0a0a0a"/>`).join('');

  // ================================================================ ESP32 DevKit V1 (30 pins)
  // Drawn lying down: USB on the left, the module's antenna on the right. Top row = the pins on
  // the EN side of the real board (VIN … EN), bottom row = the 3V3 side (3V3 … D23).
  const E_TOP = ['VIN', 'GND', 'D13', 'D12', 'D14', 'D27', 'D26', 'D25', 'D33', 'D32', 'D35', 'D34', 'D39', 'D36', 'EN'];
  const E_BOT = ['3V3', 'GND2', 'D15', 'D2', 'D4', 'D16', 'D17', 'D5', 'D18', 'D19', 'D21', 'D3', 'D1', 'D22', 'D23'];
  const E_SHORT = { D36: 'VP', D39: 'VN', D1: 'TX0', D3: 'RX0', D16: 'RX2', D17: 'TX2', GND2: 'GND' };
  // strapping pins: read once at power-up to choose the boot mode
  const E_STRAP = { 0: 'strapping pin (LOW at reset = download mode)', 2: 'strapping pin (keep LOW or floating at reset)', 5: 'strapping pin', 12: 'strapping pin: HIGH at reset sets the flash to 1.8 V and the board won\'t start — keep it LOW then', 15: 'strapping pin (LOW at reset silences the boot messages)' };
  const E_NOTE = { 2: 'blue LED (LED_BUILTIN) · ' + E_STRAP[2], 0: 'BOOT button · ' + E_STRAP[0], 5: E_STRAP[5], 12: E_STRAP[12], 15: E_STRAP[15], 1: 'TX0 (Serial)', 3: 'RX0 (Serial)', 16: 'RX2', 17: 'TX2', 21: 'SDA (Wire)', 22: 'SCL (Wire)',
    34: 'input only, analog', 35: 'input only, analog', 36: 'VP · input only, analog', 39: 'VN · input only, analog' };
  const E_ADC = [0, 2, 4, 12, 13, 14, 15, 25, 26, 27, 32, 33, 34, 35, 36, 39];
  const E_ADC2 = [0, 2, 4, 12, 13, 14, 15, 25, 26, 27]; // ADC2: not readable while Wi-Fi is on
  const espSpec = {
    label: 'ESP32 DevKit V1 (30 pins)', short: 'ESP32 DevKit', layout: 'esp32devkit', vcc: 3.3, esp32: true,
    digitalCount: 40, analogCount: 0, analogBase: 100, adcBits: 12, adcPins: E_ADC, adc2: E_ADC2, inputOnly: [34, 35, 36, 39],
    pwm: [0, 1, 2, 3, 4, 5, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33],
    reserved: { 6: 'the flash memory', 7: 'the flash memory', 8: 'the flash memory', 9: 'the flash memory', 10: 'the flash memory', 11: 'the flash memory' },
    serialPins: ['D3', 'D1'], i2c: { sda: 'D21', scl: 'D22' },
    schFn: { D1: 'TX', D3: 'RX', D21: 'SDA', D22: 'SCL', D2: 'LED' },
    pcb: '#1d2430', silk: '#e8eef5',
    info: 'ESP32-WROOM-32 (240 MHz; Wi-Fi: the simulated web server, Bluetooth not simulated), 3.3 V logic, 12-bit ADC. Blue LED on GPIO2 (LED_BUILTIN), BOOT button on GPIO0. GPIO34, 35, 36 (VP) and 39 (VN) are inputs only. PWM with analogWrite() or ledcAttach() on any output pin; Serial2 on any two pins; Wire (I2C) on 21 (SDA) / 22 (SCL). The two pin rows are 1" apart, so on a breadboard it leaves one free row on one side only, like the real board.',
  };
  const ESP_PINS = [];
  E_TOP.forEach((id, i) => ESP_PINS.push({ id, x: 30 + i * 10, y: 10, side: 'top' }));
  E_BOT.forEach((id, i) => ESP_PINS.push({ id, x: 30 + i * 10, y: 110, side: 'bot' }));
  ESP_PINS.push({ id: 'D0', x: 33.5, y: 93.5, hidden: true, label: 'BOOT button (GPIO0)' }); // on the board only (off the 0.1" grid)
  for (const p of ESP_PINS) {
    if (p.hidden) continue;
    const m = /^D(\d+)$/.exec(p.id);
    p.short = E_SHORT[p.id] || (m ? 'D' + m[1] : p.id);
    if (/^GND/.test(p.id)) { p.kind = 'gnd'; p.label = 'GND'; }
    else if (p.id === 'VIN') { p.kind = 'pwr'; p.label = 'VIN (5 V from USB, or 5–12 V in)'; }
    else if (p.id === '3V3') { p.kind = 'pwr'; p.label = '3.3 V out'; }
    else if (p.id === 'EN') p.label = 'EN (reset, active LOW)';
    else p.label = 'GPIO' + m[1] + (E_NOTE[m[1]] ? ' · ' + E_NOTE[m[1]] : '') + (E_ADC.includes(+m[1]) && !/analog/.test(E_NOTE[m[1]] || '') ? ' · analog' : '');
  }
  WB.BOARDS['board-esp32-devkit'] = espSpec;

  function renderEsp(part, vis) {
    vis = vis || {};
    const S = espSpec.silk;
    let s = `<rect x="0" y="0" width="200" height="120" rx="3" fill="${espSpec.pcb}" stroke="#0008"/>
      <rect x="0" y="0" width="200" height="120" rx="3" fill="url(#wbShadeV)" opacity=".18"/>`;
    // ESP32-WROOM-32 module: metal can + PCB antenna at the right end
    s += `<rect x="104" y="24" width="96" height="72" rx="1.5" fill="#20262e" stroke="#0007"/>
      <rect x="106" y="27" width="66" height="66" rx="1.5" fill="url(#wbMetalV)" stroke="#7d8287" stroke-width=".8"/>
      <path d="M178,32 V88 M184,32 V88 M190,32 V88 M178,32 H184 M184,88 H190 M190,32 H195 V88" stroke="#c9a04a" stroke-width="1.4" fill="none"/>
      ${T(139, 55, 6.5, 'ESP32-WROOM-32', '#3a3f45', ' text-anchor="middle" font-weight="700"')}
      ${T(139, 66, 5, 'Wi-Fi · BT · 240 MHz', '#4a5056', ' text-anchor="middle"')}`;
    // USB, USB-serial chip, regulator, buttons, LEDs
    s += usbMicro(-8, 50);
    s += `<rect x="58" y="50" width="20" height="20" rx="1.5" fill="#16181b" stroke="#2c2f33"/>${T(68, 62, 4.6, 'CP2102', '#8d949c', ' text-anchor="middle"')}
      <rect x="84" y="28" width="12" height="16" rx="1" fill="#16181b" stroke="#2c2f33"/><rect x="86" y="44" width="8" height="3" fill="#c4c8cd"/>`;
    s += button(33, 30, 'EN', S) + button(33, 93, 'BOOT', S, false);
    s += smdLed(50, 38, vis.L || 0, '#3d8bff') + T(50, 47, 4.4, 'IO2', S, ' text-anchor="middle" font-weight="700"');
    s += smdLed(50, 84, vis.on ? 1 : 0, '#ff3b30') + T(50, 80, 4.4, 'PWR', S, ' text-anchor="middle" font-weight="700"');
    s += holes(ESP_PINS);
    for (const p of ESP_PINS) {
      if (p.hidden) continue;
      if (p.side === 'top') s += vText(p.x - 2, 17, 5, p.short, S, false);
      else s += vText(p.x + 2, 103, 5, p.short, S, true);
    }
    s += T(88, 100, 7, 'ESP32 DevKit V1', S, ' text-anchor="middle" font-weight="700"');
    return s;
  }

  WB.defPart('board-esp32-devkit', {
    keywords: 'esp32 wifi wi-fi bluetooth wroom devkit doit',
    label: espSpec.label, category: 'Boards', prefix: 'U', dynamic: true, layer: 1, board: espSpec, interact: 'touch', // the BOOT button
    pins: () => ESP_PINS,
    groundPins: ['GND', 'GND2'],
    groups: () => [],
    bbox: () => [-8, 0, 200, 120],
    summary: () => '3.3 V logic · 12-bit ADC',
    hit(lx, ly) { return Math.hypot(lx - 33, ly - 93) < 9 ? { k: 'boot' } : null; },
    elements(c) {
      const v33 = c.n('3V3'), m = c.newNode();
      return driveElements(c, 3.3, 30, [
        { t: 'V', a: c.n('VIN'), b: 0, v: 5, r: 0.05, tag: '5V' },
        { t: 'V', a: v33, b: 0, v: 3.3, r: 0.1, tag: '3V3' },
        // blue LED on GPIO2 through 1 kΩ to ground
        { t: 'R', a: c.n('D2'), b: m, r: 1000 }, { t: 'D', a: m, b: 0, vf: 2.6, rs: 10, tag: 'L' },
        // BOOT button on GPIO0 with its 10 kΩ pull-up
        { t: 'R', a: v33, b: c.n('D0'), r: 10000 },
      ].concat(c.ui.pressed ? [{ t: 'R', a: c.n('D0'), b: 0, r: 50 }] : []));
    },
    visualize(c) { return boardVisualize(c, ['5V', '3V3']); },
    render: renderEsp,
  });

  // ================================================================ more ESP32 boards
  // One helper for the DevKitC (38 pins), ESP32-S3-DevKitC-1, ESP32-C3 SuperMini and XIAO ESP32-C3.
  // All are drawn lying down with the USB end on the left; the pins are D<GPIO> inside.
  const usbC = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2.6}" fill="url(#wbMetalV)" stroke="#6d737a" stroke-width=".8"/>
    <rect x="${x + 2}" y="${y + h * 0.3}" width="${w - 5}" height="${h * 0.4}" rx="${h * 0.2}" fill="#26292d"/>`;
  const rgbLed = (x, y, rgb) => {
    const [r, g, b] = rgb || [0, 0, 0], m = Math.max(r, g, b) / 255;
    const k = m > 0 ? 255 / Math.max(r, g, b) : 0, col = `rgb(${Math.round(r * k)},${Math.round(g * k)},${Math.round(b * k)})`;
    const lvl = Math.min(1, Math.sqrt(m * 2.5));
    return `${m > 0.004 ? `<circle cx="${x}" cy="${y}" r="${5 + 6 * lvl}" fill="${col}" opacity="${(0.3 + 0.55 * lvl).toFixed(2)}" filter="url(#wbGlow)"/>` : ''}
      <rect x="${x - 4}" y="${y - 4}" width="8" height="8" rx="1" fill="#eeeae0" stroke="#bdb8a8" stroke-width=".5"/>
      <circle cx="${x}" cy="${y}" r="2.6" fill="${m > 0.004 ? col : '#f6f3ea'}"/>`;
  };
  const wroom = (x, y, w, h, title, sub, can) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1.5" fill="#20262e" stroke="#0007"/>
      <rect x="${x + 2}" y="${y + 3}" width="${can}" height="${h - 6}" rx="1.5" fill="url(#wbMetalV)" stroke="#7d8287" stroke-width=".8"/>
      <path d="M${x + can + 8},${y + 8} V${y + h - 8} M${x + can + 14},${y + 8} V${y + h - 8} M${x + can + 20},${y + 8} V${y + h - 8} M${x + can + 8},${y + 8} H${x + can + 14} M${x + can + 14},${y + h - 8} H${x + can + 20} M${x + can + 20},${y + 8} H${x + w - 5} V${y + h - 8}" stroke="#c9a04a" stroke-width="1.4" fill="none"/>
      ${T(x + 2 + can / 2, y + h / 2 - 3, 6.2, title, '#3a3f45', ' text-anchor="middle" font-weight="700"')}
      ${T(x + 2 + can / 2, y + h / 2 + 8, 4.8, sub, '#4a5056', ' text-anchor="middle"')}`;

  const miniBtn = (x, y) => `<rect x="${x - 5}" y="${y - 4}" width="10" height="8" rx="1" fill="url(#wbMetalV)" stroke="#6d737a" stroke-width=".5"/><circle cx="${x}" cy="${y}" r="2.4" fill="#2a2a2a"/>`;

  function espBoard(d) {
    const spec = d.spec, S = spec.silk;
    const pins = [];
    d.top.forEach((id, i) => pins.push({ id, x: d.x0 + i * 10, y: d.yTop, side: 'top' }));
    d.bot.forEach((id, i) => pins.push({ id, x: d.x0 + i * 10, y: d.yBot, side: 'bot' }));
    for (const p of pins) {
      const m = /^D(\d+)$/.exec(p.id);
      if (/^GND/.test(p.id)) { p.kind = 'gnd'; p.label = 'GND'; p.short = 'GND'; continue; }
      if (/^3V3/.test(p.id)) { p.kind = 'pwr'; p.label = '3.3 V out'; p.short = '3V3'; continue; }
      if (p.id === '5V') { p.kind = 'pwr'; p.label = '5 V (from USB, or 5 V in)'; p.short = '5V'; continue; }
      if (p.id === 'EN') { p.label = (d.enName || 'EN') + ' (reset, active LOW)'; p.short = d.enName || 'EN'; continue; }
      const n = +m[1], name = d.names && d.names[n];
      p.short = (d.shorts && d.shorts[n]) || name || (d.prefix || '') + n;
      const note = d.notes[n], analog = spec.adcPins.includes(n) && !/analog|A\d/.test(note || '');
      p.label = (name ? name + ' · ' : '') + 'GPIO' + n + (note ? ' · ' + note : '') + (analog ? ' · analog' : '');
    }
    WB.BOARDS[d.type] = spec;
    const lbl = d.lblSize || 5;
    function render(part, vis) {
      vis = vis || {};
      let s = d.art(vis, S);
      s += holes(pins);
      for (const p of pins) {
        if (p.side === 'top') s += vText(p.x - 2, d.yTop + 7, lbl, p.short, S, false);
        else s += vText(p.x + 2, d.yBot - 7, lbl, p.short, S, true);
      }
      return s;
    }
    WB.defPart(d.type, {
      keywords: 'esp32 wifi wi-fi bluetooth ' + (d.keywords || ''),
      label: spec.label, category: 'Boards', prefix: 'U', dynamic: true, layer: 1, board: spec, interact: 'touch', // the BOOT button
      pins: () => pins,
      groundPins: pins.filter((p) => p.kind === 'gnd').map((p) => p.id),
      groups: () => [],
      bbox: () => d.bbox,
      summary: () => d.summary,
      hit(lx, ly) { return Math.hypot(lx - d.boot[0], ly - d.boot[1]) < (d.lblSize ? 5.5 : 9) ? { k: 'boot' } : null; },
      elements(c) {
        const v33 = c.n('3V3'), bootPin = c.n('D' + d.bootGpio), extra = [
          { t: 'V', a: c.n('5V'), b: 0, v: 5, r: 0.05, tag: '5V' },
          { t: 'V', a: v33, b: 0, v: 3.3, r: 0.1, tag: '3V3' },
          { t: 'R', a: v33, b: bootPin, r: 10000 }, // BOOT button with its pull-up
        ];
        if (pins.some((p) => p.id === '3V3_2')) extra.push({ t: 'V', a: c.n('3V3_2'), b: 0, v: 3.3, r: 0.1, tag: '3V3' });
        if (d.led) { // a user LED: to ground (active HIGH) or from 3.3 V (active LOW)
          const m = c.newNode(), g = c.n('D' + d.led.gpio);
          if (d.led.activeLow) extra.push({ t: 'R', a: v33, b: m, r: 1000 }, { t: 'D', a: m, b: g, vf: 2.6, rs: 10, tag: 'L' });
          else extra.push({ t: 'R', a: g, b: m, r: 1000 }, { t: 'D', a: m, b: 0, vf: 2.6, rs: 10, tag: 'L' });
        }
        if (c.ui.pressed) extra.push({ t: 'R', a: bootPin, b: 0, r: 50 });
        return driveElements(c, 3.3, 30, extra);
      },
      visualize(c) { const v = boardVisualize(c, ['5V', '3V3']); if (spec.rgbLed) v.rgb = c.sim.rgb || [0, 0, 0]; return v; },
      render,
    });
  }

  // ---------------- ESP32 DevKitC V4 (38 pins, ESP32-WROOM-32). Top row = the 3V3/EN side (J2), bottom = the GND/IO23 side (J3).
  const FLASH = { 6: 'the flash memory', 7: 'the flash memory', 8: 'the flash memory', 9: 'the flash memory', 10: 'the flash memory', 11: 'the flash memory' };
  espBoard({
    type: 'board-esp32-devkitc', keywords: 'wroom espressif', x0: 20, yTop: 10, yBot: 110, bbox: [-8, 0, 226, 120], boot: [34, 74], bootGpio: 0,
    top: ['5V', 'D11', 'D10', 'D9', 'D13', 'GND', 'D12', 'D14', 'D27', 'D26', 'D25', 'D33', 'D32', 'D35', 'D34', 'D39', 'D36', 'EN', '3V3'],
    bot: ['D6', 'D7', 'D8', 'D15', 'D2', 'D0', 'D4', 'D16', 'D17', 'D5', 'D18', 'D19', 'GND2', 'D21', 'D3', 'D1', 'D22', 'D23', 'GND3'],
    prefix: 'IO', shorts: { 6: 'CLK', 7: 'SD0', 8: 'SD1', 9: 'SD2', 10: 'SD3', 11: 'CMD', 36: 'VP', 39: 'VN', 1: 'TX', 3: 'RX' },
    notes: { 0: 'BOOT button · ' + E_STRAP[0], 2: E_STRAP[2], 5: E_STRAP[5], 12: E_STRAP[12], 15: E_STRAP[15], 1: 'TX0 (Serial)', 3: 'RX0 (Serial)', 21: 'SDA (Wire)', 22: 'SCL (Wire)', 34: 'input only, analog', 35: 'input only, analog', 36: 'VP · input only, analog', 39: 'VN · input only, analog',
      25: 'DAC1', 26: 'DAC2', 6: 'flash (do not use)', 7: 'flash (do not use)', 8: 'flash (do not use)', 9: 'flash (do not use)', 10: 'flash (do not use)', 11: 'flash (do not use)' },
    summary: '3.3 V logic · 12-bit ADC',
    spec: {
      label: 'ESP32 DevKitC V4 (38 pins)', short: 'ESP32 DevKitC', layout: 'esp32devkitc', vcc: 3.3, esp32: true, noLed: true, pinPrefix: 'IO',
      digitalCount: 40, analogCount: 0, analogBase: 100, adcBits: 12, adcPins: E_ADC, adc2: E_ADC2, inputOnly: [34, 35, 36, 39],
      pwm: espSpec.pwm, reserved: FLASH, serialPins: ['D3', 'D1'], i2c: { sda: 'D21', scl: 'D22' },
      schFn: { D1: 'TX', D3: 'RX', D21: 'SDA', D22: 'SCL', D25: 'DAC1', D26: 'DAC2' },
      pcb: '#1c1f24', silk: '#e8eef5',
      info: 'Espressif ESP32-DevKitC V4 with an ESP32-WROOM-32 (240 MHz; Wi-Fi: the simulated web server, Bluetooth not simulated), 3.3 V logic, 12-bit ADC, DAC on GPIO25/26. No user LED (only the red power LED): wire one to a GPIO, e.g. GPIO2. BOOT button on GPIO0. GPIO34, 35, 36 (VP) and 39 (VN) are inputs only; GPIO6–11 (CLK, SD0–SD3, CMD) belong to the flash memory. Serial on GPIO1 (TX) / GPIO3 (RX), Wire on GPIO21 (SDA) / GPIO22 (SCL).',
    },
    art: (vis, S) => `<rect x="0" y="0" width="226" height="120" rx="3" fill="#1c1f24" stroke="#0008"/><rect x="0" y="0" width="226" height="120" rx="3" fill="url(#wbShadeV)" opacity=".18"/>
      ${wroom(128, 31, 98, 58, 'ESP32-WROOM-32', 'Wi-Fi · BT · 240 MHz', 66)}${usbMicro(-8, 50)}
      <rect x="62" y="48" width="20" height="20" rx="1.5" fill="#16181b" stroke="#2c2f33"/>${T(72, 60, 4.6, 'CP2102N', '#8d949c', ' text-anchor="middle"')}
      <rect x="96" y="34" width="12" height="16" rx="1" fill="#16181b" stroke="#2c2f33"/><rect x="98" y="50" width="8" height="3" fill="#c4c8cd"/>
      ${button(34, 40, '', S)}${T(46, 42, 4.4, 'EN', S, ' font-weight="700"')}${button(34, 74, '', S, false)}${T(44, 66, 4.4, 'BOOT', S, ' font-weight="700"')}
      ${smdLed(58, 36, vis.on ? 1 : 0, '#ff3b30')}${T(66, 38, 4.4, 'PWR', S, ' font-weight="700"')}
      ${T(96, 80, 6, 'ESP32-DevKitC V4', S, ' text-anchor="middle" font-weight="700"')}`,
  });

  // ---------------- ESP32-S3-DevKitC-1 (44 pins, ESP32-S3-WROOM-1). Top row = J1 (GND … 3V3), bottom = J3 (GND … TX). RGB LED on GPIO48.
  const S3_ADC = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
  const S3_GPIO = [0, ...S3_ADC, 21, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48];
  const s3Const = { SDA: 8, SCL: 9, SS: 10, MOSI: 11, MISO: 13, SCK: 12, TX: 43, RX: 44, LED_BUILTIN: 97, RGB_BUILTIN: 97, RGB_BRIGHTNESS: 64, PIN_RGB_LED: 48, PIN_NEOPIXEL: 48 };
  S3_ADC.forEach((g, i) => { s3Const['A' + i] = g; });
  espBoard({
    type: 'board-esp32s3-devkitc', keywords: 'wroom espressif s3 rgb neopixel', x0: 20, yTop: 10, yBot: 100, bbox: [-8, 0, 252, 110], boot: [36, 68], bootGpio: 0,
    top: ['GND', '5V', 'D14', 'D13', 'D12', 'D11', 'D10', 'D9', 'D46', 'D3', 'D8', 'D18', 'D17', 'D16', 'D15', 'D7', 'D6', 'D5', 'D4', 'EN', '3V3_2', '3V3'],
    bot: ['GND2', 'GND3', 'D19', 'D20', 'D21', 'D47', 'D48', 'D45', 'D0', 'D35', 'D36', 'D37', 'D38', 'D39', 'D40', 'D41', 'D42', 'D2', 'D1', 'D44', 'D43', 'GND4'],
    enName: 'RST', shorts: { 43: 'TX', 44: 'RX' },
    notes: { 0: 'BOOT button', 43: 'TX0 (Serial)', 44: 'RX0 (Serial)', 8: 'SDA (Wire)', 9: 'SCL (Wire)', 48: 'RGB LED (RGB_BUILTIN)', 19: 'USB D−', 20: 'USB D+',
      35: 'used by the PSRAM on N8R8 modules', 36: 'used by the PSRAM on N8R8 modules', 37: 'used by the PSRAM on N8R8 modules', 3: 'strapping pin', 45: 'strapping pin', 46: 'strapping pin' },
    summary: '3.3 V logic · RGB LED',
    spec: {
      label: 'ESP32-S3-DevKitC-1 (44 pins)', short: 'ESP32-S3 DevKitC', layout: 'esp32s3devkitc', vcc: 3.3, esp32: true, chip: 'ESP32-S3',
      digitalCount: 49, analogCount: 0, analogBase: 100, adcBits: 12, adcPins: S3_ADC, adc2: S3_ADC.slice(10), touchPins: S3_ADC.slice(0, 14), pwm: S3_GPIO.slice(), dacPins: [],
      constants: s3Const, rgbLed: { pin: 48, builtin: 97 },
      serialPins: ['D44', 'D43'], i2c: { sda: 'D8', scl: 'D9' },
      schFn: { D43: 'TX', D44: 'RX', D8: 'SDA', D9: 'SCL', D48: 'RGB' },
      pcb: '#1c1f24', silk: '#e8eef5',
      info: 'Espressif ESP32-S3-DevKitC-1 with an ESP32-S3-WROOM-1 (240 MHz; Wi-Fi: the simulated web server, Bluetooth not simulated), 3.3 V logic, 12-bit ADC on GPIO1–20 (A0 = GPIO1 …), no DAC. RGB LED (WS2812) on GPIO48: digitalWrite(RGB_BUILTIN, HIGH), rgbLedWrite(RGB_BUILTIN, r, g, b) or Adafruit_NeoPixel(1, 48). BOOT button on GPIO0. Serial on GPIO43 (TX) / GPIO44 (RX), Wire on GPIO8 (SDA) / GPIO9 (SCL). PWM (analogWrite, ledc) on every GPIO.',
    },
    art: (vis, S) => `<rect x="0" y="0" width="252" height="110" rx="3" fill="#1c1f24" stroke="#0008"/><rect x="0" y="0" width="252" height="110" rx="3" fill="url(#wbShadeV)" opacity=".18"/>
      ${wroom(160, 30, 92, 50, 'ESP32-S3-WROOM-1', 'Wi-Fi · BLE · 240 MHz', 60)}${usbC(-8, 30, 22, 14)}${usbC(-8, 66, 22, 14)}
      ${T(12, 51, 4, 'UART', S, ' text-anchor="middle" font-weight="700"')}${T(12, 63, 4, 'USB', S, ' text-anchor="middle" font-weight="700"')}
      <rect x="62" y="36" width="18" height="18" rx="1.5" fill="#16181b" stroke="#2c2f33"/>${T(71, 47, 4.2, 'CP2102N', '#8d949c', ' text-anchor="middle"')}
      <rect x="94" y="34" width="12" height="16" rx="1" fill="#16181b" stroke="#2c2f33"/><rect x="96" y="50" width="8" height="3" fill="#c4c8cd"/>
      ${button(36, 40, '', S)}${T(46, 34, 4.4, 'RST', S, ' font-weight="700"')}${button(36, 68, '', S, false)}${T(46, 78, 4.4, 'BOOT', S, ' font-weight="700"')}
      ${rgbLed(128, 42, vis.rgb)}${T(128, 54, 4.2, 'RGB IO48', S, ' text-anchor="middle" font-weight="700"')}
      ${smdLed(128, 64, vis.on ? 1 : 0, '#ff3b30')}${T(128, 73, 4.2, 'PWR', S, ' text-anchor="middle" font-weight="700"')}
      ${T(84, 70, 5.6, 'ESP32-S3-DevKitC-1', S, ' text-anchor="middle" font-weight="700"')}`,
  });

  // ---------------- ESP32-C3 SuperMini: 2 × 8 pins, 0.6" apart (plugs across the centre gap). Blue LED on GPIO8 (active LOW), BOOT on GPIO9.
  const C3_GPIO = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 20, 21];
  const C3_RES = { 11: 'the flash memory', 12: 'the flash memory', 13: 'the flash memory', 14: 'the flash memory', 15: 'the flash memory', 16: 'the flash memory', 17: 'the flash memory', 18: 'the USB port (D−)', 19: 'the USB port (D+)' };
  espBoard({
    type: 'board-esp32c3-supermini', keywords: 'c3 risc-v mini', x0: 20, yTop: 10, yBot: 70, bbox: [-7, 0, 100, 80], boot: [22, 46], bootGpio: 9, lblSize: 4.6,
    top: ['D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D20', 'D21'],
    bot: ['5V', 'GND', '3V3', 'D4', 'D3', 'D2', 'D1', 'D0'],
    shorts: { 20: 'RX', 21: 'TX' },
    notes: { 8: 'blue LED, active LOW (LED_BUILTIN) · SDA (Wire)', 9: 'BOOT button · SCL (Wire)', 20: 'RX (Serial1)', 21: 'TX (Serial1)', 2: 'strapping pin', 5: 'analog (ADC2)' },
    led: { gpio: 8, activeLow: true }, summary: '3.3 V logic · ESP32-C3',
    spec: {
      label: 'ESP32-C3 SuperMini', short: 'C3 SuperMini', layout: 'esp32c3supermini', vcc: 3.3, esp32: true, chip: 'ESP32-C3', mhz: 160,
      digitalCount: 22, analogCount: 0, analogBase: 100, adcBits: 12, adcPins: [0, 1, 2, 3, 4, 5], adc2: [5], touchPins: [], pwm: C3_GPIO.slice(), dacPins: [],
      constants: { A0: 0, A1: 1, A2: 2, A3: 3, A4: 4, A5: 5, LED_BUILTIN: 8, SDA: 8, SCL: 9, SS: 7, MOSI: 6, MISO: 5, SCK: 4, TX: 21, RX: 20 },
      reserved: C3_RES, serialPins: [null, null], serial1Pins: ['D20', 'D21'], i2c: { sda: 'D8', scl: 'D9' },
      schFn: { D8: 'LED', D9: 'BOOT', D20: 'RX', D21: 'TX' },
      pcb: '#16181c', silk: '#e8eef5',
      info: 'ESP32-C3 SuperMini (RISC-V, 160 MHz; Wi-Fi: the simulated web server, Bluetooth not simulated), 3.3 V logic. GPIO0–10, 20, 21; analog inputs on GPIO0–5 (A0–A5, 12-bit). Blue LED on GPIO8, lit when the pin is LOW (LED_BUILTIN = 8). BOOT button on GPIO9. Serial is the USB port; Serial1 on GPIO20 (RX) / GPIO21 (TX); Wire on GPIO8 (SDA) / GPIO9 (SCL). Plug it across the breadboard centre gap.',
    },
    art: (vis, S) => `<rect x="0" y="0" width="100" height="80" rx="3" fill="#16181c" stroke="#0008"/><rect x="0" y="0" width="100" height="80" rx="3" fill="url(#wbShadeV)" opacity=".18"/>
      ${usbC(-7, 31, 20, 18)}<rect x="36" y="30" width="20" height="20" rx="1.5" fill="#1f2226" stroke="#34383d"/>${T(46, 39, 3.8, 'ESP32', '#9aa1a8', ' text-anchor="middle" font-weight="700"')}${T(46, 45, 3.8, '-C3', '#9aa1a8', ' text-anchor="middle" font-weight="700"')}
      <rect x="78" y="31" width="14" height="18" rx="1" fill="#2b2f35" stroke="#43484e"/>${T(85, 42, 3.4, 'ANT', S, ' text-anchor="middle"')}
      ${miniBtn(22, 34)}${miniBtn(22, 46)}${T(29, 36, 3.2, 'R', S, ' font-weight="700"')}${T(29, 48, 3.2, 'B', S, ' font-weight="700"')}
      ${smdLed(66, 34, vis.L || 0, '#3d8bff')}${smdLed(66, 46, vis.on ? 1 : 0, '#ff3b30')}`,
  });

  // ---------------- Seeed Studio XIAO ESP32-C3: 2 × 7 pins, 0.6" apart. Pins named D0–D10 on the board (D0 = GPIO2 …); no user LED.
  const XIAO_D = { 2: 'D0', 3: 'D1', 4: 'D2', 5: 'D3', 6: 'D4', 7: 'D5', 21: 'D6', 20: 'D7', 8: 'D8', 9: 'D9', 10: 'D10' };
  espBoard({
    type: 'board-xiao-esp32c3', keywords: 'c3 risc-v seeed mini', x0: 20, yTop: 10, yBot: 70, bbox: [-7, 0, 92, 80], boot: [22, 46], bootGpio: 9, lblSize: 4.6,
    top: ['5V', 'GND', '3V3', 'D10', 'D9', 'D8', 'D20'],
    bot: ['D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D21'],
    names: XIAO_D,
    notes: { 2: 'A0 · strapping pin', 3: 'A1', 4: 'A2', 5: 'analog (ADC2)', 6: 'SDA (Wire)', 7: 'SCL (Wire)', 21: 'TX (Serial1)', 20: 'RX (Serial1)', 8: 'SCK', 9: 'MISO · BOOT button', 10: 'MOSI' },
    summary: '3.3 V logic · ESP32-C3',
    spec: {
      label: 'Seeed Studio XIAO ESP32-C3', short: 'XIAO ESP32-C3', layout: 'xiaoesp32c3', vcc: 3.3, esp32: true, chip: 'ESP32-C3', mhz: 160, noLed: true, gpioPrefix: 'GPIO',
      digitalCount: 22, analogCount: 0, analogBase: 100, adcBits: 12, adcPins: [2, 3, 4, 5], adc2: [5], touchPins: [], pinNames: XIAO_D, pwm: C3_GPIO.slice(), dacPins: [],
      constants: { D0: 2, D1: 3, D2: 4, D3: 5, D4: 6, D5: 7, D6: 21, D7: 20, D8: 8, D9: 9, D10: 10, A0: 2, A1: 3, A2: 4, A3: 5, SDA: 6, SCL: 7, SCK: 8, MISO: 9, MOSI: 10, SS: 5, TX: 21, RX: 20 },
      reserved: Object.assign({ 0: 'the 32 kHz crystal (not on a pin)', 1: 'the 32 kHz crystal (not on a pin)' }, C3_RES), serialPins: [null, null], serial1Pins: ['D20', 'D21'], i2c: { sda: 'D6', scl: 'D7' },
      schFn: { D2: 'D0 A0', D3: 'D1 A1', D4: 'D2 A2', D5: 'D3', D6: 'D4 SDA', D7: 'D5 SCL', D21: 'D6 TX', D20: 'D7 RX', D8: 'D8 SCK', D9: 'D9 MISO', D10: 'D10 MOSI' },
      pcb: '#1b1d22', silk: '#e8eef5',
      info: 'Seeed Studio XIAO ESP32-C3 (RISC-V, 160 MHz; Wi-Fi: the simulated web server, Bluetooth not simulated), 3.3 V logic. Use the names printed on the board: D0–D10 (D0 = GPIO2 …), analog A0–A2 on D0–D2. No user LED: wire one to a pin. BOOT button on D9 (GPIO9). Serial is the USB port; Serial1 on D7 (RX) / D6 (TX); Wire on D4 (SDA) / D5 (SCL); SPI on D8 (SCK), D9 (MISO), D10 (MOSI). Plug it across the breadboard centre gap.',
    },
    art: (vis, S) => `<rect x="0" y="0" width="92" height="80" rx="4" fill="#1b1d22" stroke="#0008"/><rect x="0" y="0" width="92" height="80" rx="4" fill="url(#wbShadeV)" opacity=".18"/>
      ${usbC(-7, 31, 20, 18)}<rect x="34" y="29" width="40" height="22" rx="2" fill="url(#wbMetalV)" stroke="#7d8287" stroke-width=".8"/>
      ${T(54, 39, 4.6, 'XIAO', '#3a3f45', ' text-anchor="middle" font-weight="700"')}${T(54, 46, 3.8, 'ESP32-C3', '#3a3f45', ' text-anchor="middle"')}
      <circle cx="83" cy="40" r="3.2" fill="#d4a017" stroke="#8a6d1a" stroke-width=".6"/><circle cx="83" cy="40" r="1.2" fill="#6b5414"/>
      ${miniBtn(22, 34)}${miniBtn(22, 46)}${T(29, 36, 3.2, 'R', S, ' font-weight="700"')}${T(29, 48, 3.2, 'B', S, ' font-weight="700"')}`,
  });

  // ================================================================ Raspberry Pi Pico
  // Drawn lying down with USB on the left: the top row is pins 40 … 21, the bottom row pins 1 … 20.
  const P_TOP = ['VBUS', 'VSYS', 'GND', '3V3_EN', '3V3', 'ADC_VREF', 'D28', 'AGND', 'D27', 'D26', 'RUN', 'D22', 'GND2', 'D21', 'D20', 'D19', 'D18', 'GND3', 'D17', 'D16'];
  const P_BOT = ['D0', 'D1', 'GND4', 'D2', 'D3', 'D4', 'D5', 'GND5', 'D6', 'D7', 'D8', 'D9', 'GND6', 'D10', 'D11', 'D12', 'D13', 'GND7', 'D14', 'D15'];
  const P_NOTE = { 0: 'UART0 TX (Serial1)', 1: 'UART0 RX (Serial1)', 4: 'I2C0 SDA (Wire)', 5: 'I2C0 SCL (Wire)', 26: 'ADC0 (A0)', 27: 'ADC1 (A1)', 28: 'ADC2 (A2)',
    16: 'SPI0 RX (MISO)', 17: 'SPI0 CS', 18: 'SPI0 SCK', 19: 'SPI0 TX (MOSI)' };
  const PICO_GP = [...Array(23).keys()].concat([26, 27, 28]);
  const picoSpec = {
    label: 'Raspberry Pi Pico (RP2040)', short: 'Pico', layout: 'pico', vcc: 3.3,
    digitalCount: 29, analogCount: 0, analogBase: 26, adcBits: 10, adcPins: [26, 27, 28],
    pwm: PICO_GP.slice(), gpioPrefix: 'GP',
    constants: { LED_BUILTIN: 25, PIN_LED: 25, SDA: 4, SCL: 5, A0: 26, A1: 27, A2: 28, A3: 29 },
    reserved: { 23: 'the power supply (SMPS mode)', 24: 'VBUS sensing', 29: 'measuring VSYS' },
    vsysAdc: 29, // analogRead(A3) reads VSYS / 3
    serialPins: [null, null], serial1Pins: ['D1', 'D0'], i2c: { sda: 'D4', scl: 'D5' },
    schFn: { D0: 'TX', D1: 'RX', D4: 'SDA', D5: 'SCL', D26: 'A0', D27: 'A1', D28: 'A2' },
    pcb: '#1e7a3c', silk: '#f2f6f2',
    info: 'RP2040 (dual Cortex-M0+, 133 MHz), 3.3 V logic, programmed with the Arduino-Pico core. GP0–GP22 and GP26–GP28; analog inputs on GP26–28 (A0–A2, 10-bit; analogReadResolution(12) for 12-bit). Green LED on GP25 (LED_BUILTIN). Serial is the USB port; Serial1 on GP0 (TX) / GP1 (RX); Wire (I2C) on GP4 (SDA) / GP5 (SCL). PWM on every pin. Plug it across the breadboard centre gap.',
  };
  const PICO_PINS = [];
  P_TOP.forEach((id, i) => PICO_PINS.push({ id, x: 15 + i * 10, y: 10, side: 'top' }));
  P_BOT.forEach((id, i) => PICO_PINS.push({ id, x: 15 + i * 10, y: 80, side: 'bot' }));
  PICO_PINS.push({ id: 'D25', x: 33.5, y: 33.5, hidden: true, label: 'green LED (GP25)' }); // off the 0.1" grid
  for (const p of PICO_PINS) {
    if (p.hidden) continue;
    const m = /^D(\d+)$/.exec(p.id);
    p.short = m ? 'GP' + m[1] : { GND2: 'GND', GND3: 'GND', GND4: 'GND', GND5: 'GND', GND6: 'GND', GND7: 'GND', ADC_VREF: 'VREF', '3V3_EN': '3V3EN' }[p.id] || p.id;
    if (/^GND|^AGND$/.test(p.id)) { p.kind = 'gnd'; p.label = p.id === 'AGND' ? 'AGND (analog ground)' : 'GND'; }
    else if (p.id === 'VBUS') { p.kind = 'pwr'; p.label = 'VBUS (5 V from USB)'; }
    else if (p.id === 'VSYS') { p.kind = 'pwr'; p.label = 'VSYS (board supply, about 4.7 V from USB; 1.8–5.5 V in)'; }
    else if (p.id === '3V3') { p.kind = 'pwr'; p.label = '3.3 V out'; }
    else if (p.id === '3V3_EN') p.label = '3V3_EN (pull LOW to switch the 3.3 V supply off)';
    else if (p.id === 'ADC_VREF') p.label = 'ADC_VREF (ADC reference, 3.3 V)';
    else if (p.id === 'RUN') p.label = 'RUN (reset, active LOW)';
    else p.label = 'GP' + m[1] + (P_NOTE[m[1]] ? ' · ' + P_NOTE[m[1]] : '');
  }
  WB.BOARDS['board-pico'] = picoSpec;

  function renderPico(part, vis) {
    vis = vis || {};
    const S = picoSpec.silk;
    // castellated edge: half holes along the long sides
    let s = `<rect x="0" y="0" width="210" height="90" rx="2" fill="${picoSpec.pcb}" stroke="#0008"/>
      <rect x="0" y="0" width="210" height="90" rx="2" fill="url(#wbShadeV)" opacity=".15"/>`;
    for (const p of PICO_PINS) if (!p.hidden) s += `<rect x="${p.x - 3.4}" y="${p.side === 'top' ? 0 : 84}" width="6.8" height="6" fill="#d4a017"/>`;
    s += usbMicro(-8, 35);
    s += `<rect x="92" y="28" width="34" height="34" rx="1.5" fill="#16181b" stroke="#2c2f33"/>${T(109, 44, 5.4, 'RP2040', '#8d949c', ' text-anchor="middle" font-weight="700"')}${T(109, 52, 4, '133 MHz', '#6b7178', ' text-anchor="middle"')}
      <rect x="62" y="50" width="18" height="14" rx="1" fill="#16181b" stroke="#2c2f33"/>${T(71, 59, 3.8, 'FLASH', '#8d949c', ' text-anchor="middle"')}
      <rect x="140" y="36" width="14" height="9" rx="2" fill="url(#wbMetalV)" stroke="#7d8287" stroke-width=".6"/>
      <rect x="186" y="34" width="8" height="5" fill="#d4a017"/><rect x="186" y="43" width="8" height="5" fill="#d4a017"/><rect x="186" y="52" width="8" height="5" fill="#d4a017"/>
      ${T(184, 30, 3.8, 'DEBUG', S, ' text-anchor="middle"')}`;
    s += button(56, 30, 'BOOTSEL', S, true);
    s += smdLed(33, 33, vis.L || 0, '#3dff6a') + T(33, 42, 4.4, 'LED', S, ' text-anchor="middle" font-weight="700"');
    s += holes(PICO_PINS);
    for (const p of PICO_PINS) {
      if (p.hidden) continue;
      if (p.side === 'top') s += vText(p.x - 1.8, 17, 4.4, p.short, S, false);
      else s += vText(p.x + 1.8, 73, 4.4, p.short, S, true);
    }
    s += T(160, 72, 9, 'Pico', S, ' text-anchor="middle" font-weight="700"');
    return s;
  }

  WB.defPart('board-pico', {
    label: picoSpec.label, category: 'Boards', prefix: 'U', dynamic: true, layer: 1, board: picoSpec,
    pins: () => PICO_PINS,
    groundPins: ['GND', 'GND2', 'GND3', 'GND4', 'GND5', 'GND6', 'GND7', 'AGND'],
    groups: () => [],
    bbox: () => [-8, 0, 210, 90],
    summary: () => '3.3 V logic · RP2040',
    elements(c) {
      const m = c.newNode();
      return driveElements(c, 3.3, 30, [
        { t: 'V', a: c.n('VBUS'), b: 0, v: 5, r: 0.05, tag: 'VBUS' },
        { t: 'V', a: c.n('VSYS'), b: 0, v: 4.7, r: 0.3, tag: 'VSYS' },
        { t: 'V', a: c.n('3V3'), b: 0, v: 3.3, r: 0.1, tag: '3V3' },
        { t: 'V', a: c.n('ADC_VREF'), b: 0, v: 3.3, r: 200 },
        // green LED on GP25 through 470 Ω to ground
        { t: 'R', a: c.n('D25'), b: m, r: 470 }, { t: 'D', a: m, b: 0, vf: 2.0, rs: 10, tag: 'L' },
      ]);
    },
    visualize(c) { return boardVisualize(c, ['VBUS', 'VSYS', '3V3']); },
    render: renderPico,
  });
})(window.WB);
