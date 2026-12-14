import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeDocument } from './fakedom.mjs';
import { loadTerminal } from './helpers.mjs';

const T = loadTerminal();

// A Storage-like object; `blocked` makes every call throw like a browser with storage turned off.
function fakeStorage(initial = {}, { blocked = false } = {}) {
  const data = new Map(Object.entries(initial));
  const guard = () => { if (blocked) throw new Error('SecurityError'); };
  return {
    data,
    getItem: (k) => { guard(); return data.has(k) ? data.get(k) : null; },
    setItem: (k, v) => { guard(); data.set(k, String(v)); },
    removeItem: (k) => { guard(); data.delete(k); },
  };
}

// A window with a matchMedia answer and manual timers (run with `flush`).
function fakeWin({ reduce = false } = {}) {
  const timers = [];
  return {
    timers,
    matchMedia: (q) => ({ matches: q === '(prefers-reduced-motion: reduce)' ? reduce : false }),
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    flush() { let n = 0; while (timers.length) { timers.shift().fn(); n += 1; } return n; },
  };
}

// A page with the parts terminal.js uses: the theme button, the boot text and the tab bar.
function page({ home = true } = {}) {
  const doc = new FakeDocument();
  const add = (parent, tag, attrs = {}) => {
    const e = doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    parent.appendChild(e);
    return e;
  };
  const nav = add(doc.body, 'nav', { id: 'tabs' });
  add(nav, 'span', { id: 'prompt' });
  const tabs = {
    mods: add(nav, 'a', { href: '../mods/' }),
    install: add(nav, 'a', { href: './' }),
    api: add(nav, 'a', { href: '../api/' }),
    feedback: add(nav, 'a', { href: 'https://github.com/NuclearNightmare-Community/NuclearNightmare-Community.github.io/issues' }),
    home: add(nav, 'a', { href: '../' }),
  };
  const look = add(doc.body, 'div', { id: 'look-switch', role: 'group', hidden: '' });
  const lookButtons = {
    terminal: add(look, 'button', { class: 'look-btn', 'data-look': 'terminal', 'aria-pressed': 'true' }),
    panel: add(look, 'button', { class: 'look-btn', 'data-look': 'panel', 'aria-pressed': 'false' }),
  };
  const button = add(doc.body, 'button', { id: 'theme-toggle', 'aria-pressed': 'false', hidden: '' });
  const crtButton = add(doc.body, 'button', { id: 'crt-toggle', 'aria-pressed': 'false', hidden: '' });
  let typed = null;
  let rest = null;
  if (home) {
    const boot = add(doc.body, 'pre', { id: 'boot', 'aria-hidden': 'true' });
    typed = add(boot, 'span', { id: 'boot-text' });
    typed.textContent = T.BOOT_LINES.join('\n');
    add(boot, 'span', { class: 'cursor' });
    rest = add(boot, 'span', { id: 'boot-rest' });
  }
  return { doc, look, lookButtons, button, crtButton, tabs, typed, rest, html: doc.documentElement };
}

const env = (p, { local = fakeStorage(), session = fakeStorage(), win = fakeWin() } = {}) => ({ doc: p.doc, win, storage: { local, session } });
const FULL = T.BOOT_LINES.join('\n');

test('theme: green when nothing is stored; a stored green or amber is applied', () => {
  const p = page();
  assert.equal(T.initTheme(env(p)), 'green');
  assert.equal(p.html.getAttribute('data-theme'), 'green');
  for (const t of ['green', 'amber']) {
    const q = page();
    assert.equal(T.initTheme(env(q, { local: fakeStorage({ 'nn-site-theme': t }) })), t);
    assert.equal(q.html.getAttribute('data-theme'), t);
  }
  assert.equal(T.THEME_KEY, 'nn-site-theme');
});

test('theme: any other stored value counts as no choice', () => {
  for (const bad of ['<x>', 'red', 'AMBER', ' amber', '', 'amber"><script>', '__proto__', 'toString']) {
    const p = page();
    assert.equal(T.initTheme(env(p, { local: fakeStorage({ 'nn-site-theme': bad }) })), 'green', bad);
    assert.equal(p.html.getAttribute('data-theme'), 'green');
  }
});

test('theme: storage that throws (or is missing) gives green and no error', () => {
  for (const local of [fakeStorage({ 'nn-site-theme': 'amber' }, { blocked: true }), null, undefined, {}]) {
    const p = page();
    assert.equal(T.initTheme(env(p, { local })), 'green');
  }
  const p = page();
  assert.equal(T.initTheme({ doc: p.doc, win: fakeWin() }), 'green', 'no storage object at all');
});

