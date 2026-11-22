// The field terminal's page script: the theme, the day/night toggle, the typed boot text and the degauss after a tab
// switch. A classic script loaded synchronously in <head> on every page, so the stored theme is on <html> before the
// first paint. It sets attributes only (data-theme, data-fx, aria-pressed, hidden) and the boot text through
// textContent; it builds no markup. Every function takes {doc, win, storage} so tests can drive it with fakes; it
// runs by itself only in a browser. Nothing here may throw into the page: the look is never worth a broken page.
(function (root) {
  'use strict';

  const THEME_KEY = 'nn-site-theme';
  const THEMES = Object.freeze(['green', 'amber']);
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

  // Types the home page's boot text on the first home load of a tab session; otherwise (and under reduced motion)
  // shows it complete. The untyped rest stays in the layout, transparent, so nothing below it moves while it types.
  // Returns 'none', 'complete' or 'typing'.
  function initBoot({ doc, win, storage }) {
    const typed = doc.getElementById('boot-text');
    const rest = doc.getElementById('boot-rest');
    if (!typed || !rest) return 'none';
    const full = BOOT_LINES.join('\n');
    typed.textContent = full;
    rest.textContent = '';
    if (reducedMotion(win) || typeof win.setTimeout !== 'function') return 'complete';
    const session = storage && storage.session;
    if (read(session, BOOT_KEY) === '1') return 'complete';
    write(session, BOOT_KEY, '1');
    typed.textContent = '';
    rest.textContent = full;
    let at = 0;
    const step = () => {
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

  // Plays the degauss once when the previous page asked for it, never under reduced motion. The flag is cleared
  // either way. Navigation is never delayed: this runs on arrival. Returns true when it plays.
  function initDegauss({ doc, win, storage }) {
    const session = storage && storage.session;
    const asked = read(session, FX_KEY) === '1';
    forget(session, FX_KEY);
    if (!asked || reducedMotion(win) || typeof win.setTimeout !== 'function') return false;
    const html = doc.documentElement;
    html.setAttribute('data-fx', 'degauss');
    win.setTimeout(() => html.removeAttribute('data-fx'), FX_MS);
    return true;
  }

  const api = Object.freeze({
    THEME_KEY, BOOT_KEY, FX_KEY, FX_MS, BOOT_LINES,
    storageOf, reducedMotion, storedTheme, initTheme, initToggle, initBoot, markTabClicks, initDegauss,
  });
  root.NNTerminal = api;

  const doc = root.document;
  if (doc && doc.documentElement && typeof doc.addEventListener === 'function') {
    try {
      const env = { doc, win: root, storage: storageOf(root) };
      initTheme(env);
      initDegauss(env);
      const later = () => {
        for (const job of [initToggle, initBoot, markTabClicks]) {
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
