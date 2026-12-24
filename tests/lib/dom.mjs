// A small stand-in for the browser's page, just big enough for JumperCraft: elements, attributes,
// innerHTML, events and simple CSS selectors. Nothing is drawn; sizes are fixed numbers.
const VOID = new Set('area base br col embed hr img input link meta source track wbr'.split(' '));
const RAW = new Set(['script', 'style', 'textarea', 'title']);
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
const decode = (s) => s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (m, d, x, n) => (d ? String.fromCodePoint(+d) : x ? String.fromCodePoint(parseInt(x, 16)) : ENT[n] || m));
const encode = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const camel = (s) => s.replace(/-(\w)/g, (m, c) => c.toUpperCase());
const kebab = (s) => s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());

// ------------------------------------------------------------ selectors
// tag #id .class [attr] [attr="v"] [attr^="v"] :not(…) :scope, joined by spaces, > and commas
const cache = new Map();
function parseSel(text) {
  if (cache.has(text)) return cache.get(text);
  const groups = [];
  let i = 0, steps = [], cur = null, comb = ' ';
  const need = () => cur || (cur = { comb, tests: [] });
  const endStep = () => { if (cur) { steps.push(cur); cur = null; comb = ' '; } };
  const name = () => { const m = /^(?:[\w-]|[^\x00-\x7f]|\\.)+/.exec(text.slice(i)); if (!m) throw new Error('test page: unsupported selector ' + text); i += m[0].length; return m[0].replace(/\\/g, ''); };
  while (i < text.length) {
    const c = text[i];
    if (/\s/.test(c)) { i++; endStep(); } else if (c === '>') { i++; endStep(); comb = '>'; } else if (c === ',') { i++; endStep(); groups.push(steps); steps = []; } else if (c === '*') { i++; need(); } else if (c === '#') { i++; const n = name(); need().tests.push((e) => e._at.get('id') === n); } else if (c === '.') { i++; const n = name(); need().tests.push((e) => { const c = e._at.get('class'); return !!c && (c === n || ` ${c} `.includes(` ${n} `)); }); } else if (c === '[') {
      const m = /^\[\s*([\w:-]+)\s*(?:([\^$*~]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]+))\s*i?\s*)?\]/.exec(text.slice(i));
      if (!m) throw new Error('test page: unsupported selector ' + text);
      i += m[0].length;
      const [, a, op] = m, v = m[3] ?? m[4] ?? m[5];
      need().tests.push((e) => { const x = e.getAttribute(a); if (x === null) return false; return !op || (op === '=' ? x === v : op === '^=' ? x.startsWith(v) : op === '$=' ? x.endsWith(v) : op === '*=' ? x.includes(v) : x.split(/\s+/).includes(v)); });
    } else if (c === ':') {
      i++;
      const n = name();
      if (n === 'not') { const end = text.indexOf(')', i), inner = text.slice(i + 1, end); i = end + 1; need().tests.push((e) => !matches(e, inner, null)); } else if (n === 'scope') need().tests.push((e, scope) => e === scope);
      else if (n === 'checked') need().tests.push((e) => !!e.checked);
      else if (n === 'disabled') need().tests.push((e) => !!e.disabled);
      else if (n === 'first-child') need().tests.push((e) => !!e.parentElement && e.parentElement.children[0] === e);
      else if (n === 'last-child') need().tests.push((e) => !!e.parentElement && e.parentElement.children.at(-1) === e);
      else need().tests.push(() => false); // :hover, :focus …: nothing is
    } else { const n = name().toLowerCase(); need().tests.push((e) => e.localName.toLowerCase() === n); }
  }
  endStep();
  groups.push(steps);
  cache.set(text, groups);
  return groups;
}
function matchSteps(el, steps, k, scope) {
  if (!steps[k].tests.every((t) => t(el, scope))) return false;
  if (k === 0) return true;
  if (steps[k].comb === '>') return !!el.parentElement && matchSteps(el.parentElement, steps, k - 1, scope);
  for (let p = el.parentElement; p; p = p.parentElement) if (matchSteps(p, steps, k - 1, scope)) return true;
  return false;
}
const matchAny = (el, groups, scope) => groups.some((s) => s.length && matchSteps(el, s, s.length - 1, scope));
const matches = (el, sel, scope) => matchAny(el, parseSel(sel), scope);