test('storageOf: a window whose storage getters throw gives nulls', () => {
  const win = {};
  Object.defineProperty(win, 'localStorage', { get() { throw new Error('SecurityError'); } });
  Object.defineProperty(win, 'sessionStorage', { get() { throw new Error('SecurityError'); } });
  const s = T.storageOf(win);
  assert.equal(s.local, null);
  assert.equal(s.session, null);
});

test('toggle: shows the button, flips data-theme and aria-pressed, and stores the choice', () => {
  const p = page();
  const local = fakeStorage();
  const e = env(p, { local });
  T.initTheme(e);
  assert.equal(p.button.hasAttribute('hidden'), true);
  T.initToggle(e);
  assert.equal(p.button.hasAttribute('hidden'), false);
  assert.equal(p.button.getAttribute('aria-pressed'), 'false');
  p.button.dispatch('click');
  assert.equal(p.html.getAttribute('data-theme'), 'amber');
  assert.equal(p.button.getAttribute('aria-pressed'), 'true');
  assert.equal(local.data.get('nn-site-theme'), 'amber');
  p.button.dispatch('click');
  assert.equal(p.html.getAttribute('data-theme'), 'green');
  assert.equal(p.button.getAttribute('aria-pressed'), 'false');
  assert.equal(local.data.get('nn-site-theme'), 'green');

  // The next page load starts in the stored theme, with the button already pressed.
  local.data.set('nn-site-theme', 'amber');
  const next = page();
  const ne = env(next, { local });
  T.initTheme(ne);
  T.initToggle(ne);
  assert.equal(next.html.getAttribute('data-theme'), 'amber');
  assert.equal(next.button.getAttribute('aria-pressed'), 'true');
});

test('toggle: works for this page when storage is blocked', () => {
  const p = page();
  const e = env(p, { local: fakeStorage({}, { blocked: true }) });
  T.initTheme(e);
  T.initToggle(e);
  assert.doesNotThrow(() => p.button.dispatch('click'));
  assert.equal(p.html.getAttribute('data-theme'), 'amber');
  assert.equal(p.button.getAttribute('aria-pressed'), 'true');
});

test('toggle: a page without the button is left alone', () => {
  const doc = new FakeDocument();
  assert.equal(T.initToggle({ doc, win: fakeWin(), storage: {} }), null);
});

test('boot: typed on the first home load of the session, the rest kept in the layout; complete afterwards', () => {
  const p = page();
  const session = fakeStorage();
  const win = fakeWin();
  assert.equal(T.initBoot(env(p, { session, win })), 'typing');
  assert.equal(p.typed.textContent, '');
  assert.equal(p.rest.textContent, FULL, 'the untyped rest keeps its place');
  assert.equal(session.data.get('nn-site-booted'), '1');
  // Midway: typed + rest always make the full text.
  for (let i = 0; i < 10; i++) win.timers.shift().fn();
  assert.equal(p.typed.textContent + p.rest.textContent, FULL);
  assert.equal(p.typed.textContent, FULL.slice(0, 10));
  const steps = win.flush();
  assert.equal(steps, FULL.length - 10);
  assert.equal(p.typed.textContent, FULL);
  assert.equal(p.rest.textContent, '');

  const again = page();
  const w2 = fakeWin();
  assert.equal(T.initBoot(env(again, { session, win: w2 })), 'complete');
  assert.equal(again.typed.textContent, FULL);
  assert.equal(again.rest.textContent, '');
  assert.equal(w2.timers.length, 0);
});

test('boot: complete at once under reduced motion, with no timers', () => {
  const p = page();
  const session = fakeStorage();
  const win = fakeWin({ reduce: true });
  assert.equal(T.initBoot(env(p, { session, win })), 'complete');
  assert.equal(p.typed.textContent, FULL);
  assert.equal(p.rest.textContent, '');
  assert.equal(win.timers.length, 0);
  assert.equal(session.data.has('nn-site-booted'), false);
  // No matchMedia at all counts as reduced.
  const q = page();
  const bare = { setTimeout: () => assert.fail('no timers') };
  assert.equal(T.initBoot({ doc: q.doc, win: bare, storage: { session: fakeStorage() } }), 'complete');
});

