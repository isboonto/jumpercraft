'use strict';
(function (WB) {
  // Microcontroller boards. Pin coordinates are on the 0.1" (10 px) grid.
  const BOARDS = (WB.BOARDS = {
    'board-uno-q': {
      label: 'Arduino UNO Q', short: 'UNO Q', layout: 'uno', vcc: 3.3, analogCount: 6, pwm: [3, 5, 6, 9, 10, 11],
      pcb: '#1f2e38', silk: '#d9e6ee', usb: 'c', matrix: { w: 13, h: 8, color: '#49b0ff' }, qwiic: true,
      info: 'Dual-processor board: Qualcomm QRB2210 (Linux) + STM32U585 microcontroller. The simulator runs your sketch on the MCU side with 3.3 V logic; the 13×8 LED matrix is supported. Bridge calls to the Linux side are stubbed.',
    },
    'board-uno-r4-wifi': {
      label: 'Arduino UNO R4 WiFi', short: 'UNO R4 WiFi', layout: 'uno', vcc: 5, analogCount: 6, pwm: [3, 5, 6, 9, 10, 11],
      pcb: '#0b6b73', silk: '#e6f6f7', usb: 'c', matrix: { w: 12, h: 8, color: '#ff4a3d' }, qwiic: true, i2cA4: true,
      info: 'Renesas RA4M1 (5 V logic) + ESP32-S3 radio, 12×8 red LED matrix.',
    },
    'board-uno-r4-minima': {
      label: 'Arduino UNO R4 Minima', short: 'UNO R4 Minima', layout: 'uno', vcc: 5, analogCount: 6, pwm: [3, 5, 6, 9, 10, 11],
      pcb: '#0b6b73', silk: '#e6f6f7', usb: 'c', i2cA4: true,
      info: 'Renesas RA4M1, 5 V logic.',
    },
    'board-uno-r3': {
      label: 'Arduino UNO R3', short: 'UNO R3', layout: 'uno', vcc: 5, analogCount: 6, pwm: [3, 5, 6, 9, 10, 11], avr: true,
      pcb: '#0d7c87', silk: '#e6f6f7', usb: 'b', i2cA4: true,
      info: 'ATmega328P, 5 V logic, 10-bit ADC.',
    },
    'board-nano': {
      label: 'Arduino Nano', short: 'Nano', layout: 'nano', vcc: 5, analogCount: 8, pwm: [3, 5, 6, 9, 10, 11], avr: true,
      pcb: '#1565a8', silk: '#e8f1fa', usb: 'mini',
      info: 'ATmega328P in a breadboard-friendly package. Plug it across the breadboard center gap.',
    },
    'board-mega': {
      label: 'Arduino Mega 2560', short: 'MEGA 2560', layout: 'mega', vcc: 5, avr: true,
      digitalCount: 54, analogCount: 16, analogBase: 54, // A0..A15 = pins 54..69
      pwm: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 44, 45, 46],
      intPins: [2, 3, 21, 20, 19, 18], // interrupt numbers 0..5
      pcb: '#0d7c87', silk: '#e6f6f7', usb: 'b',
      info: 'ATmega2560, 5 V logic, 10-bit ADC. 54 digital pins (15 with PWM ~), 16 analog inputs (A0–A15), 4 serial ports (Serial1–3 print to the Serial Monitor too), I2C on 20 (SDA) / 21 (SCL), external interrupts on 2, 3, 18, 19, 20, 21.',
    },
  });
  // Defaults for the UNO-style numbering: D0..D13, A0 = 14; AVR boards have interrupts 0/1 on pins 2/3.
  for (const t in BOARDS) {
    const b = BOARDS[t];
    if (b.digitalCount == null) b.digitalCount = 14;
    if (b.analogBase == null) b.analogBase = 14;
    if (!b.intPins && b.avr) b.intPins = [2, 3];
  }

  const DLBL = { D13: '13', D12: '12', D11: '~11', D10: '~10', D9: '~9', D8: '8', D7: '7', D6: '~6', D5: '~5', D4: '4', D3: '~3', D2: '2', D1: 'TX→1', D0: 'RX←0',
    D14: 'TX3 14', D15: 'RX3 15', D16: 'TX2 16', D17: 'RX2 17', D18: 'TX1 18', D19: 'RX1 19', D20: 'SDA 20', D21: 'SCL 21' };

  function unoPins() {
    const top = [['SCL', 80, 'SCL'], ['SDA', 90, 'SDA'], ['AREF', 100, 'AREF'], ['GND3', 110, 'GND'], ['D13', 120], ['D12', 130], ['D11', 140], ['D10', 150], ['D9', 160], ['D8', 170],
      ['D7', 190], ['D6', 200], ['D5', 210], ['D4', 220], ['D3', 230], ['D2', 240], ['D1', 250], ['D0', 260]];
    const bot = [['IOREF', 100, 'IOREF'], ['RESET', 110, 'RESET'], ['3V3', 120, '3.3V'], ['5V', 130, '5V'], ['GND', 140, 'GND'], ['GND2', 150, 'GND'], ['VIN', 160, 'VIN'],
      ['A0', 180, 'A0'], ['A1', 190, 'A1'], ['A2', 200, 'A2'], ['A3', 210, 'A3'], ['A4', 220, 'A4'], ['A5', 230, 'A5']];
    const pins = [];
    for (const [id, x, l] of top) pins.push({ id, x, y: 10, short: l || DLBL[id], side: 'top' });
    for (const [id, x, l] of bot) pins.push({ id, x, y: 200, short: l, side: 'bot' });
    return pins;
  }
  // Mega 2560: the UNO headers (same positions, so UNO shields fit), plus the COMMUNICATION
  // header (14..21) after pin 0, A6 and A7 after A5, A8..A15 after a gap, and the double row 22..53 at the right end
  // (5 V on top, GND at the bottom).
  const MEGA_DBL = { x0: 370, x1: 380, y0: 20 };
  function megaPins() {
    const pins = unoPins().map((p) => Object.assign({}, p, p.id === 'D2' || p.id === 'D3' || p.id === 'D4' || p.id === 'D7' || p.id === 'D8' || p.id === 'D12' || p.id === 'D13' ? { short: '~' + p.id.slice(1) } : {}));
    for (let i = 0; i < 8; i++) pins.push({ id: 'D' + (14 + i), x: 280 + i * 10, y: 10, short: DLBL['D' + (14 + i)], side: 'top' });
    for (const i of [6, 7]) pins.push({ id: 'A' + i, x: 180 + i * 10, y: 200, short: 'A' + i, side: 'bot' });
    for (let i = 8; i < 16; i++) pins.push({ id: 'A' + i, x: 270 + (i - 8) * 10, y: 200, short: 'A' + i, side: 'bot' });
    const { x0, x1, y0 } = MEGA_DBL;
    pins.push({ id: '5V_1', x: x0, y: y0, short: '5V', side: 'dblL' }, { id: '5V_2', x: x1, y: y0, short: '5V', side: 'dblR' });
    for (let r = 0; r < 16; r++) {
      const a = 22 + r * 2, b = a + 1, y = y0 + 10 + r * 10;
      pins.push({ id: 'D' + a, x: x0, y, short: (a >= 44 && a <= 46 ? '~' : '') + a, side: 'dblL' });
      pins.push({ id: 'D' + b, x: x1, y, short: (b >= 44 && b <= 46 ? '~' : '') + b, side: 'dblR' });
    }
    pins.push({ id: 'GND4', x: x0, y: y0 + 170, short: 'GND', side: 'dblL' }, { id: 'GND5', x: x1, y: y0 + 170, short: 'GND', side: 'dblR' });
    return pins;
  }
  function nanoPins() {
    const top = ['D13', '3V3', 'AREF', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', '5V', 'RESET', 'GND', 'VIN'];
    const bot = ['D12', 'D11', 'D10', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'GND2', 'RESET2', 'D0', 'D1'];
    const nice = { '3V3': '3V3', RESET: 'RST', RESET2: 'RST', GND2: 'GND', AREF: 'REF' };
    const pins = [];
    top.forEach((id, i) => pins.push({ id, x: 20 + i * 10, y: 10, short: nice[id] || DLBL[id] || id, side: 'top' }));
    bot.forEach((id, i) => pins.push({ id, x: 20 + i * 10, y: 70, short: nice[id] || DLBL[id] || id, side: 'bot' }));
    return pins;
  }

  // Qwiic (I2C) connector: GND, 3.3 V, SDA, SCL — on the right edge of UNO-size boards.
  const QWIIC = [['QGND', 'Qwiic GND', 'gnd'], ['Q3V3', 'Qwiic 3.3 V', 'pwr'], ['QSDA', 'Qwiic SDA (I2C data)', ''], ['QSCL', 'Qwiic SCL (I2C clock)', '']];
  function qwiicPins() { return QWIIC.map(([id, label, kind], i) => ({ id, label, kind, x: 260, y: 120 + i * 10, short: '', side: 'qwiic' })); }

  function pinMeta(spec, p) {
    const out = Object.assign({}, p);
    if (p.side === 'qwiic') return out;
    const m = /^D(\d+)$/.exec(p.id);
    if (/^GND/.test(p.id)) { out.kind = 'gnd'; out.label = 'GND'; }
    else if (/^5V/.test(p.id) || p.id === '3V3' || p.id === 'VIN') { out.kind = 'pwr'; out.label = p.id === '3V3' ? '3.3 V' : /^5V/.test(p.id) ? '5V' : p.id; }
    else if (m) {
      const n = +m[1], extra = { 0: ' · RX0', 1: ' · TX0', 14: ' · TX3', 15: ' · RX3', 16: ' · TX2', 17: ' · RX2', 18: ' · TX1', 19: ' · RX1', 20: ' · SDA', 21: ' · SCL' };
      out.label = 'Digital ' + n + (spec.pwm.includes(n) ? ' (PWM ~)' : '') + (n === 13 ? ' · LED_BUILTIN' : '') + (spec.layout === 'mega' && extra[n] ? extra[n] : '')
        + (spec.intPins && spec.intPins.includes(n) ? ` · interrupt ${spec.intPins.indexOf(n)}` : '');
    }
    else if (/^A\d+$/.test(p.id)) out.label = 'Analog ' + p.id + (spec.layout === 'nano' && +p.id.slice(1) > 5 ? ' (analog in only)' : '') + (spec.analogBase !== 14 ? ` (pin ${spec.analogBase + +p.id.slice(1)})` : '');
    else out.label = p.id;
    return out;
  }

  function header(x0, x1, y) { return `<rect x="${x0}" y="${y - 6}" width="${x1 - x0}" height="12" rx="1.2" fill="#1a1a1a"/>`; }
  function holes(pins) { return pins.map((p) => `<rect x="${p.x - 2.5}" y="${p.y - 2.5}" width="5" height="5" fill="#000" stroke="#555" stroke-width=".5"/>`).join(''); }

  function smd(x, y, w, h, label, sub) {
    return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="#16181b" stroke="#2c2f33"/>
      ${label ? `<text x="${x + w / 2}" y="${y + h / 2 + (sub ? -1 : 2)}" font-size="5.5" text-anchor="middle" fill="#8d949c" font-family="monospace">${label}</text>` : ''}
      ${sub ? `<text x="${x + w / 2}" y="${y + h / 2 + 6}" font-size="4.5" text-anchor="middle" fill="#6b7178" font-family="monospace">${sub}</text>` : ''}`;
  }

  function onboardLed(x, y, b, color, label, silk) {
    const on = b > 0.02;
    return `${on ? `<circle cx="${x}" cy="${y}" r="${5 + 4 * b}" fill="${color}" opacity="${(0.3 + 0.5 * b).toFixed(2)}" filter="url(#wbGlow)"/>` : ''}
      <rect x="${x - 3}" y="${y - 2}" width="6" height="4" rx=".8" fill="${on ? color : '#d8d0b8'}" stroke="#0004" stroke-width=".4"/>
      <text x="${x}" y="${y + 9}" font-size="5" text-anchor="middle" fill="${silk}" font-family="sans-serif">${label}</text>`;
  }

  function matrixSvg(spec, x, y, vis) {
    const { w, h, color } = spec.matrix;
    const pitch = 7;
    const buf = vis && vis.matrix;
    let s = `<rect x="${x - 5}" y="${y - 5}" width="${w * pitch + 3}" height="${h * pitch + 3}" rx="2" fill="#111417"/>`;
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
      const v = buf ? buf[r * w + c] / 255 : 0;
      const cx = x + c * pitch, cy = y + r * pitch;
      s += `<rect x="${cx - 1.8}" y="${cy - 1.2}" width="3.6" height="2.4" rx=".6" fill="${v > 0.01 ? WB.mix('#2a2f35', color, 0.35 + 0.65 * v) : '#e9e4d2'}" ${v > 0.01 ? '' : 'opacity=".55"'}/>`;
      if (v > 0.01) s += `<circle cx="${cx}" cy="${cy}" r="3.4" fill="${color}" opacity="${(0.35 * v).toFixed(2)}"/>`;
    }
    return s;
  }

  // ================================================================ realistic board drawings
  // Own artwork after the real boards (no logos). Pins come from unoPins / megaPins / nanoPins,
  // so every pin stays exactly where it was. Shared pieces first.
  const FONT = 'Arial, Helvetica, sans-serif';
  const rt = (S) => (x, y, s, t, extra = '') => `<text x="${x}" y="${y}" font-size="${s}" fill="${S}" font-family="${FONT}"${extra}>${t}</text>`;
  const mountHole = (x, y) => `<circle cx="${x}" cy="${y}" r="5.4" fill="#c9a04a"/><circle cx="${x}" cy="${y}" r="4.4" fill="#e3c57a"/><circle cx="${x}" cy="${y}" r="3.1" fill="#2a2a2a"/><circle cx="${x - 0.8}" cy="${y - 0.8}" r="1.2" fill="#555" opacity=".6"/>`;
  const smdR = (x, y, w = 6, h = 3, body = '#1d1d1d') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${body}"/><rect x="${x}" y="${y}" width="1.3" height="${h}" fill="#cfd3d8"/><rect x="${x + w - 1.3}" y="${y}" width="1.3" height="${h}" fill="#cfd3d8"/>`;
  const smdC = (x, y, w = 5, h = 3) => smdR(x, y, w, h, '#b08a5a');
  const smdRow = (list) => list.map(([x, y, c]) => (c ? smdC(x, y) : smdR(x, y))).join('');
  function maleHeader(x, y, cols, rows) {
    let o = `<rect x="${x - 5}" y="${y - 5}" width="${cols * 10}" height="${rows * 10}" fill="#141414" rx="1"/>`;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) o += `<rect x="${x + c * 10 - 1.8}" y="${y + r * 10 - 1.8}" width="3.6" height="3.6" fill="url(#wbMetalV)"/><rect x="${x + c * 10 - 1.8}" y="${y + r * 10 - 1.8}" width="3.6" height="3.6" fill="#d4a017" opacity=".55"/>`;
    return o;
  }
  function smdLed(x, y, b, color, label, S) {
    const on = b > 0.02;
    return `${on ? `<circle cx="${x}" cy="${y}" r="${5 + 4 * b}" fill="${color}" opacity="${(0.3 + 0.5 * b).toFixed(2)}" filter="url(#wbGlow)"/>` : ''}
      <rect x="${x - 3.2}" y="${y - 1.8}" width="6.4" height="3.6" fill="#e6e1d3"/><rect x="${x - 1.8}" y="${y - 1.8}" width="3.6" height="3.6" fill="${on ? color : '#f4efe0'}" opacity="${on ? 1 : 0.9}"/>
      <rect x="${x - 3.2}" y="${y - 1.8}" width="1" height="3.6" fill="#c4c8cd"/><rect x="${x + 2.2}" y="${y - 1.8}" width="1" height="3.6" fill="#c4c8cd"/>
      ${label ? `<text x="${x}" y="${y + 8.5}" font-size="4.6" text-anchor="middle" fill="${S}" font-family="${FONT}" font-weight="700">${label}</text>` : ''}`;
  }
  function femaleHeader(x0, x1, y) {
    let o = `<rect x="${x0}" y="${y - 6.5}" width="${x1 - x0}" height="13" rx="1" fill="url(#wbPlastic)" stroke="#000" stroke-width=".5"/>`;
    for (let x = x0 + 5; x < x1; x += 10) o += `<path d="M${x},${y - 6.5} V${y + 6.5}" stroke="#2b2b2b" stroke-width=".4"/>`;
    return o;
  }
  // a vertical strip of female header around column x from y0 to y1 (Mega double row)
  function femaleBlock(x0, y0, w, h) {
    return `<rect x="${x0}" y="${y0}" width="${w}" height="${h}" rx="1" fill="url(#wbPlastic)" stroke="#000" stroke-width=".5"/>`;
  }
  const pinHoles = (pins) => pins.filter((p) => p.side !== 'qwiic').map((p) => `<rect x="${p.x - 2.6}" y="${p.y - 2.6}" width="5.2" height="5.2" fill="#050505"/><rect x="${p.x - 2.6}" y="${p.y + 1.2}" width="5.2" height="1.4" fill="#3a3a3a" opacity=".8"/>`).join('');
  function pinLabels(pins, S, topY = 20, botY = 190, size = 5.4) {
    let o = '';
    for (const p of pins) {
      if (p.side === 'top') o += `<text transform="translate(${p.x - 2},${topY}) rotate(90)" font-size="${size}" fill="${S}" font-family="${FONT}" font-weight="700">${p.short}</text>`;
      else if (p.side === 'bot') o += `<text transform="translate(${p.x + 2},${botY}) rotate(-90)" font-size="${size}" fill="${S}" font-family="${FONT}" font-weight="700">${p.short}</text>`;
      else if (p.side === 'dblL') o += `<text x="${p.x - 8}" y="${p.y + 2}" font-size="5" text-anchor="end" fill="${S}" font-family="${FONT}" font-weight="700">${p.short}</text>`;
      else if (p.side === 'dblR') o += `<text x="${p.x + 8}" y="${p.y + 2}" font-size="5" fill="${S}" font-family="${FONT}" font-weight="700">${p.short}</text>`;
    }
    return o;
  }
  // connectors on the left edge
  const usbB = (y) => `<rect x="-10" y="${y}" width="48" height="48" rx="1.5" fill="url(#wbMetalV)" stroke="#6d737a" stroke-width=".8"/>
    <rect x="-10" y="${y}" width="48" height="48" rx="1.5" fill="url(#wbShadeV)" opacity=".35"/>
    <path d="M-10,${y + 8} H34 M-10,${y + 40} H34" stroke="#8e949b" stroke-width=".6"/>
    <rect x="-10" y="${y + 11}" width="13" height="26" fill="#2a2d31"/><rect x="-10" y="${y + 17}" width="9" height="14" fill="#f1f1ee"/>`;
  const usbC = (y) => `<rect x="-10" y="${y}" width="30" height="34" rx="3" fill="url(#wbMetalV)" stroke="#6d737a" stroke-width=".8"/>
    <rect x="-10" y="${y + 9}" width="9" height="16" rx="4" fill="#26292d"/><rect x="-10" y="${y + 14}" width="6" height="6" rx="1" fill="#55595e"/>
    <path d="M2,${y + 3} V${y + 31}" stroke="#8e949b" stroke-width=".5"/>`;
  const usbMini = (y) => `<rect x="-10" y="${y}" width="26" height="24" rx="2" fill="url(#wbMetalV)" stroke="#6d737a" stroke-width=".8"/>
    <path d="M-10,${y + 5} H-4 L-2,${y + 8} V${y + 16} L-4,${y + 19} H-10 Z" fill="#26292d"/><rect x="-10" y="${y + 10}" width="5" height="4" fill="#55595e"/>`;
  const dcJack = (y) => `<rect x="-10" y="${y}" width="54" height="40" rx="2.5" fill="url(#wbPlastic)" stroke="#000" stroke-width=".8"/>
    <rect x="-10" y="${y + 8}" width="13" height="24" rx="2" fill="#0b0b0b"/><circle cx="-2" cy="${y + 20}" r="5" fill="#141414" stroke="#2c2c2c"/><circle cx="-2" cy="${y + 20}" r="1.8" fill="url(#wbMetal)"/>
    <path d="M30,${y + 2} V${y + 38}" stroke="#2a2a2a" stroke-width="1"/>`;
  // chips
  function qfp(x, y, n, label, sub, legs = 8) {
    let o = '';
    const g = n / (legs + 1);
    for (let i = 1; i <= legs; i++) {
      const p = x + i * g - 0.8, q = y + i * g - 0.8;
      o += `<rect x="${p}" y="${y - 1.8}" width="1.6" height="1.8" fill="#c4c8cd"/><rect x="${p}" y="${y + n}" width="1.6" height="1.8" fill="#c4c8cd"/>`
        + `<rect x="${x - 1.8}" y="${q}" width="1.8" height="1.6" fill="#c4c8cd"/><rect x="${x + n}" y="${q}" width="1.8" height="1.6" fill="#c4c8cd"/>`;
    }
    o += `<rect x="${x}" y="${y}" width="${n}" height="${n}" rx="1" fill="#1b1c1e"/><rect x="${x}" y="${y}" width="${n}" height="${n}" rx="1" fill="url(#wbShadeV)" opacity=".25"/><circle cx="${x + 3}" cy="${y + 3}" r="1" fill="#555"/>`;
    const fs = Math.min(6, n / 5.5);
    if (label) o += `<text x="${x + n / 2}" y="${y + n / 2 + (sub ? -1 : fs / 3)}" font-size="${fs}" text-anchor="middle" fill="#9aa0a6" font-family="monospace">${label}</text>`;
    if (sub) o += `<text x="${x + n / 2}" y="${y + n / 2 + fs}" font-size="${fs * 0.8}" text-anchor="middle" fill="#7d838a" font-family="monospace">${sub}</text>`;
    return o;
  }
  const crystal = (x, y, txt = '16.000') => `<rect x="${x}" y="${y}" width="26" height="10" rx="5" fill="url(#wbMetalV)" stroke="#6d737a" stroke-width=".5"/><rect x="${x + 3}" y="${y + 2}" width="20" height="6" rx="3" fill="none" stroke="#8e949b" stroke-width=".5"/><text x="${x + 13}" y="${y + 6.4}" font-size="3.4" text-anchor="middle" fill="#5d636a" font-family="monospace">${txt}</text>`;
  const regulator = (x, y) => `<rect x="${x}" y="${y}" width="18" height="12" fill="#1c1d1f"/><rect x="${x}" y="${y + 12}" width="18" height="3" fill="#c4c8cd"/><rect x="${x + 2}" y="${y - 5}" width="4" height="5" fill="#c4c8cd"/><rect x="${x + 7}" y="${y - 5}" width="4" height="5" fill="#c4c8cd"/><rect x="${x + 12}" y="${y - 5}" width="4" height="5" fill="#c4c8cd"/>`;
  const elcap = (x, y, r = 8) => `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#wbMetalV)" stroke="#6d737a" stroke-width=".5"/><path d="M${x - r + 1},${y} A${r - 1},${r - 1} 0 0 1 ${x},${y - r + 1}" stroke="#1f3f8f" stroke-width="2.5" fill="none"/><path d="M${x - r / 2},${y} H${x + r / 2} M${x},${y - r / 2} V${y + r / 2}" stroke="#8e949b" stroke-width=".6"/>`;
  const resetBtn = (x, y, S, label = 'RESET') => `<rect x="${x}" y="${y}" width="15" height="15" rx="1.5" fill="url(#wbMetalV)" stroke="#6d737a" stroke-width=".5"/><circle cx="${x + 7.5}" cy="${y + 7.5}" r="4.6" fill="#2b2b2b"/><circle cx="${x + 6.6}" cy="${y + 6.6}" r="1.6" fill="#555"/>${label ? `<text x="${x + 7.5}" y="${y + 22}" font-size="4.4" text-anchor="middle" fill="${S}" font-family="${FONT}" font-weight="700">${label}</text>` : ''}`;
  const pcbShape = (d, color, edge) => `<path d="${d}" fill="${color}"/><path d="${d}" fill="url(#wbShadeV)" opacity=".28"/><path d="${d}" fill="none" stroke="${edge}" stroke-width="1.2"/>`;
  // metal-shielded radio module with a PCB antenna (ESP32-S3 on the UNO R4 WiFi)
  const radioModule = (x, y, w, h, label) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1" fill="#1d3f2c"/><rect x="${x + 2}" y="${y + 2}" width="${w - 4}" height="${h * 0.62}" rx="1" fill="url(#wbMetalV)" stroke="#6d737a" stroke-width=".5"/>
    <text x="${x + w / 2}" y="${y + h * 0.36}" font-size="4.6" text-anchor="middle" fill="#4f555c" font-family="monospace">${label}</text>
    <path d="M${x + 4},${y + h - 4} h6 v-6 h6 v6 h6 v-6 h6 v6 h${w - 32}" stroke="#d4a017" stroke-width="1.2" fill="none"/>`;
  const qwiicConn = (S) => `<rect x="252" y="110" width="20" height="60" rx="2" fill="#f2f0e8" stroke="#9a968a"/><rect x="256" y="114" width="9" height="52" rx="1" fill="#d9d5c8"/>
    <text transform="translate(248,140) rotate(-90)" font-size="5" text-anchor="middle" fill="${S}" font-family="${FONT}" font-weight="700">Qwiic</text>`;

  // ---------------------------------------------------------------- UNO family (R3, R4 Minima, R4 WiFi, UNO Q)
  function renderUnoReal(spec, part, vis) {
    vis = vis || {};
    const pins = unoPins();
    const S = spec.silk, T = rt(S), type = part.type;
    const edge = type === 'board-uno-q' ? '#0c161c' : '#0a3b40';
    const trace = type === 'board-uno-q' ? '#2c4250' : '#0a6670';
    const OUT = 'M6,0 H258 L270,12 V198 L258,210 H6 Q0,210 0,204 V6 Q0,0 6,0 Z';
    let s = pcbShape(OUT, spec.pcb, edge)
      + `<path d="M40,96 C70,96 80,118 120,118 M44,104 C80,104 90,126 128,126 M210,170 V180 H250 M180,90 H230 V112" stroke="${trace}" stroke-width="1.6" fill="none" opacity=".7"/>`
      + mountHole(16, 12) + mountHole(250, 200) + mountHole(16, 198) + mountHole(256, 66);
    // connectors
    if (spec.usb === 'b') s += usbB(30) + dcJack(138);
    else s += usbC(40) + (type === 'board-uno-q' ? '' : dcJack(138));
    // headers, holes, labels, silkscreen sections
    s += femaleHeader(73, 177, 10) + femaleHeader(183, 267, 10) + femaleHeader(93, 167, 200) + femaleHeader(173, 237, 200) + pinHoles(pins) + pinLabels(pins, S);
    s += `<path d="M73,46 H177 M183,46 H267 M93,164 H167 M173,164 H237" stroke="${S}" stroke-width=".8" opacity=".85"/>
      ${T(186, 54, 5.4, 'DIGITAL (PWM ~)', ' font-weight="700"')}${T(110, 161, 5.4, 'POWER', ' font-weight="700"')}${T(188, 161, 5.4, 'ANALOG IN', ' font-weight="700"')}`;
    s += resetBtn(44, 5, S);
    let sub = '';
    if (type === 'board-uno-r3') {
      sub = 'ATmega328P · 5 V logic';
      s += qfp(56, 86, 22, 'MEGA', '16U2', 6) + maleHeader(92, 74, 2, 3) + T(97, 104, 4.2, 'ICSP', ' text-anchor="middle" font-weight="700"') + crystal(46, 115)
        + regulator(50, 134) + elcap(58, 186) + elcap(78, 186) + smdR(72, 138, 12, 6);
      s += `<g transform="translate(0,-7)"><rect x="130" y="119" width="120" height="44" rx="2" fill="#2a2a2a" stroke="#111" stroke-width=".6"/>
        ${Array.from({ length: 14 }, (_, i) => `<rect x="${136.2 + i * 7.6}" y="121" width="4.2" height="6" rx=".6" fill="url(#wbMetalV)"/><rect x="${136.2 + i * 7.6}" y="155" width="4.2" height="6" rx=".6" fill="url(#wbMetalV)"/>`).join('')}
        <rect x="134" y="127" width="112" height="28" rx="1.5" fill="#1b1b1c"/><rect x="134" y="127" width="112" height="28" rx="1.5" fill="url(#wbShadeV)" opacity=".3"/>
        <path d="M134,137 A4,4 0 0 1 134,145" fill="#0d0d0d"/><circle cx="141" cy="150" r="1.8" fill="#0d0d0d"/>
        <text x="190" y="140" font-size="7" text-anchor="middle" fill="#a9afb6" font-family="monospace" letter-spacing=".3">ATMEGA328P-PU</text>
        <text x="190" y="148" font-size="4.6" text-anchor="middle" fill="#7d838a" font-family="monospace">AVR · 16 MHz · 32 KB</text></g>`;
      s += `<rect x="196" y="100" width="14" height="7" rx="1.5" fill="#d9c9a0" stroke="#9c8a5c" stroke-width=".5"/>` + maleHeader(242, 84, 2, 3) + T(247, 114, 4.2, 'ICSP', ' text-anchor="middle" font-weight="700"')
        + smdRow([[150, 101], [160, 101], [170, 101, 1], [180, 101, 1], [104, 140], [104, 146], [114, 140, 1], [114, 146, 1], [86, 118], [86, 124, 1], [214, 101], [222, 101, 1], [256, 128], [256, 134, 1]]);
    } else if (type === 'board-uno-r4-minima') {
      sub = 'Renesas RA4M1 · 5 V logic';
      s += qfp(140, 104, 40, 'RA4M1', 'R7FA4M1', 10) + regulator(50, 134) + elcap(58, 186) + elcap(78, 186) + crystal(196, 112, '48 MHz')
        + maleHeader(242, 84, 2, 3) + T(247, 114, 4.2, 'SWD', ' text-anchor="middle" font-weight="700"')
        + smdRow([[60, 92], [70, 92, 1], [60, 100], [70, 100, 1], [104, 140], [114, 140, 1], [130, 150], [190, 150, 1], [200, 150], [222, 132], [222, 140, 1], [256, 128]]);
    } else if (type === 'board-uno-r4-wifi') {
      sub = 'RA4M1 + ESP32-S3 · 5 V logic';
      s += qfp(56, 114, 32, 'RA4M1', '', 9) + regulator(98, 128) + elcap(58, 188, 7) + elcap(76, 188, 7)
        + radioModule(46, 66, 46, 40, 'ESP32-S3') + matrixReal(spec, 142, 70, vis)
        + smdRow([[96, 116], [96, 124, 1], [96, 132], [110, 150], [120, 150, 1], [130, 150], [180, 150, 1]]);
      s += qwiicConn(S) + qwiicPins().map((p, i) => `<rect x="${p.x - 2}" y="${p.y - 2}" width="4" height="4" fill="${['#222', '#d62828', '#2f7de1', '#f2c200'][i]}"/>`).join('');
    } else { // UNO Q
      sub = 'QRB2210 Linux + STM32U585 · 3.3 V';
      s += qfp(40, 106, 48, 'QRB2210', 'Linux MPU', 11)
        + `<rect x="40" y="62" width="42" height="24" rx="1.5" fill="#1a1c1f"/><rect x="40" y="62" width="42" height="24" rx="1.5" fill="url(#wbShadeV)" opacity=".25"/><text x="61" y="76" font-size="5" text-anchor="middle" fill="#9aa0a6" font-family="monospace">LPDDR4</text>`
        + qfp(98, 122, 26, 'STM32', 'U585', 7) + matrixReal(spec, 140, 66, vis)
        + `<rect x="90" y="96" width="30" height="20" rx="1" fill="#1a1c1f"/><text x="105" y="108" font-size="4" text-anchor="middle" fill="#9aa0a6" font-family="monospace">eMMC</text>`
        + smdRow([[132, 130], [132, 136, 1], [132, 142], [132, 148, 1], [60, 160], [70, 160, 1], [80, 160], [228, 150], [238, 150, 1]]);
      s += qwiicConn(S) + qwiicPins().map((p, i) => `<rect x="${p.x - 2}" y="${p.y - 2}" width="4" height="4" fill="${['#222', '#d62828', '#2f7de1', '#f2c200'][i]}"/>`).join('');
    }
    // LEDs: L (pin 13), TX, RX, ON
    s += smdLed(98, 58, vis.L || 0, '#ffb020', 'L', S) + smdLed(110, 58, 0, '#ffb020', 'TX', S) + smdLed(122, 58, 0, '#ffb020', 'RX', S)
      + smdLed(type === 'board-uno-r4-wifi' || type === 'board-uno-q' ? 238 : 232, 64, vis.on ? 1 : 0, '#3dff6a', 'ON', S);
    // board name (the matrix boards have it lower, under the matrix)
    // long names get a smaller font so they fit between the LEDs and the right-hand header
    const fs = (big) => Math.min(big, 92 / (spec.short.length * 0.6));
    if (spec.matrix) s += `${T(146, 138, fs(12), spec.short, ' font-weight="700" letter-spacing=".5"')}${T(147, 146, 4.6, sub, ' opacity=".9"')}`;
    else s += `${T(140, 82, fs(15), spec.short, ' font-weight="700" letter-spacing=".6"')}${T(141, 91, 5, sub, ' opacity=".9"')}`;
    return s;
  }
  // LED matrix (R4 WiFi, UNO Q): tiny SMD LEDs on a dark field, lit from the sketch
  function matrixReal(spec, x, y, vis) {
    const { w, h, color } = spec.matrix;
    const pitch = 7, buf = vis && vis.matrix;
    let s = `<rect x="${x - 6}" y="${y - 6}" width="${w * pitch + 5}" height="${h * pitch + 5}" rx="2" fill="#0f1215" stroke="#2a3036" stroke-width=".6"/>`;
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
      const v = buf ? buf[r * w + c] / 255 : 0;
      const cx = x + c * pitch, cy = y + r * pitch;
      if (v > 0.01) s += `<circle cx="${cx}" cy="${cy}" r="3.4" fill="${color}" opacity="${(0.35 * v).toFixed(2)}"/>`;
      s += `<rect x="${cx - 1.9}" y="${cy - 1.3}" width="3.8" height="2.6" rx=".5" fill="${v > 0.01 ? WB.mix('#2a2f35', color, 0.35 + 0.65 * v) : '#e9e4d2'}" ${v > 0.01 ? '' : 'opacity=".5"'}/>`;
    }
    return s;
  }

  // ---------------------------------------------------------------- Mega 2560
  function renderMegaReal(spec, part, vis) {
    vis = vis || {};
    const pins = megaPins();
    const S = spec.silk, T = rt(S);
    const OUT = 'M6,0 H388 L400,12 V198 L388,210 H6 Q0,210 0,204 V6 Q0,0 6,0 Z';
    let s = pcbShape(OUT, spec.pcb, '#0a3b40')
      + `<path d="M40,96 C70,96 80,118 120,118 M150,120 C190,120 200,90 230,90 M260,150 H330 V120" stroke="#0a6670" stroke-width="1.6" fill="none" opacity=".7"/>`
      + mountHole(16, 12) + mountHole(16, 198) + mountHole(256, 66) + mountHole(356, 194)
      + usbB(30) + dcJack(138);
    s += femaleHeader(73, 177, 10) + femaleHeader(183, 267, 10) + femaleHeader(273, 357, 10)
      + femaleHeader(93, 167, 200) + femaleHeader(173, 257, 200) + femaleHeader(263, 347, 200)
      + femaleBlock(MEGA_DBL.x0 - 6.5, MEGA_DBL.y0 - 6.5, MEGA_DBL.x1 - MEGA_DBL.x0 + 13, 183)
      + pinHoles(pins) + pinLabels(pins, S);
    s += `<path d="M73,46 H177 M183,46 H267 M273,46 H357 M93,164 H167 M173,164 H347" stroke="${S}" stroke-width=".8" opacity=".85"/>
      ${T(186, 54, 5.4, 'DIGITAL (PWM ~)', ' font-weight="700"')}${T(278, 54, 5.4, 'COMMUNICATION', ' font-weight="700"')}
      ${T(110, 161, 5.4, 'POWER', ' font-weight="700"')}${T(240, 161, 5.4, 'ANALOG IN', ' font-weight="700"')}
      <text transform="translate(352,106) rotate(-90)" font-size="5.4" text-anchor="middle" fill="${S}" font-family="${FONT}" font-weight="700">DIGITAL</text>`;
    s += resetBtn(44, 5, S) + qfp(56, 86, 22, 'MEGA', '16U2', 6) + maleHeader(92, 74, 2, 3) + T(97, 104, 4.2, 'ICSP', ' text-anchor="middle" font-weight="700"')
      + crystal(46, 115) + regulator(50, 134) + elcap(58, 186) + elcap(78, 186)
      + `<g transform="rotate(45 230 112)">${qfp(204, 86, 52, '', '', 12)}</g>`
      + `<text x="230" y="110" font-size="6" text-anchor="middle" fill="#9aa0a6" font-family="monospace">ATMEGA</text><text x="230" y="118" font-size="6" text-anchor="middle" fill="#9aa0a6" font-family="monospace">2560</text>`
      + crystal(150, 140) + maleHeader(312, 96, 2, 3) + T(317, 126, 4.2, 'ICSP', ' text-anchor="middle" font-weight="700"')
      + smdRow([[150, 100], [160, 100, 1], [170, 100], [280, 140], [290, 140, 1], [104, 140], [114, 140, 1], [186, 150], [196, 150, 1], [270, 100], [280, 100, 1]]);
    s += smdLed(98, 58, vis.L || 0, '#ffb020', 'L', S) + smdLed(110, 58, 0, '#ffb020', 'TX', S) + smdLed(122, 58, 0, '#ffb020', 'RX', S) + smdLed(300, 74, vis.on ? 1 : 0, '#3dff6a', 'ON', S);
    s += `${T(110, 82, 15, 'MEGA 2560', ' font-weight="700" letter-spacing=".6"')}${T(111, 91, 5, 'ATmega2560 · 5 V logic', ' opacity=".9"')}`;
    return s;
  }

  // ---------------------------------------------------------------- Nano
  function renderNanoReal(spec, part, vis) {
    vis = vis || {};
    const pins = nanoPins();
    const S = spec.silk, T = rt(S);
    let s = pcbShape('M3,0 H177 Q180,0 180,3 V77 Q180,80 177,80 H3 Q0,80 0,77 V3 Q0,0 3,0 Z', spec.pcb, '#0b3a66') + usbMini(28);
    // castellated pin pads: gold rings with a hole
    s += pins.map((p) => `<circle cx="${p.x}" cy="${p.y}" r="3.6" fill="#d4a017"/><circle cx="${p.x}" cy="${p.y}" r="2.9" fill="#e9c46a"/><circle cx="${p.x}" cy="${p.y}" r="1.8" fill="#1a1a1a"/>`).join('');
    s += pinLabels(pins, S, 17, 63, 4.4);
    s += `<g transform="rotate(45 100 40)">${qfp(88, 28, 24, '', '', 7)}</g><text x="100" y="41.5" font-size="4.2" text-anchor="middle" fill="#9aa0a6" font-family="monospace">328P</text>`
      + resetBtn(146, 32, S, '') + `<rect x="24" y="31" width="15" height="10" fill="#1c1d1f"/><rect x="24" y="41" width="15" height="2" fill="#c4c8cd"/>`
      + `<rect x="164" y="34" width="12" height="12" rx="1" fill="#1b1c1e"/><text x="170" y="41.6" font-size="3" text-anchor="middle" fill="#9aa0a6" font-family="monospace">CH340</text>`
      + smdRow([[74, 31], [74, 45, 1], [124, 31, 1], [124, 45]]);
    // LEDs with their labels beside them (the pin labels fill the space above and below)
    s += smdLed(46, 35, vis.L || 0, '#ffb020', '', S) + smdLed(46, 45, vis.on ? 1 : 0, '#3dff6a', '', S) + T(51, 37, 4.4, 'L', ' font-weight="700"') + T(51, 47, 4.4, 'PWR', ' font-weight="700"');
    s += T(126, 42.5, 6.5, 'NANO', ' font-weight="700" letter-spacing=".4"').replace('<text ', '<text text-anchor="start" ');
    return s;
  }

  function renderUno(spec, part, vis) {
    vis = vis || {};
    const pins = unoPins();
    const S = spec.silk;
    let s = `<path d="M6,0 H258 L270,12 V198 L258,210 H6 Q0,210 0,204 V6 Q0,0 6,0 Z" fill="${spec.pcb}" stroke="#0007"/>
      <circle cx="16" cy="12" r="4" fill="#d6d1c0" stroke="#999"/><circle cx="250" cy="200" r="4" fill="#d6d1c0" stroke="#999"/>
      <circle cx="16" cy="198" r="4" fill="#d6d1c0" stroke="#999"/><circle cx="256" cy="66" r="4" fill="#d6d1c0" stroke="#999"/>`;
    if (spec.usb === 'b') {
      s += `<rect x="-10" y="32" width="48" height="44" rx="1" fill="#c9cdd2" stroke="#7d8287"/><rect x="-6" y="40" width="10" height="28" fill="#9aa0a6"/>
        <rect x="-8" y="140" width="52" height="36" rx="2" fill="#1b1b1b" stroke="#000"/><circle cx="6" cy="158" r="7" fill="#333"/>`;
    } else {
      s += `<rect x="-8" y="66" width="28" height="34" rx="6" fill="#c9cdd2" stroke="#7d8287"/><rect x="-6" y="75" width="8" height="16" rx="3" fill="#6f757b"/>`;
    }
    s += header(73, 177, 10) + header(183, 267, 10) + header(93, 167, 200) + header(173, 237, 200) + holes(pins);
    for (const p of pins) {
      if (p.side === 'top') s += `<text transform="translate(${p.x - 2},20) rotate(90)" font-size="5.4" fill="${S}" font-family="monospace">${p.short}</text>`;
      else s += `<text transform="translate(${p.x + 2},190) rotate(-90)" font-size="5.4" fill="${S}" font-family="monospace">${p.short}</text>`;
    }
    s += `<text x="110" y="50" font-size="5" fill="${S}" font-family="sans-serif">DIGITAL (PWM ~)</text>
      <text x="196" y="166" font-size="5" fill="${S}" font-family="sans-serif">ANALOG IN</text>
      <text x="112" y="166" font-size="5" fill="${S}" font-family="sans-serif">POWER</text>`;
    if (part.type === 'board-uno-q') {
      s += smd(40, 108, 46, 46, 'QRB2210', 'Linux MPU') + smd(98, 132, 28, 28, 'STM32', 'U585');
      s += `<rect x="40" y="62" width="40" height="22" rx="1.5" fill="#1a1c1f" stroke="#2c2f33"/><text x="60" y="76" font-size="5" text-anchor="middle" fill="#8d949c" font-family="monospace">LPDDR4</text>`;
      s += matrixSvg(spec, 140, 66, vis);
    } else if (part.type === 'board-uno-r4-wifi') {
      s += smd(52, 120, 34, 34, 'RA4M1') + smd(220, 120, 30, 22, 'ESP32', 'S3');
      s += matrixSvg(spec, 142, 70, vis);
    } else if (part.type === 'board-uno-r4-minima') {
      s += smd(140, 100, 44, 44, 'RA4M1', 'Renesas');
    } else {
      s += `<rect x="134" y="128" width="112" height="26" rx="2" fill="#1b1b1b" stroke="#000"/><circle cx="140" cy="141" r="2.5" fill="#333"/>
        <text x="190" y="144" font-size="7" text-anchor="middle" fill="#8d949c" font-family="monospace">ATMEGA328P</text>`;
      for (let i = 0; i < 14; i++) s += `<rect x="${137 + i * 7.6}" y="124" width="3" height="4" fill="#bbb"/><rect x="${137 + i * 7.6}" y="154" width="3" height="4" fill="#bbb"/>`;
      s += smd(60, 90, 22, 22, '16U2');
    }
    if (spec.qwiic) {
      s += `<rect x="252" y="112" width="20" height="56" rx="2" fill="#f2f0e8" stroke="#9a968a"/>
        <rect x="256" y="116" width="8" height="48" rx="1" fill="#d9d5c8"/>
        <text transform="translate(248,140) rotate(-90)" font-size="5" text-anchor="middle" fill="${S}" font-family="sans-serif">Qwiic</text>`;
      qwiicPins().forEach((p, i) => { s += `<rect x="${p.x - 2}" y="${p.y - 2}" width="4" height="4" fill="${['#222', '#d62828', '#2f7de1', '#f2c200'][i]}"/>`; });
    }
    s += onboardLed(120, 32, vis.L || 0, '#ffb020', 'L', S);
    s += onboardLed(246, 38, vis.on ? 1 : 0, '#3dff6a', 'ON', S);
    s += `<text x="${part.type === 'board-uno-r3' ? 70 : 200}" y="${part.type === 'board-uno-r3' ? 70 : 154}" font-size="11" fill="${S}" font-family="sans-serif" font-weight="700" opacity=".9">${spec.short}</text>`;
    return s;
  }

  function renderMega(spec, part, vis) {
    vis = vis || {};
    const pins = megaPins();
    const S = spec.silk;
    let s = `<path d="M6,0 H388 L400,12 V198 L388,210 H6 Q0,210 0,204 V6 Q0,0 6,0 Z" fill="${spec.pcb}" stroke="#0007"/>
      <circle cx="16" cy="12" r="4" fill="#d6d1c0" stroke="#999"/><circle cx="16" cy="198" r="4" fill="#d6d1c0" stroke="#999"/>
      <circle cx="256" cy="66" r="4" fill="#d6d1c0" stroke="#999"/><circle cx="356" cy="18" r="4" fill="#d6d1c0" stroke="#999"/><circle cx="356" cy="194" r="4" fill="#d6d1c0" stroke="#999"/>
      <rect x="-10" y="32" width="48" height="44" rx="1" fill="#c9cdd2" stroke="#7d8287"/><rect x="-6" y="40" width="10" height="28" fill="#9aa0a6"/>
      <rect x="-8" y="140" width="52" height="36" rx="2" fill="#1b1b1b" stroke="#000"/><circle cx="6" cy="158" r="7" fill="#333"/>`;
    s += header(73, 177, 10) + header(183, 267, 10) + header(273, 357, 10)
      + header(93, 167, 200) + header(173, 257, 200) + header(263, 347, 200)
      + `<rect x="${MEGA_DBL.x0 - 6}" y="${MEGA_DBL.y0 - 6}" width="${MEGA_DBL.x1 - MEGA_DBL.x0 + 12}" height="182" rx="1.2" fill="#1a1a1a"/>`
      + holes(pins);
    for (const p of pins) {
      if (p.side === 'top') s += `<text transform="translate(${p.x - 2},20) rotate(90)" font-size="5.4" fill="${S}" font-family="monospace">${p.short}</text>`;
      else if (p.side === 'bot') s += `<text transform="translate(${p.x + 2},190) rotate(-90)" font-size="5.4" fill="${S}" font-family="monospace">${p.short}</text>`;
      else if (p.side === 'dblL') s += `<text x="${p.x - 8}" y="${p.y + 2}" font-size="5" text-anchor="end" fill="${S}" font-family="monospace">${p.short}</text>`;
      else s += `<text x="${p.x + 8}" y="${p.y + 2}" font-size="5" fill="${S}" font-family="monospace">${p.short}</text>`;
    }
    s += `<text x="110" y="50" font-size="5" fill="${S}" font-family="sans-serif">DIGITAL (PWM ~)</text>
      <text x="282" y="50" font-size="5" fill="${S}" font-family="sans-serif">COMMUNICATION</text>
      <text x="112" y="166" font-size="5" fill="${S}" font-family="sans-serif">POWER</text>
      <text x="236" y="166" font-size="5" fill="${S}" font-family="sans-serif">ANALOG IN</text>
      <text transform="translate(352,106) rotate(-90)" font-size="5" text-anchor="middle" fill="${S}" font-family="sans-serif">DIGITAL</text>`;
    // ATmega2560 (TQFP-100) and the USB chip
    s += `<g transform="rotate(45 230 108)"><rect x="206" y="84" width="48" height="48" rx="1.5" fill="#16181b" stroke="#2c2f33"/></g>
      <text x="230" y="106" font-size="5.5" text-anchor="middle" fill="#8d949c" font-family="monospace">ATMEGA</text>
      <text x="230" y="114" font-size="5.5" text-anchor="middle" fill="#8d949c" font-family="monospace">2560</text>`;
    s += smd(60, 90, 22, 22, '16U2');
    s += onboardLed(120, 32, vis.L || 0, '#ffb020', 'L', S);
    s += onboardLed(300, 72, vis.on ? 1 : 0, '#3dff6a', 'ON', S);
    s += `<text x="70" y="128" font-size="12" fill="${S}" font-family="sans-serif" font-weight="700" opacity=".9">MEGA 2560</text>`;
    return s;
  }

  function renderNano(spec, part, vis) {
    vis = vis || {};
    const pins = nanoPins();
    const S = spec.silk;
    let s = `<rect x="0" y="0" width="180" height="80" rx="4" fill="${spec.pcb}" stroke="#0007"/>
      <rect x="-10" y="28" width="26" height="24" rx="2" fill="#c9cdd2" stroke="#7d8287"/><rect x="-8" y="34" width="8" height="12" fill="#6f757b"/>`;
    s += holes(pins);
    for (const p of pins) {
      if (p.side === 'top') s += `<text transform="translate(${p.x - 2},18) rotate(90)" font-size="4.6" fill="${S}" font-family="monospace">${p.short}</text>`;
      else s += `<text transform="translate(${p.x + 2},62) rotate(-90)" font-size="4.6" fill="${S}" font-family="monospace">${p.short}</text>`;
    }
    s += `<g transform="rotate(45 112 40)"><rect x="100" y="28" width="24" height="24" rx="1" fill="#16181b" stroke="#2c2f33"/></g>
      <text x="112" y="42" font-size="4.5" text-anchor="middle" fill="#8d949c" font-family="monospace">328P</text>
      <rect x="150" y="32" width="14" height="10" rx="1" fill="#e8e8e8" stroke="#999"/>`;
    s += onboardLed(60, 34, vis.L || 0, '#ffb020', 'L', S);
    s += onboardLed(60, 48, vis.on ? 1 : 0, '#3dff6a', '', S);
    s += `<text x="80" y="46" font-size="7" fill="${S}" font-family="sans-serif" font-weight="700">NANO</text>`;
    return s;
  }

  for (const type in BOARDS) {
    const spec = BOARDS[type];
    const pinList = (spec.layout === 'nano' ? nanoPins() : spec.layout === 'mega' ? megaPins() : unoPins().concat(spec.qwiic ? qwiicPins() : [])).map((p) => pinMeta(spec, p));
    const ground = pinList.filter((p) => p.kind === 'gnd').map((p) => p.id);
    // Internal connections: Qwiic shares the I2C bus and 3.3 V; on classic UNO layouts SDA/SCL are A4/A5.
    const groups = [];
    if (spec.layout === 'nano') groups.push(['RESET', 'RESET2']);
    if (spec.qwiic) groups.push(['QSDA', 'SDA'], ['QSCL', 'SCL'], ['Q3V3', '3V3']);
    if (spec.i2cA4) groups.push(['SDA', 'A4'], ['SCL', 'A5']);
    // Mega: the SDA/SCL pins by AREF are pins 20/21; the 5 V pins of the double header are 5 V
    if (spec.layout === 'mega') groups.push(['SDA', 'D20'], ['SCL', 'D21'], ['5V', '5V_1', '5V_2']);
    spec.i2c = spec.layout === 'nano' ? { sda: 'A4', scl: 'A5' } : { sda: 'SDA', scl: 'SCL' };
    WB.defPart(type, {
      label: spec.label, category: 'Boards', prefix: 'U', dynamic: true, layer: 1, board: spec,
      pins: () => pinList,
      groundPins: ground,
      groups: () => groups,
      bbox: () => (spec.layout === 'nano' ? [-10, 0, 190, 80] : spec.layout === 'mega' ? [-10, 0, 410, 210] : [-10, 0, 280, 210]),
      summary: () => (spec.vcc === 3.3 ? '3.3 V logic' : '5 V logic'),
      elements(c) {
        const els = [];
        els.push({ t: 'V', a: c.n('5V'), b: 0, v: 5, r: 0.05, tag: '5V' });
        els.push({ t: 'V', a: c.n('3V3'), b: 0, v: 3.3, r: 0.1, tag: '3V3' });
        for (const name in c.sim.pins) {
          const st = c.sim.pins[name];
          const node = c.n(name);
          if (node < 0) continue;
          if (st.mode === 'OUTPUT') {
            // PWM frequency: tone() frequency, else ~490 Hz (980 Hz on pins 5/6 of AVR boards)
            const freq = st.tone || st.pwmFreq || (spec.avr && (name === 'D5' || name === 'D6') ? 980 : 490);
            if (st.duty != null) els.push({ t: 'V', a: node, b: 0, v: spec.vcc, r: 25, duty: st.duty, freq, tag: 'pin:' + name });
            else els.push({ t: 'V', a: node, b: 0, v: st.value ? spec.vcc : 0, r: 25, tag: 'pin:' + name });
          } else if (st.mode === 'INPUT_PULLUP') els.push({ t: 'V', a: node, b: 0, v: spec.vcc, r: 35000, tag: 'pull:' + name });
          else if (st.mode === 'INPUT_PULLDOWN') els.push({ t: 'V', a: node, b: 0, v: 0, r: 35000, tag: 'pull:' + name });
        }
        // On-board "L" LED on pin 13 (series resistor + LED to ground)
        const m = c.newNode();
        els.push({ t: 'R', a: c.n('D13'), b: m, r: 1000 });
        els.push({ t: 'D', a: m, b: 0, vf: 1.8, rs: 10, tag: 'L' });
        return els;
      },
      visualize(c) {
        const vis = { on: true };
        for (const e of c.els) {
          if (e.tag === 'L') vis.L = +WB.clamp(Math.sqrt(Math.max(0, e.i) / 0.0012), 0, 1).toFixed(2);
          else if (e.tag && e.tag.startsWith('pin:') && Math.abs(e.ipk) > 0.03)
            c.warn(`${c.name} pin ${e.tag.slice(4)} is carrying ${Math.round(Math.abs(e.ipk) * 1000)} mA — above the safe I/O current. Add a series resistor.`);
          else if ((e.tag === '5V' || e.tag === '3V3') && Math.abs(e.i) > 0.8)
            c.warn(`Short circuit on the ${e.tag} supply of ${c.name}!`);
        }
        return vis;
      },
      render(part, vis) { return spec.layout === 'nano' ? renderNanoReal(spec, part, vis) : spec.layout === 'mega' ? renderMegaReal(spec, part, vis) : renderUnoReal(spec, part, vis); },
    });
  }
})(window.WB);