// ------------------------------------------------------------ nodes
class Target {
  addEventListener(type, fn, opt) { ((this._ev ||= {})[type] ||= []).push({ fn, once: !!(opt && opt.once) }); }
  removeEventListener(type, fn) { const l = this._ev && this._ev[type]; if (l) this._ev[type] = l.filter((x) => x.fn !== fn); }
  dispatchEvent(ev) {
    ev.target ||= this;
    ev.preventDefault ||= () => { ev.defaultPrevented = true; };
    ev.stopPropagation ||= () => { ev._stop = true; };
    ev.stopImmediatePropagation ||= ev.stopPropagation;
    for (let t = this; t && !ev._stop; t = t.parentNode || (t === globalThis.document ? globalThis : null)) {
      ev.currentTarget = t;
      if (t['on' + ev.type]) t['on' + ev.type](ev);
      for (const l of [...((t._ev && t._ev[ev.type]) || [])]) { if (l.once) t.removeEventListener(ev.type, l.fn); (l.fn.handleEvent || l.fn).call(t, ev); }
      if (!ev.bubbles) break;
    }
    return !ev.defaultPrevented;
  }
}
class Node extends Target {
  constructor() { super(); this.childNodes = []; this.parentNode = null; }
  get parentElement() { return this.parentNode instanceof Element ? this.parentNode : null; }
  get children() { return this.childNodes.filter((n) => n instanceof Element); }
  get firstChild() { return this.childNodes[0] || null; }
  get lastChild() { return this.childNodes.at(-1) || null; }
  get firstElementChild() { return this.children[0] || null; }
  get lastElementChild() { return this.children.at(-1) || null; }
  get childElementCount() { return this.children.length; }
  sib(d, list) { const l = this.parentNode ? this.parentNode[list] : []; return l[l.indexOf(this) + d] || null; }
  get nextSibling() { return this.sib(1, 'childNodes'); }
  get previousSibling() { return this.sib(-1, 'childNodes'); }
  get nextElementSibling() { return this.sib(1, 'children'); }
  get previousElementSibling() { return this.sib(-1, 'children'); }
  get isConnected() { for (let n = this; n; n = n.parentNode) if (n === globalThis.document) return true; return false; }
  get ownerDocument() { return globalThis.document; }
  contains(n) { for (; n; n = n.parentNode) if (n === this) return true; return false; }
  insertBefore(n, ref) {
    if (n instanceof Fragment) { for (const c of [...n.childNodes]) this.insertBefore(c, ref); return n; }
    n.remove();
    const at = ref ? this.childNodes.indexOf(ref) : this.childNodes.length;
    this.childNodes.splice(at, 0, n);
    n.parentNode = this;
    if (n.localName === 'script' && n.src && Node.onScript) Node.onScript(n);
    return n;
  }
  appendChild(n) { return this.insertBefore(n, null); }
  append(...l) { for (const n of l) this.appendChild(n instanceof Node ? n : new Text(String(n))); }
  prepend(...l) { const f = this.firstChild; for (const n of l) this.insertBefore(n instanceof Node ? n : new Text(String(n)), f); }
  before(...l) { for (const n of l) this.parentNode.insertBefore(n, this); }
  after(...l) { const r = this.nextSibling; for (const n of l) this.parentNode.insertBefore(n, r); }
  replaceWith(...l) { this.before(...l); this.remove(); }
  replaceChildren(...l) { for (const c of [...this.childNodes]) c.remove(); this.append(...l); }
  removeChild(n) { n.remove(); return n; }
  remove() { if (this.parentNode) { const l = this.parentNode.childNodes; l.splice(l.indexOf(this), 1); this.parentNode = null; } }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { for (const c of this.childNodes) c.parentNode = null; this.childNodes = v === '' || v == null ? [] : [Object.assign(new Text(String(v)), { parentNode: this })]; }
  // calls fn for every element inside, in order, until it returns true
  walk(fn) { for (const c of this.childNodes) if (c instanceof Element && (fn(c) || c.walk(fn))) return true; return false; }
  querySelector(s) { let r = null; const sel = parseSel(s); this.walk((e) => { if (!matchAny(e, sel, this)) return false; r = e; return true; }); return r; }
  querySelectorAll(s) { const r = [], sel = parseSel(s); this.walk((e) => { if (matchAny(e, sel, this)) r.push(e); return false; }); return r; }
}
class Text extends Node {
  constructor(t) { super(); this.data = t; }
  get textContent() { return this.data; }
  set textContent(v) { this.data = String(v); }
  get outerHTML() { return encode(this.data); }
}
class Fragment extends Node {}

