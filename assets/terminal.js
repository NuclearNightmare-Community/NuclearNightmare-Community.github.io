// The site's page script: the look (Terminal or Panel) and its LOOK switch, the theme and the day/night toggle, the
// CRT FX toggle, the typed boot text and the degauss after a tab switch. A classic script loaded synchronously in
// <head> on every page, so the stored look, theme and CRT FX state are on <html> before the first paint. It sets
// attributes only (data-look, data-theme, data-crt, data-fx, aria-pressed, hidden) and the boot text through
// textContent; it builds no markup. Every function takes {doc, win, storage} so tests can drive it with fakes; it
// runs by itself only in a browser. Nothing here may throw into the page: the look is never worth a broken page.
(function (root) {
  'use strict';

  const THEME_KEY = 'nn-site-theme';
  const THEMES = Object.freeze(['green', 'amber']);
  const LOOK_KEY = 'nn-site-look';
  const LOOKS = Object.freeze(['terminal', 'panel']);
  // The second look is tabled (user 2026-12-19): the page runs Terminal only and keeps the LOOK switch hidden. The look
  // code stays; set this to true to offer it again.
  const LOOK_SWITCH_ON = false;
  const CRT_KEY = 'nn-site-crt';
  const BOOT_KEY = 'nn-site-booted';
  const FX_KEY = 'nn-site-degauss';
  const FX_MS = 400; // the degauss attribute's lifetime; the CSS animation is shorter
  const CHAR_MS = 14;
  const LINE_MS = 140;
  // The boot text, our own wording. index.html holds the same lines, so the page reads complete without JavaScript.
  const BOOT_LINES = Object.freeze([
    'NN COMMUNITY FIELD TERMINAL  v1.0',
    'MEMORY CHECK .......... 640K OK',
    'PHOSPHOR WARM-UP ........... OK',
    'OPENING MOD DIRECTORY ...... OK',
  ]);

  // Web storage, or null where the browser blocks it (the getter itself can throw).
  function storageOf(win) {
    const get = (name) => {
      try {
        return win && win[name] ? win[name] : null;
      } catch {
        return null;
      }
    };
    return { local: get('localStorage'), session: get('sessionStorage') };
  }

  function read(store, key) {
    try {
      return store ? store.getItem(key) : null;
    } catch {
      return null;
    }
  }

  function write(store, key, value) {
    try {
      if (!store) return false;
      store.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  }

  function forget(store, key) {
    try {
      if (store) store.removeItem(key);
    } catch {
      // blocked storage: nothing to forget
    }
  }

  // True unless the browser says motion is fine. No matchMedia counts as reduced.
  function reducedMotion(win) {
    try {
      if (!win || typeof win.matchMedia !== 'function') return true;
      return Boolean(win.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch {
      return true;
    }
  }

  // CRT FX (the typed boot text, the degauss, the screen's flicker and the cursor's blink): the visitor's stored choice
  // when there is one, else on unless the browser asks for reduced motion.
  function crtPreferred({ win, storage }) {
    const v = read(storage && storage.local, CRT_KEY);
    if (v === 'on' || v === 'off') return v === 'on';
    return !reducedMotion(win);
  }

  // Whether the effects may play now: never in the Panel look; else <html>'s data-crt when set (initCrt and the button
  // keep it), else as preferred.
  function crtOn({ doc, win, storage }) {
    if (currentLook(doc) === 'panel') return false;
    const a = doc.documentElement.getAttribute('data-crt');
    if (a === 'on' || a === 'off') return a === 'on';
    return crtPreferred({ win, storage });
  }

  function applyCrt(doc, on) {
    doc.documentElement.setAttribute('data-crt', on ? 'on' : 'off');
  }

  // Puts the CRT FX state on <html> before the first paint (always off in the Panel look, without storing it). Returns
  // true when the effects are on.
  function initCrt({ doc, win, storage }) {
    const on = currentLook(doc) !== 'panel' && crtPreferred({ win, storage });
    applyCrt(doc, on);
    return on;
  }

  // The CRT FX button's state: pressed while the effects are on; hidden in the Panel look (no effects to switch).
  function syncCrtToggle({ doc, win, storage }) {
    const button = doc.getElementById('crt-toggle');
    if (!button) return null;
    button.setAttribute('aria-pressed', crtOn({ doc, win, storage }) ? 'true' : 'false');
    if (currentLook(doc) === 'panel') button.setAttribute('hidden', '');
    else button.removeAttribute('hidden');
    return button;
  }

  // Wires the CRT FX button: aria-pressed is true while the effects are on, and the choice is stored. Turning it off
  // also finishes a boot text that is still typing. The button stays hidden without this, and in the Panel look.
  function initCrtToggle({ doc, win, storage }) {
    const button = doc.getElementById('crt-toggle');
    if (!button) return null;
    button.addEventListener('click', () => {
      if (currentLook(doc) === 'panel') return;
      const next = !crtOn({ doc, win, storage });
      applyCrt(doc, next);
      syncCrtToggle({ doc, win, storage });
      write(storage && storage.local, CRT_KEY, next ? 'on' : 'off');
    });
    return syncCrtToggle({ doc, win, storage });
  }

  // The stored look: 'panel' when stored, else 'terminal' (any other value, or blocked storage, counts as no choice).
  function storedLook(storage) {
    return read(storage && storage.local, LOOK_KEY) === 'panel' ? 'panel' : 'terminal';
  }

  function currentLook(doc) {
    return doc.documentElement.getAttribute('data-look') === 'panel' ? 'panel' : 'terminal';
  }

  // Puts the stored look (Terminal when none) on <html>; runs before initCrt. Returns the look applied.
  function initLook({ doc, storage }) {
    const look = storedLook(storage);
    doc.documentElement.setAttribute('data-look', look);
    return look;
  }

  // Shows the boot text complete at once (the Panel look never types it).
  function completeBoot(doc) {
    const typed = doc.getElementById('boot-text');
    const rest = doc.getElementById('boot-rest');
    if (!typed || !rest) return;
    typed.textContent = BOOT_LINES.join('\n');
    rest.textContent = '';
  }

  // Switches the look live. To Panel: CRT FX off without storing it, no degauss, the boot text complete, CRT FX hidden.
  // Back to Terminal: the stored (or default) CRT FX state again, CRT FX shown. Returns the look applied.
  function setLook({ doc, win, storage }, look) {
    const next = look === 'panel' ? 'panel' : 'terminal';
    const html = doc.documentElement;
    html.setAttribute('data-look', next);
    if (next === 'panel') {
      applyCrt(doc, false);
      html.removeAttribute('data-fx');
      completeBoot(doc);
    } else {
      applyCrt(doc, crtPreferred({ win, storage }));
    }
    syncCrtToggle({ doc, win, storage });
    return next;
  }

  // Wires the LOOK switch: the button for the current look is pressed; a press on the other one switches the look and
  // stores the choice. The group stays hidden without this.
  function initLookSwitch({ doc, win, storage }) {
    const group = doc.getElementById('look-switch');
    if (!group) return null;
    const buttons = Array.prototype.filter.call(group.children, (b) => LOOKS.indexOf(b.getAttribute('data-look')) >= 0);
    const sync = () => {
      for (const b of buttons) b.setAttribute('aria-pressed', b.getAttribute('data-look') === currentLook(doc) ? 'true' : 'false');
    };
    sync();
    for (const b of buttons) {
      b.addEventListener('click', () => {
        const look = b.getAttribute('data-look');
        if (look !== currentLook(doc)) setLook({ doc, win, storage }, look);
        sync();
        write(storage && storage.local, LOOK_KEY, look);
      });
    }
    group.removeAttribute('hidden');
    return group;
  }

  // The stored theme when it is one we know, else null.
  function storedTheme(storage) {
    const v = read(storage && storage.local, THEME_KEY);
    return THEMES.indexOf(v) >= 0 ? v : null;
  }

  function currentTheme(doc) {
    return doc.documentElement.getAttribute('data-theme') === 'amber' ? 'amber' : 'green';
  }

  function applyTheme(doc, theme) {
    doc.documentElement.setAttribute('data-theme', theme === 'amber' ? 'amber' : 'green');
  }

  // Puts the stored theme (green when none) on <html>. Returns the theme applied.
  function initTheme({ doc, storage }) {
    const theme = storedTheme(storage) || 'green';
    applyTheme(doc, theme);
    return theme;
  }

  // Wires the day/night button: aria-pressed is true in the amber day theme. The button stays hidden without this.
  function initToggle({ doc, storage }) {
    const button = doc.getElementById('theme-toggle');
    if (!button) return null;
    const sync = () => button.setAttribute('aria-pressed', currentTheme(doc) === 'amber' ? 'true' : 'false');
    sync();
    button.addEventListener('click', () => {
      const next = currentTheme(doc) === 'amber' ? 'green' : 'amber';
      applyTheme(doc, next);
      sync();
      write(storage && storage.local, THEME_KEY, next);
    });
    button.removeAttribute('hidden');
    return button;
  }

  // Types the home page's boot text on the first home load of a tab session; otherwise (and with CRT FX off) shows it
  // complete; turning CRT FX off while it types completes it. The untyped rest stays in the layout, transparent, so nothing below it moves while it types.
  // Returns 'none', 'complete' or 'typing'.
  function initBoot({ doc, win, storage }) {
    const typed = doc.getElementById('boot-text');
    const rest = doc.getElementById('boot-rest');
    if (!typed || !rest) return 'none';
    const full = BOOT_LINES.join('\n');
    typed.textContent = full;
    rest.textContent = '';
    if (!crtOn({ doc, win, storage }) || typeof win.setTimeout !== 'function') return 'complete';
    const session = storage && storage.session;
    if (read(session, BOOT_KEY) === '1') return 'complete';
    write(session, BOOT_KEY, '1');
    typed.textContent = '';
    rest.textContent = full;
    let at = 0;
    const step = () => {
      if (!crtOn({ doc, win, storage })) at = full.length - 1;
      at += 1;
      typed.textContent = full.slice(0, at);
      rest.textContent = full.slice(at);
      if (at < full.length) win.setTimeout(step, full[at - 1] === '\n' ? LINE_MS : CHAR_MS);
    };
    win.setTimeout(step, LINE_MS);
    return 'typing';
  }

  // A plain left click on one of our own tab links asks the next page to play the degauss. Off-site tabs (FEEDBACK)
  // and clicks that open a new tab or window don't. Returns how many links were wired.
  function markTabClicks({ doc, storage }) {
    const nav = doc.getElementById('tabs');
    if (!nav) return 0;
    let wired = 0;
    for (const a of nav.children) {
      if (String(a.tagName).toLowerCase() !== 'a') continue;
      const target = a.getAttribute('href') || '';
      if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('//')) continue;
      a.addEventListener('click', (e) => {
        if (e && (e.button > 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)) return;
        write(storage && storage.session, FX_KEY, '1');
      });
      wired += 1;
    }
    return wired;
  }

  // Plays the degauss once when the previous page asked for it, never with CRT FX off. The flag is cleared
  // either way. Navigation is never delayed: this runs on arrival. Returns true when it plays.
  function initDegauss({ doc, win, storage }) {
    const session = storage && storage.session;
    const asked = read(session, FX_KEY) === '1';
    forget(session, FX_KEY);
    if (!asked || !crtOn({ doc, win, storage }) || typeof win.setTimeout !== 'function') return false;
    const html = doc.documentElement;
    html.setAttribute('data-fx', 'degauss');
    win.setTimeout(() => html.removeAttribute('data-fx'), FX_MS);
    return true;
  }

  const api = Object.freeze({
    THEME_KEY, LOOK_KEY, CRT_KEY, BOOT_KEY, FX_KEY, FX_MS, BOOT_LINES,
    storageOf, reducedMotion, crtPreferred, crtOn, storedTheme, initTheme, storedLook, currentLook, initLook, setLook,
    initLookSwitch, initCrt, initToggle, initCrtToggle, initBoot, markTabClicks, initDegauss,
  });
  root.NNTerminal = api;

  const doc = root.document;
  if (doc && doc.documentElement && typeof doc.addEventListener === 'function') {
    try {
      const env = { doc, win: root, storage: storageOf(root) };
      initTheme(env);
      if (LOOK_SWITCH_ON) initLook(env);
      else doc.documentElement.setAttribute('data-look', 'terminal');
      initCrt(env);
      initDegauss(env);
      const later = () => {
        const jobs = [initToggle, initCrtToggle, initBoot, markTabClicks];
        if (LOOK_SWITCH_ON) jobs.unshift(initLookSwitch);
        for (const job of jobs) {
          try {
            job(env);
          } catch {
            // one part failing leaves the others and the page alone
          }
        }
      };
      if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', later, { once: true });
      else later();
    } catch {
      // the page works without the terminal effects
    }
  }
})(globalThis);