test('boot: storage blocked means it types on every home load, with no error', () => {
  const session = fakeStorage({}, { blocked: true });
  for (let i = 0; i < 2; i++) {
    const p = page();
    const win = fakeWin();
    assert.equal(T.initBoot(env(p, { session, win })), 'typing');
    win.flush();
    assert.equal(p.typed.textContent, FULL);
  }
});

test('boot: pages without the boot text are left alone', () => {
  const p = page({ home: false });
  const win = fakeWin();
  assert.equal(T.initBoot(env(p, { win })), 'none');
  assert.equal(win.timers.length, 0);
});

test('degauss: only after a plain click on one of our tab links, once, and for 400 ms or less', () => {
  const p = page();
  const session = fakeStorage();
  const e = env(p, { session });
  assert.equal(T.markTabClicks(e), 4, 'MODS, INSTALL, API and HOME; not the off-site FEEDBACK');
  p.tabs.feedback.dispatch('click');
  assert.equal(session.data.has('nn-site-degauss'), false);
  for (const [k, v] of [['ctrlKey', true], ['metaKey', true], ['shiftKey', true], ['altKey', true], ['button', 1]]) {
    for (const fn of p.tabs.mods.listeners.get('click')) fn({ type: 'click', [k]: v });
  }
  assert.equal(session.data.has('nn-site-degauss'), false, 'a new tab or window gets no degauss');
  p.tabs.api.dispatch('click');
  assert.equal(session.data.get('nn-site-degauss'), '1', 'API is one of our tabs');
  session.data.delete('nn-site-degauss');
  p.tabs.home.dispatch('click');
  assert.equal(session.data.get('nn-site-degauss'), '1', 'HOME too');
  session.data.delete('nn-site-degauss');
  p.tabs.install.dispatch('click');
  assert.equal(session.data.get('nn-site-degauss'), '1');

  const next = page();
  const win = fakeWin();
  assert.equal(T.initDegauss(env(next, { session, win })), true);
  assert.equal(next.html.getAttribute('data-fx'), 'degauss');
  assert.equal(session.data.has('nn-site-degauss'), false, 'plays once');
  assert.equal(win.timers.length, 1);
  assert.ok(win.timers[0].ms <= 400);
  win.flush();
  assert.equal(next.html.hasAttribute('data-fx'), false);

  const third = page();
  assert.equal(T.initDegauss(env(third, { session, win: fakeWin() })), false);
  assert.equal(third.html.hasAttribute('data-fx'), false);
});

test('degauss: never on a first visit, never under reduced motion, never with storage blocked', () => {
  const p = page();
  assert.equal(T.initDegauss(env(p)), false);
  const session = fakeStorage({ 'nn-site-degauss': '1' });
  const q = page();
  const win = fakeWin({ reduce: true });
  assert.equal(T.initDegauss(env(q, { session, win })), false);
  assert.equal(q.html.hasAttribute('data-fx'), false);
  assert.equal(win.timers.length, 0);
  assert.equal(session.data.has('nn-site-degauss'), false, 'the flag is cleared anyway');
  const r = page();
  const blocked = fakeStorage({ 'nn-site-degauss': '1' }, { blocked: true });
  assert.doesNotThrow(() => T.markTabClicks(env(r, { session: blocked })));
  assert.doesNotThrow(() => r.tabs.mods.dispatch('click'));
  assert.equal(T.initDegauss(env(r, { session: blocked })), false);
});

test('auto-run in a browser: theme and degauss before the body is parsed, the rest on DOMContentLoaded', () => {
  const p = page();
  const listeners = [];
  p.doc.readyState = 'loading';
  p.doc.addEventListener = (type, fn) => listeners.push({ type, fn });
  const win = fakeWin();
  const local = fakeStorage({ 'nn-site-theme': 'amber' });
  const session = fakeStorage({ 'nn-site-degauss': '1' });
  const api = loadTerminal({ document: p.doc, localStorage: local, sessionStorage: session, matchMedia: win.matchMedia, setTimeout: win.setTimeout });
  assert.ok(api);
  assert.equal(p.html.getAttribute('data-theme'), 'amber', 'theme on <html> at once: no flash');
  assert.equal(p.html.getAttribute('data-fx'), 'degauss');
  assert.equal(p.button.hasAttribute('hidden'), true, 'button waits for the DOM');
  assert.deepEqual(listeners.map((l) => l.type), ['DOMContentLoaded']);
  listeners[0].fn();
  assert.equal(p.button.hasAttribute('hidden'), false);
  assert.equal(p.button.getAttribute('aria-pressed'), 'true');
  assert.equal(p.rest.textContent, FULL, 'first home load types');
});

