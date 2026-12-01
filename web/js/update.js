// In-app updates for the desktop app (Windows).
// Asks GitHub for this project's releases, picks the newest one newer than this version (release
// candidates and betas are offered only to someone already running one), downloads its setup .exe
// in the background with a progress bar (src-tauri: update_download checks the SHA-256 GitHub
// publishes for the file) and, when the user agrees, closes JumperCraft, installs the update and
// opens the new version (update_install).
// Checks by itself at most once a day, shortly after start; Help → Check for updates… any time.
(function () {
  'use strict';
  const REPO = 'https://github.com/isboonto/jumpercraft';
  const SPONSOR = 'https://github.com/sponsors/isboonto';
  const DAY = 24 * 3600 * 1000;
  const store = {
    get(k) { try { return localStorage.getItem('wirebench.' + k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem('wirebench.' + k, v); } catch (e) { /* storage unavailable */ } },
  };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const mb = (n) => (n / 1048576).toFixed(1) + ' MB';

  // Semantic versions: 1.0.0 > 1.0.0-rc.3 > 1.0.0-rc.2 > 1.0.0-beta.7
  function parse(v) {
    const m = String(v).trim().replace(/^v/, '').match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/);
    return m ? { n: [+m[1], +m[2], +m[3]], pre: m[4] ? m[4].split('.') : [] } : null;
  }
  function compare(a, b) {
    for (let i = 0; i < 3; i++) if (a.n[i] !== b.n[i]) return a.n[i] - b.n[i];
    if (!a.pre.length || !b.pre.length) return b.pre.length - a.pre.length; // a final release is newer
    for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
      const x = a.pre[i], y = b.pre[i];
      if (x === undefined) return -1;
      if (y === undefined) return 1;
      const nx = /^\d+$/.test(x), ny = /^\d+$/.test(y);
      if (nx && ny) { if (+x !== +y) return +x - +y; } else if (nx !== ny) return nx ? -1 : 1;
      else if (x !== y) return x < y ? -1 : 1;
    }
    return 0;
  }

  // The newest release (with a Windows setup .exe) that is newer than this version.
  async function findUpdate() {
    let list;
    try { list = JSON.parse(await WB.invoke('update_releases')); } catch (e) { throw new Error(e && e.message ? e.message : String(e)); }
    const cur = parse(WB.VERSION);
    const allowPre = cur.pre.length > 0;
    let best = null;
    for (const r of list) {
      if (r.draft || (r.prerelease && !allowPre)) continue;
      const v = parse(r.tag_name);
      if (!v || compare(v, cur) <= 0 || (best && compare(v, best.v) <= 0)) continue;
      const a = (r.assets || []).find((x) => /^JumperCraft_[\w.-]+_x64-setup\.exe$/.test(x.name) && /^sha256:[0-9a-f]{64}$/i.test(x.digest || ''));
      if (!a) continue;
      best = { v, version: r.tag_name.replace(/^v/, ''), title: r.name || r.tag_name, page: r.html_url, pre: r.prerelease,
        asset: { url: a.browser_download_url, name: a.name, size: a.size, sha256: a.digest.slice(7) } };
    }
    return best;
  }

  // ---------------------------------------------------------------- the window
  const U = (WB.Update = { state: 'idle', info: null, done: 0, total: 0, error: '' });
  let card = null;
  function el() {
    if (card) return card;
    card = document.createElement('div');
    card.id = 'update-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', 'JumperCraft update');
    card.hidden = true;
    document.body.appendChild(card);
    card.addEventListener('click', (e) => {
      const b = e.target.closest('[data-up]');
      if (b) act(b.dataset.up);
    });
    return card;
  }
  function show() { el().hidden = false; render(); }
  function hide() { if (card) card.hidden = true; }
  function render() {
    const c = el();
    if (c.hidden) return;
    const i = U.info;
    const icon = WB.icon ? WB.icon('download') : '⤓';
    let title = '', body = '', actions = '';
    if (U.state === 'checking') { title = 'Checking for updates…'; body = '<p class="up-msg">Asking GitHub for the newest JumperCraft release…</p>'; }
    else if (U.state === 'none') { title = 'JumperCraft is up to date'; body = `<p class="up-msg">You have the newest version, <b>${esc(WB.VERSION)}</b>.</p>`; actions = '<button data-up="close" class="primary">OK</button>'; }
    else if (U.state === 'available') {
      title = 'Update available';
      body = `<p class="up-msg"><b>JumperCraft ${esc(i.version)}</b>${i.pre ? ' (pre-release)' : ''} is available — you have ${esc(WB.VERSION)}. Download size ${mb(i.asset.size)}.</p>
        <p class="up-note">JumperCraft closes, installs the update and opens again; your work is kept (you are asked to save first).</p>`;
      actions = `<button data-up="download" class="primary">Download update</button><button data-up="notes">What's new</button><button data-up="skip">Skip this version</button><button data-up="close">Later</button>`;
    } else if (U.state === 'downloading') {
      const pct = U.total ? Math.min(100, Math.floor((U.done / U.total) * 100)) : 0;
      title = 'Downloading update';
      body = `<div class="up-bar"><div style="width:${pct}%"></div></div><p class="up-pct">${pct}% (${mb(U.done)} of ${mb(U.total || i.asset.size)})</p>
        <p class="up-note">You can close this window. The download continues in the background.</p>`;
    } else if (U.state === 'ready') {
      title = 'Update ready';
      body = `<div class="up-bar"><div style="width:100%"></div></div><p class="up-msg"><b>JumperCraft ${esc(i.version)}</b> is downloaded and checked. Restart to install it — it takes a few seconds.</p>`;
      actions = '<button data-up="install" class="primary">Restart and update</button><button data-up="close">Later</button>';
    } else if (U.state === 'error') {
      title = 'Update failed';
      body = `<p class="up-msg">${esc(U.error)}</p><p class="up-note">You can also download the installer from the Releases page.</p>`;
      actions = `<button data-up="retry" class="primary">Try again</button><button data-up="releases">Releases page</button><button data-up="close">Close</button>`;
    }
    c.innerHTML = `<div class="up-head"><span class="up-ico">${icon}</span><h3>${title}</h3><button class="up-x" data-up="close" title="Close" aria-label="Close">✕</button></div>
      ${body}${actions ? `<div class="up-actions">${actions}</div>` : ''}
      <div class="up-like"><span>Like JumperCraft?</span><button data-up="star" class="up-link"><span class="up-star">★</span> Star it on GitHub</button><button data-up="donate" class="up-link"><span class="up-heart">♥</span> Donate</button></div>`;
  }
  // Help menu item text follows the state
  function syncMenu() {
    const b = document.querySelector('[data-cmd="update:check"] span');
    if (!b) return;
    b.textContent = U.state === 'ready' ? 'Restart to install the update' : U.state === 'downloading' ? 'Downloading update…' : U.state === 'available' ? 'Update available…' : 'Check for updates…';
    document.querySelector('[data-cmd="update:check"]').classList.toggle('mi-update', ['available', 'downloading', 'ready'].includes(U.state));
  }
  function set(state, extra) { Object.assign(U, { state }, extra || {}); render(); syncMenu(); }

  async function check(manual) {
    if (!WB.isDesktop) {
      if (manual) WB.app.toast('The web version is always the newest: just reload the page. Desktop installers are on the Releases page.');
      return;
    }
    if (['checking', 'downloading', 'ready'].includes(U.state)) { show(); return; }
    store.set('updateChecked', String(Date.now()));
    if (manual) { set('checking'); show(); }
    try {
      const info = await findUpdate();
      if (!info) { if (manual) set('none'); else set('idle'); return; }
      U.info = info;
      if (!manual && store.get('updateSkip') === info.version) { set('idle'); return; }
      set('available');
      show();
    } catch (e) {
      if (manual) set('error', { error: 'Could not check for updates: ' + (e.message || e) });
      else set('idle');
    }
  }
  async function download() {
    const a = U.info.asset;
    set('downloading', { done: 0, total: a.size, error: '' });
    try { await WB.invoke('update_download', { url: a.url, name: a.name, sha256: a.sha256, size: a.size }); }
    catch (e) { set('error', { error: String(e) }); show(); }
  }
  async function act(a) {
    const app = WB.app;
    if (a === 'close') hide();
    else if (a === 'download' || a === 'retry') { if (a === 'retry' && !U.info) return check(true); download(); }
    else if (a === 'skip') { store.set('updateSkip', U.info.version); set('idle'); hide(); }
    else if (a === 'notes') app.openLink(U.info.page);
    else if (a === 'releases') app.openLink(REPO + '/releases');
    else if (a === 'star') app.openLink(REPO);
    else if (a === 'donate') app.openLink(SPONSOR);
    else if (a === 'install') {
      const go = await app.askSaveChanges('installing the update');
      if (!go) return;
      app.saveLocal && app.saveLocal();
      try { await WB.invoke('update_install'); } catch (e) { set('error', { error: String(e) }); }
    }
  }

  U.check = check;
  U.open = () => (U.state === 'idle' || U.state === 'none' || U.state === 'error' ? check(true) : show());
  U.compare = (a, b) => compare(parse(a), parse(b)); // for tests

  // download progress from the desktop shell
  const ev = window.__TAURI__ && window.__TAURI__.event;
  if (ev) {
    ev.listen('update-progress', (e) => { if (U.state === 'downloading') { U.done = e.payload.done; U.total = e.payload.total; render(); } });
    ev.listen('update-done', (e) => {
      if (e.payload.ok) {
        set('ready');
        // the window may have been closed while downloading: bring it back
        show();
      } else set('error', { error: e.payload.error });
      show();
    });
  }
  if (WB.isDesktop) document.body.classList.add('is-desktop');
  // quiet check a few seconds after start, at most once a day
  window.addEventListener('load', () => {
    if (!WB.isDesktop) return;
    const last = +store.get('updateChecked') || 0;
    if (Date.now() - last > DAY) setTimeout(() => check(false), 6000);
  });
})();
