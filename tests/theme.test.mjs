// Checks assets/site.css itself: colour contrast per theme (WCAG AA), motion only under CRT FX or no-preference, and fonts and
// URLs that stay local. The contrast check reads the colour tokens; the page uses no colour for text outside them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SCOPES } from '../assets/catalog.js';
import { ROOT } from './helpers.mjs';

const css = readFileSync(join(ROOT, 'assets', 'site.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

// The body of the first block whose prelude is exactly `prelude`.
function block(prelude) {
  const at = css.indexOf(`${prelude} {`);
  assert.ok(at >= 0, `no block ${prelude}`);
  return balanced(css, css.indexOf('{', at)).body;
}

// From the `{` at `open`, the text up to its matching `}`.
function balanced(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}') {
      depth -= 1;
      if (depth === 0) return { body: text.slice(open + 1, i), end: i + 1 };
    }
  }
  throw new Error('unbalanced braces');
}

function tokens(body) {
  const out = {};
  for (const m of body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}

// [r, g, b, a] from #rgb, #rrggbb or rgb()/rgba().
function parse(value) {
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value);
  if (m) {
    const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(1);
  }
  m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(value);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
  throw new Error(`not a colour: ${value}`);
}

// `top` (possibly translucent) painted over the opaque `under`.
function over(top, under) {
  const a = top[3];
  return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)).concat(1);
}

