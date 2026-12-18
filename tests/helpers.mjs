// Shared test helpers: the synced fixtures (tests/fixtures, written by the workspace's tools/site/sync-fixtures.ps1,
// never edited by hand), variants derived from them in code, a fake fetch, and the tree checks.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const FIXTURES = join(ROOT, 'tests', 'fixtures');
export const DIST = join(FIXTURES, 'dist');

export const vocab = JSON.parse(readFileSync(join(FIXTURES, 'vocab.json'), 'utf8'));
export const distNames = readdirSync(DIST, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
export const dist = (name) => readFileSync(join(DIST, name, 'index.json'), 'utf8');

// assets/terminal.js is a classic script: run it in a fresh context with the given globals and return its API
// (globalThis.NNTerminal). With no `document` among the globals it doesn't auto-run.
export function loadTerminal(globals = {}) {
  runInNewContext(readFileSync(join(ROOT, 'assets', 'terminal.js'), 'utf8'), globals, { filename: 'terminal.js' });
  return globals.NNTerminal;
}

// A fixture with the cawaltrip namespace moved to the org, so its download URLs can pass.
export const toOrg = (text) => text.replace(/cawaltrip\./g, 'nuclearnightmare-community.').replace(/cawaltrip/g, 'NuclearNightmare-Community');

// ok-schema2 (org namespace) as an object, for building variants.
export const schema2 = () => JSON.parse(toOrg(dist('ok-schema2')));

// A fetch that answers with `body` (string, bytes, or a function returning a Response-like object).
export function fakeFetch(body, { status = 200, headers = {}, chunk = 65536 } = {}) {
  const calls = [];
  const fn = async (url, opts) => {
    calls.push({ url, opts });
    if (typeof body === 'function') return body(url, opts);
    const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body;
    let at = 0;
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (k) => headers[k.toLowerCase()] ?? null },
      body: {
        getReader: () => ({
          read: async () => {
            if (at >= bytes.byteLength) return { done: true, value: undefined };
            const value = bytes.subarray(at, at + chunk);
            at += value.byteLength;
            return { done: false, value };
          },
          cancel: async () => { at = bytes.byteLength; },
        }),
      },
    };
  };
  fn.calls = calls;
  return fn;
}

const ALLOWED_ATTRS = new Set(['href', 'class', 'id', 'open']);
// The icon's <img> (render.js iconTile) and its fixed attributes; src is checked by iconSrcAllowed.
const IMG_ATTRS = new Map([['class', 'icon-img'], ['alt', ''], ['width', '64'], ['height', '64'], ['loading', 'lazy'], ['decoding', 'async'], ['referrerpolicy', 'no-referrer']]);
// A scope icon's class: one of the fixed SCOPES keys, never text from the index.
export const ICON_CLASS = /^scope-icon scope-(client|host|host-plus|both|unknown)$/;
const LOCAL_HREFS = new Set(['./', '../', '../install/']);

// True when `href` is one the site builds: a ?id= link, a fixed local link, or an https://github.com/ link under a
// plain owner/name path.
export function hrefAllowed(href) {
  if (LOCAL_HREFS.has(href)) return true;
  if (/^\?id=[A-Za-z0-9%._~!*'()-]*$/.test(href)) return true;
  if (/^\?m=[A-Za-z0-9%._~!*'()-]*$/.test(href)) return true;
  if (!/^https:\/\/github\.com\/[A-Za-z0-9-]+\/[A-Za-z0-9._-]+(\/releases\/(tag|download)\/v[0-9A-Za-z.+-]+(\/[A-Za-z0-9._-]+)?)?$/.test(href)) return false;
  const u = new URL(href);
  return u.href === href && u.hostname === 'github.com' && !u.username && !u.port && !u.search && !u.hash;
}

// True when `src` is an icon URL the site builds: a .png release asset of a NuclearNightmare-Community repo.
export function iconSrcAllowed(src) {
  if (!/^https:\/\/github\.com\/NuclearNightmare-Community\/[A-Za-z0-9._-]+\/releases\/download\/v[0-9A-Za-z.+-]+\/[A-Za-z0-9._-]+\.png$/i.test(src)) return false;
  return hrefAllowed(src);
}

// Throws when the tree has a script-like element, an img other than the icon's (class icon-img, fixed attributes, an
// allowed src, inside an aria-hidden icon-tile), an on* attribute, an attribute outside the allowlist, an href the
// allowlist doesn't cover, or a scope icon class outside the fixed set.
export function assertSafeTree(root) {
  for (const e of root.walk()) {
    if (['script', 'iframe', 'object', 'embed', 'style', 'link', 'meta', 'base', 'form'].includes(e.tagName)) {
      throw new Error(`unsafe element <${e.tagName}>`);
    }
    if (e.tagName === 'img') {
      const tile = e.parentNode;
      if (!tile || !/^icon-tile( loaded)?$/.test(tile.getAttribute('class') ?? '') || tile.getAttribute('aria-hidden') !== 'true') throw new Error('img outside an icon tile');
      for (const [k, v] of e.attributes) {
        if (k === 'src') { if (!iconSrcAllowed(v)) throw new Error(`img src not allowed: ${v}`); continue; }
        if (IMG_ATTRS.get(k) !== v) throw new Error(`img attribute ${k}="${v}" not allowed`);
      }
      if (!e.hasAttribute('src') || e.attributes.size !== IMG_ATTRS.size + 1) throw new Error('img attributes incomplete');
      continue;
    }
    for (const [k, v] of e.attributes) {
      if (k.startsWith('on')) throw new Error(`event attribute ${k}`);
      if (!ALLOWED_ATTRS.has(k) && !k.startsWith('aria-')) throw new Error(`attribute ${k} not allowed`);
      if (k === 'href' && !hrefAllowed(v)) throw new Error(`href not allowed: ${v}`);
      if (k === 'class' && v.startsWith('scope-icon') && !ICON_CLASS.test(v)) throw new Error(`icon class not allowed: ${v}`);
    }
  }
}

// Text of every element with class `cls` under root.
export const textsOf = (root, cls) => [...root.walk()].filter((e) => (e.getAttribute('class') ?? '').split(' ').includes(cls)).map((e) => e.textContent);
export const linksOf = (root) => [...root.walk()].filter((e) => e.tagName === 'a').map((e) => ({ text: e.textContent, href: e.getAttribute('href') }));