test('auto-run never throws into the page, even with a hostile environment', () => {
  const p = page();
  p.doc.readyState = 'complete';
  p.doc.addEventListener = () => {};
  p.doc.getElementById = () => { throw new Error('boom'); };
  const ctx = { document: p.doc, matchMedia: () => { throw new Error('boom'); } };
  Object.defineProperty(ctx, 'localStorage', { get() { throw new Error('SecurityError'); } });
  assert.doesNotThrow(() => loadTerminal(ctx));
  assert.equal(p.html.getAttribute('data-theme'), 'green');
});

test('CRT FX: on by default, off under reduced motion, a stored choice wins either way', () => {
  const p = page();
  assert.equal(T.initCrt({ doc: p.doc, win: fakeWin(), storage: { local: fakeStorage() } }), true);
  assert.equal(p.html.getAttribute('data-crt'), 'on');
  const q = page();
  assert.equal(T.initCrt({ doc: q.doc, win: fakeWin({ reduce: true }), storage: { local: fakeStorage() } }), false);
  assert.equal(q.html.getAttribute('data-crt'), 'off');
  const r = page();
  assert.equal(T.initCrt({ doc: r.doc, win: fakeWin({ reduce: true }), storage: { local: fakeStorage({ [T.CRT_KEY]: 'on' }) } }), true);
  const s2 = page();
  assert.equal(T.initCrt({ doc: s2.doc, win: fakeWin(), storage: { local: fakeStorage({ [T.CRT_KEY]: 'off' }) } }), false);
  // A stored value we don't know, or blocked storage, falls back to the browser's preference.
  const t = page();
  assert.equal(T.initCrt({ doc: t.doc, win: fakeWin({ reduce: true }), storage: { local: fakeStorage({ [T.CRT_KEY]: 'loud' }) } }), false);
  const u = page();
  assert.equal(T.initCrt({ doc: u.doc, win: fakeWin(), storage: { local: fakeStorage({}, { blocked: true }) } }), true);
});

test('CRT FX button: shown, pressed while on, toggles <html> and stores the choice', () => {
  const p = page();
  const local = fakeStorage();
  const e = { doc: p.doc, win: fakeWin({ reduce: true }), storage: { local } };
  T.initCrt(e);
  assert.equal(T.initCrtToggle(e), p.crtButton);
  assert.equal(p.crtButton.hasAttribute('hidden'), false);
  assert.equal(p.crtButton.getAttribute('aria-pressed'), 'false');
  p.crtButton.dispatch('click');
  assert.equal(p.html.getAttribute('data-crt'), 'on');
  assert.equal(p.crtButton.getAttribute('aria-pressed'), 'true');
  assert.equal(local.data.get(T.CRT_KEY), 'on');
  p.crtButton.dispatch('click');
  assert.equal(p.html.getAttribute('data-crt'), 'off');
  assert.equal(local.data.get(T.CRT_KEY), 'off');
  // No button on the page: nothing to wire.
  const q = new FakeDocument();
  assert.equal(T.initCrtToggle({ doc: q, win: fakeWin(), storage: { local: fakeStorage() } }), null);
});

test('CRT FX on overrides reduced motion for the boot text and the degauss; off stops both', () => {
  const p = page();
  const win = fakeWin({ reduce: true });
  const e = { doc: p.doc, win, storage: { local: fakeStorage({ [T.CRT_KEY]: 'on' }), session: fakeStorage() } };
  T.initCrt(e);
  assert.equal(T.initBoot(e), 'typing');
  const q = page();
  const e2 = { doc: q.doc, win: fakeWin(), storage: { local: fakeStorage({ [T.CRT_KEY]: 'off' }), session: fakeStorage({ [T.FX_KEY]: '1' }) } };
  T.initCrt(e2);
  assert.equal(T.initDegauss(e2), false);
  assert.equal(T.initBoot(e2), 'complete');
});

