'use strict';
// Real ATmega emulation: runs the compiled firmware (an Intel HEX file, from arduino-cli or the
// Arduino IDE) instruction by instruction on avr8js, the open-source AVR emulator (vendor/avr8js.js).
// UNO R3 and Nano: ATmega328P. Mega 2560: ATmega2560 (ports A–L, timers 0–2, USART0, the 16-input
// ADC, external interrupts 4/5 = attachInterrupt(0/1) on pins 2/3).
//
// The firmware drives the circuit through its I/O pins: every port write updates the board's pins
// (OUTPUT HIGH/LOW, INPUT, INPUT_PULLUP), and pins that switch fast (PWM from analogWrite, tone())
// are measured over 20 ms windows and passed to the circuit as a duty cycle and frequency. Input
// pins and the ADC read the solved circuit voltages. Serial (USART0) goes to the Serial Monitor.
// I2C (the Wire library): the LCD's backpack answers at its address; its PCF8574 and HD44780 are
// emulated byte by byte, so the real LiquidCrystal_I2C library drives it. SPI: the clock and data
// pins switch bit by bit in the circuit, so a 74HC595 shifts and MISO reads the solved voltage.
// A logic analyzer sees both buses. USART1–3 run but are not connected to circuit parts.
(function (WB) {
  const F = 16e6;               // clock: 16 MHz on all three boards
  const SLICE = 16000;          // run 1 ms of CPU time between pin updates
  const WIN = 320000;           // 20 ms window for measuring PWM duty and frequency
  const BUDGET = 12;            // ms of real time per step, so the page stays responsive

  // ------------------------------------------------------------ Intel HEX
  function parseHex(text, size) {
    const bytes = new Uint8Array(size);
    let base = 0, used = 0, seenEnd = false, lines = 0;
    for (const raw of String(text).split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      if (line[0] !== ':' || line.length < 11 || line.length % 2 === 0 || !/^:[0-9A-Fa-f]+$/.test(line)) throw new Error('This is not an Intel HEX file (each line must start with ":" followed by hex digits).');
      const b = [];
      for (let i = 1; i < line.length; i += 2) b.push(parseInt(line.substr(i, 2), 16));
      const n = b[0];
      if (b.length !== n + 5) throw new Error('The HEX file is damaged (a line has the wrong length).');
      if (b.reduce((s, x) => s + x, 0) & 0xff) throw new Error('The HEX file is damaged (checksum error).');
      lines++;
      const addr = (b[1] << 8) | b[2], type = b[3];
      if (type === 0) {
        for (let i = 0; i < n; i++) {
          const a = base + addr + i;
          if (a >= size) throw new Error(`The firmware is too big for this board (${Math.round(size / 1024)} KB of flash): it was compiled for a different chip?`);
          bytes[a] = b[4 + i];
          used = Math.max(used, a + 1);
        }
      } else if (type === 1) { seenEnd = true; break; }
      else if (type === 2) base = ((b[4] << 8) | b[5]) << 4;
      else if (type === 4) base = ((b[4] << 8) | b[5]) << 16;
    }
    if (!lines || !used) throw new Error('The HEX file contains no program.');
    if (!seenEnd) throw new Error('The HEX file is incomplete (no end record).');
    return { prog: new Uint16Array(bytes.buffer), used };
  }
  // Arduino builds start with the interrupt vector table, one 4-byte JMP per vector: 26 on the
  // ATmega328P, 57 on the ATmega2560. Returns the count (0 if the file does not start that way).
  function vectorCount(prog) {
    let n = 0;
    while (n < 60 && (prog[n * 2] & 0xfe0e) === 0x940c) n++;
    return n;
  }

  // ------------------------------------------------------------ chips
  // Arduino pin → [port letter, bit]
  function map328() {
    const m = {};
    for (let i = 0; i < 8; i++) m['D' + i] = ['D', i];
    for (let i = 0; i < 6; i++) m['D' + (8 + i)] = ['B', i];
    for (let i = 0; i < 6; i++) m['A' + i] = ['C', i];
    return m;
  }
  function mapMega() {
    const m = {};
    const list = 'E0 E1 E4 E5 G5 E3 H3 H4 H5 H6 B4 B5 B6 B7 J1 J0 H1 H0 D3 D2 D1 D0 A0 A1 A2 A3 A4 A5 A6 A7 C7 C6 C5 C4 C3 C2 C1 C0 D7 G2 G1 G0 L7 L6 L5 L4 L3 L2 L1 L0 B3 B2 B1 B0'.split(' ');
    list.forEach((pb, i) => { m['D' + i] = [pb[0], +pb[1]]; });
    for (let i = 0; i < 8; i++) { m['A' + i] = ['F', i]; m['A' + (8 + i)] = ['K', i]; }
    return m;
  }
  // I2C and SPI: the same registers on both chips, other interrupt vectors and pins
  const BUS = {
    328: { twi: 0x30, spi: 0x22, sda: 'A4', scl: 'A5', mosi: 'D11', miso: 'D12', sck: 'D13' },
    2560: { twi: 0x4e, spi: 0x30, sda: 'D20', scl: 'D21', mosi: 'D51', miso: 'D50', sck: 'D52' },
  };
  function chip(mega) {
    const X = WB.AVR8;
    if (!mega) {
      return {
        name: 'ATmega328P', vectors: 26, flash: 32768, sram: 2048, pins: map328(),
        ports: { B: X.portBConfig, C: X.portCConfig, D: X.portDConfig },
        timers: [X.timer0Config, X.timer1Config, X.timer2Config],
        usart: X.usart0Config, adc: X.adcConfig, bus: BUS[328],
        adcPins: { A0: 0, A1: 1, A2: 2, A3: 3, A4: 4, A5: 5, A6: 6, A7: 7 },
      };
    }
    // ATmega2560: the same registers for timers 0–2, USART0 and the ADC, other interrupt vectors
    // and compare-output pins
    const P = { A: X.portAConfig, B: X.portBConfig, C: X.portCConfig, D: X.portDConfig, E: X.portEConfig, F: X.portFConfig, G: X.portGConfig, H: X.portHConfig, J: X.portJConfig, K: X.portKConfig, L: X.portLConfig };
    const noPc = (c) => Object.assign({}, c, { pinChange: undefined, externalInterrupts: [] });
    const ports = {};
    for (const k in P) ports[k] = noPc(P[k]);
    // attachInterrupt(0) / (1) on pins 2 / 3 are INT4 / INT5 (PE4 / PE5)
    const INT = (index, iscOffset, interrupt) => ({ EICR: 0x6a, EIMSK: 0x3d, EIFR: 0x3c, index, iscOffset, interrupt });
    ports.E.externalInterrupts = [null, null, null, null, INT(4, 0, 0x0a), INT(5, 2, 0x0c)];
    const t0 = Object.assign({}, X.timer0Config, { compAInterrupt: 0x2a, compBInterrupt: 0x2c, ovfInterrupt: 0x2e, compPortA: P.B.PORT, compPinA: 7, compPortB: P.G.PORT, compPinB: 5, externalClockPort: P.D.PORT, externalClockPin: 7 });
    const C = { OCFC: 8, OCIEC: 8 }; // compare channel C (16-bit timers of the 2560)
    const t1 = Object.assign({}, X.timer1Config, C, { captureInterrupt: 0x20, compAInterrupt: 0x22, compBInterrupt: 0x24, compCInterrupt: 0x26, ovfInterrupt: 0x28, OCRC: 0x8c, compPortA: P.B.PORT, compPinA: 5, compPortB: P.B.PORT, compPinB: 6, compPortC: P.B.PORT, compPinC: 7, externalClockPort: P.D.PORT, externalClockPin: 6 });
    const t2 = Object.assign({}, X.timer2Config, { compAInterrupt: 0x1a, compBInterrupt: 0x1c, ovfInterrupt: 0x1e, compPortA: P.B.PORT, compPinA: 4, compPortB: P.H.PORT, compPinB: 6 });
    // timers 3, 4, 5: analogWrite on pins 5/2/3, 6/7/8 and 46/45/44; the Servo library uses timer 5
    const t16 = (base, timsk, tifr, vec, port, clkPin) => Object.assign({}, X.timer1Config, C, {
      captureInterrupt: vec, compAInterrupt: vec + 2, compBInterrupt: vec + 4, compCInterrupt: vec + 6, ovfInterrupt: vec + 8,
      TIFR: tifr, TIMSK: timsk, TCCRA: base, TCCRB: base + 1, TCCRC: base + 2, TCNT: base + 4, ICR: base + 6, OCRA: base + 8, OCRB: base + 10, OCRC: base + 12,
      compPortA: port.PORT, compPinA: 3, compPortB: port.PORT, compPinB: 4, compPortC: port.PORT, compPinC: 5, externalClockPort: port.PORT, externalClockPin: clkPin,
    });
    const t3 = t16(0x90, 0x71, 0x38, 0x3e, P.E, 6), t4 = t16(0xa0, 0x72, 0x39, 0x52, P.H, 7), t5 = t16(0x120, 0x73, 0x3a, 0x5c, P.L, 2);
    const SE = X.ADCMuxInputType.SingleEnded, R = X.ADCReference;
    const mux = { 0x1e: { type: X.ADCMuxInputType.Constant, voltage: 1.1 }, 0x1f: { type: X.ADCMuxInputType.Constant, voltage: 0 } };
    for (let i = 0; i < 8; i++) { mux[i] = { type: SE, channel: i }; mux[0x20 + i] = { type: SE, channel: 8 + i }; }
    const adc = Object.assign({}, X.adcConfig, { adcInterrupt: 0x3a, numChannels: 16, muxInputMask: 0x3f, muxChannels: mux, adcReferences: [R.AREF, R.AVCC, R.Internal1V1, R.Internal2V56] });
    const adcPins = {};
    for (let i = 0; i < 16; i++) adcPins['A' + i] = i;
    return {
      // avr8js puts SRAM after 0x100 bytes of registers; the 2560 has 0x200 (extended I/O), RAMEND 0x21FF
      name: 'ATmega2560', vectors: 57, flash: 262144, sram: 8192 + 0x100, pins: mapMega(), ports,
      timers: [t0, t1, t2, t3, t4, t5],
      usart: Object.assign({}, X.usart0Config, { rxCompleteInterrupt: 0x32, dataRegisterEmptyInterrupt: 0x34, txCompleteInterrupt: 0x36 }),
      adc, adcPins, bus: BUS[2560],
    };
  }

  // ------------------------------------------------------------ I2C devices
  // The LCD's I2C backpack: a PCF8574 (8 output bits: P0 RS, P1 RW, P2 E, P3 backlight, P4–P7 data)
  // in front of an HD44780 controller. Works on the state the LCD part draws (sim.lcd[id]).
  class LcdBackpack {
    constructor(st) {
      this.st = st;
      this.out = 0xff;     // the PCF8574 starts with all outputs high (backlight on)
      this.four = false;   // the HD44780 starts in 8-bit mode
      this.high = null;    // first half of a 4-bit transfer
      this.addr = 0;       // display RAM address (second line from 0x40)
      this.cg = null;      // character RAM address while custom characters are written
    }
    write(v) {
      const fell = this.out & 4 && !(v & 4), was = this.out;
      this.out = v;
      this.st.bl = !!(v & 8);
      if (!fell || was & 2) return; // data is taken when E falls (RW low)
      const rs = was & 1, n = was & 0xf0;
      if (!this.four) { this.exec(rs, n); return; } // D0–D3 are not connected
      if (this.high === null) { this.high = n; return; }
      const b = this.high | (n >> 4);
      this.high = null;
      this.exec(rs, b);
    }
    read() { return this.out; }
    go(a) { this.addr = a & 0x7f; this.cg = null; this.st.cy = a & 0x40 ? 1 : 0; this.st.cx = (a & 0x3f) % 40; }
    step(d) { // next address: 0x27 continues at 0x40 and 0x67 at 0x00
      const st = this.st;
      let x = st.cx + d, y = st.cy;
      if (x > 39) { x = 0; y ^= 1; } else if (x < 0) { x = 39; y ^= 1; }
      this.go((y ? 0x40 : 0) | x);
    }
    exec(rs, b) {
      const st = this.st, dir = st.ltr ? 1 : -1;
      if (rs) {
        if (this.cg !== null) {
          const n = this.cg >> 3, rows = (st.custom[n] || new Array(8).fill(0)).slice();
          rows[this.cg & 7] = b & 31;
          st.custom[n] = rows;
          this.cg = (this.cg + dir) & 63;
          return;
        }
        st.buf[st.cy][st.cx] = b < 16 ? b & 7 : b; // codes 8–15 repeat the 8 custom characters
        this.step(dir);
        if (st.auto) st.shift += dir;
      } else if (b & 0x80) this.go(b);
      else if (b & 0x40) this.cg = b & 63;
      else if (b & 0x20) { this.four = !(b & 0x10); this.high = null; }
      else if (b & 0x10) { const d = b & 4 ? 1 : -1; if (b & 8) st.shift -= d; else this.step(d); }
      else if (b & 8) { st.disp = !!(b & 4); st.cur = !!(b & 2); st.blink = !!(b & 1); }
      else if (b & 4) { st.ltr = !!(b & 2); st.auto = !!(b & 1); }
      else if (b & 2) { this.go(0); st.shift = 0; }
      else if (b & 1) { for (const r of st.buf) r.fill(32); this.go(0); st.shift = 0; st.ltr = true; }
    }
  }
  const LCD_ADDR = 0x27;

  // ------------------------------------------------------------ runner
  // Takes the place of WB.Runtime while the simulation runs (same methods the app calls).
  class AvrRunner {
    constructor(app, board, spec, hexText, source) {
      if (!WB.AVR8) throw new Error('The AVR emulator (avr8js) did not load.');
      this.app = app; this.board = board; this.spec = spec; this.source = source || 'firmware';
      this.chip = chip(spec.layout === 'mega');
      const { prog } = parseHex(hexText, this.chip.flash);
      const vec = vectorCount(prog), other = spec.layout === 'mega' ? 'an ATmega328P (Arduino UNO R3 or Nano)' : 'an ATmega2560 (Arduino Mega 2560)';
      if ((this.chip.vectors === 57 && vec >= 26 && vec < 57) || (this.chip.vectors === 26 && vec >= 57)) {
        throw new Error(`This firmware was built for ${other}, not for the ${spec.label} (${this.chip.name}). Choose the right board in the Arduino IDE (Tools → Board) and export the .hex again.`);
      }
      const X = WB.AVR8;
      const cpu = (this.cpu = new X.CPU(prog, this.chip.sram));
      this.ports = {};
      for (const k in this.chip.ports) this.ports[k] = new X.AVRIOPort(cpu, this.chip.ports[k]);
      this.timers = this.chip.timers.map((c) => new X.AVRTimer(cpu, c));
      this.usart = new X.AVRUSART(cpu, this.chip.usart, F);
      this.adc = new X.AVRADC(cpu, this.chip.adc);
      this.adc.avcc = this.adc.aref = spec.vcc || 5;
      this.usart.onByteTransmit = (b) => { if (b !== 13) app.serialOut(String.fromCharCode(b)); }; // println ends lines with CR LF: the Serial Monitor takes LF
      this.setupI2C();
      this.setupSPI();
      this.rx = [];
      this.warned = new Set();
      this.running = true;
      this.started = false;
      this.speed = 1;
      // the board's pins this chip drives, and per pin its port and a waveform tracker
      this.pins = [];
      for (const [name, [port, bit]] of Object.entries(this.chip.pins)) {
        if (!this.ports[port] || !WB.worldPin(board, name)) continue;
        this.pins.push({ name, port, bit, level: 0, last: 0, high: 0, toggles: 0, first: 0, edge: 0, prev: 0, fast: null, rise: 0, period: 0, servoUs: 0, servoAt: 0, ov: null });
      }
      const pin = (n) => this.pins.find((p) => p.name === n) || null, bus = this.chip.bus;
      this.sda = pin(bus.sda); this.scl = pin(bus.scl);
      this.mosi = pin(bus.mosi); this.miso = pin(bus.miso); this.sck = pin(bus.sck);
      const byPort = {};
      for (const p of this.pins) (byPort[p.port] = byPort[p.port] || []).push(p);
      for (const k in byPort) {
        const list = byPort[k];
        const port = this.ports[k], S = X.PinState;
        port.addListener((value) => {
          const now = this.cpu.cycles;
          let input = false;
          for (const p of list) {
            // a pin the firmware just made an input (or gave a pull-up) reads the circuit at once
            const ps = port.pinState(p.bit);
            if ((ps === S.Input || ps === S.InputPullUp) && p.inState !== ps) input = true;
            p.inState = ps === S.Input || ps === S.InputPullUp ? ps : null;
            const lv = (value >> p.bit) & 1;
            if (lv === p.level) continue;
            if (p.level) p.high += now - p.last;
            if (!p.toggles) p.first = now;
            p.level = lv; p.last = now; p.prev = p.edge; p.edge = now; p.toggles++;
            // servo signal: a 0.4–2.7 ms pulse every 10–40 ms (the Servo library: 544–2400 µs, 20 ms)
            if (lv) { p.period = p.rise ? now - p.rise : 0; p.rise = now; }
            else if (p.rise) {
              const us = (now - p.rise) / 16;
              if (us >= 400 && us <= 2700 && (!p.period || (p.period >= 160000 && p.period <= 640000))) { p.servoUs = us; p.servoAt = now; }
            }
          }
          this.changed = true;
          if (input) { this.syncPins(); this.applyInputs(); }
          // chips that react to clock edges (74HC595): every edge must reach the circuit
          if (this.app.clocked) { this.syncPins(); this.app.ensureSolved(); this.applyInputs(); }
        });
      }
      this.winStart = 0;
      this.servos = {}; // pin name → {pin, angle}, shared with sim.servos (what the servo parts read)
      this.analogPins = Object.entries(this.chip.adcPins).filter(([n]) => WB.worldPin(board, n));
    }
    millis() { return (this.cpu.cycles / F) * 1000; }
    // the logic analyzer stamps edges with the chip's own time (never "straight after the last call")
    get lastYield() { return NaN; }
    get exactTime() { return true; }
    after(cycles, fn) { this.cpu.addClockEvent(fn, Math.max(1, Math.round(cycles))); }
    // a bus edge that the circuit must see now
    edges(set) {
      for (const [p, v] of set) if (p) p.ov = v;
      this.syncPins();
      this.app.ensureSolved();
      this.applyInputs();
    }

    // ---------------- I2C: the Wire library's hardware (TWI) as bus master
    setupI2C() {
      const X = WB.AVR8, twi = (this.twi = new X.AVRTWI(this.cpu, Object.assign({}, X.twiConfig, { twiInterrupt: this.chip.bus.twi }), F));
      this.backpacks = new Map(); // LCD part id → LcdBackpack (keeps its state between messages)
      this.talking = [];          // the devices that answered to the current address
      this.nack = { addr: -1, n: 0 };
      twi.eventHandler = {
        start: () => this.i2cWave('start', 0, () => twi.completeStart()),
        stop: () => { this.talking = []; this.i2cWave('stop', 0, () => twi.completeStop()); },
        connectToSlave: (addr, write) => {
          this.talking = this.i2cFind(addr);
          const ok = this.talking.length > 0;
          this.i2cNack(addr, ok);
          this.i2cWave('byte', (((addr << 1) | (write ? 0 : 1)) << 1) | (ok ? 0 : 1), () => twi.completeConnect(ok));
        },
        writeByte: (v) => this.i2cWave('byte', (v << 1) | (this.talking.length ? 0 : 1), () => {
          for (const d of this.talking) d.write(v);
          this.lcdChanged = true;
          twi.completeWrite(this.talking.length > 0);
        }),
        readByte: (ack) => {
          const v = this.talking.reduce((a, d) => a & d.read(), 0xff); // open drain: a 0 wins
          this.i2cWave('byte', (v << 1) | (ack ? 0 : 1), () => twi.completeRead(v));
        },
      };
    }
    i2cFind(addr) {
      if (addr !== LCD_ADDR) return [];
      const app = this.app, lcds = app.i2cDevices('lcd', { vcc: 'VCC', vmin: 4, pred: (p) => p.props.iface === 'i2c' });
      return lcds.map((p) => {
        let d = this.backpacks.get(p.id);
        if (!d) {
          const st = (app.sim.lcd[p.id] = { buf: [new Array(40).fill(32), new Array(40).fill(32)], cx: 0, cy: 0, disp: false, cur: false, blink: false, shift: 0, custom: {}, bl: true, ltr: true, auto: false });
          this.backpacks.set(p.id, (d = new LcdBackpack(st)));
        }
        return d;
      });
    }
    // Nothing answered: say so once the sketch keeps trying the same address (an I2C scanner,
    // which tries each address once, gets no message).
    i2cNack(addr, ok) {
      const k = this.nack;
      if (ok || k.addr !== addr) { k.addr = ok ? -1 : addr; k.n = ok ? 0 : 1; return; }
      if (++k.n !== 4) return;
      const hex = '0x' + addr.toString(16).toUpperCase().padStart(2, '0'), b = this.chip.bus;
      this.warnOnce('i2c:' + addr, `I2C: no device answers at address ${hex}. ` + ((addr >= 0x20 && addr <= 0x27) || (addr >= 0x38 && addr <= 0x3f) // the usual LCD backpack addresses
        ? `The LCD 16×2 answers at 0x27: set its Interface to I2C and wire GND, VCC (5 V), SDA (${b.sda}) and SCL (${b.scl}).`
        : 'In Real ATmega mode the I2C part you can use is the LCD 16×2 with the I2C backpack (address 0x27); Modulino modules need the quick simulation.'));
    }
    // Takes the bus time of one step, then calls done(). With a logic analyzer on SDA or SCL the
    // two lines also switch in the circuit. bits = 8 data bits and the acknowledge bit.
    i2cWave(kind, bits, done) {
      const half = F / this.twi.sclFrequency / 2;
      if (!this.sda || !this.scl || !this.i2cWatched()) { this.after(half * (kind === 'byte' ? 18 : 2), done); return; }
      const A = this.sda, C = this.scl, seq = [];
      if (kind === 'start') seq.push([[A, 1]], [[C, 1]], [[A, 0]], [[C, 0]]);
      else if (kind === 'stop') seq.push([[A, 0]], [[C, 1]], [[A, 1]]);
      else for (let i = 8; i >= 0; i--) seq.push([[A, (bits >> i) & 1]], [[C, 1]], [[C, 0]]);
      // SDA changes a quarter bit after SCL falls; SCL is high for half a bit
      const gap = kind === 'byte' ? [half / 2, half / 2, half] : [half / 2];
      let i = 0;
      const next = () => {
        if (i === seq.length) {
          if (kind === 'stop') { A.ov = C.ov = null; this.changed = true; } // released: the pull-ups hold both lines high
          done();
          return;
        }
        this.after(gap[i % gap.length], () => { this.edges(seq[i++]); next(); });
      };
      next();
    }
    i2cWatched() {
      const app = this.app, topo = app.getTopo();
      if (this.watchTopo !== topo) {
        this.watchTopo = topo;
        const nodes = [this.sda, this.scl].map((p) => topo.nodeOf.get(this.board.id + ':' + p.name));
        this.watched = app.project.parts.some((p) => p.type === 'logicanalyzer' && [1, 2, 3, 4, 5, 6, 7, 8].some((c) => { const n = topo.nodeOf.get(p.id + ':CH' + c); return n !== undefined && nodes.includes(n); }));
      }
      return this.watched;
    }

    // ---------------- SPI as bus master: MOSI and SCK switch in the circuit, MISO is read from it
    setupSPI() {
      const X = WB.AVR8, cpu = this.cpu, cfg = Object.assign({}, X.spiConfig, { spiInterrupt: this.chip.bus.spi });
      const spi = (this.spi = new X.AVRSPI(cpu, cfg, F));
      // switching SPI on gives SCK (idle level: CPOL) and MOSI to the SPI hardware; off gives them back
      const hook = cpu.writeHooks[cfg.SPCR];
      cpu.writeHooks[cfg.SPCR] = (value, old, addr, mask) => {
        const r = hook(value, old, addr, mask);
        const on = (value & 0x50) === 0x50;
        if (this.sck && this.mosi) {
          const sck = on ? (value >> 3) & 1 : null, mosi = on ? (this.mosi.ov === null ? 0 : this.mosi.ov) : null;
          if (this.sck.ov !== sck || this.mosi.ov !== mosi) {
            this.sck.ov = sck; this.mosi.ov = mosi; this.changed = true;
            if (this.app.clocked) this.edges([]);
          }
        }
        return r;
      };
      spi.onByte = (byte) => {
        const misoBit = () => {
          if (!this.miso) return 1;
          return (cpu.data[this.chip.ports[this.miso.port].PIN] >> this.miso.bit) & 1;
        };
        const total = spi.transferCycles;
        if (!spi.isMaster) return; // a slave waits for a clock that never comes
        if (!this.app.clocked || !this.sck || !this.mosi) { // nothing in the circuit follows single bits
          this.after(total, () => spi.completeTransfer(misoBit() ? 0xff : 0));
          return;
        }
        const lsb = spi.dataOrder === 'lsbFirst', ctl = cpu.data[cfg.SPCR], idle = (ctl >> 3) & 1, late = (ctl >> 2) & 1;
        const half = total / 16;
        let i = 0, got = 0;
        const out = () => [this.mosi, (byte >> (lsb ? i : 7 - i)) & 1];
        const sample = () => { got |= misoBit() << (lsb ? i : 7 - i); };
        // CPHA 0: data is set up first and read on the first clock edge; CPHA 1: set on the first, read on the second
        const bit = () => {
          this.edges(late ? [out(), [this.sck, idle ^ 1]] : [out()]);
          this.after(half, () => {
            sample();
            this.edges([[this.sck, late ? idle : idle ^ 1]]);
            this.after(half, () => {
              if (!late) this.edges([[this.sck, idle]]);
              if (++i < 8) bit(); else spi.completeTransfer(got);
            });
          });
        };
        bit();
      };
    }
    warnOnce(key, msg) { if (this.warned.has(key)) return; this.warned.add(key); this.app.log(msg, 'warn'); }
    start() {
      this.started = true;
      this.app.sketchStarts(); // the circuit now follows the chip's clock, from its start
      this.applyInputs();
      this.lastWall = performance.now();
      this.timer = setInterval(() => this.step(), 4);
    }
    stop() { this.running = false; clearInterval(this.timer); }
    // the Serial Monitor's Send
    serialInput(text) { for (const ch of String(text)) this.rx.push(ch.charCodeAt(0) & 0xff); }
    // called by the app after every circuit solve: inputs and the ADC read the new voltages
    onSolved() { this.applyInputs(); }

    step() {
      if (!this.running) return;
      this.app.catchUp(); // on a slow computer: the ADC reads the present, not the last frame
      const t0 = performance.now();
      const dt = Math.min(50, t0 - this.lastWall);
      this.lastWall = t0;
      const cpu = this.cpu, X = WB.AVR8, avrInstruction = X.avrInstruction;
      const target = cpu.cycles + dt * (F / 1000);
      try {
        while (cpu.cycles < target && performance.now() - t0 < BUDGET) {
          const end = Math.min(target, cpu.cycles + SLICE);
          while (cpu.cycles < end) { avrInstruction(cpu); cpu.tick(); }
          if (this.rx.length && !this.usart.rxBusy) this.usart.writeByte(this.rx.shift());
          if (cpu.cycles - this.winStart >= WIN) this.measure();
          if (this.changed) this.syncPins();
        }
        if (this.lcdChanged) { this.lcdChanged = false; this.app.markDirty(); } // redraw the LCD, once per step
      } catch (e) {
        this.running = false; clearInterval(this.timer);
        this.app.log(`✗ The emulated ${this.chip.name} stopped: ${e && e.message ? e.message : e}`, 'error');
        return;
      }
      // how fast the emulation keeps up (shown once if it falls well behind)
      const done = (cpu.cycles - (target - dt * (F / 1000))) / (dt * (F / 1000) || 1);
      this.speed = 0.9 * this.speed + 0.1 * Math.min(1, done);
      if (this.speed < 0.6 && performance.now() - this.app.sim.t0 > 3000) this.warnOnce('slow', this.watched ? `The logic analyzer follows every edge on the I2C bus, so the board runs in slow motion (about ${Math.max(1, Math.round(this.speed * 100))} % of real time). The times it shows are the chip's own, so they stay correct.` : `This computer emulates the ${this.chip.name} at about ${Math.round(this.speed * 100)} % of real time: millis(), delay() and PWM run in slow motion (the timing inside the chip stays correct).`);
    }
    // end of a 20 ms window: pins that toggled at least twice per period count as a waveform
    measure() {
      const now = this.cpu.cycles, win = now - this.winStart;
      for (const p of this.pins) {
        if (p.level) p.high += now - p.last;
        p.last = now;
        // frequency from the first to the last edge in the window (whole periods only)
        // (an even number of edge-to-edge intervals, so uneven PWM halves do not skew it)
        const n = (p.toggles - 1) & ~1, end = n === p.toggles - 1 ? p.edge : p.prev;
        const fast = p.toggles >= 4 ? { duty: p.high / win, freq: (n / 2) * (F / Math.max(1, end - p.first)) } : null;
        if ((fast === null) !== (p.fast === null) || (fast && (Math.abs(fast.duty - p.fast.duty) > 0.004 || Math.abs(fast.freq - p.fast.freq) > fast.freq * 0.02))) this.changed = true;
        p.fast = fast;
        p.high = 0; p.toggles = 0;
      }
      this.winStart = now;
    }
    // A pin the sketch itself switches quickly (a stepper's coils, a clock) is not PWM. Where the circuit
    // follows every edge it gets the real level, not the average; PWM from a timer and tone() (timer 2's
    // interrupt switches the pin) are averaged as always.
    bySketch(p) {
      if (!this.app.clocked || !((this.ports[p.port].overrideMask >> p.bit) & 1)) return false;
      const d = this.cpu.data, div = [0, 1, 8, 32, 64, 128, 256, 1024][d[0xb1] & 7]; // TCCR2B, OCR2A, TIMSK2
      const tone = d[0x70] & 2 && div ? F / (2 * div * (d[0xb3] + 1)) : 0;
      return !(tone && Math.abs(p.fast.freq - tone) < tone * 0.05);
    }
    // port state → the board's pins in the circuit
    syncPins() {
      this.app.catchUp();
      this.changed = false;
      const S = WB.AVR8.PinState, sim = this.app.sim;
      if (!sim) return;
      let dirty = false;
      for (const p of this.pins) {
        let ps = this.ports[p.port].pinState(p.bit);
        if (p.ov !== null) {
          if (p === this.sda || p === this.scl) ps = p.ov ? S.InputPullUp : S.Low; // I2C: pulled up, or driven low
          else if (ps === S.Low || ps === S.High) ps = p.ov ? S.High : S.Low;      // SPI: only pins set as outputs
        }
        const out = ps === S.Low || ps === S.High;
        const mode = out ? 'OUTPUT' : ps === S.InputPullUp ? 'INPUT_PULLUP' : 'INPUT';
        let value = ps === S.High ? 1 : 0, duty = null, tone = null;
        if (out && p.fast && p.ov === null && !this.bySketch(p)) {
          value = 1;
          duty = Math.round(p.fast.duty * 1000) / 1000;
          tone = Math.round(p.fast.freq);
          if (duty <= 0.001) { duty = null; value = 0; } else if (duty >= 0.999) duty = null;
        }
        const st = sim.pins[p.name];
        if (st && st.mode === mode && st.value === value && st.duty === duty && st.tone === tone) continue;
        if (!st && mode === 'INPUT') continue; // untouched pins stay out of the circuit
        sim.pins[p.name] = { mode, value, duty, tone, explicit: true };
        dirty = true;
      }
      // servos: the angle from the latest pulse (a servo keeps its position when the pulses stop)
      for (const p of this.pins) {
        if (!p.servoUs) continue;
        const angle = Math.round(WB.clamp(((p.servoUs - 544) * 180) / (2400 - 544), 0, 180) * 10) / 10;
        let s = this.servos[p.name];
        if (!s) { s = this.servos[p.name] = { pin: p.name, angle }; sim.servos.push(s); dirty = true; }
        else if (Math.abs(s.angle - angle) >= 0.5) { s.angle = angle; dirty = true; }
      }
      if (dirty) this.app.markDirty();
    }
    // solved voltages → input pins and the ADC
    applyInputs() {
      const app = this.app;
      if (!app.sim) return;
      const vcc = this.spec.vcc || 5;
      for (const p of this.pins) {
        const st = app.sim.pins[p.name];
        if (st && st.mode === 'OUTPUT') continue;
        const r = app.pinReading(p.name);
        const lv = r.floating ? (st && st.mode === 'INPUT_PULLUP' ? 1 : Math.random() < 0.5 ? 1 : 0) : r.v > vcc / 2 ? 1 : 0;
        this.ports[p.port].setPin(p.bit, !!lv);
      }
      for (const [name, ch] of this.analogPins) {
        const r = app.pinReading(name, true);
        this.adc.channelValues[ch] = r.floating ? Math.random() * vcc * 0.3 + vcc * 0.25 : Math.max(0, Math.min(vcc, r.v));
      }
    }
  }

  WB.Avr = { parseHex, vectorCount, AvrRunner, supports: (spec) => !!(spec && spec.avr) };
})(window.WB);