function luminance([r, g, b]) {
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

const base = tokens(block(':root'));
const amber = tokens(block(':root[data-theme="amber"]'));
const THEMES = { green: base, amber: { ...base, ...amber } };
const SCREEN = ['--scr-1', '--scr-2', '--scr-3', '--surface-1', '--surface-2', '--surface-3', '--text', '--text-soft', '--text-dim',
  '--line', '--fill', '--ink', '--focus', '--vignette', '--scanline'];
const TEXT = ['--text', '--text-soft', '--text-dim'];

// Every background text sits on: the gradient stops and solid surfaces (the glow centre is --scr-1), and the darkest
// point of the screen, where the vignette (box shadow and overlay) and a scanline both cover --scr-3.
function backgrounds(t) {
  const c = (k) => parse(t[k]);
  const edge = over(c('--scanline'), over(c('--vignette'), over(c('--vignette'), c('--scr-3'))));
  return [['--scr-1', c('--scr-1')], ['--scr-2', c('--scr-2')], ['--scr-3', c('--scr-3')], ['--surface-1', c('--surface-1')],
    ['--surface-2', c('--surface-2')], ['--surface-3', c('--surface-3')], ['screen edge', edge]];
}

function check(theme, fg, bgs, min) {
  const t = THEMES[theme];
  for (const [name, bg] of bgs) {
    const r = contrast(parse(t[fg]), bg);
    assert.ok(r >= min, `${theme}: ${fg} on ${name} is ${r.toFixed(2)}:1, needs ${min}:1`);
  }
}

test('the amber theme sets every screen token', () => {
  for (const k of SCREEN) assert.ok(k in amber, k);
});

test('screen text reaches 4.5:1 on every screen background, in both themes', () => {
  for (const theme of Object.keys(THEMES)) {
    for (const fg of TEXT) check(theme, fg, backgrounds(THEMES[theme]), 4.5);
    check(theme, '--ink', [['--fill', parse(THEMES[theme]['--fill'])]], 4.5);
  }
});

test('screen text reaches 4.5:1 on a scanline row too, the scanline darkening text and background alike', () => {
  for (const [theme, t] of Object.entries(THEMES)) {
    const scan = parse(t['--scanline']);
    const v = parse(t['--vignette']);
    const bare = [['--scr-1', '--scr-2', '--scr-3', '--surface-1', '--surface-2', '--surface-3'].map((k) => [k, parse(t[k])]),
      [['vignetted edge', over(v, over(v, parse(t['--scr-3'])))]]].flat();
    const pairs = [...TEXT.flatMap((fg) => bare.map(([name, bg]) => [fg, name, parse(t[fg]), bg])), ['--ink', '--fill', parse(t['--ink']), parse(t['--fill'])]];
    for (const [fg, name, f, b] of pairs) {
      const r = contrast(over(scan, f), over(scan, b));
      assert.ok(r >= 4.5, `${theme}: ${fg} on ${name} under a scanline is ${r.toFixed(2)}:1, needs 4.5:1`);
    }
  }
});

test('every scope key has its own mask in site.css, pointing at an icon file that exists', () => {
  const rule = (selector) => {
    const m = new RegExp(`(?:^|\\})\\s*${selector.replace(/[.-]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(css);
    assert.ok(m, `no rule for ${selector}`);
    return m[1];
  };
  const base = rule('.scope-icon');
  assert.ok(base.includes(`mask: url(scope/${SCOPES.unknown.icon})`), '.scope-icon defaults to the unknown icon');
  assert.ok(existsSync(join(ROOT, 'assets', 'scope', SCOPES.unknown.icon)));
  for (const [key, scope] of Object.entries(SCOPES)) {
    if (key === 'unknown') continue;
    const body = rule(`.scope-${key}`);
    assert.ok(new RegExp(`(?<![-\\w])mask-image:\\s*url\\(scope/${scope.icon.replace(/[.-]/g, '\\$&')}\\)`).test(body), `.scope-${key} mask-image`);
    assert.ok(existsSync(join(ROOT, 'assets', 'scope', scope.icon)), scope.icon);
  }
});

test('borders, the focus ring and the scope icons (text colour) reach 3:1, in both themes', () => {
  for (const theme of Object.keys(THEMES)) {
    for (const fg of ['--line', '--focus']) check(theme, fg, backgrounds(THEMES[theme]), 3);
  }
});

test('borders and the focus ring reach 3:1 on a scanline row too, the scanline darkening both alike', () => {
  for (const [theme, t] of Object.entries(THEMES)) {
    const scan = parse(t['--scanline']);
    const v = parse(t['--vignette']);
    const bare = [['--scr-1', '--scr-2', '--scr-3', '--surface-1', '--surface-2', '--surface-3'].map((k) => [k, parse(t[k])]),
      [['vignetted edge', over(v, over(v, parse(t['--scr-3'])))]]].flat();
    for (const fg of ['--line', '--focus']) {
      for (const [name, b] of bare) {
        const r = contrast(over(scan, parse(t[fg])), over(scan, b));
        assert.ok(r >= 3, `${theme}: ${fg} on ${name} under a scanline is ${r.toFixed(2)}:1, needs 3:1`);
      }
    }
  }
});

test('the case: its label and panel text reach 4.5:1, its focus ring 3:1, also on the desk', () => {
  for (const theme of Object.keys(THEMES)) {
    const t = THEMES[theme];
    const cases = ['--case-1', '--case-2', '--case-3'].map((k) => [k, parse(t[k])]);
    check(theme, '--case-text', cases, 4.5);
    check(theme, '--key-text', [['--key-bg', parse(t['--key-bg'])]], 4.5);
    check(theme, '--case-focus', [...cases, ['--key-bg', parse(t['--key-bg'])], ['--desk-1', parse(t['--desk-1'])], ['--desk-2', parse(t['--desk-2'])]], 3);
  }
});

test('every text colour comes from a token', () => {
  const rules = css.replace(/:root(\[data-theme="amber"\])?\s*\{[^}]*\}/g, '');
  for (const m of rules.matchAll(/(?<![-\w])color\s*:\s*([^;}]+)/g)) {
    const v = m[1].trim();
    assert.ok(/^var\(--[a-z0-9-]+\)$/.test(v) || ['transparent', 'inherit', 'currentColor', 'CanvasText', 'Canvas'].includes(v), `color: ${v}`);
  }
});

test('every animation and transition sits under CRT FX (data-crt="on") or inside prefers-reduced-motion: no-preference', () => {
  // The CRT FX section is marked by comments, so it is cut from the file as written; comments go after.
  const raw = readFileSync(join(ROOT, 'assets', 'site.css'), 'utf8');
  const a = raw.indexOf('/* crt-fx:start');
  const b = raw.indexOf('/* crt-fx:end */');
  assert.ok(a >= 0 && b > a, 'the CRT FX section');
  const strip = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '');
  const crt = strip(raw.slice(a, b));
  let rest = strip(raw.slice(0, a) + raw.slice(b));
  let found = 0;
  for (;;) {
    const at = rest.indexOf('@media (prefers-reduced-motion: no-preference)');
    if (at < 0) break;
    const { end } = balanced(rest, rest.indexOf('{', at));
    rest = rest.slice(0, at) + rest.slice(end);
    found += 1;
  }
  assert.ok(found >= 1);
  assert.ok(!/(?<![-\w])(animation|transition)(-[a-z-]+)?\s*:/.test(rest), 'animation or transition outside the motion blocks');
  assert.ok(!/@keyframes/.test(rest), '@keyframes outside the motion blocks');
  // Inside the CRT FX section: only @keyframes and rules whose every selector starts with :root[data-crt="on"].
  let body = crt;
  let rules = 0;
  for (;;) {
    const open = body.indexOf('{');
    if (open < 0) break;
    const head = body.slice(0, open).trim();
    const { end } = balanced(body, open);
    if (!head.startsWith('@keyframes')) {
      for (const sel of head.split(',')) assert.ok(sel.trim().startsWith(':root[data-crt="on"]'), `CRT FX rule outside data-crt: ${sel.trim()}`);
      rules += 1;
    }
    body = body.slice(end);
  }
  assert.ok(rules >= 4, 'the CRT effects');
  assert.equal(body.trim(), '');
});

test('fonts come only from the font tokens; @font-face only for our two self-hosted fonts; every url() is one of our files in assets/', () => {
  const faces = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]);
  assert.equal(faces.length, 3);
  for (const f of faces) {
    assert.match(f, /font-family:\s*"(Saira|IBM Plex Mono)";/);
    assert.match(f, /src:\s*url\("fonts\/[a-z0-9-]+\.woff2"\) format\("woff2"\);/);
    assert.match(f, /font-display:\s*swap;/);
  }
  assert.match(base['--font-display'], /^"Saira", /);
  assert.match(base['--font-mono'], /^"IBM Plex Mono", /);
  for (const k of ['--font-display', '--font-label', '--font-mono', '--font-body']) {
    assert.ok(base[k], k);
    assert.ok(!/url\(/i.test(base[k]), `${k}: no url in a token`);
  }
  for (const m of css.matchAll(/(?<![-\w])font-family\s*:\s*([^;}]+)/g)) {
    const v = m[1].trim();
    assert.ok(['var(--font-display)', 'var(--font-label)', 'var(--font-mono)', 'var(--font-body)', 'inherit', '"Saira"', '"IBM Plex Mono"'].includes(v), `font-family: ${v}`);
  }
  for (const m of css.matchAll(/(?<![-\w])font\s*:\s*([^;}]+)/g)) {
    const v = m[1].trim();
    assert.ok(v === 'inherit' || /var\(--font-(display|label|mono|body)\)$/.test(v), `font: ${v}`);
  }
  const urls = [...css.matchAll(/url\(([^)]*)\)/g)].map((m) => m[1].trim().replace(/^"|"$/g, ''));
  assert.ok(urls.length > 0);
  for (const u of urls) {
    assert.ok(/^[a-z0-9-]+(\/[a-z0-9-]+)*\.(svg|woff2)$/.test(u), `url(${u}) must be a relative SVG or woff2 inside assets/`);
    assert.ok(existsSync(join(ROOT, 'assets', u)), `url(${u}) exists`);
  }
});

test('forced colours keep the scope icons visible', () => {
  const at = css.indexOf('@media (forced-colors: active)');
  assert.ok(at >= 0);
  const body = balanced(css, css.indexOf('{', at)).body;
  assert.ok(/\.scope-icon[^{]*\{[^}]*forced-color-adjust:\s*none[^}]*background-color:\s*CanvasText/.test(body));
});
