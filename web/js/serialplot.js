'use strict';
// Graph in the Serial Monitor: draws the numbers a sketch prints, like the Arduino IDE's Serial
// Plotter. Every printed line is one point on the x axis:
//   Serial.println(value);                      one line
//   Serial.print(a); Serial.print(","); Serial.println(b);        two lines
//   Serial.print("temp:"); Serial.println(t);   a line named "temp"
// The same rules as the Data logger of JumperCraft 2: "name:value" pairs, a word just before a
// number (which may end in a number: "Sensor 1: 512"), or plain numbers (then a first line of words, "temp,light", names them). Sentences that
// contain a number ("Logging every 100 ms") are not data.
(function (WB) {
  const KEEP = 500; // points shown (and kept)
  // Told apart by colour-blind people too, on the dark background. More values are not drawn.
  const COLORS = ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300', '#9085e9', '#e66767'];
  const NUM = /(?<![\w.])[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;
  const NAME = /([A-Za-z_][\w\-./()%°µ]*(?:[ \t]+[(#]?\w[\w\-./()%°µ]*){0,4})\s*[:=]\s*$/; // before a colon a name may hold "(PWM)", "#5" or a number
  const LABEL = /([A-Za-z_][\w\-./()%°µ]*(?:[ \t][A-Za-z_][\w\-./()%°µ]*){0,2}(?:[ \t]\d+(?=\s*[:=]))?)\s*[:=]?\s*$/;

  // Words after the last number that belong to it; other words make the line a sentence ("LED 1 is on")
  const UNIT = /^(?:[a-zµμΩ°%]{1,2}|[kM]?Hz|[kMµm]?ohms?|k?Ω|lux|rpm|ppm|ppb|deg|degrees?|celsius|fahrenheit|kelvin|percent|volts?|amps?|watts?|sec|seconds?|minutes?|met(?:er|re)s?|raw|counts?|[hk]?Pa|m?bar|dBA?|m\/s²?|km\/h|µg\/m³|g\/m³)$/i;
  const NOT_UNIT = /^(?:on|is|ok|to|in|at|of|no|up|so|go|or|as|by|it|we|be|do|if|an|my)$/i;

  // One printed line: [[name or null, value], …], { header: [names] }, or null when it holds no data.
  function parseLine(line) {
    const out = [];
    let m, last = 0;
    NUM.lastIndex = 0;
    let named = false; // the last number has a name with a colon
    while ((m = NUM.exec(line))) {
      let before = line.slice(last, m.index);
      before = before.replace(/^[ \t]+(\S+)(?=[ \t]+\S)/, (t, u) => (UNIT.test(u) && !NOT_UNIT.test(u) ? '' : t)); // "3.3 V I=20": V is a unit
      const lm = before.match(NAME) || before.replace(/[ \t]+(?:is|was)[ \t]*$/i, ' ').match(LABEL); // "Distance is 23"
      // "Sensor 1: 512", "Sensor 1 value: 512", "Reading #5: 512": this number belongs to the name
      if (!/[:=]\s*$/.test(before) && /[A-Za-z_)][ \t]+#?$/.test(before) && /^(?:[ \t]+[(]?[A-Za-z_][\w()]*){0,2}[ \t]*[:=]/.test(line.slice(NUM.lastIndex))) continue;
      named = !!lm && /[:=]\s*$/.test(before);
      const rest = lm ? before.slice(0, lm.index) : before;
      if ((rest.match(/[A-Za-z]{2,}/g) || []).length >= 2) return null; // a sentence
      if (lm && /[ \t]/.test(lm[1]) && !/[:=]\s*$/.test(before)) return null; // so is "Logging every 100"; "Light level: 512" is a name
      out.push([lm ? lm[1].trim() : null, Number(m[0])]);
      last = m.index + m[0].length;
      const unit = line.slice(last).match(/^[A-Za-z%°µΩ]+/); // 25C, 60%: not the next name
      if (unit) last += unit[0].length;
    }
    if (out.length) {
      const words = (line.slice(last).match(/[^\s,;.!?()[\]]+/g) || []).filter((w) => /[A-Za-z]/.test(w));
      return !named && words.some((w) => !UNIT.test(w) || NOT_UNIT.test(w)) ? null : out;
    }
    const words = line.split(/[,;\t]+/).map((w) => w.trim()).filter(Boolean);
    return words.length >= 2 && words.every((w) => /^[A-Za-z_][\w .()%°µ/-]{0,30}$/.test(w)) ? { header: words } : null;
  }

  const S = (WB.SerialPlot = {
    names: [], index: new Map(), rows: [], count: 0, header: null, partial: '', hidden: new Set(), open: false, hover: null, _raf: 0,
    parseLine,

    bind(app) {
      this.app = app;
      this.cv = document.getElementById('serial-plot');
      this.legend = document.getElementById('serial-legend');
      let on = false;
      try { on = localStorage.getItem('wirebench.serialPlot') === '1'; } catch (e) { /* storage unavailable */ }
      this.show(on, true);
      this.cv.addEventListener('pointermove', (e) => { this.hover = e.clientX - this.cv.getBoundingClientRect().left; this.requestDraw(); });
      this.cv.addEventListener('pointerleave', () => { this.hover = null; this.requestDraw(); });
      // a click on a name hides its line (the scale then fits the others)
      this.legend.addEventListener('click', (e) => {
        const b = e.target.closest('[data-k]');
        if (!b) return;
        const k = +b.dataset.k;
        if (!this.hidden.delete(k)) this.hidden.add(k);
        this.requestDraw();
      });
      if (window.ResizeObserver) new ResizeObserver(() => this.requestDraw()).observe(this.cv);
    },
    show(on, quiet) {
      this.open = on;
      document.body.classList.toggle('serial-graph', on);
      const b = document.getElementById('btn-serial-plot');
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
      if (!quiet) try { localStorage.setItem('wirebench.serialPlot', on ? '1' : '0'); } catch (e) { /* storage unavailable */ }
      this.requestDraw();
    },
    reset() {
      this.names = []; this.index = new Map(); this.rows = []; this.count = 0;
      this.header = null; this.partial = ''; this.hidden = new Set(); this._legend = null;
      this.requestDraw();
    },
    // every piece of text the board printed (also while the graph is closed: opening it shows what was there)
    feed(s) {
      const parts = (this.partial + s).split('\n');
      this.partial = parts.pop().slice(-4000);
      for (const line of parts) this.line(line.replace(/\r$/, ''));
      if (this.rows.length > KEEP) this.rows.splice(0, this.rows.length - KEEP);
      this.requestDraw();
    },
    line(text) {
      if (text.startsWith('[Bridge]')) return; // a note of JumperCraft, not of the sketch
      const p = parseLine(text);
      if (!p) return;
      if (p.header) { if (!this.count) this.header = p.header; return; }
      const row = { n: ++this.count, v: [] };
      p.forEach(([name, val], i) => {
        const key = name || (this.header && this.header[i]) || 'value ' + (i + 1);
        let k = this.index.get(key);
        if (k === undefined) { k = this.names.length; this.names.push(key); this.index.set(key, k); }
        row.v[k] = val;
      });
      this.rows.push(row);
    },

    requestDraw() {
      if (!this.open || !this.cv || this._raf) return;
      this._raf = requestAnimationFrame(() => { this._raf = 0; if (this.open) this.draw(); });
    },
    shown() { return this.names.map((_, k) => k).filter((k) => k < COLORS.length && !this.hidden.has(k)); },
    // lowest and highest value of the visible lines, with a little room
    range() {
      let lo = Infinity, hi = -Infinity;
      const ks = this.shown();
      for (const r of this.rows) for (const k of ks) { const v = r.v[k]; if (v < lo) lo = v; if (v > hi) hi = v; }
      if (lo > hi) return null;
      const room = hi > lo ? (hi - lo) * 0.06 : Math.abs(hi) * 0.1 || 1;
      return [lo - room, hi + room];
    },
    draw() {
      const cv = this.cv, W = cv.clientWidth, H = cv.clientHeight, dpr = window.devicePixelRatio || 1;
      this.updateLegend(null);
      if (!W || !H) return;
      if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
      const g = cv.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.fillStyle = '#0f141a';
      g.fillRect(0, 0, W, H);
      g.font = '11px system-ui, sans-serif';
      const range = this.range();
      if (!range) {
        g.fillStyle = '#93a0b0'; g.textAlign = 'center'; g.textBaseline = 'middle';
        const msg = this.rows.length ? ['All lines are hidden: click a name above.'] : ['Numbers that your sketch prints appear here.', 'Try  Serial.println(analogRead(A0));'];
        msg.forEach((t, i) => g.fillText(t, W / 2, H / 2 + (i - (msg.length - 1) / 2) * 17));
        return;
      }
      const [lo, hi] = range, T = 8, B = 18, ph = H - T - B;
      const { ticks, step } = WB.niceTicks(lo, hi, Math.max(2, Math.floor(ph / 32)));
      const labels = ticks.map((v) => (Math.abs(v) >= 1e6 || (step < 1e-4 && v) ? v.toExponential(1) : String(+v.toFixed(6))));
      const L = Math.max(...labels.map((t) => g.measureText(t).width), 14) + 12, pw = W - L - 10;
      const first = this.rows[0].n, last = this.rows[this.rows.length - 1].n;
      const X = (n) => L + (last > first ? ((n - first) / (last - first)) * pw : pw / 2), Y = (v) => T + ((hi - v) / (hi - lo)) * ph;
      g.strokeStyle = '#222c39'; g.lineWidth = 1; g.fillStyle = '#93a0b0'; g.textAlign = 'right'; g.textBaseline = 'middle';
      ticks.forEach((v, i) => {
        const y = Math.round(Y(v)) + 0.5;
        g.beginPath(); g.moveTo(L, y); g.lineTo(L + pw, y); g.stroke();
        g.fillText(labels[i], L - 6, y);
      });
      g.textBaseline = 'alphabetic';
      g.textAlign = 'left'; g.fillText('line ' + first, L, H - 5);
      if (last > first) { g.textAlign = 'right'; g.fillText(String(last), L + pw, H - 5); }
      g.lineWidth = 2; g.lineJoin = 'round';
      for (const k of this.shown()) {
        g.strokeStyle = g.fillStyle = COLORS[k];
        let n = 0, x = 0, y = 0;
        g.beginPath();
        for (const r of this.rows) {
          if (r.v[k] === undefined) continue; // printed on other lines: joined up
          x = X(r.n); y = Y(r.v[k]);
          if (n++) g.lineTo(x, y); else g.moveTo(x, y);
        }
        g.stroke();
        if (n === 1) { g.beginPath(); g.arc(x, y, 3.5, 0, 7); g.fill(); }
      }
      if (this.hover !== null && this.hover >= L - 4) {
        let best = this.rows[0];
        for (const r of this.rows) if (Math.abs(X(r.n) - this.hover) < Math.abs(X(best.n) - this.hover)) best = r;
        const x = Math.round(X(best.n)) + 0.5;
        g.strokeStyle = '#93a0b0'; g.lineWidth = 1;
        g.beginPath(); g.moveTo(x, T); g.lineTo(x, T + ph); g.stroke();
        for (const k of this.shown()) if (best.v[k] !== undefined) { g.fillStyle = COLORS[k]; g.beginPath(); g.arc(x, Y(best.v[k]), 4, 0, 7); g.fill(); }
        this.updateLegend(best);
      }
    },
    // names with their colour and newest value (or the value under the mouse)
    updateLegend(row) {
      const names = this.names.slice(0, COLORS.length), more = this.names.length - names.length;
      const sig = JSON.stringify([names, [...this.hidden], more]);
      if (sig !== this._legend) {
        this._legend = sig;
        this.legend.innerHTML = names.map((n, k) => `<button data-k="${k}" class="${this.hidden.has(k) ? 'off' : ''}" title="Show or hide this line"><i style="background:${COLORS[k]}"></i>${WB.esc(n)} <b></b></button>`).join('')
          + (more > 0 ? `<span>${more} more not shown</span>` : '');
      }
      const bs = this.legend.querySelectorAll('b');
      names.forEach((_, k) => {
        let v = row ? row.v[k] : undefined;
        if (!row) for (let i = this.rows.length - 1; i >= 0 && v === undefined; i--) v = this.rows[i].v[k];
        bs[k].textContent = v === undefined ? '–' : String(v);
      });
    },
  });
})(window.WB);
