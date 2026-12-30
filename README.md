# JumperCraft 1.8

*Formerly called Wirebench (renamed in 1.0.0-beta.2, because that name was already in use).*

A free, offline breadboard designer and electronics simulator. Inspired by the breadboard view in tools like Fritzing, with built-in simulation for the **Arduino UNO Q** and similar boards, and bench instruments (multimeter, oscilloscope, data plotter, Bode plotter, logic analyzer, function generator, power supply) for analog circuits with or without a microcontroller.

![JumperCraft in the dark theme: an Arduino UNO Q fading an LED on a breadboard, with a multimeter and an oscilloscope showing the PWM signal while the simulation runs](site/img/measure.webp)

## Run it

**In a browser, nothing to install:** open **https://isboonto.github.io/jumpercraft/app/** (the website, **https://isboonto.github.io/jumpercraft/**, has an *Open in your browser* button). The site is rebuilt by `.github/workflows/pages.yml` on every push to `main` that changes it: the landing page from the `site` folder, the app from the `web` folder. Run `node serve.js --site` to preview the same layout at http://localhost:8081.

**Windows installer:** download it from the [Releases page](https://github.com/isboonto/jumpercraft/releases) — the current release is **1.8.3**. Take `JumperCraft_1.8.3_x64-setup.exe` (or the `.msi`). The installers are not code-signed yet, so Windows SmartScreen may warn: choose *More info → Run anyway*. You can also build the installer yourself with `.\build.ps1 -Installer`.

**Desktop app (Windows, native Rust):** run `target\release\jumpercraft.exe`. To build it yourself:

```powershell
.\build.ps1
```

This needs Rust (rustup) and the Microsoft Edge WebView2 runtime, which comes with Windows 11. Add `-Installer` to also produce `.msi`/`.exe` installers (that requires `cargo install tauri-cli --version "^2"` first).

**In a browser:** run `node serve.js`, then open http://localhost:8080. You can also open `web/index.html` directly, but then the JavaScript fallback solver is used, because browsers block loading the WebAssembly module from `file://`.

Your work is autosaved. **Save** / **Open** keep projects as **JumperCraft project files (`.wbproj`)**, named after your project. In the desktop app these use native Windows file dialogs, and the installer registers `.wbproj` with Windows, so double-clicking a project file opens it in JumperCraft. Older `.json` projects still open.

A `.wbproj` file is readable JSON with a header (`"format": "wirebench-project"`, `formatVersion` (3 since 2.0, 2 in 1.x), the JumperCraft version that saved it, the save date, title and board), then one line per part and per wire, and the sketch — so projects work well in Git.

## Architecture

| Layer | Language | Where |
|---|---|---|
| Desktop shell: window, native Open/Save dialogs | Rust (Tauri 2) | `src-tauri/` |
| Circuit solver (nodal analysis, LEDs, PWM, floating-pin detection, time-domain simulation of capacitors, inductors and AC sources, zener diodes) | Rust, compiled to WebAssembly for the UI and linked natively in the app | `crates/wb-core/` |
| Editor UI, part graphics, Arduino sketch runner | JavaScript/HTML | `web/` |

The solver runs as WebAssembly because the sketch runner needs answers *synchronously* (for example, `digitalRead()` must return immediately), and calls from the UI to the Rust process are asynchronous. If the WebAssembly module can't load, a JavaScript copy of the solver is used. Both give identical results on all examples. Run `cargo test -p wb-core` for the solver tests.

New to JumperCraft? Open **Help → Getting started** (or press **F1**) in the app. The Help menu also covers shortcuts, the parts and boards list, supported Arduino functions and libraries, and troubleshooting. The app is in English or Thai: **File → Language · ภาษา** (the translation is in `web/js/lang-th.js`).

## What it does

**Schematic editor**
- Build the same circuit with symbols in the **Schematic** tab, next to **Breadboard**. The parts list has **Devices** and **Symbols** tabs that switch along with it.
- Wires go round the symbols and follow them when they move. When the Breadboard tab opens, connections made in the schematic become jumper wires there, routed at right angles around the parts. Connections made on the breadboard show in the schematic as dashed lines (**Wire all** draws them). The simulation uses both.

**Breadboard editor**
- Drag parts from the left panel onto the canvas, or click a part to add it.
- Click a pin or hole to start a wire, then click another pin to finish it. Clicking empty space adds bend points. You can also drag from pin to pin.
- Part legs that sit in breadboard holes connect automatically. Connected holes turn green.
- Hover any pin to highlight everything on the same net. While simulating, hovering also shows the voltage, like a multimeter probe.
- Rotate (**R**), delete (**Del**), duplicate (**Ctrl+D**), undo/redo (**Ctrl+Z/Y**), and box-select (**Shift+drag**).
- Double-click a wire to add a bend. Drag the handles to move bends or re-attach wire ends. Choose **File → New wires → Curved** for smooth, Fritzing-style curved wires that you bend by dragging them (straight, auto-routed wires are the default).
- Export the breadboard as PNG or SVG, the sketch as `.ino`, a **schematic diagram** (A4/A3 sheet with standard symbols and routed wires — or net labels — plus parts list and title block, as SVG or PNG), a **SPICE netlist for LTspice** (`.cir`, same component models as the simulator plus BJT / MOSFET / op-amp models), a **netlist and parts list**, or a **bill of materials** (`.csv`, quantities per part and value, for a spreadsheet or an order).
- **Share as a link** (File menu): the whole project is packed into the link itself (compressed, nothing is uploaded). Whoever opens it gets their own copy in the web version.
- **Print** (File → Print…, Ctrl+P) the breadboard view, schematic, instrument screens, sketch and parts list — or save them as a PDF for a lab report.
- Three themes from **File → Theme**: Default (slate panels, light canvas), Light and Dark.
- Hide the code panel with the **&lt;/&gt; Code** button (**Ctrl+B**) and the parts panel with **◧ Parts** (**Ctrl+Shift+B**), or collapse single sections (Parts, Inspector, Sketch, Serial Monitor) with the ▾ in their headers. Click a category name in the parts list (e.g. Passive) to hide or show its parts; ⇕ collapses or expands them all.

**Boards**

| Board | Logic | Extras simulated |
|---|---|---|
| Arduino UNO Q | 3.3 V | 13×8 LED matrix, `Monitor`, `Bridge` (stub) |
| Arduino UNO R4 WiFi | 5 V | 12×8 LED matrix |
| Arduino UNO R4 Minima | 5 V | |
| Arduino UNO R3 | 5 V | |
| Arduino Nano | 5 V | plugs straight into the breadboard |
| Arduino Mega 2560 | 5 V | 54 digital pins (D0–D53, 15 PWM), A0–A15 (= pins 54–69), `Serial1`–`Serial3`, interrupts 0–5 on pins 2, 3, 21, 20, 19, 18 |
| CYD — ESP32 Cheap Yellow Display (ESP32-2432S028R) | 3.3 V | 320×240 touch screen (TFT_eSPI, XPT2046_Touchscreen), RGB LED, light sensor, BOOT button, speaker, ESP32 `ledc` PWM and 12-bit ADC |
| CYD 7" — ESP32-S3 (ESP32-8048S070C) | 3.3 V | 800×480 capacitive touch screen (Arduino_GFX, TAMC_GT911), backlight on GPIO2, BOOT button |
| ESP32 DevKit V1 (30 pins) | 3.3 V | blue LED on GPIO2, BOOT button, input-only GPIO34–39, `ledc` PWM, 12-bit ADC; too wide for one breadboard, like the real one |
| ESP32 DevKitC V4 (38 pins) | 3.3 V | ESP32-WROOM-32 like the V1, no user LED, flash pins GPIO6–11 refused, DAC on GPIO25/26 |
| ESP32-S3-DevKitC-1 (44 pins) | 3.3 V | RGB LED on GPIO48 (`rgbLedWrite`, `RGB_BUILTIN`, NeoPixel), ADC on GPIO1–20, no DAC |
| ESP32-C3 SuperMini | 3.3 V | RISC-V, blue LED on GPIO8 (active LOW), BOOT on GPIO9, plugs across the breadboard gap |
| Seeed XIAO ESP32-C3 | 3.3 V | pins named D0–D10 as on the board, A0–A3, no user LED |
| Raspberry Pi Pico (RP2040) | 3.3 V | Arduino-Pico core: GP0–GP28, ADC on GP26–28 (A0–A2), LED on GP25, `Serial1` on GP0/GP1, `Wire` on GP4/GP5; plugs across the breadboard gap |

**Instruments**
- **Multimeter:** click a mode on the dial to select it; DC and AC (rms) voltage and current, and resistance.
- **2-channel oscilloscope:** clickable front panel with time/div (10 µs to 1 s), per-channel volts/div (10 mV to 200 V), DC/AC coupling, position and INV, AUTO (autoset), and X-Y mode; edge trigger; average or AC rms / peak-to-peak / frequency readouts.
- **4-channel oscilloscope** (new in 1.1): the same front panel with CH1–CH4 and a trigger-channel selector — for example the three phases of a three-phase supply plus a current.
- **Data plotter:** records up to four voltages (each between a + and a − probe) over the whole run, set by the toolbar's simulation time (⏱ Run for); double-click the part to open the floating Plotter window: the graph has a readout under the pointer, time markers (Δt, frequency) and value markers (ΔV), zoom, pan and auto scale; it saves the graph as PNG and the data as CSV, and runs the simulation again (↻).
- **Bode plotter:** OUT drives the circuit with a small sine, IN measures the output; SWEEP measures gain (dB) and phase from 1 Hz to 1 MHz (stepped-sine through the full simulator, so op-amps and transistors work too) and marks the −3 dB points. SPICE export turns it into a `.ac` analysis.
- **8-channel logic analyzer:** timing diagrams of digital signals with an edge trigger; records every edge of fast sequences such as `shiftOut()` (about 4 µs per Arduino call, as on a real UNO), shows PWM, and reads out frequencies.
- **Function generator** (new in 0.3): sine, square, triangle or sawtooth, 0.1 Hz–1 MHz, amplitude and DC offset, 50 Ω output; clickable front panel (waveform keys, frequency ÷10/−/+/×10, amplitude, offset, OUTPUT ON/OFF).
- **Dual power supply** (new in 0.5.1): two independent 0–30 V channels with current limits, or tracking mode for a ± supply. **DC sweep** (new in 1.0.0-beta.1): the **SWP** button makes a channel ramp from a start voltage to its set voltage (or up and down) over a sweep time — with the scope in X-Y mode this draws I–V curves.
- **DC power supply** (new in 0.3): 0–30 V with an adjustable current limit (CV/CC), set with front-panel buttons.

**AC power and three-phase circuits** (new in 1.1, Parts → AC power): single- and three-phase AC sources (230 V / 400 V, 50 Hz by default), loads rated in watts and power factor (lagging, leading or unity), single- and three-phase induction motors, a power-factor-correction capacitor, star (Y) and delta (Δ) three-phase loads (balanced or unbalanced), an ideal transformer and a current probe; a **power meter** (P, Q, S, PF, V, I), a **three-phase power analyzer** (per phase and totals, line voltages, neutral current, two-wattmeter method) and a **phasor diagram** (four voltages or currents as arrows). Examples show power-factor correction, star and delta loads, the two-wattmeter method and a transformer.

The function generator's COM and the scope's GND are earthed like real bench instruments, so they are always connected together (and to the board's GND).

**Parts** (about 90, grouped in collapsible categories):
- *Output:* LED (6 colors), RGB LED, piezo buzzer (with sound), micro servo, DC motor, hobby gearmotor, vibration motor, light bulb, 5 V relay (SPDT).
- *Displays:* 7-segment display (common cathode/anode), 10-LED bar graph, LCD 16×2 (parallel or I2C backpack), Nextion 7" touch display (screen layout + real Nextion serial instructions and touch events), NeoPixel strip / ring (12, 16, 24) / jewel / single.
- *Input:* pushbutton, slide switch, potentiometer, slide potentiometer, 4×4 keypad, DIP switch (4/6/8), IR remote.
- *Sensors:* photoresistor, TMP36, PIR, HC-SR04 and 3-pin ultrasonic, soil moisture, tilt switch, IR receiver, photodiode, ambient light sensor (phototransistor), flex sensor, force sensor (FSR), gas sensor.
- *Passive:* resistor (color bands), trimmer potentiometer, ceramic and electrolytic capacitors, diodes (1N4148, 1N4001, Schottky), zener diodes (3.3–12 V), inductors (10 µH – 1 H).
- *Semiconductors:* NPN (2N2222, 2N3904, 2N4401, BC547, BC337, BD139, TIP31C, TIP41C) and PNP (2N3906, 2N2907, 2N4403, BC557, BC327, BD140, TIP32C, TIP42C) transistors, TIP120 Darlington, N-channel (IRLZ44N, IRF520, IRF540N, IRFZ44N, 2N7000, BS170) and P-channel (IRF9540N, IRF4905, BS250) MOSFETs, thyristors (C106, BT151), TRIACs (BT136, BTA16), voltage regulators (7805–7815, 78L05, 78L12, 7905–7915, LM1117-3.3, LM317), TL431, 4N35 optocoupler.
- *ICs:* 555 timer, op-amps (LM741, TL081, LM358, TL072, NE5532, MCP6002, LM324), comparators (LM393, LM339, LM311), 74HC00/02/04/08/14/32/86 logic gates, 74HC74 flip-flop, 74HC161 and CD4017 counters, 74HC138 and CD4511 decoders, 74HC595 and 74HC165 shift registers, CD4051 analog multiplexer, ULN2003, L293D and A4988 drivers.
- *Controlled sources:* ideal VCVS, VCCS, CCVS and CCCS (SPICE E, G, H, F) for textbook models such as active filters and transistor small-signal models. Current-controlled sources sense the current between their two sense pins; outputs push current out of O+.
- *Notes:* sticky notes with your own text on the canvas (toolbar **📝 Note** or the **N** key); saved with the project, ignored by the circuit.
- *Quick add:* point at the workspace and type a part name (e.g. `led`, `res`, `555`); a search box opens and Enter drops the part at the mouse. Tap **Space** to fit the whole circuit in view (hold Space and drag to pan).
- *Power:* battery (1.5–9 V), CR2032 coin cell; half, full and large (1660-hole) breadboards; Modulino modules.

**Simulation**
- An electrical solver (nodal analysis) computes real voltages and currents. Transistors, MOSFETs, op-amps and chips are piecewise-linear behavioural models (off / active / saturated, output high / low / off) that the solver iterates until they agree with the circuit; clocked chips (74HC595) react to every edge. LED brightness depends on current, PWM is averaged, and pull-ups, pull-downs and voltage dividers work.
- Safety warnings: an LED without a resistor **burns out**, pins over their current limit are flagged, short circuits are detected, and reading a floating input gives random values with a hint.
- While the simulation runs you can press buttons, flip switches, and drag knobs (potentiometer, light level, temperature) directly on the breadboard.
- Circuits without a board (for example battery + switch + LED, or an RC filter driven by the function generator) also simulate.
- **Time-domain simulation (new in 0.3):** circuits with capacitors, inductors or a function generator are stepped through time (BDF2 / Gear-2 integration, as in SPICE, with the step size chosen from the signal frequencies and the scope's time base). RC charging, RL and LC circuits, filters, rectifiers and smoothing behave as in real life, and PWM into a capacitor shows real ripple. When a signal is too fast to calculate in real time, the analog part runs in labelled slow motion.

**Sketch (Arduino code)**
- Supported: `pinMode`, `digitalWrite/Read`, `analogRead/Write`, `analogReadResolution`, `delay`, `millis`, `micros`, `tone/noTone`, `map`, `constrain`, `random`, the bit helpers, `attachInterrupt`, `Serial` (print, println, printf, read, parseInt…), `String`, arrays, `#define`, `static` locals, `switch`, and range-for.
- Libraries: `LiquidCrystal`, `LiquidCrystal_I2C`, `Adafruit_NeoPixel`, `Keypad`, `IRremote`, `SoftwareSerial` (talks to the Nextion display), `Servo`, `Arduino_LED_Matrix` / `ArduinoLEDMatrix` (`begin`, `loadFrame`, `renderBitmap`, `draw`, `loadSequence`/`play`, plus a `setPixel(x, y)` helper).
- **Upload** (and Run) shows an upload progress bar for 1–3 seconds before the board starts, as with a real board; click the bar to skip it.
- **Debugger** (Quick simulation): click a line number to set a breakpoint; Pause / Continue (F8), Step (F10), Into (F11) and Out (Shift+F11); the values of the variables are listed while the sketch is paused, and time (`millis()`, the circuit, the instruments) stands still.
- UNO Q: `Monitor` works like `Serial`. `Bridge.provide("name", fn)` functions can be called from the Serial Monitor by typing `@name arg1 arg2`.
- Errors point to the right line of your sketch, as you type and before running. The checks cover missing `;` and unbalanced brackets, misspelled or undeclared names (with a "did you mean" suggestion), and `#include` problems: a library that isn't available, wrong capitalization, a library that doesn't suit the selected board, or a library class used without its `#include`.
- Supported `#include`s: `Servo.h`, `LiquidCrystal.h`, `LiquidCrystal_I2C.h`, `Wire.h`, `Adafruit_NeoPixel.h`, `Keypad.h`, `IRremote.h`, `SoftwareSerial.h`, `SPI.h`, `TFT_eSPI.h` + `XPT2046_Touchscreen.h` (CYD), `Arduino_GFX_Library.h` + `TAMC_GT911.h` (CYD 7"), `Arduino_LED_Matrix.h` (UNO Q, UNO R4 WiFi), `Modulino.h`, `Arduino_RouterBridge.h` (UNO Q), and standard headers such as `math.h`.

## How it works (and its limits)

Your sketch is **translated from Arduino C++ into JavaScript** and runs in the browser against a virtual board (the *Quick simulation*, the default). It is not compiled by the real Arduino toolchain, which has these consequences:

- Only the common Arduino subset is supported. User-defined `class`/`struct`, templates and libraries not listed above won't work, and you get a clear error when you use one. Simple pointers work: to a number (`swap(&a, &b)`), into an array (`sum(data + 2, 3)`) and in a text (`while (*p) p++`); pointers to pointers and `new` don't. The usual C++ mistakes (a missing argument, a variable used outside its block, changing a `const`, text put into a number…) are reported before the sketch runs, with a hint.
- Integer division truncates like C (`7 / 2` is 3, `millis() / 1000` gives whole seconds; `7.0 / 2` or a `float` operand gives 3.5), and values truncate and wrap to the size of their type, in calculations as well: `int` is 16-bit on the UNO R3, Nano and Mega (`300 * 200` overflows; write `300L * 200`) and 32-bit on the other boards, and unsigned numbers never go below 0. A constant calculation that overflows gives a warning.
- Timing runs in real time with millisecond accuracy, not cycle accuracy.
- On the UNO Q only the microcontroller (STM32) side runs. The Linux/Python side of App Lab isn't simulated, so `Bridge` calls are logged instead.
- The Schematic tab (`web/js/schview.js`) edits the same circuit with symbols. `autoWire` draws its connections as jumper wires when the Breadboard tab opens (marked `sch` in the project file; they go when the connection is deleted in the schematic). A connection made only on the breadboard shows in the schematic as a dashed line until it is drawn there.

**Real ATmega mode** (UNO R3, Nano, Mega 2560 — the menu above the sketch) runs the real compiled firmware instead, on an emulated ATmega328P or ATmega2560 ([avr8js](https://github.com/wokwi/avr8js) by Wokwi, MIT License), so any sketch and library that compiles for the board runs, with C integer behaviour and cycle-accurate timing inside the chip.

- **Desktop app:** *Real ATmega · compile* builds the sketch with the official [arduino-cli](https://github.com/arduino/arduino-cli). On first use JumperCraft downloads arduino-cli (SHA-256 checked), the `arduino:avr` core and the Servo and LiquidCrystal I2C libraries into `%LOCALAPPDATA%\JumperCraft\arduino-cli` (about 90 MB to download, about 370 MB on disk), with its own configuration, so an Arduino IDE installation is not touched. Compiler errors are listed under the code and point to their lines.
- **Web and desktop:** *Real ATmega · .hex file* runs a `.hex` file made by the Arduino IDE (*Sketch → Export Compiled Binary*); the code in the editor is not used.
- Connected to the circuit: digital pins (OUTPUT, INPUT, INPUT_PULLUP), PWM from `analogWrite` and `tone()` (measured as duty cycle and frequency; on the Mega also timers 3–5), servo pulses from the `Servo` library, `analogRead` (the ADC reads the solved voltages), external interrupts on pins 2 and 3, and `Serial` (USART0) to the Serial Monitor. **I2C** (`Wire`): the LCD 16×2 with the I2C backpack (address 0x27) works with the real `LiquidCrystal_I2C` library. **SPI:** MOSI and SCK switch bit by bit in the circuit and MISO is read from it, so a 74HC595 works with `SPI.transfer()`. A logic analyzer shows both buses (the board then runs in slow motion). The LCD with 16 pins, NeoPixels, the Nextion display, Modulino modules, ultrasonic sensors and the IR receiver need the quick simulation; a note above the sketch says so when the circuit has one. It also has no debugger. Help → Simulation modes compares the two.
- A `.hex` built for the other chip (an UNO file on the Mega, or the other way round) is refused with a message.
- A slow computer runs the chip in slow motion (with a notice); the timing inside the chip stays correct.

Always check a real circuit before powering it. The simulator is a learning and prototyping aid.

## Project layout

```
build.ps1             builds the WebAssembly solver + desktop app
crates/wb-core/       Rust circuit solver (+ tests, C ABI for WebAssembly)
src-tauri/            Rust desktop app (Tauri): window, file dialogs, icons; avr.rs installs and runs arduino-cli
tools/make-icons.js   generates the app icons
serve.js              optional local web server for the browser version
tests/                automatic tests: sketches, mistakes, examples (see tests/README.md)
web/index.html        app shell
web/wasm/             compiled solver (wb_core.wasm)
web/css/app.css       styles
web/js/util.js        helpers
web/js/parts.js       part library (graphics, pins, electrical models)
web/js/parts-more.js  motors, displays, keypad, IR, transistors, regulators, chips
web/js/nextion.js     Nextion touch display (screen layout, instruction set, touch events)
web/js/boards.js      microcontroller boards
web/js/cyd.js         CYD boards (2.8" and 7"): screens, touch, TFT_eSPI / Arduino_GFX / XPT2046 / GT911 / ESP32 functions
web/js/wifi.js        simulated Wi-Fi for the ESP32 boards: WiFi.h, WebServer.h, WiFiServer/WiFiClient, ESPmDNS.h + the Web browser window
web/js/boards-more.js ESP32 DevKit V1, DevKitC, ESP32-S3-DevKitC-1, ESP32-C3 SuperMini, XIAO ESP32-C3 and Raspberry Pi Pico
web/js/circuit.js     netlist builder + JavaScript fallback solver
web/js/native.js      loads the Rust solver; desktop bridge
web/js/sketch.js      Arduino C++ → JavaScript translator
web/js/ctypes.js      its #if / #else handling and C's number types in expressions
web/js/debug.js       sketch debugger: breakpoints, stepping, variables
web/js/runtime.js     Arduino API (pins, Serial, Servo, LED matrix, …)
web/js/avr.js         Real ATmega mode: Intel HEX loader, ATmega328P / 2560 set-up, firmware ↔ circuit pins
web/js/vendor/        avr8js (MIT, Wokwi), bundled unchanged into one script
web/js/editor.js      canvas editor (drag, wire, zoom, select)
web/js/schematic.js   schematic sheet for Export → Schematic diagram (symbols, placement, wire routing)
web/js/schview.js     the Schematic tab: building and editing the circuit with symbols
web/js/spice.js       SPICE netlist for LTspice (Export → SPICE netlist)
web/js/plotter.js     Data plotter: records channels over a run, Plotter tab graph, CSV export
web/js/examples.js    example projects
web/js/app.js         UI glue, code editor, simulation loop
```

**Your own examples (desktop app, no rebuild):** choose *Examples… → Open examples folder…* and save any project (`.json` or `.wbproj`) into it. That folder is `%APPDATA%\JumperCraft\examples`; an `examples` folder next to `jumpercraft.exe` is read too, which is useful for a classroom install. Each file shows up under **My examples**, named after the file or after a `"name"` field in the JSON. The list is read again whenever the window regains focus, so you don't need to restart the app. Built-in examples live in `web/js/examples.js` and are compiled into the app.

To add a part, copy one of the `WB.defPart(...)` blocks in `web/js/parts.js`. Each part declares its pins, its SVG drawing, and its electrical elements (resistors, sources, diodes).

## Contributing

Found a problem or have an idea? In JumperCraft choose **Help → Report a problem…** or **Help → Suggest a feature…**, or open an [issue](https://github.com/isboonto/jumpercraft/issues). Pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) for how to run JumperCraft locally and where things are.

## Support

JumperCraft is free and open source. If it helps you or your students, you can support its development through [GitHub Sponsors](https://github.com/sponsors/isboonto) ♥ — thank you!

## Author

Sudchai Boonto

## License

JumperCraft is released under the [MIT License](LICENSE). Copyright (c) 2026 Sudchai Boonto.

Real ATmega mode uses [avr8js](https://github.com/wokwi/avr8js), Copyright (c) 2019–2025 Uri Shaked, MIT License (its licence text is at the top of `web/js/vendor/avr8js.js`). arduino-cli is not bundled: the desktop app downloads it from Arduino's GitHub releases when you first use the compiler (GPL-3.0, run as a separate program).

Arduino, UNO and Modulino are trademarks of Arduino S.r.l.; JumperCraft is an independent project and is not affiliated with Arduino.
