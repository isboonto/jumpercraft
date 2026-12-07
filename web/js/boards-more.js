'use strict';
// More microcontroller boards (own artwork after the real boards, no logos):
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
  const E_NOTE = { 2: 'blue LED (LED_BUILTIN)', 0: 'BOOT button', 1: 'TX0 (Serial)', 3: 'RX0 (Serial)', 16: 'RX2', 17: 'TX2', 21: 'SDA (Wire)', 22: 'SCL (Wire)',
    34: 'input only, analog', 35: 'input only, analog', 36: 'VP · input only, analog', 39: 'VN · input only, analog' };
  const E_ADC = [0, 2, 4, 12, 13, 14, 15, 25, 26, 27, 32, 33, 34, 35, 36, 39];
  const espSpec = {
    label: 'ESP32 DevKit V1 (30 pins)', short: 'ESP32 DevKit', layout: 'esp32devkit', vcc: 3.3, esp32: true,
    digitalCount: 40, analogCount: 0, analogBase: 100, adcBits: 12, adcPins: E_ADC, inputOnly: [34, 35, 36, 39],
    pwm: [0, 1, 2, 3, 4, 5, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33],
    reserved: { 6: 'the flash memory', 7: 'the flash memory', 8: 'the flash memory', 9: 'the flash memory', 10: 'the flash memory', 11: 'the flash memory' },
    serialPins: ['D3', 'D1'], i2c: { sda: 'D21', scl: 'D22' },
    schFn: { D1: 'TX', D3: 'RX', D21: 'SDA', D22: 'SCL', D2: 'LED' },
    pcb: '#1d2430', silk: '#e8eef5',
    info: 'ESP32-WROOM-32 (240 MHz, Wi-Fi/Bluetooth not simulated), 3.3 V logic, 12-bit ADC. Blue LED on GPIO2 (LED_BUILTIN), BOOT button on GPIO0. GPIO34, 35, 36 (VP) and 39 (VN) are inputs only. PWM with analogWrite() or ledcAttach() on any output pin; Serial2 on any two pins; Wire (I2C) on 21 (SDA) / 22 (SCL). The two pin rows are 1" apart, so on a breadboard it leaves one free row on one side only, like the real board.',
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