const BOX = { x: 0, y: 0, left: 0, top: 0, width: 1200, height: 800, right: 1200, bottom: 800 };
const REFLECT = ['id', 'title', 'type', 'name', 'href', 'src', 'placeholder', 'rel', 'alt', 'download', 'tabIndex'];
const FLAGS = ['hidden', 'disabled', 'open', 'multiple', 'draggable'];
class Element extends Node {
  constructor(tag) { super(); this.localName = tag; this._at = new Map(); this.scrollTop = 0; this.scrollLeft = 0; }
  get tagName() { return this.localName.toUpperCase(); }
  get nodeName() { return this.tagName; }
  getAttribute(a) { return this._at.has(a) ? this._at.get(a) : null; }
  setAttribute(a, v) { this._at.set(a, String(v)); if (a === 'style') this._style = null; }
  setAttributeNS(ns, a, v) { this.setAttribute(a, v); }
  removeAttribute(a) { this._at.delete(a); if (a === 'style') this._style = null; }
  hasAttribute(a) { return this._at.has(a); }
  toggleAttribute(a, on = !this._at.has(a)) { if (on) this._at.set(a, ''); else this._at.delete(a); return on; }
  get attributes() { return [...this._at].map(([name, value]) => ({ name, value })); }
  get className() { return this.getAttribute('class') || ''; }
  set className(v) { this.setAttribute('class', v); }
  get classList() {
    const el = this, get = () => el.className.split(/\s+/).filter(Boolean), set = (l) => el.setAttribute('class', l.join(' '));
    return {
      contains: (c) => get().includes(c),
      add: (...c) => set([...new Set([...get(), ...c])]),
      remove: (...c) => set(get().filter((x) => !c.includes(x))),
      toggle(c, on = !this.contains(c)) { if (on) this.add(c); else this.remove(c); return !!on; },
      [Symbol.iterator]: () => get()[Symbol.iterator](),
    };
  }
  get style() {
    if (this._style) return this._style;
    const el = this, m = new Map();
    for (const d of (el.getAttribute('style') || '').split(';')) { const k = d.indexOf(':'); if (k > 0) m.set(d.slice(0, k).trim(), d.slice(k + 1).trim()); }
    const save = () => el._at.set('style', [...m].map(([k, v]) => `${k}: ${v}`).join('; '));
    const api = { setProperty(k, v) { if (v === '' || v == null) m.delete(k); else m.set(k, String(v)); save(); }, removeProperty(k) { m.delete(k); save(); }, getPropertyValue: (k) => m.get(k) || '' };
    return (this._style = new Proxy(api, {
      get: (t, k) => (k in t ? t[k] : k === 'cssText' ? el.getAttribute('style') || '' : typeof k === 'string' ? m.get(kebab(k)) || '' : undefined),
      set: (t, k, v) => { t.setProperty(kebab(k), v); return true; },
    }));
  }
  get dataset() {
    const el = this;
    return new Proxy({}, {
      get: (t, k) => (typeof k === 'string' ? el.getAttribute('data-' + kebab(k)) ?? undefined : undefined),
      set: (t, k, v) => { el.setAttribute('data-' + kebab(k), v); return true; },
      deleteProperty: (t, k) => { el.removeAttribute('data-' + kebab(k)); return true; },
      has: (t, k) => el.hasAttribute('data-' + kebab(String(k))),
      ownKeys: () => [...el._at.keys()].filter((a) => a.startsWith('data-')).map((a) => camel(a.slice(5))),
      getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
    });
  }
  matches(s) { return matches(this, s, null); }
  closest(s) { for (let e = this; e; e = e.parentElement) if (e.matches(s)) return e; return null; }
  get innerHTML() { return this.childNodes.map((n) => n.outerHTML).join(''); }
  set innerHTML(h) { this.textContent = ''; parse(String(h), this); }
  get outerHTML() {
    const a = [...this._at].map(([k, v]) => ` ${k}="${encode(v).replace(/"/g, '&quot;')}"`).join('');
    return `<${this.localName}${a}>${VOID.has(this.localName) ? '' : `${this.innerHTML}</${this.localName}>`}`;
  }
  set outerHTML(h) { const f = new Fragment(); parse(String(h), f); this.replaceWith(...f.childNodes.slice()); }
  insertAdjacentHTML(where, h) {
    const f = new Fragment(); parse(h, f);
    if (where === 'beforeend') this.appendChild(f); else if (where === 'afterbegin') this.insertBefore(f, this.firstChild); else if (where === 'beforebegin') this.parentNode.insertBefore(f, this); else this.parentNode.insertBefore(f, this.nextSibling);
  }
  cloneNode(deep) { const e = new Element(this.localName); e._at = new Map(this._at); if (deep) for (const c of this.childNodes) e.appendChild(c instanceof Text ? new Text(c.data) : c.cloneNode(true)); return e; }
  // form fields
  get options() { return this.querySelectorAll('option'); }
  get selectedOptions() { return this.options.filter((o) => o === this._sel); }
  get selectedIndex() { return this.options.indexOf(this._sel || this.options[0]); }
  set selectedIndex(i) { this._sel = this.options[i]; }
  get value() {
    if (this.localName === 'select') { const o = this.options, s = (o.includes(this._sel) && this._sel) || o.find((x) => x.hasAttribute('selected')) || o[0]; return s ? s.value : ''; }
    if (this.localName === 'option') return this.getAttribute('value') ?? this.textContent;
    return this._value ?? this.getAttribute('value') ?? (this.localName === 'textarea' ? this.textContent : '');
  }
  set value(v) { if (this.localName === 'select') this._sel = this.options.find((o) => o.value === String(v)); else if (this.localName === 'option') this.setAttribute('value', v); else this._value = String(v); }
  get checked() { return this._checked ?? this.hasAttribute('checked'); }
  set checked(v) { this._checked = !!v; }
  setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; }
  select() {} focus() { globalThis.document.activeElement = this; } blur() { globalThis.document.activeElement = globalThis.document.body; }
  click() { this.dispatchEvent({ type: 'click', bubbles: true, button: 0 }); }
  showModal() { this.open = true; } show() { this.open = true; } close() { this.open = false; this.dispatchEvent({ type: 'close' }); }
  showPopover() {} hidePopover() {} scrollIntoView() {} scrollTo() {} setPointerCapture() {} releasePointerCapture() {} hasPointerCapture() { return false; }
  // sizes: fixed
  getBoundingClientRect() { return { ...BOX }; }
  getClientRects() { return [{ ...BOX }]; }
  getBBox() { return { x: 0, y: 0, width: 100, height: 20 }; }
  getComputedTextLength() { return this.textContent.length * 6; }
  getTotalLength() { return 100; }
  getPointAtLength() { return { x: 0, y: 0 }; }
  getScreenCTM() { return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, inverse() { return this; } }; }
  getContext() { return (this._ctx ||= drawing(this)); }
  toDataURL() { return 'data:,'; }
}
for (const k of ['offsetWidth', 'clientWidth', 'scrollWidth']) Object.defineProperty(Element.prototype, k, { get: () => BOX.width });
for (const k of ['offsetHeight', 'clientHeight', 'scrollHeight']) Object.defineProperty(Element.prototype, k, { get: () => BOX.height });
for (const k of ['offsetLeft', 'offsetTop']) Object.defineProperty(Element.prototype, k, { get: () => 0 });
for (const k of REFLECT) Object.defineProperty(Element.prototype, k, { get() { return this.getAttribute(k.toLowerCase()) || ''; }, set(v) { this.setAttribute(k.toLowerCase(), v); } });
for (const k of FLAGS) Object.defineProperty(Element.prototype, k, { get() { return this.hasAttribute(k); }, set(v) { this.toggleAttribute(k, !!v); } });
for (const [k, d] of [['width', 300], ['height', 150]]) Object.defineProperty(Element.prototype, k, { get() { return +(this.getAttribute(k) ?? d); }, set(v) { this.setAttribute(k, v); } });

