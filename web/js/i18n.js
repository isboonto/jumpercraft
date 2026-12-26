'use strict';
// The language of the app: English (the default) or another one from WB.LANGS (js/lang-*.js).
//
// The code writes English to the page everywhere. In another language this file looks every text up
// in that language's dictionary as it reaches the page (a MutationObserver sees them all) and puts
// the translation there. A text that is not in the dictionary stays English, so nothing breaks when
// a new feature is not translated yet. The English text is remembered, so the language can be
// switched at any moment, also while a simulation runs.
//
// Dictionary keys are the English texts, with {0}, {1}… for the parts that change:
//   '{0}: short circuit ({1} A)!': '{0}: ลัดวงจร ({1} A)!'
// {0t} in a translation means: the captured part is itself looked up (a colour, a part's name).
(function (WB) {
  const KEY = 'wirebench.lang'; // like the other settings, named before the app was called JumperCraft
  const ATTRS = ['title', 'placeholder', 'aria-label', 'label'];
  // never translated: what the user wrote or their sketch printed, code, drawings, and the help
  // pages (translated as whole pages, see help.js)
  const SKIP = 'svg, script, style, textarea, pre, code, canvas, #code-wrap, #gutter, #doc-name, #dbg-vars td, #tooltip, #print-area, .help-body, [data-no-i18n]';
  const LANGS = (WB.LANGS = WB.LANGS || {});

  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // "{0}: short circuit ({1} A)!" -> a pattern that finds the changing parts
  function compile(dict) {
    const exact = new Map(), patterns = [];
    for (const k of Object.keys(dict)) {
      if (!/\{\d\}/.test(k)) { exact.set(k, dict[k]); continue; }
      const order = [];
      const re = k.split(/(\{\d\})/).map((x) => { const m = /^\{(\d)\}$/.exec(x); if (!m) return escRe(x); order.push(+m[1]); return '([\\s\\S]+?)'; }).join('');
      patterns.push({ re: new RegExp('^' + re + '$'), order, to: dict[k], fixed: k.replace(/\{\d\}/g, '').length });
    }
    patterns.sort((a, b) => b.fixed - a.fixed); // the most specific one first
    return { exact, patterns };
  }

  let lang = 'en', table = null, cache = new Map();
  const texts = new WeakMap(); // text node -> { en, shown }
  const attrs = new WeakMap(); // element -> { title: { en, shown }, … }

  function lookUp(key) {
    const hit = table.exact.get(key);
    if (hit !== undefined) return hit;
    for (const p of table.patterns) {
      const m = p.re.exec(key);
      if (!m) continue;
      const v = [];
      p.order.forEach((n, i) => { v[n] = m[i + 1]; });
      return p.to.replace(/\{(\d)(t?)\}/g, (all, n, t) => (t && lookUp(v[n])) || v[n]);
    }
    return null;
  }
  // The translation of a text; the text itself when there is none (or in English).
  function t(s) {
    if (!table || typeof s !== 'string' || !/[A-Za-z]/.test(s)) return s;
    let r = cache.get(s);
    if (r === undefined) {
      const m = /^(\s*(?:⚠ )?)([\s\S]*?)(\s*)$/.exec(s);
      const found = lookUp(m[2].replace(/\s+/g, ' '));
      r = found === null ? s : m[1] + found + m[3];
      if (cache.size > 3000) cache.clear(); // running times and readings make ever new texts
      cache.set(s, r);
    }
    return r;
  }

  // what the page shows now -> what it should show; `old` is what we did here before
  const next = (now, old) => {
    const en = old && old.shown === now ? old.en : now; // changed by the app since: that is new English text
    return { en, shown: t(en) };
  };
  function doText(n) {
    const old = texts.get(n);
    if (!table && !old) return;
    const x = next(n.data, old);
    if (x.shown !== x.en) texts.set(n, x); else texts.delete(n);
    if (n.data !== x.shown) n.data = x.shown;
  }
  function doAttr(el, a) {
    const now = el.getAttribute(a);
    if (now === null || (a === 'label' && el.localName !== 'optgroup')) return;
    const all = attrs.get(el), old = all && all[a];
    if (!table && !old) return;
    const x = next(now, old);
    if (x.shown !== x.en) { if (all) all[a] = x; else attrs.set(el, { [a]: x }); } else if (all) delete all[a];
    if (now !== x.shown) el.setAttribute(a, x.shown);
  }
  function apply(node) {
    if (node.localName === undefined) { if (typeof node.data === 'string') doText(node); return; }
    if (node.matches(SKIP) && !node.matches('textarea, canvas')) return;
    for (const a of ATTRS) doAttr(node, a);
    if (node.matches('textarea, canvas')) return; // their tooltips only
    for (const c of [...node.childNodes]) apply(c);
  }
  const skipped = (n) => { const el = n.localName === undefined ? n.parentElement : n; return !el || !!el.closest(SKIP); };
  const observer = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'childList') { for (const n of m.addedNodes) if (n.isConnected && !skipped(n)) apply(n); } else if (skipped(m.target)) continue;
      else if (m.type === 'attributes') doAttr(m.target, m.attributeName);
      else doText(m.target);
    }
  });

  function set(code, save) {
    if (code !== 'en' && !LANGS[code]) code = 'en';
    observer.disconnect();
    lang = code;
    table = code === 'en' ? null : LANGS[code].compiled || (LANGS[code].compiled = compile(LANGS[code].strings));
    cache = new Map();
    if (save) { try { localStorage.setItem(KEY, code); } catch (e) { /* storage unavailable */ } }
    document.documentElement.lang = code;
    apply(document.body);
    document.querySelectorAll('#lang-menu button').forEach((b) => b.classList.toggle('on', b.dataset.cmd === 'lang:' + code));
    // in English there is nothing to look up, so nothing is watched
    if (table) observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }

  WB.t = t;
  WB.I18n = {
    get lang() { return lang; },
    set: (code) => set(code, true),
    // a help page in the chosen language, or null
    page: (topic) => { const l = LANGS[lang]; return (l && l.pages && l.pages[topic]) || null; },
    apply, compile,
  };
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch (e) { /* storage unavailable */ }
  if (saved && saved !== 'en') set(saved);
})(window.WB);
