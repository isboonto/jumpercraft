'use strict';
// Data logger (2.x): records the numbers the sketch prints to the Serial Monitor, one row per
// printed line, stamped with the simulation time (as the Data plotter), and saves them as CSV for
// MATLAB, Julia, Python or Excel. Shown in a floating window (like the Data plotter's).
//
// Which numbers go in which column (the same conventions as the Arduino IDE's Serial Plotter):
//  - "label:value" pairs:          temp:23.5, light:512   -> columns temp, light
//  - a word just before a number:  Temperature = 23.5 C   -> column Temperature
//  - plain numbers:                23.5, 512 (or tabs / spaces) -> columns "value 1", "value 2"
//    — a first line of words only (e.g. "temp,light") names these columns instead.
// Lines without numbers ("Starting…") and sentences that contain a number ("Logging every
// 100 ms") are skipped and counted.
(function (WB) {
  const MAX_ROWS = 200000;
  const SHOW_ROWS = 400; // the table shows the newest rows; CSV always has all of them
  const NUM = /(?<![\w.])[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // Parse one line into [[label|null, value], ...] (null label = positional), or null if it has
  // no numbers. A line of words only is returned as { header: [...] }.
  function parseLine(line) {
    const out = [];
    let m, last = 0;
    NUM.lastIndex = 0;
    while ((m = NUM.exec(line))) {
      const before = line.slice(last, m.index);
      // label: "name:" / "name =" / "name " right before the number (within this gap)
      const lm = before.match(/([A-Za-z_][\w\-./()%°µ]*(?:[ \t][A-Za-z_][\w\-./()%°µ]*){0,2})\s*[:=]?\s*$/);
      let label = lm ? lm[1].trim() : null;
      // more words before it than a label: a sentence that happens to contain a number
      // ("Logging every 100 ms") — not a data line
      const rest = lm ? before.slice(0, before.length - lm[0].length) : before;
      if ((rest.match(/[A-Za-z]{2,}/g) || []).length >= 2) return null;
      // a separator after the label means it is not a label of this number ("23, x 4" is fine)
      if (label && /[,;\t]\s*$/.test(before)) label = null;
      out.push([label, Number(m[0])]);
      last = m.index + m[0].length;
      // skip a unit glued to the number (25C, 60%, 3.3V) so it doesn't become the next label
      const unit = line.slice(last).match(/^[A-Za-z%°µΩ]+/);
      if (unit) last += unit[0].length;
    }
    if (out.length) return out;
    // column names: two or more short names separated by commas, tabs or semicolons ("temp,light")
    const words = line.split(/[,;\t]+/).map((w) => w.trim()).filter(Boolean);
    if (words.length >= 2 && words.every((w) => /^[A-Za-z_][\w .()%°µ/-]{0,30}$/.test(w))) return { header: words };
    return null;
  }

  const L = (WB.Logger = {
    rows: [], cols: [], colIdx: new Map(), header: null, skipped: 0, partial: '', paused: false, full: false,
    app: null, _drawn: 0, _raf: 0,

    reset(app) {
      if (app) this.app = app;
      this.rows = []; this.cols = []; this.colIdx = new Map(); this.header = null;
      this.skipped = 0; this.partial = ''; this.full = false;
      this._drawn = -1; this.requestDraw();
    },
    hasData() { return this.rows.length > 0; },

    // every piece of Serial output (from app.serialOut); t = the sketch's time in seconds
    feed(s, t) {
      if (!s) return;
      const parts = (this.partial + s).split('\n');
      this.partial = parts.pop();
      if (this.partial.length > 4000) this.partial = ''; // a "line" that never ends: not data
      for (const raw of parts) this.line(raw.replace(/\r$/, ''), t);
    },
    line(text, t) {
      if (this.paused || this.full) return;
      const p = parseLine(text);
      if (!p) { if (text.trim()) this.skipped++; return; }
      if (p.header) {
        if (!this.rows.length) this.header = p.header;
        else this.skipped++;
        return;
      }
      const row = { t, v: [] };
      let pos = 0;
      for (const [label, val] of p) {
        pos++;
        const name = label || (this.header && this.header[pos - 1]) || 'value ' + pos;
        let k = this.colIdx.get(name);
        if (k === undefined) { k = this.cols.length; this.cols.push(name); this.colIdx.set(name, k); }
        row.v[k] = val;
      }
      this.rows.push(row);
      if (this.rows.length >= MAX_ROWS) {
        this.full = true;
        if (this.app) this.app.toast(`Data logger: ${MAX_ROWS.toLocaleString()} rows recorded — the log is full. Save it as CSV, then press Clear to go on.`);
      }
      this.requestDraw();
    },

    // CSV: time in seconds, then one column per value; a missing value is an empty cell
    csv() {
      const q = (s) => (/[",\n]/.test(s) ? '"' + String(s).replace(/"/g, '""') + '"' : s);
      const lines = ['time_s,' + this.cols.map(q).join(',')];
      for (const r of this.rows) {
        const cells = [Number(r.t.toFixed(6))];
        for (let k = 0; k < this.cols.length; k++) cells.push(r.v[k] === undefined ? '' : r.v[k]);
        lines.push(cells.join(','));
      }
      return lines.join('\n') + '\n';
    },

    // ---------------------------------------------------------------- window
    bind(app) {
      this.app = app;
      const w = document.getElementById('log-wrap');
      if (!w || w._bound) return;
      w._bound = true;
      w.addEventListener('click', (e) => {
        const b = e.target.closest('[data-log]');
        if (!b) return;
        const a = b.dataset.log;
        if (a === 'close') this.close();
        else if (a === 'pause') { this.paused = !this.paused; this.syncButtons(); }
        else if (a === 'clear') { this.reset(); this.app.toast('Data logger cleared'); }
      });
      const body = w.querySelector('.log-body');
      body.addEventListener('scroll', () => { this.follow = body.scrollTop + body.clientHeight >= body.scrollHeight - 4; });
      this.follow = true;
      this.bindWindow(w);
      this.syncButtons();
    },
    syncButtons() {
      const b = document.querySelector('#log-wrap [data-log="pause"]');
      if (b) { b.textContent = this.paused ? '● Record' : '❚❚ Pause'; b.classList.toggle('on', this.paused); b.title = this.paused ? 'Go on recording printed lines' : 'Stop recording for now (the sketch keeps running)'; }
    },
    open() {
      const w = document.getElementById('log-wrap');
      if (w.hidden) { w.hidden = false; this.restoreGeom(w); }
      w.style.zIndex = 71;
      try { w.focus({ preventScroll: true }); } catch (e) { /* older browsers */ }
      this._drawn = -1; this.draw();
    },
    close() { document.getElementById('log-wrap').hidden = true; },
    requestDraw() {
      if (this._raf) return;
      this._raf = requestAnimationFrame(() => { this._raf = 0; this.draw(); });
    },
    draw() {
      const w = document.getElementById('log-wrap');
      if (!w || w.hidden) return;
      const n = this.rows.length;
      const info = w.querySelector('.log-info');
      info.textContent = n
        ? `${n.toLocaleString()} row${n === 1 ? '' : 's'} · ${this.cols.length} column${this.cols.length === 1 ? '' : 's'}` + (this.skipped ? ` · ${this.skipped} text line${this.skipped === 1 ? '' : 's'} skipped` : '') + (this.full ? ' · FULL' : this.paused ? ' · paused' : '')
        : (this.paused ? 'Paused. ' : '') + 'Waiting for numbers: print them from the sketch, e.g. Serial.print(temp); Serial.print(","); Serial.println(light);  or  Serial.println("temp:" + String(temp));';
      if (this._drawn === n && this._cols === this.cols.length) return;
      this._drawn = n; this._cols = this.cols.length;
      const from = Math.max(0, n - SHOW_ROWS);
      let h = '<table><thead><tr><th>#</th><th>time (s)</th>' + this.cols.map((c) => `<th>${esc(c)}</th>`).join('') + '</tr></thead><tbody>';
      if (from > 0) h += `<tr class="log-more"><td colspan="${this.cols.length + 2}">… ${from.toLocaleString()} earlier rows (all of them are in the CSV)</td></tr>`;
      for (let i = from; i < n; i++) {
        const r = this.rows[i];
        h += `<tr><td>${i + 1}</td><td>${r.t.toFixed(3)}</td>` + this.cols.map((_, k) => `<td>${r.v[k] === undefined ? '' : r.v[k]}</td>`).join('') + '</tr>';
      }
      const body = w.querySelector('.log-body');
      body.innerHTML = h + '</tbody></table>';
      if (this.follow) body.scrollTop = body.scrollHeight;
    },
    bindWindow(w) {
      const head = w.querySelector('.fw-head');
      let d = null;
      head.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button')) return;
        const r = w.getBoundingClientRect();
        d = { dx: e.clientX - r.left, dy: e.clientY - r.top };
        try { head.setPointerCapture(e.pointerId); } catch (err) { /* fine without */ }
        e.preventDefault();
      });
      head.addEventListener('pointermove', (e) => {
        if (!d) return;
        const W = w.offsetWidth;
        const x = Math.max(4 - W + 80, Math.min(window.innerWidth - 80, e.clientX - d.dx)), y = Math.max(0, Math.min(window.innerHeight - 36, e.clientY - d.dy));
        Object.assign(w.style, { left: x + 'px', top: y + 'px', right: 'auto', bottom: 'auto' });
      });
      const up = () => { if (d) { d = null; this.saveGeom(w); } };
      head.addEventListener('pointerup', up);
      head.addEventListener('pointercancel', up);
      head.addEventListener('dblclick', (e) => {
        if (e.target.closest('button')) return;
        Object.assign(w.style, { left: '', top: '', width: '', height: '', right: '', bottom: '' });
        try { localStorage.removeItem('wirebench.logWin'); } catch (err) { /* storage unavailable */ }
      });
      new ResizeObserver(() => this.saveGeom(w)).observe(w);
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !w.hidden && w.contains(document.activeElement)) this.close(); });
    },
    saveGeom(w) {
      if (w.hidden || !w.style.left) return;
      try { localStorage.setItem('wirebench.logWin', JSON.stringify({ x: w.offsetLeft, y: w.offsetTop, w: w.offsetWidth, h: w.offsetHeight })); } catch (e) { /* storage unavailable */ }
    },
    restoreGeom(w) {
      let g = null;
      try { g = JSON.parse(localStorage.getItem('wirebench.logWin') || 'null'); } catch (e) { g = null; }
      if (!g || window.innerWidth <= 700) return;
      const W = Math.min(g.w, window.innerWidth - 8), H = Math.min(g.h, window.innerHeight - 8);
      const x = Math.max(0, Math.min(window.innerWidth - W, g.x)), y = Math.max(0, Math.min(window.innerHeight - H, g.y));
      Object.assign(w.style, { left: x + 'px', top: y + 'px', width: W + 'px', height: H + 'px', right: 'auto', bottom: 'auto' });
    },
  });
  L.parseLine = parseLine; // for tests
})(window.WB);
