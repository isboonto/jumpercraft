'use strict';
// Simulated Wi-Fi for the ESP32 boards, so a web-server sketch can be tried without hardware:
//  - WiFi.h: station (WiFi.begin → connected after about 1.5 s, IP 192.168.1.50) and access point
//    (WiFi.softAP → 192.168.4.1), scanNetworks() with three made-up networks, IPAddress.
//  - WebServer.h: server.on(uri[, method], handler), onNotFound, send / sendHeader / sendContent,
//    arg / hasArg / args. Handlers run from server.handleClient(), as on the board.
//  - WiFiServer / WiFiClient (the raw "read the request line by line" style): the client reads the
//    request text and prints the whole HTTP answer; client.stop() sends it.
//  - ESPmDNS.h: MDNS.begin("name") → the page also opens as http://name.local/
// A small web browser window shows the pages. It stands for a phone or laptop on the same network:
// links and forms go to the sketch; the page's own JavaScript doesn't run (no fetch / AJAX).
(function (WB) {
  const STA_IP = [192, 168, 1, 50], AP_IP = [192, 168, 4, 1], CLIENT_IP = [192, 168, 1, 23];
  const NETS = [['HomeWiFi', -48, 3], ['School-Guest', -67, 0], ['Lab-2.4G', -71, 3]];
  const C = {
    WL_IDLE_STATUS: 0, WL_NO_SSID_AVAIL: 1, WL_SCAN_COMPLETED: 2, WL_CONNECTED: 3, WL_CONNECT_FAILED: 4, WL_CONNECTION_LOST: 5, WL_DISCONNECTED: 6,
    WIFI_OFF: 0, WIFI_STA: 1, WIFI_AP: 2, WIFI_AP_STA: 3, WIFI_AUTH_OPEN: 0, WIFI_AUTH_WPA2_PSK: 3,
    HTTP_DELETE: 0, HTTP_GET: 1, HTTP_HEAD: 2, HTTP_POST: 3, HTTP_PUT: 4, HTTP_PATCH: 5, HTTP_OPTIONS: 6, HTTP_ANY: 255, CONTENT_LENGTH_UNKNOWN: -1,
  };
  const METHOD = { GET: 1, POST: 3, PUT: 4, DELETE: 0, HEAD: 2, PATCH: 5, OPTIONS: 6 };
  const REASON = { 200: 'OK', 201: 'Created', 204: 'No Content', 301: 'Moved Permanently', 302: 'Found', 303: 'See Other', 307: 'Temporary Redirect', 400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 500: 'Internal Server Error' };

  // Each runtime has its own network state (the app also builds an API to check the code, which
  // must not reset the running sketch's network); `net` is the state of the sketch using Wi-Fi now.
  let net = { rt: null, sta: null, ap: null, mdns: null, servers: [], ip: STA_IP.slice() };
  const ipText = (a) => a.join('.');

  function extendApi(api, rt) {
    const fmt = WB.fmtNum;
    const num = (v) => Math.trunc(Number(v)) || 0;
    const S = { rt, sta: null, ap: null, mdns: null, servers: [], ip: STA_IP.slice() };
    const act = () => { net = S; }; // this sketch is the one on the network now
    Object.assign(api, C);
    const live = () => { if (!rt.running) throw WB.STOP; };

    class IPAddress {
      constructor(a, b, c, d) {
        let o = [0, 0, 0, 0];
        if (a instanceof IPAddress) o = a.o.slice();
        else if (typeof a === 'string') o = a.split('.').map(num);
        else if (a !== undefined && b === undefined) { const n = Number(a) >>> 0; o = [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255]; }
        else if (a !== undefined) o = [a, b, c, d].map(num);
        this.set(o);
      }
      set(o) { this.o = o.map((x) => (num(x) & 255)); for (let i = 0; i < 4; i++) this[i] = this.o[i]; }
      toString() { return this.o.join('.'); }
      fromString(s) { const p = String(s).split('.'); if (p.length !== 4 || p.some((x) => !/^\d+$/.test(x) || +x > 255)) return false; this.set(p.map(Number)); return true; }
      equals(x) { return String(x) === this.toString(); }
    }
    api.IPAddress = function (a, b, c, d) { return new IPAddress(a, b, c, d); };
    api.INADDR_NONE = new IPAddress(0, 0, 0, 0);

    const connected = () => {
      const up = !!(S.sta && S.sta.at && !S.sta.none && rt.millis() >= S.sta.at);
      if (up && !S.sta.logged) { S.sta.logged = true; rt.app.log(`📶 Wi-Fi (simulated): connected to "${S.sta.ssid}" — IP address ${ipText(S.ip)}`, 'info'); }
      return up;
    };
    api.WiFi = {
      mode(m) { this._mode = num(m); return true; },
      getMode() { return this._mode || 0; },
      begin(ssid, pass) {
        live();
        ssid = ssid === undefined ? '' : fmt(ssid);
        if (!ssid) { rt.warnOnce('wifissid', 'WiFi.begin(): give the name of the network, e.g. WiFi.begin("HomeWiFi", "password").'); return C.WL_NO_SSID_AVAIL; }
        act();
        // a tutorial's placeholder name: a real board never finds that network and keeps waiting
        const none = /REPLACE|YOUR[_ -]?(NETWORK|SSID|WIFI)|SSID[_ -]?HERE|^(ssid|x{3,}|\*+|\.+|\s+)$/i.test(ssid);
        if (none) rt.warnOnce('wifinone', `WiFi.begin("${ssid}"): no network has that name, so the board keeps trying, as a real one would. Put the name of your network there — in the simulation any name works, e.g. "HomeWiFi".`);
        S.sta = { ssid, at: rt.millis() + 1500, none };
        const t = setTimeout(() => { rt.timers.delete(t); if (rt.running && S.sta) connected(); }, 1520);
        rt.timers.add(t);
        return C.WL_DISCONNECTED;
      },
      status() {
        live();
        if (connected()) return C.WL_CONNECTED;
        if (S.sta) return S.sta.none && rt.millis() >= S.sta.at ? C.WL_NO_SSID_AVAIL : C.WL_DISCONNECTED;
        return S.left ? C.WL_DISCONNECTED : C.WL_IDLE_STATUS;
      },
      isConnected() { return connected(); },
      waitForConnectResult() { if (S.sta) S.sta.at = Math.min(S.sta.at, rt.millis()); return this.status(); },
      disconnect() { if (S.sta) S.left = true; S.sta = null; WB.WIFI.changed(); return true; },
      reconnect() { if (S.sta) S.sta.at = rt.millis() + 1500; return true; },
      config(ip) { if (ip instanceof IPAddress) S.ip = ip.o.slice(); return true; },
      localIP() { return new IPAddress(connected() ? S.ip.join('.') : '0.0.0.0'); },
      gatewayIP() { return new IPAddress(connected() ? '192.168.1.1' : '0.0.0.0'); },
      subnetMask() { return new IPAddress(connected() ? '255.255.255.0' : '0.0.0.0'); },
      dnsIP() { return this.gatewayIP(); },
      macAddress() { return '24:6F:28:A1:B2:C3'; },
      BSSIDstr() { return 'A4:91:B1:00:2E:17'; },
      channel() { return 6; },
      RSSI(i) { if (i !== undefined) return (NETS[num(i)] || [0, 0])[1]; return connected() ? -52 - Math.floor(Math.random() * 4) : 0; },
      SSID(i) { if (i !== undefined) return (NETS[num(i)] || [''])[0]; return connected() ? S.sta.ssid : ''; },
      encryptionType(i) { return (NETS[num(i)] || [0, 0, 0])[2]; },
      scanNetworks() { live(); return NETS.length; },
      scanDelete() {},
      setHostname(h) { this._host = fmt(h); return true; },
      getHostname() { return this._host || 'esp32-a1b2c3'; },
      setSleep() {}, setAutoReconnect() {}, persistent() {}, setTxPower() {},
      softAP(ssid, pass) {
        live();
        pass = pass === undefined || pass === null ? '' : fmt(pass);
        if (pass && pass.length < 8) {
          rt.warnOnce('appass', `WiFi.softAP(): the password "${pass}" is too short — a Wi-Fi (WPA2) password needs at least 8 characters, so the access point doesn't start (softAP returns false). Use a longer one, or none for an open network.`);
          return false;
        }
        act();
        S.ap = { ssid: ssid === undefined ? 'ESP32' : fmt(ssid) };
        rt.app.log(`📶 Wi-Fi (simulated): access point "${S.ap.ssid}" started — the board is at ${ipText(AP_IP)}`, 'info');
        WB.WIFI.changed();
        return true;
      },
      softAPConfig(ip) { return true; },
      softAPIP() { return new IPAddress(S.ap ? ipText(AP_IP) : '0.0.0.0'); },
      softAPgetStationNum() { return S.ap ? 1 : 0; },
      softAPdisconnect() { S.ap = null; WB.WIFI.changed(); return true; },
    };
    api.MDNS = {
      begin(name) { act(); S.mdns = fmt(name).toLowerCase(); rt.app.log(`📶 mDNS: the board also answers as http://${S.mdns}.local/`, 'info'); WB.WIFI.changed(); return true; },
      addService() { return true; }, end() { S.mdns = null; },
    };

    // ---------------- WebServer
    class WebServer {
      constructor(port) { this.port = num(port) || 80; this.routes = []; this.nf = null; this.q = []; this.cur = null; this.started = false; }
      on(uri, a, b) {
        const fn = b === undefined ? a : b, method = b === undefined ? C.HTTP_ANY : num(a);
        if (typeof fn !== 'function') throw new Error(`server.on("${uri}", …): give the function that answers, e.g. server.on("${uri}", handleRoot);`);
        this.routes.push({ uri: fmt(uri), method, fn });
        return this;
      }
      onNotFound(fn) { this.nf = fn; }
      begin(port) { live(); if (port) this.port = num(port); this.started = true; if (!S.servers.includes(this)) S.servers.push(this); act(); WB.WIFI.serverStarted(); }
      stop() { this.started = false; }
      close() { this.started = false; }
      handleClient() {
        live();
        this.polled = performance.now();
        if (this.cur || !this.q.length) return;
        const req = this.q.shift();
        const route = this.routes.find((r) => r.uri === req.path && (r.method === C.HTTP_ANY || r.method === req.method));
        const fn = route ? route.fn : this.nf;
        this.cur = req;
        if (!fn) { this.send(404, 'text/plain', 'Not found: ' + req.path); this.finish(req); return; }
        rt.pendingIsr.push(async () => { try { await fn(); } finally { this.finish(req); } });
      }
      finish(req) {
        this.cur = null;
        if (!req.res) {
          rt.warnOnce('nosend:' + req.path, `The handler for ${req.path} sent no answer — end it with server.send(200, "text/html", page);`);
          req.res = { code: 500, type: 'text/plain', body: `The board's handler for ${req.path} sent no answer (server.send(…) is missing).`, headers: {} };
        }
        req.done(req.res);
      }
      reply() { if (!this.cur) { rt.warnOnce('sendout', 'server.send() only works inside a handler (a function given to server.on).'); return null; } return this.cur.res || (this.cur.res = { code: 200, type: 'text/html', body: '', headers: this.cur.hdrs }); }
      send(code, type, content) {
        const r = this.reply();
        if (!r) return;
        r.code = num(code) || 200; r.type = type === undefined ? 'text/html' : fmt(type); r.body = content === undefined ? '' : fmt(content);
      }
      send_P(code, type, content) { this.send(code, type, content); }
      sendContent(s) { const r = this.reply(); if (r) r.body += fmt(s); }
      sendContent_P(s) { this.sendContent(s); }
      setContentLength() {}
      sendHeader(name, value) { if (this.cur) this.cur.hdrs[fmt(name).toLowerCase()] = fmt(value); }
      arg(x) {
        const a = this.cur ? this.cur.args : [];
        if (typeof x === 'number') return (a[num(x)] || ['', ''])[1];
        const hit = a.find((p) => p[0] === fmt(x));
        return hit ? hit[1] : '';
      }
      hasArg(x) { return !!(this.cur && this.cur.args.some((p) => p[0] === fmt(x))); }
      args() { return this.cur ? this.cur.args.length : 0; }
      argName(i) { return ((this.cur ? this.cur.args : [])[num(i)] || [''])[0]; }
      uri() { return this.cur ? this.cur.path : ''; }
      method() { return this.cur ? this.cur.method : C.HTTP_GET; }
      header() { return ''; }
      hasHeader() { return false; }
      hostHeader() { return this.cur ? this.cur.host : ''; }
      collectHeaders() {}
      authenticate() { return true; }
      requestAuthentication() {}
      client() { return { remoteIP: () => new IPAddress(...CLIENT_IP) }; }
    }
    api.WebServer = function (port) { return new WebServer(port); };

    // ---------------- WiFiServer / WiFiClient (raw HTTP)
    class WiFiClient {
      constructor(req) { this.req = req; this.buf = req ? req.raw.split('') : []; this.out = ''; this.open = !!req; }
      emit(s) { if (this.open) this.out += s; }
      connected() { live(); return this.open; }
      stop() {
        if (!this.open) return;
        this.open = false;
        this.req.done(parseRaw(this.out));
        this.req.server.cur = null;
      }
      flush() {} setTimeout() {} setNoDelay() {}
      remoteIP() { return new IPAddress(...CLIENT_IP); }
      valueOf() { return this.open ? 1 : 0; }
    }
    Object.assign(WiFiClient.prototype, rt.streamMethods || {});
    WiFiClient.prototype.connected = function () { live(); return this.open; };
    class WiFiServer {
      constructor(port) { this.port = num(port) || 80; this.q = []; this.cur = null; this.started = false; this.raw = true; }
      begin(port) { live(); if (port) this.port = num(port); this.started = true; if (!S.servers.includes(this)) S.servers.push(this); act(); WB.WIFI.serverStarted(); }
      available() {
        live();
        this.polled = performance.now();
        // the previous client wasn't stopped: on the board it is closed when the WiFiClient
        // goes out of scope at the end of loop(), which sends the answer
        if (this.cur && this.cur.open && this.cur.taken !== rt.loops) this.cur.stop();
        if (this.cur || !this.q.length) return null;
        const req = this.q.shift();
        req.server = this;
        this.cur = new WiFiClient(req);
        this.cur.taken = rt.loops;
        return this.cur;
      }
      accept() { return this.available(); }
      setNoDelay() {} stop() { this.started = false; } close() { this.started = false; }
    }
    api.WiFiServer = function (port) { return new WiFiServer(port); };
    api.WiFiClient = function () { return new WiFiClient(null); };
  }

  // a raw HTTP answer printed by the sketch → { code, type, body, headers }
  function parseRaw(text) {
    const m = /^HTTP\/\d(?:\.\d)?\s+(\d{3})[^\n]*\n/.exec(text);
    if (!m) return { code: 200, type: 'text/html', body: text, headers: {} };
    const rest = text.slice(m[0].length), cut = rest.search(/\r?\n\r?\n/);
    const head = cut < 0 ? rest : rest.slice(0, cut), body = cut < 0 ? '' : rest.slice(cut).replace(/^\r?\n\r?\n/, '');
    const headers = {};
    for (const line of head.split(/\r?\n/)) { const i = line.indexOf(':'); if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim(); }
    return { code: +m[1], type: headers['content-type'] || 'text/html', body, headers };
  }

  // ---------------------------------------------------------------- the browser side
  function hostOk(host) {
    if (!net.rt || !net.rt.running) return null;
    const rt = net.rt, staUp = net.sta && net.sta.at && rt.millis() >= net.sta.at;
    if (staUp && host === ipText(net.ip)) return true;
    if (net.ap && host === ipText(AP_IP)) return true;
    if (net.mdns && (staUp || net.ap) && host === net.mdns + '.local') return true;
    return false;
  }
  function boardHost() {
    if (!net.rt || !net.rt.running) return null;
    const staUp = net.sta && net.sta.at && net.rt.millis() >= net.sta.at;
    return staUp ? ipText(net.ip) : net.ap ? ipText(AP_IP) : null;
  }
  // one request from the browser → Promise of the answer
  function request(url, method, body) {
    const u = new URL(url);
    const port = +(u.port || 80);
    if (!net.rt || !net.rt.running) return Promise.reject(new Error('The simulation is not running. Press Run.'));
    if (!hostOk(u.hostname)) {
      const h = boardHost();
      return Promise.reject(new Error(h ? `Nothing answers at ${u.hostname}. The board is at ${h}.` : 'The board is not on Wi-Fi yet (WiFi.begin or WiFi.softAP).'));
    }
    const srv = net.servers.find((s) => s.started && s.port === port);
    if (!srv) return Promise.reject(new Error(`The board has no web server on port ${port}. Start one with server.begin() in setup().`));
    const args = [...u.searchParams.entries()];
    if (method === 'POST' && body !== undefined) {
      if (/=/.test(body)) for (const p of new URLSearchParams(body).entries()) args.push(p);
      args.push(['plain', body]);
    }
    const path = decodeURIComponent(u.pathname) || '/';
    return new Promise((resolve, reject) => {
      const req = { path, method: METHOD[method] ?? 1, args, host: u.host, hdrs: {}, res: null };
      req.raw = `${method} ${u.pathname}${u.search} HTTP/1.1\r\nHost: ${u.host}\r\nUser-Agent: JumperCraft browser\r\nAccept: text/html\r\nConnection: close\r\n`
        + (body !== undefined ? `Content-Type: application/x-www-form-urlencoded\r\nContent-Length: ${body.length}\r\n\r\n${body}` : '\r\n');
      const t0 = performance.now();
      const timer = setTimeout(() => {
        const i = srv.q.indexOf(req);
        if (i >= 0) srv.q.splice(i, 1);
        const polled = srv.polled && srv.polled > t0;
        reject(new Error(polled ? 'The board took the request but sent no answer within 8 s.'
          : srv.raw ? 'The board didn\'t take the request: does loop() call server.available()?' : 'The board didn\'t take the request: does loop() call server.handleClient()?'));
      }, 8000);
      req.done = (res) => { clearTimeout(timer); res.ms = performance.now() - t0; resolve(res); };
      srv.q.push(req);
    });
  }

  const B = { el: null, root: null, hist: [], url: '', refresh: null, waiting: null, openedRun: null };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function build() {
    if (B.el) return;
    const w = document.createElement('div');
    w.id = 'web-wrap'; w.className = 'float-win web-win'; w.hidden = true; w.tabIndex = -1;
    w.setAttribute('role', 'dialog'); w.setAttribute('aria-label', 'Web browser');
    w.innerHTML = `<div class="fw-head" title="Drag to move"><span class="fw-title">🌐 Web browser</span><span class="web-note" title="Drag the title bar to move the window">simulated Wi-Fi · drag to move</span><span class="grow"></span>
        <button class="fw-close" data-w="close" title="Close (Esc)" aria-label="Close">✕</button></div>
      <form class="web-bar" autocomplete="off"><button type="button" data-w="back" title="Back" aria-label="Back">←</button><button type="button" data-w="reload" title="Reload" aria-label="Reload">↻</button>
        <input class="web-url" spellcheck="false" aria-label="Address"><button type="submit">Go</button></form>
      <div class="web-page"></div><div class="web-status" aria-live="polite"></div>`;
    document.body.appendChild(w);
    B.el = w;

    B.root = w.querySelector('.web-page').attachShadow({ mode: 'open' });
    B.root.addEventListener('click', (e) => {
      const a = e.target.closest && e.target.closest('a[href]');
      if (!a) return;
      e.preventDefault();
      const href = a.getAttribute('href');
      if (/^\s*(javascript|mailto|tel):/i.test(href)) return;
      if (href.startsWith('#')) { const t = B.root.getElementById(href.slice(1)); if (t) t.scrollIntoView(); return; }
      go(href);
    });
    B.root.addEventListener('auxclick', (e) => { if (e.target.closest && e.target.closest('a[href]')) e.preventDefault(); });
    B.root.addEventListener('submit', (e) => {
      e.preventDefault();
      const f = e.target, fd = new FormData(f);
      if (e.submitter && e.submitter.name) fd.append(e.submitter.name, e.submitter.value);
      const method = (f.getAttribute('method') || 'GET').toUpperCase() === 'POST' ? 'POST' : 'GET';
      const action = f.getAttribute('action') || new URL(B.url).pathname;
      const qs = new URLSearchParams([...fd.entries()].filter((p) => typeof p[1] === 'string')).toString();
      if (method === 'GET') go(action.split('?')[0] + (qs ? '?' + qs : ''));
      else go(action, 'POST', qs);
    });
    w.querySelector('.web-bar').addEventListener('submit', (e) => {
      e.preventDefault();
      let v = w.querySelector('.web-url').value.trim();
      if (!v) return;
      if (!/^https?:\/\//i.test(v)) v = (v.startsWith('/') ? 'http://' + (new URL(B.url || 'http://' + (boardHost() || ipText(STA_IP))).host) : 'http://') + v;
      go(v);
    });
    w.addEventListener('click', (e) => {
      const b = e.target.closest('[data-w]');
      if (!b) return;
      if (b.dataset.w === 'close') close();
      else if (b.dataset.w === 'back') back();
      else if (b.dataset.w === 'reload') { if (B.url) go(B.url, 'GET', undefined, true); }
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !w.hidden && w.contains(document.activeElement)) close(); });
    dragHead(w);
  }
  // Until the user drags it, the window goes into the free space of the canvas beside, above or
  // below the circuit (smaller if needed), never over the Serial Monitor; if there is no room, into
  // the corner where it hides the fewest parts (the breadboard counts little: its holes can be covered).
  function place() {
    const w = B.el, cv = document.getElementById('canvas');
    if (!w || B.moved || window.innerWidth <= 700 || !cv) return;
    const c = cv.getBoundingClientRect();
    if (c.width < 200) return;
    const m = 8, app = WB.app, boxes = [];
    cv.querySelectorAll('g.part').forEach((g) => {
      const p = app && app.part && app.part(g.getAttribute('data-id'));
      boxes.push({ r: g.getBoundingClientRect(), k: p && /breadboard/.test(p.type) ? 0.05 : 1 });
    });
    const parts = boxes.filter((b) => b.k === 1 && b.r.width).map((b) => b.r);
    const set = (x, y, ww, wh) => Object.assign(w.style, { left: Math.round(x) + 'px', top: Math.round(y) + 'px', right: 'auto', bottom: 'auto', width: Math.round(ww) + 'px', height: Math.round(wh) + 'px' });
    if (parts.length) {
      const u = { l: Math.min(...parts.map((r) => r.left)), t: Math.min(...parts.map((r) => r.top)), r: Math.max(...parts.map((r) => r.right)), b: Math.max(...parts.map((r) => r.bottom)) };
      const free = [
        { x: Math.max(u.r, c.left) + m, y: c.top + m, w: c.right - Math.max(u.r, c.left) - 2 * m, h: c.height - 2 * m, side: 'right' },
        { x: c.left + m, y: c.top + m, w: Math.min(u.l, c.right) - c.left - 2 * m, h: c.height - 2 * m, side: 'left' },
        { x: c.left + m, y: c.top + m, w: c.width - 2 * m, h: Math.min(u.t, c.bottom) - c.top - 2 * m, side: 'top' },
        { x: c.left + m, y: Math.max(u.b, c.top) + m, w: c.width - 2 * m, h: c.bottom - Math.max(u.b, c.top) - 2 * m, side: 'bottom' },
      ].map((f) => Object.assign(f, { ww: Math.min(400, f.w), wh: Math.min(540, f.h) })).filter((f) => f.ww >= 300 && f.wh >= 240);
      if (free.length) {
        const f = free.sort((a, b) => b.ww * b.wh - a.ww * a.wh)[0];
        set(f.side === 'left' ? f.x : f.x + f.w - f.ww, f.side === 'bottom' ? f.y + f.h - f.wh : f.y, f.ww, f.wh);
        return;
      }
    }
    const ww = Math.min(400, c.width - 2 * m), wh = Math.min(540, c.height - 2 * m);
    const cost = (x, y) => boxes.reduce((s, b) => s + b.k * Math.max(0, Math.min(x + ww, b.r.right) - Math.max(x, b.r.left)) * Math.max(0, Math.min(y + wh, b.r.bottom) - Math.max(y, b.r.top)), 0);
    let best = null;
    for (const x of [c.right - ww - m, c.left + m]) for (const y of [c.top + m, c.bottom - wh - m]) { const k = cost(x, y); if (!best || k < best.k - 1) best = { x, y, k }; }
    set(best.x, best.y, ww, wh);
  }
  function dragHead(w) {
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
      B.moved = true;
      const x = Math.max(80 - w.offsetWidth, Math.min(window.innerWidth - 80, e.clientX - d.dx)), y = Math.max(0, Math.min(window.innerHeight - 36, e.clientY - d.dy));
      Object.assign(w.style, { left: x + 'px', top: y + 'px', right: 'auto', bottom: 'auto' });
    });
    const up = () => { d = null; };
    head.addEventListener('pointerup', up);
    head.addEventListener('pointercancel', up);
  }
  const status = (t) => { if (B.el) B.el.querySelector('.web-status').textContent = t; };
  function message(title, text) {
    B.root.innerHTML = `<style>:host{all:initial;display:block}.m{font:14px/1.45 system-ui,sans-serif;color:#3c4043;padding:28px 22px}.m h2{font-size:18px;font-weight:500;margin:0 0 10px;color:#202124}</style>
      <div class="m"><h2>${esc(title)}</h2><p>${esc(text)}</p></div>`;
  }
  // the board's HTML without scripts, event handlers or anything fetched from elsewhere
  function show(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    let refresh = null;
    const meta = doc.querySelector('meta[http-equiv="refresh" i]');
    if (meta) { const m = /^\s*(\d+(?:\.\d+)?)\s*(?:[;,]\s*url\s*=\s*['"]?([^'"]*))?/i.exec(meta.getAttribute('content') || ''); if (m) refresh = { s: +m[1], url: m[2] || null }; }
    doc.querySelectorAll('script, iframe, frame, frameset, object, embed, base, link, meta, noscript, portal').forEach((n) => n.remove());
    for (const el of doc.querySelectorAll('*')) {
      for (const a of [...el.attributes]) {
        const n = a.name.toLowerCase();
        if (n.startsWith('on') || n === 'srcset' || n === 'formaction' || n === 'ping' || (/^(href|src|action|xlink:href)$/.test(n) && /^\s*javascript:/i.test(a.value))) el.removeAttribute(a.name);
        else if (n === 'src' && !/^\s*data:/i.test(a.value)) { el.removeAttribute('src'); if (el.tagName === 'IMG' && !el.alt) el.alt = '[picture]'; }
      }
    }
    const styles = [...doc.querySelectorAll('style')].map((s) => s.textContent.replace(/(^|[\s,}>~+])(html|body)(?=[\s,{.:#[>~+]|$)/gi, '$1.wbp')).join('\n');
    doc.querySelectorAll('style').forEach((n) => n.remove());
    const body = doc.body;
    const title = doc.title;
    B.root.innerHTML = '';
    const st = document.createElement('style');
    st.textContent = `:host{all:initial;display:block;background:#fff}.wbp{display:block;font:16px/1.25 serif;color:#000;background:#fff;margin:0;padding:8px;min-height:100%;box-sizing:border-box}\n${styles}`;
    const page = document.createElement('div');
    page.className = 'wbp';
    if (body) {
      for (const a of ['style', 'class', 'id', 'bgcolor', 'text']) if (body.hasAttribute(a)) page.setAttribute(a === 'class' ? 'class' : a, a === 'class' ? 'wbp ' + body.getAttribute(a) : body.getAttribute(a));
      if (body.getAttribute('bgcolor')) page.style.background = body.getAttribute('bgcolor');
      while (body.firstChild) page.appendChild(body.firstChild);
    }
    B.root.append(st, page);
    B.el.querySelector('.fw-title').textContent = '🌐 ' + (title || 'Web browser');
    clearTimeout(B.refresh);
    if (refresh) B.refresh = setTimeout(() => { if (!B.el.hidden) go(refresh.url || B.url, 'GET', undefined, true); }, Math.max(0.5, refresh.s) * 1000);
  }
  async function go(href, method = 'GET', body, reload) {
    build();
    clearTimeout(B.refresh); clearTimeout(B.waiting);
    let url;
    try { url = new URL(href, B.url || 'http://' + (boardHost() || ipText(STA_IP)) + '/').href; } catch (e) { message('Bad address', String(href)); status('Bad address'); return; }
    if (!/^http:/i.test(url)) {
      B.el.querySelector('.web-url').value = url;
      message('Only http:// pages', 'The simulated browser only opens the board\'s own pages (http://…). The ESP32 web server answers http, not https.');
      status('Not opened: ' + url.split(':')[0] + ':// address');
      return;
    }
    B.url = url;
    B.el.querySelector('.web-url').value = url;
    status(`Loading ${url} …`);
    try {
      let res = await request(url, method, body), hops = 0;
      // a redirect (e.g. 303 after a button press) replaces the address, as in a real browser
      while (res.code >= 300 && res.code < 400 && res.headers.location && hops++ < 5) {
        url = new URL(res.headers.location, url).href;
        B.url = url; B.el.querySelector('.web-url').value = url;
        method = 'GET';
        res = await request(url, 'GET');
      }
      // history: pages fetched with GET, with their answer (Back shows it again without asking
      // the board, as a browser does — /26/on isn't sent twice); a form's POST answer isn't kept
      B.inHist = method === 'GET';
      if (B.inHist) {
        const last = B.hist[B.hist.length - 1];
        if (last && last.url === url) last.res = res;
        else if (!reload) { B.hist.push({ url, res }); if (B.hist.length > 50) B.hist.shift(); }
      }
      render(url, res);
    } catch (e) {
      message('This page can\'t be reached', e.message);
      status(e.message);
    }
  }
  function render(url, res, cached) {
    if (/html/i.test(res.type)) show(res.body);
    else { B.root.innerHTML = `<style>:host{all:initial;display:block}pre{font:13px/1.4 ui-monospace,monospace;margin:8px;white-space:pre-wrap;color:#000}</style><pre>${esc(res.body)}</pre>`; B.el.querySelector('.fw-title').textContent = '🌐 ' + new URL(url).pathname; }
    const kb = res.body.length < 1024 ? res.body.length + ' bytes' : (res.body.length / 1024).toFixed(1) + ' kB';
    status(cached ? `${res.code} ${REASON[res.code] || ''} · from the browser's history (↻ asks the board again)`
      : `${res.code} ${REASON[res.code] || ''} · ${res.type.split(';')[0]} · ${kb} · ${Math.round(res.ms)} ms`);
  }
  // the page shown is the last history entry, unless it came from a form sent with POST
  function back() {
    if (B.inHist) { if (B.hist.length < 2) return; B.hist.pop(); }
    const e = B.hist[B.hist.length - 1];
    if (!e) return;
    clearTimeout(B.refresh); clearTimeout(B.waiting);
    B.url = e.url; B.inHist = true;
    B.el.querySelector('.web-url').value = e.url;
    if (e.res) render(e.url, e.res, true); else go(e.url, 'GET', undefined, true);
  }
  function open(path) {
    build();
    const was = B.el.hidden;
    if (was) place();
    B.el.hidden = false;
    if (was) B.el.focus();
    const h = boardHost();
    if (!h) { waitFor(path || '/'); return; }
    go('http://' + h + (path || (B.url ? new URL(B.url).pathname + new URL(B.url).search : '/')), 'GET', undefined, !!B.url);
  }
  // the browser waits for the board to join the network (the sketch is usually still connecting)
  function waitFor(path) {
    clearTimeout(B.waiting);
    if (!net.rt || !net.rt.running) { message('The simulation is not running', 'Press Run: the browser opens the board\'s web page when the sketch starts its web server.'); status('Not running'); return; }
    message('Waiting for the board…', 'The board is joining the Wi-Fi network. The page opens as soon as it is connected and its web server is running.');
    status('Waiting for Wi-Fi…');
    const tick = () => {
      if (B.el.hidden || !net.rt || !net.rt.running) return;
      const h = boardHost();
      if (h && net.servers.some((s) => s.started)) { B.url = ''; go('http://' + h + path); return; }
      B.waiting = setTimeout(tick, 250);
    };
    B.waiting = setTimeout(tick, 250);
  }
  // reset: another project was opened (its board starts with an empty browser)
  function close(reset) {
    if (!B.el) return;
    B.el.hidden = true; clearTimeout(B.refresh); clearTimeout(B.waiting);
    if (reset) { B.hist = []; B.url = ''; B.inHist = false; B.openedRun = null; B.root.innerHTML = ''; B.el.querySelector('.fw-title').textContent = '🌐 Web browser'; B.el.querySelector('.web-url').value = ''; status(''); }
  }
  // called by the sketch side
  function serverStarted() {
    const rt = net.rt;
    if (!rt) return;
    if (!rt.warned.has('webhint')) { rt.warned.add('webhint'); rt.app.log('🌐 Web server started — the Web browser window shows its page (reopen it with the 🌐 Browser button above the Serial Monitor).', 'info'); }
    if (B.openedRun === rt) { if (B.el && !B.el.hidden) waitFor(B.url ? new URL(B.url).pathname + new URL(B.url).search : '/'); return; }
    // a new run starts at the home page with an empty history (the sketch may be a different one)
    B.openedRun = rt;
    build();
    if (B.el.hidden) place();
    B.el.hidden = false;
    B.hist = []; B.url = ''; B.inHist = false;
    waitFor('/');
  }
  function changed() { /* the network changed: the browser's next request sees it */ }
  function stopped() { clearTimeout(B.refresh); clearTimeout(B.waiting); if (B.el && !B.el.hidden) status('The simulation stopped — press Run to start the board again.'); }

  WB.WIFI = { extendApi, open, close, request, serverStarted, changed, stopped, parseRaw, get net() { return net; } };
})(window.WB);
