# Automatic tests

```
node --test "tests/*.test.mjs"
```

This takes about 20 seconds and needs only [Node.js](https://nodejs.org/) 22 or newer: no browser and nothing to install. GitHub runs the same tests on every push and pull request, and `.\build.ps1 -Test` runs them before building.

The tests start the real app (every script of `web/index.html`) with a small stand-in for the browser page. Time is simulated, so a sketch with `delay(1000)` finishes at once and a slow computer gives the same result as a fast one.

| File | What it checks |
|---|---|
| `sketches/*.ino` and `*.out` | The Quick simulation prints exactly what the real board prints |
| `mistakes.txt` | Common mistakes are found before the sketch runs, on the right line |
| `unsupported.test.mjs` | Valid C++ that the Quick simulation cannot do gives an error, never a wrong result |
| `examples-1` … `examples-4` | Every built-in example runs for a second without an error or a warning |
| `debugger.test.mjs` | Breakpoints, stepping, variables |
| `power-supply.test.mjs` | The current limit of a power supply protects LEDs and bulbs |
| `serial-plot.test.mjs` | The Serial Monitor's graph reads the printed numbers correctly |
| `slow-computer.test.mjs` | Circuits with capacitors keep the time of the sketch, also at 1.7 frames per second; warnings are logged once |
| `typing.test.mjs` | Typing a part name over the workspace: "res" searches, R alone turns the part |
| `wiring.test.mjs` | Automatic wires keep off the pins of parts; Delete while drawing |
| `parts-semiconductors`, `parts-analog`, `parts-digital`, `parts-examples` | The standard parts against datasheet values: every transistor type, Zeners, op-amps, regulators, chips, sensors, stepper motors |
| `measurements.test.mjs` | Scope, Data plotter, power meter and SPICE export against theory, at slow and fast settings |

## Add a test

**A sketch:** put `my-test.ino` into `sketches/`. It prints its results and ends with `Serial.println("#END");`. Comments set it up: `// board: board-mega` (UNO R3 if left out), `// wires: D7-D2` (jumper wires between the board's pins), `// input: on 25` (typed into the Serial Monitor). Lines on which the compiler should warn end with `// warning`.

**The expected output** comes from the real thing, not from the simulator:

```
node tests/real.mjs --update my-test
```

compiles the sketch with the official Arduino compiler, runs the firmware on the emulated ATmega and writes `my-test.out`. This works for the UNO R3, Nano and Mega on a computer where the JumperCraft app has installed its compiler (choose *Real ATmega* once). For other boards, write the `.out` file by hand and say so in the sketch: `// expected result: by hand`.

**A mistake:** add it to `mistakes.txt`; the marks are explained at the top of that file.

`node tests/real.mjs` (about a minute) checks every `.out` file and every marked line against the real compiler again. A test whose name starts with "known bug" may fail: it is a reminder.

## What isn't tested

How things look, the mouse and keyboard, the desktop app itself (windows, files, updates), and Real ATmega mode's own compiler. A quick look at the app before a release is still needed.
