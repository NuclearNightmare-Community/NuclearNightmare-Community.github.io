// A minimal document for DOM tests with no dependencies. It records only what the site's scripts use and can
// serialize the tree with every text and attribute value escaped, so tests can inspect exactly what was built.

const escapeText = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeAttr = (s) => escapeText(s).replace(/"/g, '&quot;');

class Text {
  constructor(text) {
    this.nodeType = 3;
    this.data = String(text);
    this.parentNode = null;
  }
  get textContent() { return this.data; }
  set textContent(v) { this.data = String(v); }
}

export class Element {
  constructor(doc, tag) {
    this.ownerDocument = doc;
    this.nodeType = 1;
    this.tagName = String(tag).toLowerCase();
    this.attributes = new Map();
    this.childNodes = [];
    this.parentNode = null;
    this.listeners = new Map();
    this.hidden = false;
    this.value = '';
  }
  get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) {
    this.childNodes.forEach((n) => { n.parentNode = null; });
    this.childNodes = [];
    const s = v === null || v === undefined ? '' : String(v);
    if (s !== '') this.appendChild(new Text(s));
  }
  setAttribute(name, value) { this.attributes.set(String(name).toLowerCase(), String(value)); }
  getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
  hasAttribute(name) { return this.attributes.has(name); }
  removeAttribute(name) { this.attributes.delete(String(name).toLowerCase()); }
  appendChild(node) {
    if (!node || (node.nodeType !== 1 && node.nodeType !== 3)) throw new TypeError('appendChild: not a node');
    if (node.parentNode) node.parentNode.childNodes = node.parentNode.childNodes.filter((n) => n !== node);
    node.parentNode = this;
    this.childNodes.push(node);
    return node;
  }
  replaceChildren(...nodes) {
    this.childNodes.forEach((n) => { n.parentNode = null; });
    this.childNodes = [];
    for (const n of nodes) this.appendChild(typeof n === 'string' ? new Text(n) : n);
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  // Test helper: calls the listeners for `type` and returns their results.
  dispatch(type) {
    return (this.listeners.get(type) ?? []).map((fn) => fn({ type, target: this }));
  }
  // Every element in the subtree, this one included.
  *walk() {
    yield this;
    for (const c of this.children) yield* c.walk();
  }
}

export class FakeDocument {
  constructor() {
    this.title = '';
    this.documentElement = new Element(this, 'html');
    this.body = new Element(this, 'body');
    this.documentElement.appendChild(this.body);
  }
  createElement(tag) { return new Element(this, tag); }
  createTextNode(text) { return new Text(text); }
  getElementById(id) {
    for (const e of this.body.walk()) if (e.getAttribute('id') === id) return e;
    return null;
  }
}

// Escaped markup for a node and its subtree.
export function serialize(node) {
  if (node.nodeType === 3) return escapeText(node.data);
  const attrs = [...node.attributes].map(([k, v]) => ` ${k}="${escapeAttr(v)}"`).join('');
  const hidden = node.hidden ? ' hidden' : '';
  return `<${node.tagName}${attrs}${hidden}>${node.childNodes.map(serialize).join('')}</${node.tagName}>`;
}

// The mods page's elements (the ids mods/index.html has), in a fresh document.
export function modsPage() {
  const doc = new FakeDocument();
  const add = (parent, tag, id) => {
    const e = doc.createElement(tag);
    e.setAttribute('id', id);
    parent.appendChild(e);
    return e;
  };
  const list = add(doc.body, 'section', 'list-view');
  add(list, 'input', 'search');
  add(list, 'select', 'category');
  add(list, 'div', 'status');
  add(list, 'div', 'mod-list');
  add(list, 'div', 'notes');
  const detail = add(doc.body, 'section', 'detail-view');
  add(detail, 'div', 'detail');
  return doc;
}