test('CRT FX: turning it off while the boot text types completes it at once', () => {
  const p = page();
  const win = fakeWin();
  const local = fakeStorage();
  const e = { doc: p.doc, win, storage: { local, session: fakeStorage() } };
  T.initCrt(e);
  T.initCrtToggle(e);
  assert.equal(T.initBoot(e), 'typing');
  win.timers.shift().fn();
  win.timers.shift().fn();
  assert.ok(p.typed.textContent.length < T.BOOT_LINES.join('\n').length);
  p.crtButton.dispatch('click');
  win.flush();
  assert.equal(p.typed.textContent, T.BOOT_LINES.join('\n'));
  assert.equal(p.rest.textContent, '');
});

// ---- The look: Terminal (default) or Panel, stored under nn-site-look.

test('look: Terminal on a first visit, as before (green, CRT FX on unless reduced motion)', () => {
  const p = page();
  const e = env(p);
  T.initTheme(e);
  assert.equal(T.initLook(e), 'terminal');
  assert.equal(T.initCrt(e), true);
  assert.equal(p.html.getAttribute('data-look'), 'terminal');
  assert.equal(p.html.getAttribute('data-theme'), 'green');
  assert.equal(p.html.getAttribute('data-crt'), 'on');
  assert.equal(T.LOOK_KEY, 'nn-site-look');
});

test('look: a stored Panel is on <html> before paint, PANEL pressed, CRT FX hidden, no boot typing or degauss', () => {
  const p = page();
  const local = fakeStorage({ 'nn-site-look': 'panel', [T.CRT_KEY]: 'on' });
  const session = fakeStorage({ [T.FX_KEY]: '1' });
  const win = fakeWin();
  const e = env(p, { local, session, win });
  assert.equal(T.initLook(e), 'panel');
  assert.equal(p.html.getAttribute('data-look'), 'panel');
  assert.equal(T.initCrt(e), false, 'no CRT effect plays in Panel, whatever is stored');
  assert.equal(p.html.getAttribute('data-crt'), 'off');
  assert.equal(local.data.get(T.CRT_KEY), 'on', 'the stored CRT FX choice is kept');
  assert.equal(T.initDegauss(e), false);
  assert.equal(p.html.hasAttribute('data-fx'), false);
  T.initLookSwitch(e);
  assert.equal(p.look.hasAttribute('hidden'), false);
  assert.equal(p.lookButtons.panel.getAttribute('aria-pressed'), 'true');
  assert.equal(p.lookButtons.terminal.getAttribute('aria-pressed'), 'false');
  assert.equal(T.initCrtToggle(e), p.crtButton);
  assert.equal(p.crtButton.hasAttribute('hidden'), true, 'CRT FX stays hidden in Panel');
  assert.equal(T.initBoot(e), 'complete');
  assert.equal(p.typed.textContent, FULL);
  assert.equal(win.timers.length, 0);
});

test('look: a stored terminal is Terminal, and any other stored value counts as Terminal too', () => {
  const t = page();
  assert.equal(T.initLook(env(t, { local: fakeStorage({ 'nn-site-look': 'terminal' }) })), 'terminal');
  assert.equal(t.html.getAttribute('data-look'), 'terminal');
  for (const bad of ['x', 'PANEL', ' panel', '', 'panel"><script>', '__proto__', 'Terminal']) {
    const p = page();
    assert.equal(T.initLook(env(p, { local: fakeStorage({ 'nn-site-look': bad }) })), 'terminal', bad);
    assert.equal(p.html.getAttribute('data-look'), 'terminal');
  }
});

test('look: blocked storage gives Terminal, and the switch still works for the page with no error', () => {
  const p = page();
  const e = env(p, { local: fakeStorage({ 'nn-site-look': 'panel' }, { blocked: true }) });
  assert.equal(T.initLook(e), 'terminal');
  T.initCrt(e);
  T.initLookSwitch(e);
  assert.doesNotThrow(() => p.lookButtons.panel.dispatch('click'));
  assert.equal(p.html.getAttribute('data-look'), 'panel');
  assert.equal(p.lookButtons.panel.getAttribute('aria-pressed'), 'true');
  assert.equal(p.lookButtons.terminal.getAttribute('aria-pressed'), 'false');
  // No storage object at all.
  const q = page();
  assert.equal(T.initLook({ doc: q.doc, win: fakeWin() }), 'terminal');
});

