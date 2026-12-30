'use strict';
// Help menu pages. Parts and boards are listed from the live part library so the help stays accurate.
(function (WB) {
  WB.VERSION = '1.8.4';
  const esc = (s) => WB.esc(s);
  const k = (s) => s.split('+').map((x) => `<kbd>${esc(x)}</kbd>`).join('+');

  const TOPICS = [
    ['guide', 'Getting started'],
    ['modes', 'Simulation modes'],
    ['shortcuts', 'Shortcuts'],
    ['parts', 'Parts & boards'],
    ['reference', 'Arduino functions'],
    ['trouble', 'Troubleshooting'],
    ['about', 'About'],
  ];

  // ---------------------------------------------------------------- About page
  const LINKS = {
    site: 'https://isboonto.github.io/jumpercraft/',
    repo: 'https://github.com/isboonto/jumpercraft',
    releases: 'https://github.com/isboonto/jumpercraft/releases',
    issues: 'https://github.com/isboonto/jumpercraft/issues',
    contribute: 'https://github.com/isboonto/jumpercraft/blob/main/CONTRIBUTING.md',
    sponsor: 'https://github.com/sponsors/isboonto',
  };
  // GitHub pages for feedback (Help menu and About page). The problem form gets the version and
  // platform filled in (only those two: no personal data or project content is sent).
  WB.githubLink = (kind) => {
    const base = 'https://github.com/isboonto/jumpercraft/';
    const platform = WB.isDesktop ? 'Desktop app (Windows)' : 'Web version';
    if (kind === 'bug') return base + 'issues/new?template=bug_report.yml&version=' + encodeURIComponent(WB.VERSION) + '&platform=' + encodeURIComponent(platform);
    if (kind === 'feature') return base + 'issues/new?template=feature_request.yml';
    if (kind === 'contribute') return LINKS.contribute;
    if (kind === 'sponsor') return LINKS.sponsor;
    if (kind === 'download') return LINKS.releases + '/latest'; // the newest final release's page
    return LINKS.issues;
  };
  const LOGO = '<svg viewBox="0 0 24 24" width="56" height="56" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="7" cy="10" r="1.3" fill="currentColor"/><circle cx="11" cy="10" r="1.3" fill="currentColor"/><circle cx="15" cy="14" r="1.3" fill="currentColor"/><path d="M7 10 C 9 16, 13 16, 15 14" fill="none" stroke="#ffb020" stroke-width="1.8" stroke-linecap="round"/></svg>';
  const ICON = {
    heart: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z" fill="currentColor"/></svg>',
    globe: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
    code: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M9 7 4 12l5 5M15 7l5 5-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    download: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 4v11m-5-5 5 5 5-5M5 20h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    bug: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 8a4 4 0 0 1 4 4v3a4 4 0 0 1-8 0v-3a4 4 0 0 1 4-4Zm0 0V5m-6 8H3m18 0h-3M6.5 8.5 4.5 7m13 1.5 2-1.5M6.5 17.5 4.5 19m13-1.5 2 1.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  };
  function aboutHeader() {
    const P = WB.PARTS;
    const types = Object.keys(P);
    const boards = types.filter((t) => P[t].board).length;
    const parts = types.filter((t) => !P[t].board && !P[t].holes && !P[t].annotation).length;
    const examples = (WB.EXAMPLES || []).length;
    const link = (key, icon, label, primary) => `<a class="about-btn${primary ? ' ' + (primary === true ? 'primary' : primary) : ''}" href="${esc(LINKS[key] || WB.githubLink(key))}" target="_blank" rel="noopener" data-ext>${ICON[icon] || WB.icon(icon)}<span>${label}</span></a>`;
    return `
      <div class="about-hero">
        <div class="about-logo">${LOGO}</div>
        <div class="about-title">
          <h2>JumperCraft</h2>
          <p>Breadboard designer and electronics simulator for Arduino and analog circuits</p>
          <div class="about-badges"><span class="badge accent">Version ${esc(WB.VERSION)}</span><span class="badge">${WB.isDesktop ? 'Desktop app' : 'Web version'}</span><span class="badge">MIT License</span></div>
        </div>
      </div>
      <div class="about-links">
        ${link('site', 'globe', 'Website', true)}${link('repo', 'code', 'Source code')}${link('releases', 'download', 'Download')}${link('bug', 'bug', 'Report a problem')}${link('feature', 'bulb', 'Suggest a feature')}${link('contribute', 'pr', 'Contribute')}${link('sponsor', 'heart', 'Support JumperCraft', 'sponsor')}
      </div>
      <div class="about-cards">
        <div class="about-card"><h4>Author</h4><p class="big">Sudchai Boonto</p><p class="muted small">© 2026 · released under the MIT License — free to use, change and share.</p></div>
        <div class="about-card"><h4>Engine</h4><p>Circuit solver: <b>${esc(WB.Native.kind)}</b></p><p>Running as: <b>${WB.isDesktop ? 'Windows app (Rust · Tauri · WebView2)' : 'web page in your browser'}</b></p></div>
        <div class="about-card"><h4>Library</h4><div class="about-stats"><div><b>${boards}</b><span>boards</span></div><div><b>${parts}</b><span>parts</span></div><div><b>${examples}</b><span>examples</span></div></div></div>
      </div>`;
  }
  // "What's new in X" blocks become collapsible sections, the newest one open.
  function changelogSections(html) {
    let first = true;
    return html.replace(/<h3>(What's new in [^<]+)<\/h3>\s*<ul>([\s\S]*?)<\/ul>/g, (m, title, items) => {
      const open = first; first = false;
      return `<details class="about-ver"${open ? ' open' : ''}><summary>${title.replace("What's new in ", 'Version ')}</summary><ul>${items}</ul></details>`;
    });
  }

  const pages = {
    modes: () => `
      <h2>Simulation modes</h2>
      <p class="sub">There are two ways to run a sketch. Start with the Quick simulation; it is right for most lessons.</p>
      <p>With an UNO R3, Nano or Mega 2560 you choose the mode in the menu above the sketch. Other boards always use the Quick simulation. The circuit, the instruments and the parts list are the same in both.</p>
      <table class="modes">
        <thead><tr><th></th><th>Quick simulation</th><th>Real ATmega mode</th></tr></thead>
        <tbody>
          <tr><th>What runs</th><td>JumperCraft runs your sketch itself</td><td>The real compiled firmware, on an emulated ATmega chip</td></tr>
          <tr><th>Boards</th><td>All</td><td>UNO R3, Nano, Mega 2560</td></tr>
          <tr><th>Debugger</th><td>Yes: breakpoints, stepping, variables</td><td>No</td></tr>
          <tr><th>Error messages</th><td>Written for beginners, with hints</td><td>From the Arduino compiler (with a .hex file: none)</td></tr>
          <tr><th>C++ and libraries</th><td>The common Arduino functions and the libraries in <b>Arduino functions</b>; no classes or templates of your own, and only simple pointers</td><td>Any sketch and library that compiles for the board. <i>Compile</i> has Servo, Stepper, LiquidCrystal_I2C, Wire, SPI, EEPROM and SoftwareSerial; for others, make a .hex file in the Arduino IDE</td></tr>
          <tr><th>Numbers</th><td>As on the board: on an UNO R3, <code>int</code> overflows at 32767</td><td>As on the chip</td></tr>
          <tr><th>Timing</th><td>Real time, to the millisecond</td><td>Exact to the clock cycle inside the chip (a slow computer runs it in slow motion)</td></tr>
          <tr><th>Parts</th><td>All</td><td>All except the LCD with 16 pins (use the I2C one), NeoPixels, the Nextion display, Modulino modules, ultrasonic sensors, DHT11 / DHT22, DS18B20 and the IR receiver</td></tr>
          <tr><th>Windows app</th><td>Yes</td><td>Compiles your sketch, or runs a .hex file</td></tr>
          <tr><th>Web version</th><td>Yes</td><td>Runs a .hex file</td></tr>
        </tbody>
      </table>
      <h3>Real ATmega mode without the Windows app</h3>
      <p>On a Mac, Linux or any other computer, open the sketch in the Arduino IDE and choose <b>Sketch → Export Compiled Binary</b>. In the web version choose <b>Real ATmega · .hex file</b> above the sketch and open that file. After you change the sketch, export it again.</p>`,

    guide: () => `
      <h2>Getting started</h2>
      <p class="sub">Build a circuit on the breadboard, write a sketch, and simulate it — in six steps.</p>
      <ol>
        <li><b>Add a board.</b> Drag an <b>Arduino UNO Q</b> (or another board) from <b>Parts → Boards</b> onto the canvas, or double-click it. A project has one board.</li>
        <li><b>Add parts.</b> Drag parts (LEDs, resistors, buttons, sensors, Modulino…) onto the canvas or the breadboard, or double-click them in the parts list. Quicker: point at the workspace and just <b>type the part name</b> (for example <i>led</i> or <i>res</i>) — a search box opens; press Enter to drop the part at the mouse. Legs placed in breadboard holes connect automatically — connected holes turn green.</li>
        <li><b>Wire it up.</b> Click a pin or hole to start a jumper wire, then click another pin to finish. The wire is <b>auto-routed</b> into a tidy right-angle path around parts (and re-routes when you move a part). Click empty space on the way to place joints yourself instead; the wire still runs at right angles through your joints (also when you drag a joint later). Wires are always kept at right angles; drag any piece of a wire to move it. Right-click a wire (on a touch screen: press and hold) to auto-route it again, add or remove a joint, or change its color; <b>Tidy wires</b> (toolbar) re-routes everything at once. Prefer the look of real jumpers? Choose <b>File → New wires → Curved</b>: new wires are drawn as smooth curves, and you bend one by dragging it anywhere (each bend adds a joint the curve passes through). Right-click any wire to <b>Make curved</b> or <b>Make straight</b>.
          Modulino modules have a <b>Connect to board</b> button that wires them to the Qwiic connector for you.</li>
        <li><b>Configure parts.</b> Double-click a part to change its settings (resistance, LED color, sensor values…).</li>
        <li><b>Write the sketch.</b> Type Arduino code in the <b>Sketch</b> panel. The code is checked when you ask, as in the Arduino IDE (not while you type): every error is listed below the code with a hint, and its line turns red — click an error to go to its line. Press <b>✓ Verify</b> (${k('Ctrl+R')}) to check it, and <b>→ Upload</b> (${k('Ctrl+U')}) to put it on the board and run it — as in the Arduino IDE.</li>
        <li><b>Simulate.</b> Press <b>▶ Start simulation</b> (${k('Ctrl+Enter')}) — with a board in the circuit it first compiles and uploads the sketch (if there are errors, they are listed and the simulation does not start). While it runs, press buttons, flip switches and drag knobs or sensors on the canvas; output appears in the <b>Serial Monitor</b>. Hover any pin to read its voltage. The circuit is locked while simulating — stop it to edit. You can change the sketch while it runs, but the board keeps running the old code (the <b>Upload</b> button turns orange) until you press <b>→ Upload</b>, which restarts the board with the new code.</li>
      </ol>
      <h3>Find mistakes with the debugger</h3>
      <p>The debugger pauses your sketch, so you can watch it work line by line.</p>
      <ul>
        <li><b>Breakpoint:</b> click a <b>line number</b>. A red dot appears, and the sketch pauses <i>before</i> it runs that line. Click again to remove it. On a comment or an empty line, the dot moves to the next line with code.</li>
        <li><b>Pause / Continue</b> (${k('F8')}) stops the sketch wherever it is, also during a <code>delay()</code>, and lets it run on.</li>
        <li><b>Step</b> (${k('F10')}) runs one line. <b>Into</b> (${k('F11')}) also goes into your own functions, and <b>Out</b> (${k('Shift+F11')}) runs to the end of the function.</li>
        <li><b>Variables:</b> while the sketch is paused, their values are listed below the code. Values that changed since the last stop are highlighted.</li>
        <li>Time stands still while paused: <code>millis()</code> and the instruments wait too. You can still turn knobs and press buttons.</li>
      </ul>
      <p>The debugger works in the <b>Quick simulation</b>, not in Real ATmega mode (see <b>Simulation modes</b>).</p>
      <h3>Electronics without a microcontroller</h3>
      <p>You don't need a board: build a circuit from the <b>Instruments</b> and <b>Passive</b> parts and press <b>▶ Start simulation</b>. Try the examples under <b>DC circuits</b>, <b>Transients</b> and <b>AC circuits &amp; filters</b> in the Examples menu (RC filter, rectifier, capacitor charging).</p>
      <ul>
        <li><b>Function generator</b>: a sine, square, triangle or sawtooth signal from 0.1 Hz to 1 MHz, with amplitude (V peak-to-peak) and DC offset. Its front panel has clickable buttons, also while simulating: the four <b>waveform</b> keys; <b>FREQUENCY</b> ÷10 / − / + / ×10 (− and + step through 1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8 in each decade); <b>AMPLITUDE</b> − +; <b>OFFSET</b> − + (0.5 V steps); and <b>OUTPUT ON/OFF</b>, which disconnects the output. For an exact value (for example 159 Hz), double-click it and type it in. It has a 50 Ω output, like a real one.</li>
        <li><b>Dual power supply</b>: two separate 0–30 V channels, each with its own current limit. Click the buttons on its panel (−1 / −.1 / +.1 / +1 V, I − / I +). <b>TRACK</b> joins CH1 − to CH2 + inside and makes CH2 follow CH1, so you get a ± supply (for example ±12 V for an LM741) with the middle terminal as ground. <b>SWP</b> (sweep) makes a channel move from a start voltage to its set voltage over the sweep time and repeat: press it once for a <b>ramp</b>, twice for <b>up and down</b>, a third time for steady DC again. The start voltage and sweep time are in its settings (double-click it). With the scope in X-Y mode a sweep draws I–V curves — see the example <i>LED I–V curve: DC sweep on the dual power supply</i>.</li>
        <li><b>DC power supply</b>: 0–30 V; set it with the buttons on its panel (−1 / −.1 / +.1 / +1 V, and I + / I − for the current limit), also while simulating. It limits the current to the value you set: when that is reached the <b>CC</b> light turns on and the voltage drops.</li>
        <li><b>Capacitors</b> (ceramic and electrolytic) and <b>diodes</b> are simulated through time, so RC charging, filters, rectifiers and smoothing behave as in real life. Electrolytic capacitors are polarized: the stripe (−) side must go to the lower voltage.</li>
        <li><b>Inductors</b> (10 µH – 1 H, with their winding resistance) resist changes in current: an RL circuit shows the exponential rise and the voltage kick when the current is interrupted (add a flyback diode across a coil that gets switched off). Together with a capacitor an inductor makes an LC resonant circuit.</li>
        <li><b>Zener diodes</b> (3.3–24 V, 1N4728A–1N4749A) work like a diode forwards and conduct in reverse above their zener voltage. Connected in reverse (band to the higher voltage) with a series resistor they hold a steady voltage — a simple regulator.</li>
        <li><b>Transistors and chips</b> (Parts → Semiconductors and ICs): NPN / PNP transistors (2N2222, 2N3904, BC547, BC337, BD139, TIP31C, 2N3906, BC557 …), the TIP120 power transistor, N- and P-channel MOSFETs (IRLZ44N, IRF540N, 2N7000, BS170 …), a thyristor and a TRIAC, voltage regulators (78xx, 79xx, 78L05, LM1117-3.3, the adjustable LM317) and the TL431 reference, the 4N35 optocoupler, the 555 timer, op-amps (LM741, TL081, LM358, TL072, NE5532, MCP6002, LM324), comparators (LM393, LM339, LM311), 74HC logic gates (00, 02, 04, 08, 14, 32, 86), the 74HC74 flip-flop, the 74HC161 and CD4017 counters, the 74HC138 and CD4511 decoders, the 74HC595 and 74HC165 shift registers, the CD4051 analog multiplexer, and the ULN2003, L293D and A4988 drivers. <b>Choose the type in the Inspector</b>, or search for its number: typing <i>BC337</i> finds the NPN transistor and adds it as a BC337. The order of the legs depends on the type, so check the wiring after changing it. The new types have the legs of the real part; the BC547, BC557 and LM1117 keep the order of earlier versions, so for a real circuit follow their datasheets. Chips need power on their VCC and GND pins. <b>Double-click a chip or transistor to see its pinout</b> (pin numbers and names); hovering a pin also shows its name. Try <b>Examples → Semiconductors &amp; ICs → 555 timer LED blinker</b>: its oscilloscope shows the output and the timing capacitor charging between 1/3 and 2/3 of the supply.</li>
        <li><b>Controlled sources</b> (Parts → Controlled sources): ideal <b>VCVS</b> (Vout = μ·Vin), <b>VCCS</b> (Iout = g·Vin), <b>CCVS</b> (Vout = r·Iin) and <b>CCCS</b> (Iout = β·Iin), like SPICE E, G, H and F sources. Voltage control is measured between C+ and C− (no current drawn); current control is the current flowing in at S+ and out at S−. The output pushes current out of O+, through the load, back into O−. Gains can be negative. They have no supply rails, so an unstable circuit runs away instead of clipping. Try the examples under <b>Examples → Controlled sources</b>.</li>
        <li><b>Notes</b>: press <b>📝 Note</b> in the toolbar (or the <b>N</b> key) to put a sticky note on the canvas, then type your text. Double-click a note to edit it; choose its color, text size and width. Notes are saved with the project, ignored by the circuit and the parts list, and can be edited while the simulation runs.</li>
        <li><b>X-Y mode</b>: press <b>X-Y</b> on the scope to plot CH1 (sideways) against CH2 (up and down) instead of against time — for V-I curves of diodes and transistors, or Lissajous figures. CH1 ▼▲ then moves the picture left/right. <b>INV</b> turns a channel upside down. To put the scope ground in the middle of a circuit, set the function generator's <b>COM terminal</b> to <i>Floating</i> (see <b>Electronics · Diode V-I curve</b>).</li>
        <li><b>How diodes and LEDs are modelled:</b> with the <b>Shockley equation</b> I = Is·(e<sup>V/(n·Vt)</sup> − 1) plus a small series resistance, so the I–V curve bends smoothly and small currents flow below the "knee", as on real parts. The 1N4148, 1N4001 and 1N5817 use their published SPICE values (at 10 mA: 0.69 V, 0.69 V and 0.21 V). LEDs drop their usual voltage at 20 mA (red 2.0 V, yellow 2.2 V, blue and white 3.2 V) and already glow faintly at a fraction of a milliamp. Zener diodes reach their rated voltage at 5 mA, with a rounded breakdown knee.</li>
        <li><b>How transistors are modelled:</b> NPN and PNP transistors use the <b>Gummel-Poon</b> equations that SPICE uses (exponential junctions, forward and reverse β, the Early effect and β falling off at high current, plus base and collector resistance), with the commonly published SPICE values for the 2N2222, BC547, 2N3906 and BC557 — so V<sub>BE</sub>, β and V<sub>CE(sat)</sub> come out as on the datasheet (a 2N2222 at 150 mA with 15 mA of base current: V<sub>CE</sub> 0.19 V, V<sub>BE</sub> 0.94 V). The TIP120 is two transistors with its internal 8 kΩ and 120 Ω resistors, so it needs about 0.1 mA before it turns on and drops about 0.75 V when fully on.</li>
        <li><b>Measuring changes the circuit</b>, as in a real lab: the oscilloscope's inputs (and the logic analyzer's) are 1 MΩ to ground, like a real scope with a ×1 probe, and the multimeter's voltage range is 10 MΩ. On a high-resistance node — for example a timing capacitor charged through tens of kΩ — that load is noticeable: in <i>Examples → 555 timer LED blinker</i> the scope on the capacitor makes the high time about 7 % longer than the formula. The <b>Data plotter</b>'s probes draw no current, so use it when you need the undisturbed value.</li>
        <li>The function generator's <b>COM</b> and the scope's <b>GND</b> are earthed, as on real bench instruments: they are always connected to each other (and to the board's GND). Clipping the scope ground to a point that isn't ground shorts it, just like in a real lab. The multimeter and the power supply are floating.</li>
      </ul>
      <h3>Measuring with the multimeter and oscilloscope</h3>
      <ul>
        <li><b>Multimeter</b> (Parts → Instruments): connect the <b>COM</b> jack to ground or the low side and <b>VΩ</b> to the point you measure. Click a mode on the dial (or the knob, to step to the next one) to choose <b>V</b> (DC voltage), <b>V~</b> (AC voltage, rms), <b>A</b> (DC current), <b>A~</b> (AC current, rms) and <b>Ω</b> (resistance).
          For current, put the meter <b>in series</b> using the <b>A</b> and <b>COM</b> jacks. Measure resistance with the circuit unpowered. Readings appear while the simulation runs; in DC modes PWM and AC signals read as their average, like a real meter. AC modes show the rms of the changing part only.</li>
        <li><b>Voltmeter</b> and <b>Ammeter (compact)</b> (Parts → Instruments): small panel meters with two pins 0.1" apart, so they plug straight into the breadboard and stay on the circuit — handy when you want to watch several values at once. Connect the voltmeter <b>across</b> the part (+ to the point you measure, − to the low side; 10 MΩ input). Put the ammeter <b>in series</b> — current flows in at + and out at − (50 mΩ shunt). Click the <b>DC / AC</b> badge to switch between DC and true-RMS AC readings.</li>
        <li><b>Bode plotter</b> (Parts → Instruments): measures a circuit's <b>frequency response</b>. Connect <b>OUT</b> to the circuit's input (instead of a function generator), <b>IN</b> to its output and <b>COM</b> to ground, then press <b>SWEEP</b> — no need to start the simulation. It steps a small sine from START to STOP and plots the <b>gain in dB</b> (yellow) and the <b>phase</b> (cyan, dashed) on a logarithmic frequency axis, and marks the <b>−3 dB</b> points (orange). Each frequency is simulated until it has settled, so op-amps, transistors and diodes behave as in the real circuit; keep the test signal small (100 mV) so amplifiers don't clip. Other generators are set to zero while it sweeps.</li>
        <li><b>Schematic view</b> (the <b>Breadboard | Schematic | PCB</b> tabs above the workspace): build the circuit with symbols instead of pictures. It is always one circuit, whichever tab you use. The parts list has two tabs, <b>Devices</b> and <b>Symbols</b>. It switches with the tab you work in, and you can also click them yourself. Drag a part onto the sheet, or double-click it. A circuit you started on the breadboard is laid out and wired for you the first time. <b>Drag</b> symbols (their wires follow), <b>R</b> rotates the selected ones, <b>Del</b> deletes, <b>Shift</b> + click or drag selects several, <b>Ctrl+C / Ctrl+V</b> copy and paste, and a <b>double-click</b> opens a part's values. <b>Draw a wire</b>: click a pin (or a wire's end or corner, or press <b>W</b>), click for corners, and click a pin, a wire or a ground symbol to finish (Esc cancels); <b>G</b> places a ground symbol. A wire joins a pin only at its end or corner (a wire passing over a pin doesn't); a dot marks every point where wires join. Parts added in this view appear on the breadboard too, in a free place. When you open the Breadboard tab, the connections you made in the schematic are drawn there as <b>jumper wires</b>, at right angles and around the parts. Move or recolor them as you like. If you delete the connection in the schematic, its jumper wire goes too; a jumper that you plug in somewhere else stays. A connection made only on the breadboard shows in the schematic as a <b>dashed orange line</b> (“ratsnest”): click it to draw the wire, or press <b>⇢ Wire all</b>. The simulation uses every connection from both views — you can build a whole circuit in the schematic and run it: press its buttons, flip its switches and turn its knobs on the symbols, LEDs and lamps light up, a multimeter shows its reading, and pointing at a wire shows its voltage. (Modules with several buttons, touch screens and other instruments are operated on the Breadboard tab.) <b>Auto-arrange</b> lays the schematic out again.</li>
        <li><b>PCB view</b> (the <b>PCB</b> tab): the circuit as a printed circuit board. Every part appears as its through-hole footprint (its pins at their real 0.1" spacing); an Arduino UNO (R3, R4, UNO Q) or Mega makes the board a <b>shield</b> with the Arduino's outline, header positions and mounting holes (all the Mega's pins, with 22–53). Print the board at 100 % and lay your Arduino on it before you order. Instruments, breadboards and the ideal logic parts have no footprint. <b>Dashed yellow lines</b> are connections still to route: click one to route it, or press <b>Autoroute</b> (two layers with vias). Draw traces yourself with <b>T</b> (click a pad, click corners, click a pad / via / trace to finish; <b>L</b> switches between the top and bottom copper and adds a via), place vias with <b>V</b>, drag and rotate (<b>R</b>) parts — trace ends on their pads follow. <b>DRC</b> checks clearances (0.25 mm), the board edge, mounting holes, parts off the board, connected pins that have no pad, and unrouted connections; <b>Gerber…</b> saves a ZIP with the copper, solder mask, silkscreen, outline and drill files that PCB makers ask for. Copper joins nets in the simulation too, like the schematic.</li>
        <li><b>Logic gates</b> (Parts → Logic): ideal digital parts drawn as standard symbols — <b>AND, OR, NOT, NAND, NOR, XOR, XNOR</b> and a buffer (2–4 inputs, chosen in the inspector), a <b>logic input</b> switch (click it while running), a <b>clock</b> (0.5–10 Hz), a <b>logic output</b> lamp, <b>D, JK and T flip-flops</b> (rising edge), a <b>half adder</b>, <b>full adder</b>, <b>4-to-1 multiplexer</b>, <b>4-bit counter</b>, <b>BCD → 7-segment decoder</b> and a <b>hex display</b>. Outputs are 5 V for 1 and 0 V for 0; inputs read 1 above 2.5 V (an open input reads 0), so they also work with an Arduino, the 74HC chips and the logic analyzer (timing diagrams). <b>File → Export → Truth table &amp; Boolean expressions</b> (or double-click a logic output) lists every combination of the logic inputs with the outputs, and gives each output's <b>simplified Boolean expression</b> (sum of products, Quine–McCluskey; a bar means NOT); <b>CSV</b> saves the table. Name the inputs and outputs (A, B, Y …) in the inspector. Try the <b>Logic gates</b> examples.</li>
        <li><b>Sound</b>: <b>buzzers</b> sound at the frequency that drives them — a <b>passive</b> buzzer follows <code>tone()</code> or PWM (<code>analogWrite</code>), an <b>active</b> one beeps by itself on DC — as loud as the drive voltage makes them. A <b>speaker</b> (Parts → Output) plays the <b>simulated voltage across it</b>: in a circuit with capacitors, coils or a function generator you hear exactly what the circuit does (try <i>Speaker: hear a function generator and an RC filter</i>); driven straight by <code>tone()</code> it plays that square wave. Each buzzer and speaker can be muted in its settings; 🔊 mutes everything. Press <b>⏺</b> in the toolbar to <b>record</b> what plays and save it as a <b>WAV</b> file (press again to stop).</li>
        <li><b>Sound sensor (microphone)</b> (Parts → Input): AO gives half the supply plus the sound wave, DO goes LOW while the sound is louder than its threshold. Its sound is a <b>test tone</b>, a <b>clap</b> (click the module while the simulation runs) or the <b>computer's microphone</b> (the browser asks for permission). In circuits simulated through time, <code>analogRead()</code> returns the voltage at that moment, so a sketch can follow a sound wave — see <i>Clap switch (sound sensor)</i>.</li>
        <li><b>Current flow</b> (<b>⇢ Flow</b> in the toolbar, on by default): while the simulation runs, yellow dots move along every wire that carries current — in the direction of conventional current, from + to − — and move faster for more current (on a logarithmic scale: about 1 µA barely moves, 1 mA is brisk, 100 mA is fast). The current in each wire is worked out from the currents of the parts it connects, including the paths through breadboard strips and rails; where a net has two parallel paths the current is shared between them. With PWM or AC the dots follow the average current.</li>
        <li><b>Data logger</b> (📋 above the Serial Monitor, or File → Export): records the <b>numbers your sketch prints</b>, one row per printed line, with the simulation time in seconds (the same clock as the Data plotter), in a floating window. Print <b>label:value</b> pairs (<code>Serial.print("temp:"); Serial.println(t);</code>), a word before a number (<code>Temperature = 23.5</code>), or plain values separated by commas, tabs or spaces (a first line of words only, like <code>temp,light</code>, names those columns) — the same formats as the Arduino IDE's Serial Plotter. Lines without numbers are skipped. <b>CSV</b> saves every row for MATLAB, Julia, Python or Excel; <b>Pause</b> stops recording while the sketch keeps running. Each run starts a new log. Try <b>Examples → Arduino + measuring &amp; analog → Data logger: capacitor charging</b>.</li>
        <li><b>Graph of printed numbers</b> (<b>Graph</b> above the Serial Monitor): draws what your sketch prints, like the Arduino IDE's Serial Plotter. <code>Serial.println(value)</code> gives one line. For more lines, print the values with a comma between them, or with names: <code>temp:23.5,light:512</code>. Click a name to hide its line; point at the graph to read the values.</li>
        <li><b>Data plotter</b> (Parts → Instruments): records up to four voltages over the <b>whole run</b> and draws them in a <b>floating Plotter window</b>: <b>double-click the Data plotter</b> to open it, drag it by its title bar, resize it from the corner, and close it with ✕. Each channel measures between its <b>+</b> and <b>−</b> probe; leave − open to measure against GND. Set the <b>⏱ simulation time</b> in the toolbar (for example 5 s or 50 ms) and the simulation stops by itself after it; the graph keeps the whole recording. Point at the graph to read the values at that moment. <b>Time markers</b> T1 / T2 show Δt, the frequency 1/Δt and each channel's value at both markers; <b>Value markers</b> V1 / V2 show ΔV — drag the markers to move them. <b>Zoom</b> with the mouse wheel over the graph (time) or Shift + wheel (volts), or with the t − + and V − + buttons; drag the graph to move around; <b>Auto</b> (or a double-click) shows the whole recording again. Press <b>PNG</b> to save the graph as it looks (zoom, markers and their readout) as an image, <b>CSV</b> to save the data (time in seconds, one column per channel) for MATLAB, Julia, Python or Excel, and <b>↻ Run again</b> (in the Plotter window or the toolbar) to start over. Circuits with capacitors are recorded at the solver's exact time steps. Try <b>Examples → Electronics → Data plotter: capacitor charging curve</b>.</li>
        <li><b>Logic analyzer</b> (Parts → Instruments): eight digital channels shown as timing diagrams — ideal for fast signals such as <code>shiftOut()</code>, I²C-style clock and data, servo pulses and button bounce. HIGH means above the threshold (1.4 V by default). <b>TIME/DIV</b> sets the time base (1 µs to 1 s); <b>TRIG</b> picks the channel whose rising or falling (<b>EDGE</b>) edge starts the screen, or OFF for a rolling display. Each Arduino call takes about 4 µs of simulated time, as on a real UNO, so a byte sent with shiftOut() takes about 100 µs. Measured frequencies (and PWM duty) appear at the right of each channel.</li>
        <li><b>Oscilloscope</b>: connect <b>CH1</b>/<b>CH2</b> to the signals (and <b>GND</b> to circuit ground). Its front panel has clickable buttons, also while simulating:
          <ul>
            <li><b>TIME / DIV − +</b>: time base, 10 µs to 1 s per division.</li>
            <li><b>CH1 / CH2 − +</b>: volts per division for each channel, 10 mV to 200 V (50–200 V/div for mains voltages).</li>
            <li><b>DC / AC</b>: coupling. <b>DC</b> shows the whole signal; <b>AC</b> removes the DC part, so you can zoom in on small ripple riding on a DC voltage (for example a power-supply ripple). In AC the readout shows the rms of the AC part and the DC level in brackets.</li>
            <li><b>▼ POS ▲</b>: moves the channel's 0 V level (the coloured arrow at the screen edge) up or down.</li>
            <li><b>AUTO</b>: measures the signals and picks a time base that shows 2–5 periods, plus the volts/div for each channel; <b>0 V stays on the centre line</b> (move it with POS ▲ ▼).</li>
          </ul>
          The same settings are in the inspector and the settings dialog (double-click the scope away from its buttons). The trace triggers on a rising edge of CH1 (CH2 if CH1 is not connected) and puts it at the <b>centre of the screen</b>, marked by the orange <b>T</b> at the top, so repeating signals stand still — this works for Arduino PWM and digital signals too. Without an edge the trace rolls. Below the screen: average (or AC rms), peak-to-peak and frequency.
          For fast signals the analog part of the simulation runs in <b>slow motion</b> (shown on the scope and next to the run time) so every point can be calculated.</li>
        <li><b>4-channel oscilloscope</b> (Parts → Instruments): the same scope with <b>CH1–CH4</b> (yellow, cyan, magenta, green) — for example the three phases of a three-phase supply plus a current. Each channel has its own volts/div, DC/AC, POS and INV; <b>TRIG</b> picks the channel it triggers on (it falls back to the first connected channel). It has no X-Y mode — use the 2-channel scope for that.</li>
      </ul>
      <h3>AC power, power factor and three-phase circuits</h3>
      <ul>
        <li><b>Sources</b> (Parts → AC power): the <b>AC source</b> is a mains outlet (230 V rms, 50 Hz by default, with a phase angle); the <b>three-phase source</b> gives L1, L2, L3 and N (400 V between lines = 230 V to neutral, sequence L1-L2-L3 or reversed). Their neutral is earthed, like the scope's GND.</li>
        <li><b>Loads</b> are rated the way they are on a nameplate: real power <b>P</b> and <b>power factor</b> at a rated voltage and frequency — lagging (inductive, an R-L load), leading (capacitive) or unity. The <b>induction motor</b> (single- and three-phase) is a lagging load. The <b>PF-correction capacitor</b> is rated in var. The <b>three-phase load</b> is connected in <b>star (Y)</b> — its N pin is the star point — or <b>delta (Δ)</b>, balanced or with a separate power for each phase.</li>
        <li><b>Power meter</b> (wattmeter): current coil <b>I+ → I−</b> in series, voltage coil <b>V+ / V−</b> across the load. It shows <b>P</b> (W), <b>Q</b> (var, + for lagging), <b>S</b> (VA), the power factor and angle, V and I rms — measured over whole periods of the supply, like a real power analyzer.</li>
        <li><b>Three-phase power analyzer</b>: put it in the three lines (L1 in → L1 out, …) and connect N to the neutral, or leave N open for a 3-wire system (phase voltages are then taken to the meter's own star point). It shows each phase's V, I, P, Q and PF, the totals, the line voltages, the neutral current and the <b>two-wattmeter</b> readings W1 and W2 (W1 + W2 = P in any 3-wire system).</li>
        <li><b>Transformer</b>: ideal, set by its primary and secondary voltage; S1 is in phase with P1. Connect one secondary pin to ground if a scope should look at it.</li>
        <li><b>Current probe</b>: turns a current (A → B) into a voltage at OUT (1 V per ampere by default) for the scope, like a clamp probe.</li>
        <li><b>Phasor diagram</b>: four channels, each measuring a voltage (<b>V</b>, across + and −) or a current (<b>I</b>, flowing in series from + to −). It draws them as arrows with CH1 at 0°, with their rms value and angle.</li>
        <li>Try <b>Examples → AC power &amp; three-phase</b>: power-factor correction, star and delta loads, the two-wattmeter method and a transformer.</li>
      </ul>
      <h3>Saving your work</h3>
      <p>Your work is saved automatically. Use <b>Save</b> / <b>Open</b> to keep projects as <b>JumperCraft project files (.wbproj)</b> — in the desktop app you can also double-click a .wbproj file to open it — and older .json projects still open; and <b>Export</b> for a picture of the breadboard (PNG/SVG), the sketch (.ino), a <b>schematic diagram</b> (an A4 sheet drawn from your circuit with standard symbols, a parts list and a title block — save it as SVG or PNG), or a netlist and parts list. The schematic draws the <b>wires</b>: parts are placed next to what they connect to and joined by right-angle wires; a dot marks joined wires, wires that cross without a dot are not connected, ⏚ is ground and × a pin that is not connected. Switch to <b>Net labels</b> in the preview for the label style (pins with the same label are connected).</p>
      <p><b>File → Export → SPICE netlist for LTspice</b> writes your circuit as a <b>.cir</b> file for LTspice (File → Open, then Run), using the same component models JumperCraft simulates plus BJT, MOSFET and op-amp models; the oscilloscope sets the <code>.tran</code> time. Digital parts (555, 74HC logic, displays) are listed as comments with the net of each pin. Export while the simulation runs to include the Arduino pins' present state (HIGH, LOW or PWM).</p>
      <h3>Learn from examples</h3>
      <p>The <b>Examples</b> menu has ready-made projects: blink, buttons, fading, potentiometer, traffic light, servo, LED matrix, melody, temperature, ultrasonic distance, PIR motion, Modulino, and analog electronics with the function generator, power supply and scope.</p>`,

    shortcuts: () => {
      const rows = [
        ['Editing', [
          ['Ctrl+C / Ctrl+X / Ctrl+V', 'Copy / cut / paste parts (paste lands at the mouse pointer)'],
          ['Ctrl+D', 'Duplicate selection'],
          ['Ctrl+drag a part', 'Drag out a copy'],
          ['R / Shift+R', 'Rotate selection clockwise / counter-clockwise'],
          ['Type a name (mouse over the workspace)', 'Search all parts and add the chosen one at the mouse — e.g. type <i>led</i>, <i>res</i>, <i>555</i> or <i>note</i>, then Enter'],
          ['N (mouse away from the workspace)', 'Add a note in the middle of the view'],
          ['Delete', 'Delete selection'],
          ['Ctrl+Z / Ctrl+Y (or Ctrl+Shift+Z)', 'Undo / redo changes to the circuit — also right after editing a value in the Inspector; works with any keyboard layout (e.g. Thai). In the sketch editor and text boxes they undo your typing'],
          ['Ctrl+A', 'Select everything'],
          ['Shift+click / Shift+drag', 'Add to selection / box select'],
          ['Double-click a part', 'Open its settings'],
          ['Right-click', 'Context menu (parts and wires)'],
          ['Press and hold (touch)', 'The same menu on a phone or tablet'],
          ['Esc', 'Cancel wire / close menu or dialog / clear selection'],
        ]],
        ['Wiring', [
          ['Click pin → click pin', 'Draw a jumper wire'],
          ['Drag from a pin', 'Draw a wire by dragging'],
          ['Click empty space while wiring', 'Add a joint'],
          ['Double-click a wire', 'Add a joint there'],
          ['Drag a joint / wire end', 'Move the joint / re-attach the wire'],
          ['Right-click a wire', 'Auto-route it, make it curved or straight, add/remove joints, change color'],
          ['0 – 9 (wire selected)', 'Color the wire, as in the resistor color code: 0 black, 1 brown, 2 red, 3 orange, 4 yellow, 5 green, 6 blue, 7 purple, 8 gray, 9 white. A new wire is selected, so just press the number after drawing it'],
          ['Drag a curved wire', 'Bend it there (File → New wires → Curved)'],
          ['Tidy wires (toolbar)', 'Auto-route the selected wires, or all wires'],
        ]],
        ['View', [
          ['Mouse wheel / pinch', 'Zoom'],
          ['Two-finger swipe', 'Pan (touchpad)'],
          ['Drag background / hold Space + drag', 'Pan'],
          ['Ctrl+= / Ctrl+− / Ctrl+0', 'Zoom in / out / fit everything'],
          ['Space (tap)', 'Fit everything in view (F also works with the mouse away from the workspace)'],
        ]],
        ['Sketch & simulation', [
          ['Ctrl+Enter', 'Start / stop simulation'],
          ['Ctrl+R', 'Verify the sketch'],
          ['Ctrl+U', 'Upload the sketch (restarts the board with the new code)'],
          ['F8', 'Debugger: pause / continue the sketch'],
          ['F9', 'Debugger: set / remove a breakpoint on the line with the cursor (or click the line number)'],
          ['F10', 'Debugger: run one line'],
          ['F11 / Shift+F11', 'Debugger: step into a function / out of it'],
          ['Ctrl+B', 'Show / hide the code panel (the circuit is refitted to the new space)'],
          ['Ctrl+Shift+B', 'Show / hide the parts panel (◧ Parts: the parts list and the inspector on the left)'],
          ['Drag a category heading', 'Reorder the parts list (right-click a heading: move up / down / to top, or reset the order)'],
          ['Ctrl+S / Ctrl+O', 'Save / open project. Click the project name in the toolbar to change it (● in the title and on Save = unsaved changes; JumperCraft asks before replacing or closing them)'],
          ['Ctrl+P', 'Print: choose the breadboard view, schematic, instrument screens, sketch and parts list, then print or save as PDF (File → Print…)'],
          ['Tab', 'Indent in the code editor'],
          ['F1', 'Open this help'],
        ]],
      ];
      return `<h2>Keyboard &amp; mouse shortcuts</h2><p class="sub">On a Mac, use Cmd instead of Ctrl.</p><div class="cols">` +
        rows.map(([title, list]) => `<div><h3>${title}</h3><table>${list.map(([a, b]) => `<tr><td style="white-space:nowrap">${a.split(' / ').map((s) => (/[A-Z][a-z]*\+|^[A-Z]$|^F\d|^Esc$|^Delete$|^Tab$/.test(s) ? k(s) : esc(s))).join(' / ')}</td><td>${esc(b)}</td></tr>`).join('')}</table></div>`).join('') +
        '</div>';
    },

    parts: () => {
      let html = '<h2>Parts &amp; boards</h2><p class="sub">Everything in the parts list. Double-click a part on the canvas to see its settings; hover a pin to see what it does.</p>';
      html += '<h3>Boards</h3><table><tr><th>Board</th><th>Logic</th><th>Notes</th></tr>';
      for (const t in WB.BOARDS) {
        const b = WB.BOARDS[t];
        html += `<tr><td>${esc(b.label)}</td><td>${b.vcc} V</td><td>${esc(b.info)}${b.qwiic ? ' <span class="tag">Qwiic</span>' : ''}${b.matrix ? ` <span class="tag">${b.matrix.w}×${b.matrix.h} matrix</span>` : ''}</td></tr>`;
      }
      html += '</table><div class="cols">';
      for (const cat of WB.CATEGORIES) {
        if (cat === 'Boards') continue;
        const list = Object.keys(WB.PARTS).filter((t) => WB.PARTS[t].category === cat);
        if (!list.length) continue;
        html += `<div><h3>${esc(cat)}</h3><ul>${list.map((t) => {
          const d = WB.PARTS[t];
          const how = d.interact === 'press' ? 'click to press' : d.interact === 'toggle' ? 'click to toggle' : d.interact === 'knob' ? 'drag to adjust' : d.interact === 'buttons' ? 'click A/B/C' : d.interact === 'panel' ? 'click its front-panel buttons' : '';
          return `<li>${esc(d.label)}${how ? ` <span class="tag">${how}</span>` : ''}</li>`;
        }).join('')}</ul></div>`;
      }
      return html + '</div>';
    },

    reference: () => `
      <h2>Arduino functions &amp; libraries</h2>
      <p class="sub">The simulator runs the common Arduino language subset. Unsupported things are reported as errors before the sketch runs.</p>
      <div class="cols">
        <div><h3>Digital &amp; analog I/O</h3><p><code>pinMode</code> (<code>INPUT</code>, <code>OUTPUT</code>, <code>INPUT_PULLUP</code>, <code>INPUT_PULLDOWN</code>), <code>digitalWrite</code>, <code>digitalRead</code>, <code>analogRead</code>, <code>analogWrite</code> (PWM pins ~3 5 6 9 10 11), <code>analogReadResolution</code>, <code>analogWriteResolution</code>, <code>analogReference</code> (UNO R3, Nano, Mega: <code>INTERNAL</code> or the AREF pin)</p></div>
        <div><h3>Time</h3><p><code>delay</code>, <code>delayMicroseconds</code>, <code>millis</code>, <code>micros</code></p></div>
        <div><h3>Sound &amp; pulses</h3><p><code>tone</code>, <code>noTone</code>, <code>pulseIn</code> (HC-SR04 echo, or a PWM / <code>tone</code> pin wired to it)</p></div>
        <div><h3>Interrupts</h3><p><code>attachInterrupt</code> (<code>RISING</code>, <code>FALLING</code>, <code>CHANGE</code>), <code>detachInterrupt</code>, <code>digitalPinToInterrupt</code>, <code>noInterrupts</code>, <code>interrupts</code></p></div>
        <div><h3>Math</h3><p><code>map</code>, <code>constrain</code>, <code>min</code>, <code>max</code>, <code>abs</code>, <code>sq</code>, <code>degrees</code>, <code>radians</code>, <code>sqrt</code>, <code>pow</code>, <code>sin</code>/<code>cos</code>/<code>tan</code>, <code>isnan</code>, <code>random</code>, <code>randomSeed</code>, <code>bitRead</code>/<code>bitWrite</code>/<code>bitSet</code>/<code>bitClear</code>/<code>bitToggle</code>, <code>lowByte</code>/<code>highByte</code></p></div>
        <div><h3>Serial Monitor</h3><p><code>Serial.begin</code>, <code>print</code>, <code>println</code> (with <code>DEC</code>/<code>HEX</code>/<code>BIN</code> or decimals), <code>printf</code>, <code>write</code>, <code>available</code>, <code>read</code>, <code>readString</code>, <code>readStringUntil</code>, <code>readBytesUntil</code>, <code>find</code>, <code>parseInt</code>, <code>parseFloat</code>. On the UNO Q, <code>Monitor</code> works the same way.</p></div>
        <div><h3>Language</h3><p>Variables and arrays (including 2-D), <code>const</code>, <code>#define</code> (also with parameters), <code>typedef</code>, <code>#if</code>/<code>#ifdef</code>/<code>#else</code>, functions (also several with the same name), <code>sizeof</code>, <code>static</code> locals, <code>if</code>/<code>switch</code>/<code>for</code>/<code>while</code>/<code>do</code>, range-for, <code>String</code>, casts, integer division and overflow like C (<code>int</code> is 16-bit on the UNO R3, Nano and Mega), lambdas <code>[]() { … }</code> (e.g. for <code>server.on</code>; captures <code>[x]</code>, <code>[&amp;]</code>, <code>[=]</code>, <code>-&gt; int</code>), functions passed to functions (<code>int (*fn)(int)</code>, <code>std::function&lt;int(int)&gt;</code>) and raw strings <code>R"rawliteral(…)rawliteral"</code> for web pages.</p></div>
      </div>
      <h3>Libraries (<code>#include</code>)</h3>
      <table>
        <tr><td><code>Servo.h</code></td><td><code>attach</code>, <code>write</code>, <code>writeMicroseconds</code>, <code>read</code>, <code>detach</code></td></tr>
        <tr><td><code>LiquidCrystal.h</code></td><td>LCD 16×2 (parallel): <code>LiquidCrystal lcd(rs, en, d4, d5, d6, d7)</code>; <code>begin</code>, <code>print</code>, <code>write</code>, <code>setCursor</code>, <code>clear</code>, <code>home</code>, <code>createChar</code>, <code>cursor</code>/<code>blink</code>, <code>display</code>/<code>noDisplay</code>, <code>scrollDisplayLeft/Right</code>, <code>autoscroll</code>. The LCD is found by its RS and E wiring.</td></tr>
        <tr><td><code>LiquidCrystal_I2C.h</code>, <code>Wire.h</code></td><td>LCD 16×2 with the I2C backpack (set the LCD's Interface to I2C, wire SDA/SCL): <code>init</code>/<code>begin</code>, <code>backlight</code>/<code>noBacklight</code> and the methods above</td></tr>
        <tr><td><code>Adafruit_NeoPixel.h</code></td><td><code>Adafruit_NeoPixel strip(n, pin, NEO_GRB + NEO_KHZ800)</code>; <code>begin</code>, <code>show</code>, <code>setPixelColor</code>, <code>Color</code>, <code>ColorHSV</code>, <code>fill</code>, <code>clear</code>, <code>setBrightness</code>, <code>numPixels</code></td></tr>
        <tr><td><code>Keypad.h</code></td><td><code>Keypad(makeKeymap(keys), rowPins, colPins, rows, cols)</code>; <code>getKey</code>, <code>waitForKey</code>, <code>isPressed</code>, <code>getState</code></td></tr>
        <tr><td><code>SoftwareSerial.h</code></td><td><code>SoftwareSerial nex(rx, tx)</code>; <code>begin</code>, <code>print</code>, <code>write</code>, <code>available</code>, <code>read</code>, <code>listen</code>. Talks to a <b>Nextion touch display</b> wired to those pins (display TX → rx, display RX → tx). Send Nextion instructions ending with three <code>0xFF</code> bytes, e.g. <code>t0.txt="hi"</code>, <code>n0.val=5</code>, <code>page 1</code>, <code>get n0.val</code>; touch events come back as <code>0x65 page id event FF FF FF</code>. A Nextion on D0/D1 works with <code>Serial</code> too (Mega: <code>Serial1</code>–<code>3</code>). The screen design is the display's <b>Screen layout</b> setting.</td></tr>
        <tr><td><code>TFT_eSPI.h</code> (CYD board)</td><td>The CYD's 320×240 screen: <code>TFT_eSPI tft = TFT_eSPI();</code> <code>init</code>, <code>setRotation</code>, <code>fillScreen</code>, <code>drawPixel</code>, <code>drawLine</code>, <code>drawRect</code>/<code>fillRect</code>, <code>drawRoundRect</code>/<code>fillRoundRect</code>, <code>drawCircle</code>/<code>fillCircle</code>, <code>drawEllipse</code>, <code>drawTriangle</code>/<code>fillTriangle</code>, <code>drawArc</code>, <code>drawWideLine</code>, gradients, <code>setTextColor</code>, <code>setTextSize</code>, <code>setTextFont</code> (1, 2, 4, 6, 7, 8), <code>setTextDatum</code>, <code>setTextPadding</code>, <code>print</code>, <code>drawString</code>, <code>drawCentreString</code>, <code>drawNumber</code>, <code>drawFloat</code>, <code>textWidth</code>, <code>color565</code>, <code>TFT_RED</code> … colours. GPIO21 is the backlight (<code>init()</code> switches it on). FreeFonts, sprites and images are not simulated.</td></tr>
        <tr><td><code>XPT2046_Touchscreen.h</code>, <code>SPI.h</code> (CYD board)</td><td>The CYD's touch panel: <code>XPT2046_Touchscreen ts(33, 36)</code>, <code>ts.begin(spi)</code>, <code>setRotation</code>, <code>touched()</code>, <code>getPoint()</code> → <code>TS_Point</code> with raw <code>x</code>, <code>y</code>, <code>z</code> (about 200–3700 and 240–3800; map them to pixels). Press and drag on the screen while the simulation runs. <code>SPIClass</code> / <code>SPI</code> exist so the usual CYD code compiles.</td></tr>
        <tr><td><code>Arduino_GFX_Library.h</code> (CYD 7" board)</td><td>The 7" CYD's 800×480 screen, as in the board's usual setup: <code>Arduino_ESP32RGBPanel *rgbpanel = new Arduino_ESP32RGBPanel(…)</code> and <code>Arduino_RGB_Display *gfx = new Arduino_RGB_Display(800, 480, rgbpanel, 0, true)</code> (the panel pins and timing are fixed on this board, so any values are accepted). <code>gfx-&gt;begin</code>, <code>fillScreen</code>, <code>drawPixel</code>, <code>drawLine</code>, rectangles, rounded rectangles, circles, ellipses, triangles, <code>fillArc</code>/<code>drawArc</code>, <code>setCursor</code>, <code>setTextColor</code>, <code>setTextSize</code>, <code>print</code>/<code>println</code>/<code>printf</code>, <code>setRotation</code>, <code>width</code>/<code>height</code>, <code>color565</code>, colours <code>RED</code> … (also <code>RGB565_RED</code> …). The backlight is GPIO2 — switch it on with <code>digitalWrite(2, HIGH)</code> or dim it with <code>ledcWrite</code>. <code>setFont</code> fonts and bitmaps are not simulated.</td></tr>
        <tr><td><code>TAMC_GT911.h</code> (CYD 7" board)</td><td>The 7" CYD's capacitive touch: <code>TAMC_GT911 ts = TAMC_GT911(19, 20, 18, 38, 800, 480)</code>, <code>begin</code>, <code>setRotation</code>, <code>read()</code>, then <code>isTouched</code>, <code>touches</code>, <code>points[0].x</code> / <code>.y</code>. With <code>ROTATION_NORMAL</code> the point is mirrored, as on the real board: <code>map(ts.points[0].x, 800, 0, 0, 799)</code>.</td></tr>
        <tr><td>ESP32 functions (all ESP32 boards)</td><td><code>ledcAttach</code>/<code>ledcWrite</code> (core 3) and <code>ledcSetup</code>/<code>ledcAttachPin</code> (core 2), <code>ledcRead</code>, <code>ledcWriteTone</code>, tasks (<code>xTaskCreate</code>, <code>xTaskCreatePinnedToCore</code>, <code>vTaskDelay</code>, <code>vTaskDelete(NULL)</code>), <code>dacWrite</code> (25, 26 on the ESP32; the S3 and C3 have no DAC), <code>rgbLedWrite</code> / <code>neopixelWrite</code> and <code>digitalWrite(RGB_BUILTIN, …)</code> (the ESP32-S3 DevKitC's RGB LED), 12-bit <code>analogRead</code>, <code>analogReadMilliVolts</code>, <code>analogSetAttenuation</code>/<code>analogSetPinAttenuation</code> (<code>ADC_0db</code> … <code>ADC_11db</code>), <code>touchRead(T0)</code> and <code>touchAttachInterrupt</code> (a touch = the pin connected to GND, e.g. through a pushbutton; the C3 has no touch pins), <code>IRAM_ATTR</code> interrupt handlers, hardware timers (<code>timerBegin</code>, <code>timerAttachInterrupt</code>, <code>timerAlarm</code> — and the core-2 <code>timerAlarmWrite</code>/<code>timerAlarmEnable</code>), <code>portENTER_CRITICAL</code>, <code>Serial2.begin(baud, SERIAL_8N1, rx, tx)</code> (Serial1/Serial2 send on their pins, not to the Serial Monitor), <code>ESP.getFreeHeap()</code> and friends, <code>esp_random()</code>. Wi-Fi: see the next row; Bluetooth is not simulated.</td></tr>
        <tr><td><code>WiFi.h</code>, <code>WebServer.h</code>, <code>ESPmDNS.h</code> (ESP32 boards)</td><td><b>Simulated Wi-Fi</b>: <code>WiFi.begin(ssid, password)</code> connects after about 1.5 s to any network name except a tutorial's placeholder such as "REPLACE_WITH_YOUR_SSID" (IP 192.168.1.50; <code>status</code>, <code>localIP</code>, <code>RSSI</code>, <code>scanNetworks</code>, <code>config</code>), <code>WiFi.softAP</code> (192.168.4.1; a password needs 8 characters or more, as on the board), <code>MDNS.begin("name")</code> (http://name.local/). <code>WebServer server(80)</code>: <code>on(uri[, method], handler)</code>, <code>onNotFound</code>, <code>begin</code>, <code>handleClient</code>, <code>send</code>, <code>sendHeader</code>, <code>sendContent</code>, <code>arg</code>/<code>hasArg</code>/<code>args</code>, <code>uri</code>, <code>method</code>. The raw style works too: <code>WiFiServer server(80)</code>, <code>WiFiClient client = server.available()</code>, <code>client.read</code>/<code>readStringUntil</code>/<code>println</code>/<code>stop</code> (a client that isn't stopped closes at the end of <code>loop()</code>, as when it goes out of scope on the board). A real ESP32 can't read its ADC2 pins while Wi-Fi is on: the simulation warns when a Wi-Fi sketch does. The <b>Web browser</b> window (🌐 Browser above the Serial Monitor) shows the pages: links and forms (GET and POST) go to the sketch, <code>&lt;meta http-equiv="refresh"&gt;</code> reloads; the page's own JavaScript doesn't run, and nothing reaches the real internet.</td></tr>
        <tr><td><code>Preferences.h</code> (ESP32 boards)</td><td><code>begin</code>, <code>putInt</code>/<code>getInt</code>, <code>putString</code>/<code>getString</code>, <code>putFloat</code>, <code>putBool</code> …, <code>isKey</code>, <code>remove</code>, <code>clear</code>, <code>end</code>. The values survive a restart of the sketch, until another project is opened.</td></tr>
        <tr><td><code>DHT.h</code></td><td>DHT11 / DHT22: <code>DHT dht(pin, DHT22)</code>; <code>begin</code>, <code>readTemperature</code>, <code>readHumidity</code>, <code>computeHeatIndex</code>. A new measurement every 2 s, as with the real library</td></tr>
        <tr><td><code>OneWire.h</code>, <code>DallasTemperature.h</code></td><td>DS18B20: <code>OneWire oneWire(pin); DallasTemperature sensors(&amp;oneWire);</code> <code>begin</code>, <code>getDeviceCount</code>, <code>requestTemperatures</code>, <code>getTempCByIndex</code>, <code>getTempFByIndex</code>, <code>setResolution</code> (no device addresses)</td></tr>
        <tr><td><code>Stepper.h</code></td><td><code>Stepper motor(steps, p1, p2, p3, p4)</code>; <code>setSpeed(rpm)</code>, <code>step(n)</code>. For the 28BYJ-48: <code>Stepper motor(2048, 8, 10, 9, 11)</code></td></tr>
        <tr><td><code>IRremote.h</code></td><td><code>IrReceiver.begin(pin)</code>, <code>decode()</code>, <code>decodedIRData.command</code>, <code>resume()</code> (and the older <code>IRrecv</code> / <code>decode_results</code>); NEC codes from the IR remote part</td></tr>
        <tr><td><code>Arduino_LED_Matrix.h</code></td><td>UNO Q / UNO R4 WiFi built-in matrix: <code>begin</code>, <code>loadFrame</code>, <code>renderBitmap</code>, <code>draw</code>, <code>loadSequence</code>, <code>play</code>, <code>clear</code>, plus <code>setPixel(x, y)</code></td></tr>
        <tr><td><code>Modulino.h</code></td><td><code>Modulino.begin()</code>; Buttons (<code>update</code>, <code>isPressed</code>, <code>setLeds</code>), Buzzer (<code>tone</code>, <code>noTone</code>), Pixels (<code>set</code>, <code>clear</code>, <code>show</code>, <code>RED</code>/<code>GREEN</code>/<code>BLUE</code>/<code>VIOLET</code>/<code>WHITE</code>, <code>ModulinoColor</code>), Knob (<code>get</code>, <code>set</code>, <code>isPressed</code>), Distance (<code>available</code>, <code>get</code>), Movement (<code>update</code>, <code>getX/Y/Z</code>), Thermo (<code>getTemperature</code>, <code>getHumidity</code>)</td></tr>
        <tr><td><code>Arduino_RouterBridge.h</code></td><td>UNO Q only: <code>Bridge.begin</code>, <code>Bridge.provide</code> (call it from the Serial Monitor with <code>@name args</code>), <code>Bridge.call</code>/<code>notify</code> (logged, Linux side not simulated), <code>Monitor</code></td></tr>
        <tr><td>Standard headers</td><td><code>math.h</code>, <code>stdlib.h</code>, <code>string.h</code> (<code>strcpy</code>, <code>strcmp</code>, <code>strtok</code>, <code>strstr</code>, <code>sscanf</code>, <code>strtol</code>, <code>memset</code>, <code>memcpy</code>, <code>memcmp</code> …), <code>stdint.h</code> … (accepted, nothing extra needed)</td></tr>
      </table>
      <h3>Not simulated</h3>
      <p>User-defined <code>class</code>/<code>struct</code>, templates, pointers other than simple ones (<code>int *p = &amp;x</code>, <code>data + 2</code> and <code>*text++</code> work), and libraries not listed above (for example Wire/I²C by hand, SPI, HTTP clients, Bluetooth; Wi-Fi only as the ESP32 web server above). On the UNO Q only the microcontroller side runs; the Linux/Python side is not simulated.</p>`,

    trouble: () => `
      <h2>Troubleshooting</h2>
      <h3>My LED doesn't light up</h3>
      <ul>
        <li>Check the direction: the <b>anode (+, longer leg)</b> goes toward the pin, the <b>cathode (−)</b> toward GND. Hover the legs to see which is which.</li>
        <li>Make sure the circuit reaches <b>GND</b>. Hover a pin while simulating: it shows the voltage, or "floating" if nothing drives it.</li>
        <li>Did you call <code>pinMode(pin, OUTPUT)</code>? Without it the pin only turns on its weak pull-up (you get a warning).</li>
        <li>Holes in the same <b>column</b> (a–e or f–j) are connected; holes in the same row are not. The center gap separates the two halves.</li>
      </ul>
      <h3>"LED burned out" or "pin is carrying … mA"</h3>
      <p>Put a 220 Ω – 1 kΩ resistor in series with the LED. Stop and restart the simulation to replace a burned LED.</p>
      <h3>digitalRead returns random values</h3>
      <p>The input is <b>floating</b>. Use <code>pinMode(pin, INPUT_PULLUP)</code> (pressed = LOW) or add a pull-down resistor.</p>
      <h3>Modulino "not found on the I2C bus"</h3>
      <p>Select the module and press <b>Connect to board</b>, or wire its GND, 3.3V, SDA and SCL to the board yourself. Call <code>Modulino.begin()</code> and the module's <code>begin()</code> in <code>setup()</code>.</p>
      <h3>A compilation error I don't understand</h3>
      <p>Look at the red badge above the code and the highlighted line. Common causes: a missing <code>;</code>, a misspelled name (the message suggests the right one), different capitalization (<code>serial</code> vs <code>Serial</code>), or a library that isn't supported (see <b>Arduino functions &amp; libraries</b>).</p>
      <h3>I can't move or wire parts</h3>
      <p>The circuit is locked while the simulation runs. Press <b>■ Stop</b> first.</p>
      <h3>No sound from the buzzer</h3>
      <p>Check the 🔊 button in the toolbar, and that the part's Sound setting isn't Muted. A <b>passive</b> buzzer needs <code>tone()</code> or PWM; an <b>active</b> one beeps with <code>digitalWrite(HIGH)</code> (change the type in its settings).</p>
      <h3>The scope says "not connected" or shows a flat line</h3>
      <p>Connect <b>CH1</b>/<b>CH2</b> to a hole or pin that is part of the circuit. Check the time base: a 50 Hz signal needs about 5–10 ms/div, a 10 kHz one about 20–50 µs/div. If the trace runs off the screen, change the volts per division.</p>
      <h3>The scope says "TOO FAST: press AUTO"</h3>
      <p>The signal has more periods on the screen than the scope can draw one by one, so the trace becomes a filled band. The voltages, average and frequency shown are still right. Press <b>AUTO</b>, or choose a faster time base, to see the waveform.</p>
      <h3>"Analog slow-motion" next to the run time</h3>
      <p>Fast signals (high frequency, or a fast scope time base) need many tiny time steps. When the computer can't calculate them in real time, the analog part runs slower than real time so the result stays correct. A slower time base or lower frequency brings it back to real time.</p>
      <h3>Zoom / pan with a touchpad</h3>
      <p>Pinch to zoom and swipe with two fingers to pan. Holding <kbd>Ctrl</kbd> while scrolling always zooms.</p>`,

    about: () => `
      ${aboutHeader()}
      <h3 class="about-h">What's new</h3>
      <h3>Coming in 2.0 (in development)</h3>
      <ul>
        <li><b>Exponential diode model</b>: diodes, LEDs and zeners follow the Shockley equation, so their I–V curves bend smoothly and small currents flow below the knee, like real parts (the 1N4148, 1N4001 and 1N5817 use their published SPICE values). Both solvers (Rust and JavaScript) give the same results, checked against the equation and an independent simulation of the examples.</li>
        <li><b>PCB view</b>: footprints, Arduino shields, traces on two layers with vias, an autorouter, a design rule check and Gerber + drill export for PCB makers.</li>
        <li><b>Schematic view</b>: edit the circuit as a schematic as well as on the breadboard, in tabs above the workspace, with Devices and Symbols tabs in the parts list; connections made in the schematic become tidy jumper wires on the breadboard, those made on the breadboard show in the schematic as dashed lines, and the simulation uses both.</li>
        <li><b>Logic gates</b>: gates, input switches, a clock, lamps, flip-flops, adders, a multiplexer, a counter, a 7-segment decoder and a hex display, with a truth table and simplified Boolean expressions (Parts → Logic, examples under Logic gates).</li>
        <li><b>Sound</b>: a speaker that plays the simulated waveform, a sound sensor (test tone, clap or your microphone), buzzers that follow tone() and PWM with a volume set by the drive voltage, per-part mute, and ⏺ to record the sound as a WAV file.</li>
        <li><b>Current flow</b>: moving dots show the current in every wire while the simulation runs (⇢ Flow in the toolbar).</li>
        <li><b>Data logger</b>: a floating window (📋 above the Serial Monitor) that turns the numbers your sketch prints into a table with their times, and saves it as CSV for MATLAB, Julia, Python or Excel. New example: <i>Data logger: capacitor charging, saved as CSV</i>.</li>
        <li><b>Real transistor model</b>: NPN, PNP and TIP120 transistors follow SPICE's Gummel-Poon equations with published model values (exponential junctions, β, Early effect, saturation), checked against an independent solution of the same equations and the datasheet values.</li>
      </ul>
      <h3>What's new in 1.8</h3>
      <ul>
        <li>1.8.4: fixes for the Quick simulation, checked against the real Arduino compiler. <b>Simple pointers</b> work: <code>swap(&amp;a, &amp;b)</code>, <code>sum(data + 2, 3)</code>, <code>while (*p) p++</code>; until now they gave wrong results without a message. <code>s[0] = 'X'</code> changes a String, <code>for (int &amp;x : list)</code> changes the list, and a <code>char</code> can be negative on the UNO R3, Nano and Mega. <code>return (int)x;</code>, a cast inside a cast, <code>uint8_t(x)</code>, <code>static_cast</code> and <code>State(x)</code> of an enum are accepted, and <code>NAN</code>, <code>INFINITY</code> and <code>lround</code> are known. In the Schematic tab, Duplicate keeps the shape of the breadboard wires.</li>
        <li>1.8.3: in the Schematic tab, tap <b>Space</b> to fit the drawing in view, or hold Space and drag to move it. The drawing also fits itself again when you open or close a side panel.</li>
        <li>1.8.2: in the Schematic tab, the mouse pointer turns into a finger when it is close to a pin, where a click starts or ends a wire. While you draw a wire it is a crosshair.</li>
        <li>1.8.1: an update from inside the app (<b>Help → Check for updates…</b>) leaves your shortcuts alone. A desktop shortcut that you deleted no longer comes back. The update to 1.8.1 itself can still add it one last time.</li>
        <li><b>Schematic tab</b>, next to <b>Breadboard</b>: build the circuit with symbols. Drag them in, click pin to pin to wire them, add ground symbols, rotate, copy and undo. Run the circuit there too: press buttons and turn knobs on the symbols.</li>
        <li><b>Automatic jumper wires:</b> open the Breadboard tab and the connections you made with symbols are there as tidy right-angle wires. Delete a wire in the schematic and its jumper goes too.</li>
        <li><b>Wires you add on the breadboard</b> show in the schematic as dashed lines. Click one, or press <b>Wire all</b>, to draw it. <b>Auto-arrange</b> lays out the whole schematic.</li>
        <li><b>Devices and Symbols</b> tabs in the parts list show each part as the real device or as its symbol. They switch along with the workspace.</li>
      </ul>
      <h3>What's new in 1.7</h3>
      <ul>
        <li><b>Thai</b>: choose <b>File → Language · ภาษา → ไทย</b>. The language changes at once, also during a simulation, and JumperCraft remembers it. English stays the default.</li>
        <li>In Thai: menus, buttons, messages, part names (with the English term, and the parts search finds both), warnings about the circuit, common hints for errors in a sketch, and a short Getting started page.</li>
        <li>Still in English: the other help pages, the examples and some rarer messages. Arduino code, part numbers and the compiler's own error messages stay English on purpose.</li>
      </ul>
      <h3>What's new in 1.6</h3>
      <ul>
        <li>1.6.1: <b>Testing parts</b>, a new group of eight examples that measure real parts as their datasheets do: a transistor's gain, a MOSFET's threshold, a Zener diode, a 7805, a thyristor's trigger and holding current, an op-amp's largest output, and an Arduino as a diode tester and as a capacitance meter.</li>
        <li><b>Many more standard parts.</b> Transistors (2N3904, BC337, BD139, TIP31C …), MOSFETs (IRF540N, 2N7000, BS170 …), diodes and Zeners from 3.3 to 24 V, a bridge rectifier, thyristors and TRIACs; op-amps (TL081, TL072, NE5532, MCP6002, LM324), comparators (LM393, LM339, LM311), the LM317, more 78xx and 79xx regulators and the TL431.</li>
        <li><b>Chips, sensors and motors:</b> 74HC14, 74HC74, 74HC138, 74HC161, 74HC165, CD4017, CD4051, ULN2003, A4988; DHT11 / DHT22, DS18B20, LM35 and NTC sensors; the stepper motors 28BYJ-48 and NEMA 17.</li>
        <li><b>Libraries</b> in the Quick simulation: <code>DHT.h</code>, <code>OneWire.h</code>, <code>DallasTemperature.h</code> and <code>Stepper.h</code>. <code>Stepper.h</code> also works in Real ATmega mode.</li>
        <li><b>Search by type number:</b> <i>BC337</i> finds the NPN transistor and adds it as a BC337.</li>
        <li>Seven new examples: bridge rectifier, LM317 power supply, thyristor, running light with a 555 and a CD4017, DHT22, DS18B20, and a stepper motor.</li>
        <li>Real ATmega mode: pins that a sketch switches quickly are no longer taken for PWM in circuits with stepper motors or clocked chips.</li>
      </ul>
      <h3>What's new in 1.5</h3>
      <ul>
        <li><b>Graph in the Serial Monitor</b>: press Graph to see the numbers a sketch prints as lines, up to 8 of them, with their names (<code>temp:21.5,light:300</code>).</li>
        <li><b>Measurements follow the circuit</b>: the simulation chooses its own time step, so the oscilloscope, the data plotter and the meters show the same signal at every setting. A signal too fast for the oscilloscope's time base shows as a band with the right voltage and frequency and the hint "TOO FAST: press AUTO". The data plotter keeps the shape and the peaks of fast signals.</li>
        <li>An inductor that is switched off gives a spark of about 1000 V. The power meter's reactive power is right for distorted currents, a short circuit on the mains gives a warning, and the SPICE export keeps the phase angles of three-phase sources.</li>
        <li>Wiring: automatic wires keep off the pins, a wire can start at another wire's end, and Delete while drawing removes only that wire. The number keys 0–9 color the selected wires with the resistor color code.</li>
        <li>Easier to start: the project name is in the toolbar, the parts search shows everyday parts first, double-clicked parts go to a free place, and typing a part name on the canvas searches even when a part is selected. The data plotter's CH4 is blue. On an upright tablet one side panel is open at a time.</li>
        <li>Circuits with capacitors keep the sketch's time on a slow computer, and the run time counts from the start of the sketch.</li>
      </ul>
      <h3>What's new in 1.4</h3>
      <ul>
        <li>1.4.4: a character joined to a String stays a character (<code>String(x) + ',' + x</code> gives <code>5,5</code>), and <code>Serial.println(Serial.read())</code> shows the number of the character, as on the board. The <b>current limit</b> of a power supply now protects LEDs and bulbs. New functions: <code>isnan</code>, <code>sscanf</code>, <code>strtol</code>, <code>Serial.find</code>, <code>Serial.readBytesUntil</code>, <code>bitToggle</code>, <code>pgm_read_word</code> and more. <code>sprintf</code> and the rounding of decimals match the board. Correct code that was refused now runs (tables of texts, <code>sizeof a</code>, a variable called <code>window</code>), and more mistakes are explained before the sketch runs, on the right line: a forgotten bracket or quote, <code>float x = 3,5;</code>, a parameter without a type.</li>
        <li>1.4.3: the Quick simulation follows C++ much more closely. Number types behave as on the board (<code>int</code> overflow, <code>byte</code>, integer division, <code>float</code>) in expressions, arrays, parameters and return values. <code>#define</code> with parameters, <code>#if</code>/<code>#ifdef</code>/<code>#else</code>, <code>typedef</code>, overloaded functions, <code>sizeof</code>, <code>strtok</code>, <code>strstr</code>, <code>memset</code>, <code>memcpy</code>, <code>serialEvent()</code>. Common mistakes, such as text used as a number or a missing <code>return</code> value, are reported before the sketch runs, with a hint. Interrupts no longer miss edges; <code>digitalRead</code> and <code>pulseIn</code> work on PWM pins. ESP32: <code>xTaskCreate</code>, <code>vTaskDelay</code>, <code>ledcRead</code> and <code>Preferences.h</code>.</li>
        <li>1.4.2: more fixes from a second student-style test. Lambdas: declarations inside a lambda stored in a variable, <code>[=]</code> copies, <code>int &amp;x</code> parameters, <code>-&gt; int</code>, <code>[]{ … }</code>. Functions passed to functions (<code>int (*fn)(int)</code>, <code>std::function</code>). ESP32 hardware timers (<code>timerBegin</code>, <code>timerAttachInterrupt</code>, <code>timerAlarm</code>, and the core-2 functions), <code>portENTER_CRITICAL</code>, <code>DAC1</code>/<code>DAC2</code>. <code>#include &lt;WiFiClient.h&gt;</code> works (the ESP32 HelloServer example), and ESPAsyncWebServer says what to use instead. Serial1/Serial2 send on their pins, not to the Serial Monitor, as on the board. Messages use the DevKitC's IO names and the XIAO's D names. The Web browser window opens in free space beside the circuit; searching "wifi" finds the ESP32 boards.</li>
        <li>1.4.1: ESP32 fixes from a student-style test. Lambdas stored in a variable work when called (<code>add(2, 3)</code>), and <code>[x]</code> copies <code>x</code>; <code>IRAM_ATTR</code> interrupt handlers compile. New: <code>analogReadMilliVolts</code>, <code>analogSetAttenuation</code> (<code>ADC_0db</code> … <code>ADC_11db</code>), <code>touchRead(T0)</code> and <code>touchAttachInterrupt</code>, <code>TX</code>/<code>RX</code>. Web browser: long pages scroll to the end, Back returns to the first page (from the history, without asking the board again), it opens beside the code panel. A raw <code>WiFiClient</code> without <code>client.stop()</code> answers at the end of <code>loop()</code>. Closer to the real board: a tutorial's placeholder network name doesn't connect, <code>softAP</code> refuses passwords under 8 characters, ADC2 pins warn in Wi-Fi sketches, strapping pins are explained. Warnings use the board's pin names (XIAO: D7 (GPIO20)). Parts search matches every word; opening a project clears the Serial Monitor.</li>
        <li>1.4.0: four more <b>ESP32 boards</b> — ESP32 DevKitC V4 (38 pins), <b>ESP32-S3-DevKitC-1</b> with its RGB LED (<code>rgbLedWrite</code>, <code>digitalWrite(RGB_BUILTIN, …)</code>, NeoPixel on GPIO48), <b>ESP32-C3 SuperMini</b> and <b>Seeed XIAO ESP32-C3</b>. <b>Simulated Wi-Fi</b> for every ESP32 board: <code>WiFi.h</code>, <code>WebServer.h</code>, <code>WiFiServer</code>/<code>WiFiClient</code> and <code>ESPmDNS.h</code>, with a <b>Web browser</b> window (🌐 Browser) that shows the board's pages — links and forms go to your sketch. Sketches can use lambdas (<code>[]() { … }</code>) and raw strings (<code>R"rawliteral(…)rawliteral"</code>). New examples: Wi-Fi web server, ESP32-S3 colour wheel, C3 SuperMini on a breadboard.</li>
      </ul>
      <h3>What's new in 1.3</h3>
      <ul>
        <li>1.3.3: <b>device models checked against textbook problems</b> — the 555 monostable times out, an op-amp Schmitt trigger has hysteresis, op-amp oscillators (relaxation, Wien bridge) start, latches built from logic gates hold their state, and a transistor amplifier has the textbook gain (r'e = 25 mV / I<sub>E</sub>). The Bode plotter's phase no longer jumps on a flat response.</li>
        <li>1.3.2: <b>more accurate measuring</b> — the multimeter and panel meters average over time like a real meter, so a DC reading of a rectifier or an AC signal holds steady; the Bode plotter finds the −3 dB points of a sharp resonance exactly; the scope reads peak-to-peak more exactly; 10 MΩ and larger resistors are no longer loaded by the simulator. Dragging an instrument by its panel now moves it, and a burned-out LED says which resistor to use.</li>
        <li>1.3.1: <b>clearer simulation modes</b> — a note above the sketch says what Real ATmega mode can't do, and which parts of your circuit don't work in it, with a button back to the Quick simulation, and a new Help page, <i>Simulation modes</i>, compares the two. On the web, a link can open an example, and start it: add <code>#example=uno-r3-traffic-light&amp;run</code> to the app's address. The Arduino Mega now has its pins A6 and A7. Opening a project from a newer version says what this version can't read, before it opens.</li>
        <li>1.3.0: a <b>sketch debugger</b> for the Quick simulation — click a line number to set a breakpoint, pause and run the sketch line by line, and see the values of your variables (see Getting started). Line numbers no longer disappear when you scroll down a long sketch.</li>
      </ul>
      <h3>What's new in 1.2</h3>
      <ul>
        <li>1.2.2: <b>tidier wires</b> — auto-routed wires no longer run on top of each other, and the LCD 16×2 example has a shorter, clearer layout. New example: <i>I2C LCD 16×2: only 4 wires</i>, which also runs in Real ATmega mode.</li>
        <li>1.2.1: <b>I2C and SPI in Real ATmega mode</b> — the LCD 16×2 with the I2C backpack works with the real <code>LiquidCrystal_I2C</code> library (address 0x27), and a 74HC595 works with <code>SPI.transfer()</code>. A logic analyzer on SDA/SCL or MOSI/SCK shows the signals bit by bit. If nothing answers at an I2C address, a message tells you what to check.</li>
        <li><b>Real ATmega mode</b> for the UNO R3, Nano and Mega 2560 (the menu above the sketch): the real compiled firmware runs on an emulated ATmega328P / ATmega2560, instruction by instruction (the open-source <b>avr8js</b> emulator). The desktop app compiles your sketch with the official Arduino compiler (arduino-cli, downloaded once on first use); on the web, run a <b>.hex file</b> from the Arduino IDE (Sketch → Export Compiled Binary). Pins, PWM, <code>tone()</code>, servos, <code>analogRead</code>, interrupts on pins 2/3 and <code>Serial</code> are connected to the circuit. The quick simulation stays the default.</li>
        <li><b>Share as a link</b> (File menu): the whole project is packed into a link — paste it into a chat, an LMS page or a worksheet, and whoever opens it gets their own copy in the web version. Nothing is uploaded.</li>
        <li>Two new boards: <b>ESP32 DevKit V1</b> and <b>Raspberry Pi Pico</b>, each with an example.</li>
        <li><b>Upload</b> and <b>Run</b> show an upload progress bar above the sketch, as when you upload to a real board (about 1–3 s, longer for a bigger program; click the bar to skip it).</li>
        <li><b>Bill of materials</b> export (File → Export → Bill of materials, .csv): the parts list with quantities, ready for a spreadsheet or an order.</li>
      </ul>
      <h3>What's new in 1.1</h3>
      <ul>
        <li>1.1.6: a tidier <b>schematic diagram</b> — resistors, capacitors, LEDs and diodes stand upright where that makes shorter, cleaner wires, a part going to ground has the ground symbol below it, the Arduino board is placed first with the other parts around it, and the drawing keeps the shape of the sheet (not a long strip or a tall column) and is centred, so it is printed bigger.</li>
        <li>1.1.5: without an Arduino board in the circuit the sketch panel is <b>disabled</b> — the code is greyed out, Verify and Upload are off, and a note asks you to add a board; it turns back on when a board is added, with your code still there.</li>
        <li>1.1.4: the sketch is checked only when you press <b>Verify</b>, <b>Upload</b> or <b>Run</b> (not while you type), as in the Arduino IDE; with a board in the circuit, <b>Run</b> compiles and uploads the sketch first and does not start when there are errors; a missing <code>setup()</code> or <code>loop()</code> is also caught before a board is added, and is listed together with other errors; new projects start with the Arduino IDE's empty <code>setup()</code> / <code>loop()</code> sketch.</li>
        <li>1.1.3: big <b>✓ Verify</b> (Ctrl+R) and <b>→ Upload</b> (Ctrl+U) buttons above the sketch, as in the Arduino IDE — Upload restarts the board with your new code, and the button turns orange when the running code is out of date; a sketch without <code>setup()</code> or <code>loop()</code> is an error (with a hint for <code>Loop()</code> and other misspellings); and the compiler lists <b>every error at once</b>, marks every error line, and jumps to a line when you click its error.</li>
        <li>1.1.2: the 4-channel oscilloscope is drawn a quarter bigger, and the three-phase star-load example explains how to see the floating star point when the neutral is open.</li>
        <li>1.1.1: the three-phase source, three-phase load and motor, the three-phase power analyzer and the phasor diagram are drawn <b>twice as big</b> (easier to read next to the oscilloscope), the current probe a third bigger; the phasor diagram's readout stays inside its screen, and a neutral current of zero reads 0 A.</li>
        <li><b>AC power and three-phase circuits</b> (Parts → AC power): single- and three-phase AC sources, R-L-C loads rated in watts and power factor, single- and three-phase induction motors, a power-factor-correction capacitor, star (Y) and delta (Δ) three-phase loads (balanced or unbalanced), an ideal transformer, a current probe, a <b>power meter</b> (P, Q, S, PF), a <b>three-phase power analyzer</b> (per phase, totals, line voltages, neutral current, two-wattmeter method) and a <b>phasor diagram</b>.</li>
        <li>A <b>4-channel oscilloscope</b> (the 2-channel one is still there), and both scopes go up to <b>200 V/div</b> for mains voltages.</li>
        <li>Four new examples under <b>AC power &amp; three-phase</b>.</li>
      </ul>
      <h3>What's new in 1.0</h3>
      <ul>
        <li>1.0.1: <b>Help → Download for Windows…</b> in the web version opens the page with the newest desktop installer.</li>
        <li><b>1.0.0</b>: the first stable release of JumperCraft — everything from the betas and release candidates below. From now on the desktop app tells you when a new version is out (Help → Check for updates…).</li>
        <li>1.0.0-rc.3 (update 3): <b>in-app updates</b> (desktop app) — JumperCraft looks for a new release once a day (or Help → <b>Check for updates…</b>), downloads it in the background with a progress bar, checks its SHA-256 checksum against GitHub's, and installs it with <b>Restart and update</b> (you are asked to save first). Release candidates and betas are offered only to someone already running one.</li>
        <li>1.0.0-rc.3 (update 2): the oscilloscope keeps <b>0 V on the centre line</b> for both channels — in the examples and after AUTO (POS ▲ ▼ still moves it).</li>
        <li>1.0.0-rc.3 (update): the oscilloscope also triggers on <b>Arduino PWM and digital signals</b> (not only analog circuits) and puts the rising edge at the <b>centre of the screen</b>, marked by an orange <b>T</b> at the top.</li>
        <li>1.0.0-rc.3: <b><code>sprintf</code> / <code>snprintf</code></b> into a <code>char</code> buffer (as on the real UNO R3, Nano and Mega, <code>%f</code> prints <code>?</code> — use <code>dtostrf()</code>), the C string functions <code>strlen</code>, <code>strcmp</code>, <code>strcpy</code>, <code>strcat</code> (and the <code>n</code> versions), <code>atoi</code>, <code>atof</code>, <code>itoa</code>, <code>dtostrf</code>; <code>char name[] = "abc"</code> is now a real character array (<code>name[0] = 'X'</code> works); and <b><code>enum</code></b> — plain, with values (<code>RUNNING = 5</code>), <code>enum class</code> (<code>Mode::FAST</code>) and <code>typedef enum</code>; the enum's name works as a type.</li>
        <li>1.0.0-rc.2 (update 2): <b>Arduino code now behaves like on the real board</b> in five cases that used to give silently wrong results: <b>integer overflow</b> (on the UNO R3, Nano and Mega <code>int</code> is 16-bit, so 30000 + 30000 = −5536; <code>byte</code> 255 + 1 = 0; <code>unsigned int</code> 0 − 1 = 65535 — 32-bit boards wrap at 32 bits), including <code>x++</code>, <code>x--</code> and <code>&lt;&lt;=</code>; <b>floats always print with 2 decimals</b> (<code>sqrt(16.0)</code> prints 4.00); <b>String methods that change the string</b> (<code>toUpperCase()</code>, <code>toLowerCase()</code>, <code>trim()</code>, <code>replace()</code>, <code>remove()</code>, <code>setCharAt()</code>, <code>concat()</code>); <b>char arithmetic</b> (<code>'A' + 2</code> is 'C', <code>c - 'a'</code> is a number); and <b>reference parameters</b> (<code>void swap(int &amp;a, int &amp;b)</code> changes the caller's variables).</li>
        <li>1.0.0-rc.2 (update): the <i>Diode V-I curve</i> and <i>LED I–V curve</i> examples and Help explain how diodes are modelled (a knee + straight line) and where that differs from a real, smoothly bending diode.</li>
        <li>1.0.0-rc.2: <b>more accurate PWM and square waves in circuits with capacitors or coils</b> — each time step now uses the exact part of the step the signal is high, so the average no longer depends on the time step (the <i>PWM + RC filter</i> example now gives exactly 3.3 V × duty cycle; it was up to 4 % high). Help and the <i>555 timer LED blinker</i> example explain <b>probe loading</b> — the oscilloscope's 1 MΩ input on the timing capacitor makes the blink timing differ a few percent from the formula, as on a real breadboard.</li>
        <li>1.0.0-rc.1: the first <b>release candidate</b> for JumperCraft 1.0 — no new features are planned before 1.0.0, only fixes. Data plotter fixes — the <b>Run for</b> time counts from when the sketch starts (not while it loads) and the graph always reaches the set time; opening another project clears the old recording; a mouse wheel over an empty graph no longer turns auto scale off; printing several plotters scales each graph to its own data; Esc closes the plot window; Ctrl+Enter and other shortcuts work while typing in the Run-for box; a value over 1 hour shows as 3600 s; very long recordings keep sharp edges and exact CSV times.</li>
        <li>1.0.0-beta.7 (update): the Data plotter's window opens with a <b>double-click</b> on the part; a single click now just selects it (and dragging moves it), like any other part.</li>
        <li>1.0.0-beta.7: <b>more realistic boards</b> — every board is redrawn: shaded PCB with copper-ringed mounting holes, metal USB (USB-B on the UNO R3 and Mega, USB-C on the R4 and UNO Q, Mini-USB on the Nano), black DC jack, black female headers, chips with legs (the ATmega328P in its socket on the UNO R3), crystal, regulator, capacitors, reset button, ICSP headers and SMD LEDs (L, TX, RX, ON). The CYD boards get a glossy screen bezel, metal buttons and USB. Pins and sizes are unchanged, so projects open exactly as before.</li>
        <li>1.0.0-beta.6 (update 2): the plot is now a <b>floating window</b> — double-click the Data plotter (or press SHOW PLOT) to open it; move it by its title bar, resize it from the corner, double-click the title bar to put it back. The Serial Monitor is on its own again. <b>PNG</b> (in the plot window, or File → Export → Data plotter graph) saves the graph as an image. <b>Print</b> shows the Data plotter's graph (with its markers and their readout) instead of a picture of the part.</li>
        <li>1.0.0-beta.6 (update): the Data plotter has a <b>SHOW PLOT</b> button on the part (drawn twice as large), and the graph has <b>time markers</b> (T1, T2, Δt, frequency, values at each marker), <b>value markers</b> (V1, V2, ΔV), <b>zoom</b> (mouse wheel, Shift + wheel, or the − + buttons; drag to pan) and <b>Auto</b> scale (or double-click).</li>
        <li>1.0.0-beta.6: <b>Data plotter</b> (Instruments) — records up to four voltages, each between a <b>+</b> and a <b>−</b> probe (leave − open to measure against GND), over the whole run, and draws them in the new <b>Plotter</b> tab next to the Serial Monitor. Point at the graph to read values; <b>CSV</b> saves the data for MATLAB, Julia, Python or Excel. New <b>⏱ simulation time</b> in the toolbar: the simulation stops by itself after that time (it is saved with the project). <b>↻ Run again</b> (toolbar and Plotter tab) starts over from the beginning. New example: <i>Data plotter: capacitor charging curve</i>.</li>
        <li>1.0.0-beta.5 (update): <b>Feedback on GitHub</b> in the Help menu — <b>Report a problem…</b> (the form on GitHub already has your JumperCraft version filled in), <b>Suggest a feature…</b> and <b>Contribute (pull requests)…</b>, and <b>Support JumperCraft ♥</b> to donate through GitHub Sponsors; the same buttons are on this About page. While the simulation runs, clicking a wire shows only its two ends, not its joints (wires can't be changed while it runs). The DC power supply's readings fit inside its screen again.</li>
        <li>1.0.0-beta.5: a <b>General</b> category at the top of the parts list with the parts used most often (Arduino UNO R3, half breadboard, resistor, LEDs, pushbutton, switch, potentiometer, LDR, buzzer, servo, capacitors, diode, transistor, battery, multimeter) — they are still in their own categories too. The <b>Inspector</b> shows a <b>picture</b> of the selected part next to its <b>standard schematic symbol</b>.</li>
        <li>1.0.0-beta.4: <b>Curved wires</b>, as in Fritzing — choose <b>File → New wires → Curved</b>, then drag a wire anywhere to bend it; right-click a wire to make it curved or straight. Curved wires follow their pins when you move a part and are left alone by Tidy wires. <b>Nicer parts</b>: LEDs (clear epoxy with the die inside), pushbuttons (steel cover and rivets), the slide switch, and batteries — now drawn as AA cells in a holder (1.5–6 V), an 18650 Li-ion cell (3.7 V) or a 9 V battery with snap terminals — plus shading on resistors, capacitors and diodes.</li>
        <li>1.0.0-beta.3: a <b>Support JumperCraft ♥</b> button on this About page — if JumperCraft helps you or your students, you can support its development through GitHub Sponsors.</li>
        <li>1.0.0-beta.2: <b>Wirebench is now JumperCraft.</b> The old name turned out to be used already by another electronics tool. Your work carries over: the autosave, settings, “My examples” (the old Wirebench examples folder is still read) and <code>.wbproj</code> project files all keep working, and installing JumperCraft removes the old Wirebench program. The web version moved to <b>isboonto.github.io/jumpercraft</b>; the old address forwards there.</li>
        <li>1.0.0-beta.1: the first <b>1.0 beta</b> — everything from 0.1 to 0.12 in one release, and the first with ready-made Windows installers on GitHub (Releases, marked “Pre-release”). New in it: the <b>dual power supply</b> can <b>sweep</b> — its <b>SWP</b> button makes a channel ramp from a start voltage to its set voltage (or up and down) over a sweep time, for I–V curves on the scope in X-Y mode; new example <i>LED I–V curve: DC sweep on the dual power supply</i>. Both power supplies are now drawn twice as large, so their buttons and displays are easier to use. <b>Auto-routing</b>: wires no longer end in a slanted piece after you move a part or drag a wire's end — they are routed again (wires you shaped yourself keep their joints and get right-angle corners), and older projects with the power supplies open with tidy wires. Auto-routing can no longer be switched off (the “Auto-route new wires” menu item and “Remove joints” are gone), so wires always run at right angles. <b>Phones and tablets</b>: on a phone the toolbar wraps onto more rows (so <b>Run</b> is always visible), the circuit fills the screen and the Parts and Code panels slide over it; on an upright iPad the toolbar also wraps instead of hiding Rotate and Tidy wires. On iPad and iPhone a part now moves with <b>one finger</b> (Safari used to take one-finger drags for scrolling). <b>Breadboards</b> have a grip frame round the holes, so they are easy to move with a finger. <b>Wires</b> can be dragged at any point: a horizontal piece moves up or down, a vertical one left or right, and the wire stays at right angles and on its pins. On a touch screen, <b>press and hold</b> (half a second) opens the same menu as a right-click — also on iPad, which had no menu before — and a wire's menu is the same wherever you press it (<b>Remove joint</b> takes the nearest joint). Please report anything that doesn't work as expected; fixes come as further betas before 1.0.0.</li>
      </ul>
      <h3>What's new in 0.12</h3>
      <ul>
        <li>0.12.1: the <b>web version loads about four times faster</b>. Since 0.9.1 its security policy had made Chrome and Edge download its 18 program files one after another; they now download all at once, together with the circuit solver. The Examples menu has a new <b>Touch screens: Nextion &amp; CYD</b> heading for the Nextion and CYD examples.</li>
        <li>0.12.0: new board <b>CYD 7"</b> (ESP32-8048S070C, ESP32-S3). Its 800×480 screen works with the <b>Arduino_GFX</b> library (the usual <code>Arduino_ESP32RGBPanel</code> / <code>Arduino_RGB_Display</code> setup compiles as it is; <code>gfx-&gt;fillScreen</code>, shapes, arcs, text, rotation) and its capacitive touch with <b>TAMC_GT911</b> (<code>read()</code>, <code>isTouched</code>, <code>points[0]</code>). The backlight is GPIO2: the screen stays dark until the sketch switches it on (a hint says how), and <code>ledcWrite</code> dims it. Connectors P1–P4 (IO17–20, IO11–13, TX/RX); BOOT button. New example: <i>CYD 7" · touch screen</i>.</li>
      </ul>
      <h3>What's new in 0.11</h3>
      <ul>
        <li>0.11.0: new board <b>CYD — ESP32 Cheap Yellow Display</b> (ESP32-2432S028R). Its 2.8" 320×240 screen works with the <b>TFT_eSPI</b> library (shapes, arcs, gradients, text in fonts 1/2/4/6/7/8, rotation; GPIO21 is the backlight) and its touch panel with <b>XPT2046_Touchscreen</b> — press and drag on the screen while the simulation runs. On the board: RGB LED (4/16/17, LOW = on), light sensor (34 — drag it to change the light), BOOT button (0), speaker (26); connectors P1, P3 and CN1 to wire your own parts. ESP32 functions: <code>ledcAttach</code>/<code>ledcWrite</code> (and the older <code>ledcSetup</code>/<code>ledcAttachPin</code>), <code>dacWrite</code>, 12-bit <code>analogRead</code>, <code>Serial2.begin(baud, SERIAL_8N1, rx, tx)</code>. Clear errors for input-only pins and pins used by the screen. Two new examples.</li>
      </ul>
      <h3>What's new in 0.10</h3>
      <ul>
        <li>0.10.0: new part <b>Nextion 7" touch display</b> (Displays). Design its screen in the <b>Screen layout</b> setting — one object per line with the Nextion Editor's names (text, number, float, button, toggle, checkbox, slider, progress bar, gauge, waveform; several pages) — and drive it with the real Nextion instructions (<code>t0.txt="hi"</code>, <code>n0.val=5</code>, <code>page 1</code>, <code>get</code>, <code>vis</code>, <code>cls</code>/<code>fill</code>/<code>line</code>/<code>cir</code>/<code>xstr</code>, <code>add</code> …, each ending with three <code>0xFF</code>). Touch it while the simulation runs: it sends real touch events (<code>0x65 page id event</code>), <code>get</code> replies and error codes. New library <b>SoftwareSerial.h</b>; a Nextion on D0/D1 also works with <code>Serial</code> (Mega: <code>Serial1</code>–<code>3</code>). Warnings for swapped TX/RX, a different baud rate and wrong attribute names. New example: <i>UNO R3 · Nextion 7" touch display</i>.</li>
      </ul>
      <h3>What's new in 0.9</h3>
      <ul>
        <li>0.9.2: <b>Export → Schematic diagram</b> and <b>Print</b> always start with the connections drawn as <b>wires</b>. Net labels is still one click away (“Connections: Wires | Net labels”), but is no longer remembered — a remembered choice made it look as if the wires had disappeared.</li>
        <li>0.9.1: <b>security</b> — project files are checked when they are opened, so a shared or downloaded project can no longer slip script into JumperCraft through a part setting or wire colour; sketches can't reach outside the simulator (names starting with <code>__</code>, <code>this</code>, <code>.constructor</code> and similar JavaScript internals are refused — none of them are Arduino C++); and a content security policy blocks injected scripts in both the desktop app and the web version. Print: a new <b>Schematic: Wires / Net labels</b> choice (default Wires) — the printout no longer follows the last choice in the schematic export.</li>
        <li>0.9.0: <b>File → Print…</b> (Ctrl+P). Choose the breadboard view, schematic, instrument screens (each instrument enlarged, exactly as it shows now — for lab reports), sketch with line numbers, and parts list &amp; netlist; add a title and your name; pick A4 or Letter, landscape or portrait. Each section starts a new page. Choose “Save as PDF” as the printer to get a PDF.</li>
        <li>New oscilloscopes start with 0 V in the middle of the screen for both channels.</li>
      </ul>
      <h3>What's new in 0.8</h3>
      <ul>
        <li>0.8.0: two new instruments. The <b>Bode plotter</b> sweeps a small sine from START to STOP and plots gain (dB) and phase against frequency, with the −3 dB points marked — it simulates every frequency through the full solver, so op-amps and transistors work too (SPICE export: an <code>.ac</code> analysis). The 8-channel <b>logic analyzer</b> draws timing diagrams with an edge trigger and records every edge of fast sequences such as <code>shiftOut()</code>. New examples: <i>Bode plot: RC low-pass and Sallen-Key filters</i> and <i>Logic analyzer: watch shiftOut() and a 74HC595</i>.</li>
      </ul>
      <h3>What's new in 0.7</h3>
      <ul>
        <li>0.7.3: one <b>File</b> menu for New, Open, Save, Export and Theme, and small line icons in front of every menu item (File, Help, right-click and category menus) and on the toolbar's edit buttons.</li>
        <li>0.7.2: fixed the <b>◧ Parts</b> button — hiding the left panel showed a black area instead of a wider canvas. <b>Tidy wires</b> and auto-route now have a wire-route icon instead of ✨.</li>
        <li>0.7.1: <b>unsaved changes</b> are tracked — a ● in the title and on Save, and JumperCraft asks <i>Save / Don't save / Cancel</i> before New, Open, an example, a double-clicked project or closing the window (the desktop window title now shows the project name). New <b>compact Voltmeter and Ammeter</b> (Parts → Instruments): small panel meters that plug into the breadboard, with DC / AC (true RMS) readings. The toolbar now fits any window width without buttons overlapping; on narrower windows New / Open / Save move into a <b>File</b> menu.</li>
        <li>0.7.0: <b>rearrange the part categories</b> — drag a category heading up or down the parts list, or right-click it for Move to top / up / down / bottom and Reset category order; your order is remembered. Opening or closing the <b>code panel</b> or the parts panel now <b>refits the circuit</b> to the space left.</li>
      </ul>
      <h3>What's new in 0.6</h3>
      <ul>
        <li>0.6.9: projects are saved as <b>JumperCraft project files (.wbproj)</b>, named after the project, with a header (format, version, date, board) and one line per part and wire; in the desktop app double-clicking a .wbproj file opens it. Older .json projects still open.</li>
        <li>0.6.8: a new <b>About</b> page — version and platform at a glance, links to the website, source code, downloads and issue tracker (opened in your browser), author, engine and library cards, and this changelog in collapsible sections.</li>
        <li>0.6.7: circuit warnings stay on screen at least 4 seconds after the problem last occurred (then fade out) instead of flashing; warnings that differ only in a value update in place.</li>
        <li>0.6.6: <b>Export → SPICE netlist for LTspice</b> (.cir, same component models as the simulator); Arduino boards in the schematic are full symbols with every pin (PWM, RX/TX, SDA/SCL marked); every dialog has a close button at the top right.</li>
        <li>0.6.5: the schematic now draws the <b>wires</b> — parts are placed next to what they connect to and joined by right-angle wires with junction dots; the net-label style is still available in the preview.</li>
        <li>0.6.4: <b>Export → Schematic diagram</b> — an A4/A3 schematic sheet drawn from your circuit, with standard symbols, net labels, a parts list and a title block; save it as SVG or PNG.</li>
        <li>0.6.3: <b>Ctrl+Z / Ctrl+Y</b> undo and redo now also work right after editing a value in the Inspector, and with non-Latin keyboard layouts such as Thai (all Ctrl shortcuts do); "Nothing to undo" is shown when there is nothing left.</li>
        <li>0.6.2: new board <b>Arduino Mega 2560</b> — 54 digital pins, A0–A15, Serial1–3, six interrupts — with an LED chaser example (pins 22–29, speed knob on A8); the <b>74HC595</b> example has an oscilloscope showing outputs Q0 and Q1.</li>
        <li>0.6.1: pinouts are drawn on a light, datasheet-style background so the chip and pin names are easy to read in both themes.</li>
        <li>0.6.0: <b>pinouts</b> — double-click a chip (555, op-amps, 74HC logic, 74HC595, CD4511, L293D, 4N35) or a transistor / MOSFET / regulator to see its pin diagram with pin numbers and names; the <b>555 timer</b> example has an oscilloscope showing the output and the timing capacitor (1/3 to 2/3 of the supply).</li>
      </ul>
      <h3>What's new in 0.5</h3>
      <ul>
        <li>0.5.10: wires drawn through your own joints now run at <b>right angles</b> through every joint (also while dragging or after removing a joint); slanted ground jumpers in the examples are laid out at right angles too.</li>
        <li>0.5.9: <b>type to add</b> — point at the workspace and type a part name (e.g. <i>led</i>, <i>res</i>, <i>555</i>); a search box opens and Enter drops the part at the mouse. Tap <b>Space</b> to fit the whole circuit in view (hold Space and drag to pan).</li>
        <li>0.5.8: <b>notes</b> — put sticky notes with your own text on the canvas (<b>📝 Note</b> in the toolbar, or the <b>N</b> key); choose color, text size and width; saved with the project and editable while simulating. The installer now upgrades older versions installed under the previous publisher name.</li>
        <li>0.5.7: the oscilloscope shows <b>Vpp and frequency for small signals</b> too (below 20 mV), with three-digit readings such as 17.4 mVpp; AUTO also picks a fine enough scale for them.</li>
        <li>0.5.6: the <b>Examples</b> menu is grouped by topic (DC circuits, Transients, AC circuits &amp; filters, Semiconductors &amp; ICs, Controlled sources, Arduino …); larger category headings in the parts list; new example: Sallen-Key high-pass filter; released under the <b>MIT License</b>.</li>
        <li>0.5.5: <b>your own examples</b> in the desktop app: projects saved in the examples folder (Examples… → Open examples folder…) appear under <b>My examples</b> without rebuilding; new example: RLC circuit with underdamped ringing; capacitors and inductors use <b>BDF2</b> integration instead of backward Euler, so LC and RLC ringing is no longer damped too quickly; new <b>Controlled sources</b> parts (VCVS, VCCS, CCVS, CCCS) with two examples: Sallen-Key filter and transistor small-signal model.</li>
        <li>0.5.4: the DC power supply has buttons instead of a knob, like the dual supply.</li>
        <li>0.5.3: oscilloscope <b>X-Y mode</b> (CH1 moves the dot sideways, CH2 up and down) and an <b>INV</b> button per channel; the function generator's COM can be set to <b>floating</b>; new <b>trimmer</b> and <b>slide potentiometers</b>; new examples: LM358 amplifier + comparator, diode V-I curve in X-Y mode.</li>
        <li>0.5.2: the <b>LM358 dual op-amp</b> has its own entry in Parts → ICs (next to the LM741); larger text in the parts list.</li>
        <li>0.5.1: integer division works like C (<code>millis() / 1000</code> prints whole seconds, <code>7 / 2</code> is 3, <code>7.0 / 2</code> or a <code>float</code> variable gives 3.5); new <b>dual power supply</b> with tracking (± supply); <b>large breadboard</b> (2 × 63 columns, 8 power rails, 1660 holes); the oscilloscope's input jacks are spaced out like the function generator's.</li>
        <li>About 30 new parts: DC motor, hobby gearmotor, vibration motor, light bulb, relay; 7-segment display, LED bar graph, LCD 16×2 (parallel or I2C), NeoPixel (strip, rings, jewel); 4×4 keypad, DIP switch, IR remote and receiver; 3-pin ultrasonic sensor, photodiode, ambient light sensor (phototransistor), flex sensor, force sensor, gas sensor; NPN/PNP transistors, TIP120, N/P-channel MOSFETs, voltage regulators, optocoupler; 555 timer, op-amps, 74HC logic gates, 74HC595, CD4511, L293D; coin cell, and 1.5 V / 6 V battery options. New part categories: <b>Displays</b>, <b>Semiconductors</b> and <b>ICs</b>.</li>
        <li>New libraries: LiquidCrystal, LiquidCrystal_I2C, Adafruit_NeoPixel, Keypad, IRremote; <code>shiftOut</code> / <code>shiftIn</code> now really clock the pins.</li>
        <li>Themes: <b>File → Theme</b> switches between <b>Default</b> (slate panels, light canvas), <b>Light</b> and <b>Dark</b>. ◐ on the zoom bar still flips just the canvas.</li>
        <li>New examples: LCD, 74HC595, NeoPixel ring, keypad, IR remote, transistor motor driver, 555 blinker.</li>
      </ul>
      <h3>What's new in 0.4</h3>
      <ul>
        <li>New parts: <b>inductor</b> and <b>zener diode</b>, simulated by both the Rust and JavaScript solvers. New examples: zener voltage regulator, RL circuit with a square wave.</li>
        <li>Hide any part of the window: the <b>◧ Parts</b> button (${k('Ctrl+Shift+B')}) hides the whole left panel, and the ▾ button in each header collapses the Parts list, Inspector, Sketch or Serial Monitor on its own. JumperCraft remembers the layout.</li>
        <li>Multimeter: click a mode on the dial to select it directly — also while simulating and while editing.</li>
        <li>0.4.1: click a category name in the parts list (Boards, Passive, Sensors…) to hide or show its parts; ⇕ next to the search box collapses or expands them all. Searching still finds parts in hidden categories.</li>
      </ul>
      <h3>What's new in 0.3.1 and 0.3.2</h3>
      <ul>
        <li>Show or hide the code panel with the <b>&lt;/&gt; Code</b> button or ${k('Ctrl+B')}, for more room on the canvas when you don't need a sketch. A dot on the button means new Serial Monitor output; sketch errors open the panel automatically.</li>
        <li>Bigger oscilloscope with a clickable front panel: DC/AC coupling, separate volts/div and position for each channel, time/div buttons, and <b>AUTO</b>.</li>
        <li>Function generator front panel: waveform keys, frequency, amplitude and offset buttons, and an <b>OUTPUT ON/OFF</b> key.</li>
      </ul>
      <h3>What's new in 0.3</h3>
      <ul>
        <li><b>Function generator</b> (sine, square, triangle, sawtooth), <b>DC power supply</b> with current limit, <b>capacitors</b> and <b>diodes</b>: build analog circuits without a microcontroller.</li>
        <li>A <b>time-domain solver</b>: circuits with capacitors or a function generator are simulated step by step, so filters, RC charging and rectifiers work, and PWM into a capacitor shows real ripple.</li>
        <li>Oscilloscope: time bases down to 10 µs/div, edge trigger, peak-to-peak and frequency readouts. Multimeter: AC volts and amps (rms).</li>
        <li>New examples: RC low-pass filter, half-wave rectifier, capacitor charging, PWM + RC filter.</li>
      </ul>
      <h3>What's new in 0.2</h3>
      <ul>
        <li>Multimeter and 2-channel oscilloscope, wire auto-routing, Modulino modules, more sensors, live code checking with Arduino-style errors (including <code>#include</code>), copy/paste, touchpad zoom, and a Help menu.</li>
      </ul>
      <h3>How it works</h3>
      <p>Circuits are solved with nodal analysis (the Rust <code>wb-core</code> crate), so voltages, currents and LED brightness are calculated, not faked. Circuits with capacitors or a function generator are stepped through time (BDF2 / Gear-2 integration, which keeps LC ringing accurate). Sketches are checked and translated from Arduino C++ and run against a virtual board in real time — or, in Real ATmega mode, compiled by the Arduino compiler and run on an emulated ATmega chip (avr8js by Wokwi, MIT License).</p>
      <h3>Good to know</h3>
      <p>This is a learning and prototyping aid, not the real Arduino compiler or hardware. Always double-check a real circuit before powering it.</p>
      <p class="muted small">Arduino, UNO and Modulino are trademarks of Arduino S.r.l.; JumperCraft is an independent project and is not affiliated with Arduino.</p>`,
  };

  WB.Help = {
    TOPICS,
    render(topic) {
      const page = pages[topic] || pages.guide;
      // in another language: that language's page (the long English guide stays available below it),
      // or the English one with a line that says so
      const own = WB.I18n.page(topic), L = WB.LANGS[WB.I18n.lang];
      const nav = `<div class="help-nav">${TOPICS.map(([id, label]) => `<button data-help="${id}"${id === topic ? ' class="on"' : ''}>${esc(label)}</button>`).join('')}</div>`;
      let html = topic === 'about' ? changelogSections(page()) : page();
      if (own) html = own() + `<details class="about-ver"><summary>${esc(L.fullGuide)}</summary><div lang="en">${html}</div></details>`;
      else if (L) html = `<p class="muted small">${esc(L.englishPage)}</p>` + html;
      return nav + `<div class="help-body${topic === 'about' ? ' about' : ''}">` + html + '</div>';
    },
  };
})(window.WB);