// A canvas context that accepts every drawing command and draws nothing
function drawing(canvas) {
  const px = (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(Math.max(0, w * h * 4)) });
  const real = { canvas, measureText: (t) => ({ width: String(t).length * 6, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }), createImageData: (w, h) => px(w, h), getImageData: (x, y, w, h) => px(w, h), createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }), createPattern: () => ({}), isPointInPath: () => false };
  return new Proxy(real, { get: (t, k) => (k in t ? t[k] : (t[k] = () => {})) });
}

// ------------------------------------------------------------ HTML
function parse(html, root) {
  const re = /<!--[\s\S]*?-->|<!doctype[^>]*>|<\/([\w:-]+)\s*>|<([\w:-]+)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*(\/?)>/gi;
  let cur = root, last = 0, m;
  const text = (t) => { if (t) cur.appendChild(new Text(decode(t))); };
  while ((m = re.exec(html))) {
    text(html.slice(last, m.index));
    last = re.lastIndex;
    if (m[1]) { let p = cur; while (p !== root && p.localName !== m[1]) p = p.parentNode; if (p !== root) cur = p.parentNode; } else if (m[2]) {
      const el = new Element(m[2]);
      for (const a of m[3].matchAll(/([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) el._at.set(a[1], decode(a[2] ?? a[3] ?? a[4] ?? ''));
      const hook = Node.onScript; Node.onScript = null; cur.appendChild(el); Node.onScript = hook; // scripts in HTML text don't run
      if (RAW.has(m[2])) { const end = html.indexOf(`</${m[2]}`, last); cur = el; text(html.slice(last, end)); cur = el.parentNode; last = re.lastIndex = html.indexOf('>', end) + 1; } else if (!m[4] && !VOID.has(m[2])) cur = el;
    }
  }
  text(html.slice(last));
}

export function makeDocument(html) {
  const doc = new Node();
  parse(html, doc);
  return Object.assign(doc, {
    documentElement: doc.querySelector('html'), head: doc.querySelector('head'), body: doc.querySelector('body'), activeElement: doc.querySelector('body'),
    title: '', hidden: false, visibilityState: 'visible', hasFocus: () => true, execCommand: () => true, elementFromPoint: () => null,
    getElementById(id) { return doc.querySelector('#' + id); },
    createElement: (t) => new Element(t.toLowerCase()), createElementNS: (ns, t) => new Element(t),
    createTextNode: (t) => new Text(String(t)), createDocumentFragment: () => new Fragment(),
    implementation: { createHTMLDocument: () => makeDocument('<html><head></head><body></body></html>') },
  });
}
export { Element, Node, Text, Target, parse };
