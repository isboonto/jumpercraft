'use strict';
// Sound (2.x): everything the circuit plays goes through one mixer, so it can be muted and
// recorded to a WAV file.
//  - tones: buzzers (and speakers driven straight by tone() / PWM) are oscillators at the
//    drive frequency, their volume following the drive voltage;
//  - streams: a speaker in a circuit that is simulated through time plays the voltage across
//    it, sample by sample (the simulation's samples resampled to the sound card's rate). If
//    the simulation falls behind real time (slow motion), the last 20 ms are repeated so the
//    sound doesn't break up; a speaker's DC level is removed, as a real speaker does.
//  - microphone: the computer's microphone (with permission) for the sound sensor module.
// Signal path: tones + streams -> bus -> recorder tap -> out (mute) -> speakers.
(function (WB) {
  const S = (WB.Sound = {
    ctx: null, bus: null, out: null, proc: null, tap: null, muted: false,
    tones: new Map(), streams: new Map(), rec: null,

    ensure() {
      try {
        if (!this.ctx) {
          const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
          this.bus = ctx.createGain();
          this.out = ctx.createGain();
          this.out.gain.value = this.muted ? 0 : 1;
          // recorder tap: passes the sound through and copies it while recording
          this.tap = ctx.createScriptProcessor(4096, 1, 1);
          this.tap.onaudioprocess = (e) => {
            const x = e.inputBuffer.getChannelData(0);
            e.outputBuffer.getChannelData(0).set(x);
            if (this.rec) this.rec.chunks.push(new Float32Array(x));
          };
          this.bus.connect(this.tap).connect(this.out).connect(ctx.destination);
          // streams (speakers playing the simulated waveform) are mixed here
          this.proc = ctx.createScriptProcessor(2048, 0, 1);
          this.proc.onaudioprocess = (e) => this.mix(e.outputBuffer.getChannelData(0));
          this.proc.connect(this.bus);
        }
        if (this.ctx.state === 'suspended') this.ctx.resume();
      } catch (e) { /* no audio */ }
    },
    setMuted(m) {
      this.muted = m;
      if (this.out) this.out.gain.value = m ? 0 : 1;
    },

    // ---------------- tones: id -> oscillator at freq (Hz), vol 0..1, wave 'square' | 'sine'
    tone(id, freq, vol, wave) {
      if (!this.ctx) return;
      let o = this.tones.get(id);
      if (!(freq > 0) || !(vol > 0)) { if (o) this.stopTone(id); return; }
      if (!o) {
        const osc = this.ctx.createOscillator(), g = this.ctx.createGain();
        osc.type = wave || 'square';
        g.gain.value = 0;
        osc.connect(g).connect(this.bus);
        osc.start();
        o = { osc, g, f: 0, v: -1 };
        this.tones.set(id, o);
      }
      const now = this.ctx.currentTime;
      if (o.f !== freq) { o.osc.frequency.setValueAtTime(freq, now); o.f = freq; }
      if (Math.abs(o.v - vol) > 0.01) { o.g.gain.setTargetAtTime(0.12 * vol * vol, now, 0.01); o.v = vol; }
    },
    stopTone(id) {
      const o = this.tones.get(id);
      if (!o) return;
      try { o.osc.stop(); o.osc.disconnect(); o.g.disconnect(); } catch (e) { /* already stopped */ }
      this.tones.delete(id);
    },

    // ---------------- streams: simulated samples (sim time t in s, volts v) for speaker `id`
    push(id, ts, vs, vol) {
      if (!this.ctx || !ts.length) return;
      const rate = this.ctx.sampleRate;
      let s = this.streams.get(id);
      if (!s || ts[0] < s.tLast - 1e-9) {
        s = { buf: new Float32Array(rate), w: 0, r: 0, n: 0, tNext: ts[0], tLast: ts[0], vLast: vs[0], dcX: 0, dcY: 0, gain: 1, seen: performance.now() };
        this.streams.set(id, s);
      }
      s.seen = performance.now();
      s.gain = vol;
      const dtA = 1 / rate, N = s.buf.length;
      for (let k = 0; k < ts.length; k++) {
        const t = ts[k], v = vs[k];
        if (t <= s.tLast) { s.vLast = v; continue; }
        while (s.tNext <= t) {
          const x = s.vLast + ((v - s.vLast) * (s.tNext - s.tLast)) / (t - s.tLast);
          // DC blocker (a speaker doesn't reproduce DC): y = x − x1 + 0.995·y1
          const y = x - s.dcX + 0.995 * s.dcY;
          s.dcX = x; s.dcY = y;
          s.buf[s.w] = y; s.w = (s.w + 1) % N;
          if (s.n < N) s.n++; else s.r = (s.r + 1) % N;
          s.tNext += dtA;
        }
        s.tLast = t; s.vLast = v;
      }
      // keep the delay short: drop what is more than 0.3 s ahead (back to 0.12 s)
      const max = Math.round(rate * 0.3);
      if (s.n > max) { const skip = s.n - Math.round(rate * 0.12); s.r = (s.r + skip) % N; s.n -= skip; }
    },
    endStream(id) { this.streams.delete(id); },
    mix(out) {
      out.fill(0);
      const now = performance.now();
      for (const [id, s] of this.streams) {
        if (now - s.seen > 2000) { this.streams.delete(id); continue; } // no samples for a while: gone
        const N = s.buf.length, rate = this.ctx.sampleRate, loop = Math.min(Math.round(rate * 0.02), N - 1);
        const k = 0.5 * s.gain; // 1 V across the speaker ≈ half of full scale (soft-limited)
        // play only with ~80 ms in hand (the simulation delivers a chunk per screen frame, the
        // sound card asks for ~40 ms at a time); after running dry, wait for 80 ms again
        if (!s.playing && s.n >= rate * 0.08) s.playing = true;
        for (let i = 0; i < out.length; i++) {
          let x;
          if (s.playing && s.n > 0) { x = s.buf[s.r]; s.r = (s.r + 1) % N; s.n--; s.loopI = 0; }
          else {
            // nothing new yet (start, or slow motion): repeat the newest 20 ms meanwhile
            if (s.playing) s.gaps = (s.gaps || 0) + 1;
            s.playing = false;
            if (s.w === 0 && s.n === 0) { x = 0; } else {
              x = s.buf[(s.w - loop + (s.loopI || 0) + N) % N];
              s.loopI = ((s.loopI || 0) + 1) % loop;
            }
          }
          out[i] += Math.tanh(k * x);
        }
      }
    },

    // stop every tone / stream not in `keep`
    sync(keep) {
      for (const id of [...this.tones.keys()]) if (!keep.has(id)) this.stopTone(id);
    },
    stopAll() {
      for (const id of [...this.tones.keys()]) this.stopTone(id);
      this.streams.clear();
    },

    // ---------------- recording to WAV
    recording() { return !!this.rec; },
    startRec() { this.ensure(); if (!this.ctx) return false; this.rec = { chunks: [], rate: this.ctx.sampleRate }; return true; },
    stopRec() {
      const r = this.rec;
      this.rec = null;
      if (!r) return null;
      const n = r.chunks.reduce((a, c) => a + c.length, 0);
      return { blob: wav(r.chunks, n, r.rate), seconds: n / r.rate };
    },

    // ---------------- computer microphone (for the sound sensor module)
    mic: null,
    async micStart() {
      this.ensure();
      if (this.mic || !this.ctx) return !!this.mic;
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('this browser has no microphone access');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const src = this.ctx.createMediaStreamSource(stream);
      const p = this.ctx.createScriptProcessor(1024, 1, 1);
      const rate = this.ctx.sampleRate, buf = new Float32Array(Math.round(rate * 0.5));
      const m = (this.mic = { stream, src, p, buf, w: 0, rate });
      p.onaudioprocess = (e) => {
        const x = e.inputBuffer.getChannelData(0);
        for (let i = 0; i < x.length; i++) { buf[m.w] = x[i]; m.w = (m.w + 1) % buf.length; }
      };
      const mute = this.ctx.createGain();
      mute.gain.value = 0; // keep the processor running without playing the microphone back
      src.connect(p).connect(mute).connect(this.ctx.destination);
      m.mute = mute;
      return true;
    },
    micStop() {
      const m = this.mic;
      if (!m) return;
      try { m.stream.getTracks().forEach((t) => t.stop()); m.src.disconnect(); m.p.disconnect(); m.mute.disconnect(); } catch (e) { /* fine */ }
      this.mic = null;
    },
    // microphone sample (−1..1) for simulation time t: the newest 0.1 s of sound, replayed
    // against the simulation's clock (the exact moment doesn't matter for level and pitch)
    micAt(t) {
      const m = this.mic;
      if (!m) return 0;
      const N = m.buf.length, win = Math.round(m.rate * 0.1);
      const i = Math.floor(t * m.rate) % win;
      return m.buf[(m.w - win + i + N) % N];
    },
  });

  // 16-bit mono PCM WAV
  function wav(chunks, n, rate) {
    const b = new ArrayBuffer(44 + n * 2), d = new DataView(b);
    const str = (o, s) => { for (let i = 0; i < s.length; i++) d.setUint8(o + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); d.setUint32(4, 36 + n * 2, true); str(8, 'WAVE');
    str(12, 'fmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true);
    d.setUint32(24, rate, true); d.setUint32(28, rate * 2, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true);
    str(36, 'data'); d.setUint32(40, n * 2, true);
    let o = 44;
    for (const c of chunks) for (let i = 0; i < c.length; i++, o += 2) d.setInt16(o, Math.max(-1, Math.min(1, c[i])) * 32767, true);
    return new Blob([b], { type: 'audio/wav' });
  }
  S.wav = wav;
})(window.WB);