test('look: Terminal -> Panel -> Terminal: CRT FX off (not stored), no degauss, boot completed, CRT FX hidden; then restored', () => {
  const p = page();
  const local = fakeStorage();
  const win = fakeWin();
  const e = env(p, { local, session: fakeStorage({ [T.FX_KEY]: '1' }), win });
  T.initTheme(e);
  T.initLook(e);
  T.initCrt(e);
  assert.equal(T.initDegauss(e), true);
  T.initLookSwitch(e);
  T.initCrtToggle(e);
  assert.equal(T.initBoot(e), 'typing');
  // The degauss timer, then the first typing step.
  win.timers.shift().fn();
  win.timers.shift().fn();
  assert.ok(p.typed.textContent.length < FULL.length, 'still typing');
  assert.equal(p.crtButton.hasAttribute('hidden'), false);
  assert.equal(p.crtButton.getAttribute('aria-pressed'), 'true');
  p.html.setAttribute('data-fx', 'degauss');

  p.lookButtons.panel.dispatch('click');
  assert.equal(p.html.getAttribute('data-look'), 'panel');
  assert.equal(p.html.getAttribute('data-crt'), 'off');
  assert.equal(p.html.hasAttribute('data-fx'), false, 'the degauss is cleared');
  assert.equal(p.typed.textContent, FULL, 'the boot text completes at once');
  assert.equal(p.rest.textContent, '');
  assert.equal(p.crtButton.hasAttribute('hidden'), true);
  assert.equal(local.data.get('nn-site-look'), 'panel');
  assert.equal(local.data.has(T.CRT_KEY), false, 'Panel does not store a CRT FX choice');
  win.flush();
  assert.equal(p.typed.textContent, FULL);
  // A click on CRT FX can't happen (hidden), and does nothing if it did.
  p.crtButton.dispatch('click');
  assert.equal(p.html.getAttribute('data-crt'), 'off');

  p.lookButtons.terminal.dispatch('click');
  assert.equal(p.html.getAttribute('data-look'), 'terminal');
  assert.equal(p.html.getAttribute('data-crt'), 'on', 'the default CRT FX state again');
  assert.equal(p.crtButton.hasAttribute('hidden'), false);
  assert.equal(p.crtButton.getAttribute('aria-pressed'), 'true');
  assert.equal(p.lookButtons.terminal.getAttribute('aria-pressed'), 'true');
  assert.equal(local.data.get('nn-site-look'), 'terminal');

  // A stored CRT FX off comes back as off.
  const q = page();
  const ql = fakeStorage({ [T.CRT_KEY]: 'off' });
  const qe = env(q, { local: ql });
  T.initLook(qe);
  T.initCrt(qe);
  T.initLookSwitch(qe);
  T.initCrtToggle(qe);
  q.lookButtons.panel.dispatch('click');
  q.lookButtons.terminal.dispatch('click');
  assert.equal(q.html.getAttribute('data-crt'), 'off');
  assert.equal(q.crtButton.getAttribute('aria-pressed'), 'false');
});

test('look: a press on the look already shown changes nothing; a page without the switch is left alone', () => {
  const p = page();
  const e = env(p);
  T.initLook(e);
  T.initCrt(e);
  T.initLookSwitch(e);
  p.lookButtons.terminal.dispatch('click');
  assert.equal(p.html.getAttribute('data-look'), 'terminal');
  assert.equal(p.html.getAttribute('data-crt'), 'on');
  assert.equal(T.initLookSwitch({ doc: new FakeDocument(), win: fakeWin(), storage: {} }), null);
});

test('look: auto-run applies the stored look before paint; the switch waits for the DOM', () => {
  const p = page();
  const listeners = [];
  p.doc.readyState = 'loading';
  p.doc.addEventListener = (type, fn) => listeners.push({ type, fn });
  const win = fakeWin();
  const local = fakeStorage({ 'nn-site-look': 'panel' });
  const session = fakeStorage({ 'nn-site-degauss': '1' });
  loadTerminal({ document: p.doc, localStorage: local, sessionStorage: session, matchMedia: win.matchMedia, setTimeout: win.setTimeout });
  assert.equal(p.html.getAttribute('data-look'), 'panel', 'look on <html> at once');
  assert.equal(p.html.getAttribute('data-crt'), 'off');
  assert.equal(p.html.hasAttribute('data-fx'), false);
  assert.equal(p.look.hasAttribute('hidden'), true, 'the switch waits for the DOM');
  listeners[0].fn();
  assert.equal(p.look.hasAttribute('hidden'), false);
  assert.equal(p.crtButton.hasAttribute('hidden'), true);
  assert.equal(p.rest.textContent, '', 'no typing in Panel');
  assert.equal(win.timers.length, 0);
});
