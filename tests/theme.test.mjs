// Checks assets/site.css itself: colour contrast in all four looks and themes (WCAG AA), motion only under CRT FX or
// no-preference, hover only under (hover: hover), the type floor, spacing tokens, and fonts and URLs that stay local.
// The contrast check reads the role tokens; the page uses no colour for text outside them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SCOPES } from '../assets/catalog.js';
import { ROOT } from './helpers.mjs';

const raw = readFileSync(join(ROOT, 'assets', 'site.css'), 'utf8');
const css = raw.replace(/\/\*[\s\S]*?\*\//g, '');

// The body of the first block whose prelude is exactly `prelude`.
function block(prelude) {
  const re = new RegExp(`(?:^|[}\\s])${prelude.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{`);
  const m = re.exec(css);
  assert.ok(m, `no block ${prelude}`);
  return balanced(css, css.indexOf('{', m.index)).body;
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

// Every style rule as { selector, body, media }, through @media blocks (nested ones too); @font-face and @keyframes
// are left out.
function rules(text = css, media = '') {
  const out = [];
  let rest = text;
  for (;;) {
    const open = rest.indexOf('{');
    if (open < 0) break;
    const head = rest.slice(0, open).trim();
    const { body, end } = balanced(rest, open);
    if (head.startsWith('@media') || head.startsWith('@supports')) out.push(...rules(body, `${media} ${head}`.trim()));
    else if (!head.startsWith('@')) out.push({ selector: head, body, media });
    rest = rest.slice(end);
  }
  return out;
}

function tokens(body) {
  const out = {};
  for (const m of body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}

// [r, g, b, a] from #rgb, #rrggbb, rgb()/rgba() or transparent.
function parse(value) {
  if (value === 'transparent') return [0, 0, 0, 0];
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
const panel = tokens(block(':root[data-look="panel"]'));
const panelDay = tokens(block(':root[data-look="panel"][data-theme="amber"]'));
// The cascade per combination: the amber block applies to Panel day too, under the Panel blocks.
const COMBOS = {
  'terminal green': base,
  'terminal amber': { ...base, ...amber },
  'panel dark': { ...base, ...panel },
  'panel day': { ...base, ...amber, ...panel, ...panelDay },
};
const TERMINAL = ['terminal green', 'terminal amber'];
const PANEL = ['panel dark', 'panel day'];

const ROLES = ['--panel', '--surface', '--plate', '--sunken', '--text', '--strong', '--dim', '--disabled', '--divider', '--control-frame',
  '--accent', '--accent-ink', '--focus', '--custom', '--ok', '--warn', '--error', '--info', '--separator', '--separator-style', '--backdrop'];
const TEXT = ['--text', '--strong', '--dim'];
const STATUS = ['--custom', '--ok', '--warn', '--error', '--info'];
const FACES = ['--panel', '--surface', '--plate', '--sunken'];
const SKIN = ['--desk-1', '--desk-2', '--case-1', '--case-2', '--case-3', '--case-text', '--case-focus', '--key-bg', '--key-text', '--bezel',
  '--scr-1', '--scr-2', '--scr-3', '--vignette', '--scanline', '--glow', '--static'];

const col = (t, k) => parse(t[k]);
function check(combo, fg, bgs, min) {
  const t = COMBOS[combo];
  for (const [name, bg] of bgs) {
    const r = contrast(col(t, fg), bg);
    assert.ok(r >= min, `${combo}: ${fg} on ${name} is ${r.toFixed(2)}:1, needs ${min}:1`);
  }
}
const faces = (combo, names = FACES) => names.map((k) => [k, col(COMBOS[combo], k)]);

// Terminal's screen: the gradient stops besides the role faces, and its darkest point, where the vignette (box shadow
// and overlay) and a scanline both cover --scr-3.
function screen(combo) {
  const t = COMBOS[combo];
  const edge = over(col(t, '--scanline'), over(col(t, '--vignette'), over(col(t, '--vignette'), col(t, '--scr-3'))));
  return [...['--scr-1', '--scr-2', '--scr-3'].map((k) => [k, col(t, k)]), ['screen edge', edge]];
}

test('every look and theme sets every role; the Panel blocks set them all; the spacing scale is 4 to 32 px', () => {
  for (const k of ROLES) {
    assert.ok(k in base, `terminal green: ${k}`);
    assert.ok(k in amber, `terminal amber: ${k}`);
    assert.ok(k in panel, `panel dark: ${k}`);
    assert.ok(k in panelDay, `panel day: ${k}`);
  }
  for (const k of ['--scr-1', '--scr-2', '--scr-3', '--vignette', '--scanline', '--glow', '--static']) assert.ok(k in amber, `amber: ${k}`);
  // Terminal's panel role is the screen's face.
  for (const combo of TERMINAL) assert.equal(COMBOS[combo]['--panel'], COMBOS[combo]['--scr-1'], `${combo}: --panel is --scr-1`);
  assert.deepEqual(['xs', 's', 'm', 'l', 'xl', 'xxl'].map((s) => base[`--space-${s}`]), ['4px', '8px', '12px', '16px', '24px', '32px']);
  // Separators: dashed divider in Terminal, solid --separator in Panel.
  for (const combo of TERMINAL) assert.equal(COMBOS[combo]['--separator-style'], 'dashed');
  for (const combo of PANEL) assert.equal(COMBOS[combo]['--separator-style'], 'solid');
  // The old per-theme names are gone.
  for (const old of ['--text-soft', '--text-dim', '--line', '--fill', '--ink', '--surface-1', '--surface-2', '--surface-3']) {
    assert.ok(!new RegExp(`${old}(?![-\\w])`).test(css), `old token ${old}`);
  }
});

test('text, strong and dim reach 4.5:1 on every face, in all four looks and themes (Terminal: the screen too)', () => {
  for (const combo of Object.keys(COMBOS)) {
    const bgs = [...faces(combo), ...(TERMINAL.includes(combo) ? screen(combo) : [])];
    for (const fg of TEXT) check(combo, fg, bgs, 4.5);
    check(combo, '--accent-ink', [['--accent', col(COMBOS[combo], '--accent')]], 4.5);
  }
});

test('status inks (custom, ok, warn, error, info) reach 4.5:1 on panel and surface', () => {
  for (const combo of Object.keys(COMBOS)) {
    const bgs = [...faces(combo, ['--panel', '--surface']), ...(TERMINAL.includes(combo) ? screen(combo).slice(0, 3) : [])];
    for (const fg of STATUS) check(combo, fg, bgs, 4.5);
  }
});

test('Terminal text reaches 4.5:1 on a scanline row too, the scanline darkening text and background alike', () => {
  for (const combo of TERMINAL) {
    const t = COMBOS[combo];
    const scan = col(t, '--scanline');
    const v = col(t, '--vignette');
    const bare = [...[...FACES, '--scr-2', '--scr-3'].map((k) => [k, col(t, k)]), ['vignetted edge', over(v, over(v, col(t, '--scr-3')))]];
    const pairs = [...TEXT.flatMap((fg) => bare.map(([name, bg]) => [fg, name, col(t, fg), bg])), ['--accent-ink', '--accent', col(t, '--accent-ink'), col(t, '--accent')]];
    for (const [fg, name, f, b] of pairs) {
      const r = contrast(over(scan, f), over(scan, b));
      assert.ok(r >= 4.5, `${combo}: ${fg} on ${name} under a scanline is ${r.toFixed(2)}:1, needs 4.5:1`);
    }
  }
});

test('the focus ring reaches 3:1 on every face (Panel: on the backdrop too, where the skip link ring spills)', () => {
  for (const combo of Object.keys(COMBOS)) {
    check(combo, '--focus', [...faces(combo), ...(PANEL.includes(combo) ? faces(combo, ['--backdrop']) : screen(combo))], 3);
  }
});

test('control frames reach 3:1 on panel, surface and sunken; disabled text 3:1 on panel and surface', () => {
  for (const combo of Object.keys(COMBOS)) {
    check(combo, '--control-frame', faces(combo, ['--panel', '--surface', '--sunken']), 3);
    check(combo, '--disabled', faces(combo, ['--panel', '--surface']), 3);
  }
});

test('Panel: the accent (a fill, mark or underline) reaches 3:1 on every face; the primary button ink 4.5:1 on strong', () => {
  for (const combo of PANEL) {
    check(combo, '--accent', faces(combo), 3);
    check(combo, '--accent-ink', [['--strong', col(COMBOS[combo], '--strong')]], 4.5);
  }
});

test('Terminal: borders reach 3:1 on the screen, also on a scanline row', () => {
  for (const combo of TERMINAL) {
    const t = COMBOS[combo];
    check(combo, '--divider', [...faces(combo), ...screen(combo)], 3);
    const scan = col(t, '--scanline');
    const v = col(t, '--vignette');
    const bare = [...[...FACES, '--scr-2', '--scr-3'].map((k) => [k, col(t, k)]), ['vignetted edge', over(v, over(v, col(t, '--scr-3')))]];
    for (const fg of ['--divider', '--focus']) {
      for (const [name, b] of bare) {
        const r = contrast(over(scan, col(t, fg)), over(scan, b));
        assert.ok(r >= 3, `${combo}: ${fg} on ${name} under a scanline is ${r.toFixed(2)}:1, needs 3:1`);
      }
    }
  }
});

test('Terminal case: its label and key text reach 4.5:1, its focus ring 3:1, also on the desk', () => {
  for (const combo of TERMINAL) {
    const t = COMBOS[combo];
    const cases = ['--case-1', '--case-2', '--case-3'].map((k) => [k, col(t, k)]);
    check(combo, '--case-text', cases, 4.5);
    check(combo, '--key-text', [['--key-bg', col(t, '--key-bg')]], 4.5);
    check(combo, '--case-focus', [...cases, ['--key-bg', col(t, '--key-bg')], ['--desk-1', col(t, '--desk-1')], ['--desk-2', col(t, '--desk-2')]], 3);
  }
});

test('every scope key has its own mask in site.css, pointing at an icon file that exists', () => {
  const rule = (selector) => {
    const m = new RegExp(`(?:^|\\})\\s*${selector.replace(/[.-]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(css);
    assert.ok(m, `no rule for ${selector}`);
    return m[1];
  };
  const icon = rule('.scope-icon');
  assert.ok(icon.includes(`mask: url(scope/${SCOPES.unknown.icon})`), '.scope-icon defaults to the unknown icon');
  assert.ok(existsSync(join(ROOT, 'assets', 'scope', SCOPES.unknown.icon)));
  for (const [key, scope] of Object.entries(SCOPES)) {
    if (key === 'unknown') continue;
    const body = rule(`.scope-${key}`);
    assert.ok(new RegExp(`(?<![-\\w])mask-image:\\s*url\\(scope/${scope.icon.replace(/[.-]/g, '\\$&')}\\)`).test(body), `.scope-${key} mask-image`);
    assert.ok(existsSync(join(ROOT, 'assets', 'scope', scope.icon)), scope.icon);
  }
});

test('every text colour comes from a token (or a system colour for forced colours)', () => {
  const body = css.replace(/:root(\[[^\]]*\])*\s*\{[^}]*\}/g, '');
  for (const m of body.matchAll(/(?<![-\w])color\s*:\s*([^;}]+)/g)) {
    const v = m[1].trim();
    assert.ok(/^var\(--[a-z0-9-]+\)$/.test(v) || ['transparent', 'inherit', 'currentColor', 'CanvasText', 'Canvas', 'Highlight', 'HighlightText'].includes(v), `color: ${v}`);
  }
});

// The skin: the desk, the monitor, the bezel, the screen's effects and the case with its keys.
const SKIN_SELECTORS = ['html', 'body', '.monitor', '.bezel', '.screen', '.static', '.panel', '.panel-deco', '.led', '.knob', '.slot', '.theme-toggle', '.crt-toggle',
  '.look-switch', '.look-label', '.look-btn', '.case-label', '.wm-mark', '.skip:focus-visible', '.cursor'];
const isSkin = (selector) => selector.split(',').every((s) => SKIN_SELECTORS.some((k) => new RegExp(`(^|[\\s>+~(])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![-\\w])`).test(s.trim())));

test('components read roles: the skin tokens appear only in skin rules', () => {
  for (const r of rules()) {
    if (/^:root(\[[^\]]*\])*$/.test(r.selector)) continue;
    for (const k of SKIN) {
      if (new RegExp(`var\\(${k}\\)`).test(r.body)) assert.ok(isSkin(r.selector), `${r.selector} reads the skin token ${k}`);
    }
  }
});

test('every padding, margin and gap outside the skin uses the spacing scale (no raw px)', () => {
  for (const r of rules()) {
    if (isSkin(r.selector)) continue;
    for (const m of r.body.matchAll(/(?<![-\w])(padding|margin|gap|row-gap|column-gap)(-[a-z]+)?\s*:\s*([^;]+)/g)) {
      assert.ok(!/\d+(\.\d+)?px/.test(m[3]), `${r.selector}: ${m[1]}${m[2] ?? ''}: ${m[3].trim()}`);
    }
  }
});

test('nothing readable is set under 14 px (0.875rem); only the aria-hidden skin may be smaller', () => {
  const EXEMPT = ['.panel-deco', '.case-label', '.wm-mark'];
  const tooSmall = (n, unit) => (unit === 'px' ? n < 14 : n < 0.875);
  let seen = 0;
  for (const r of rules()) {
    const exempt = r.selector.split(',').every((s) => EXEMPT.some((k) => s.includes(k)));
    for (const m of r.body.matchAll(/(?<![-\w])font(-size)?\s*:\s*([^;]+)/g)) {
      const v = m[2].trim();
      if (v === 'inherit') continue;
      // font-size: the value (clamp's minimum); font: the size before the optional /line-height.
      const sizes = m[1]
        ? [...v.matchAll(/(\d*\.?\d+)(px|rem|em)/g)].slice(0, 1)
        : [...v.matchAll(/(?:^|\s)(\d*\.?\d+)(px|rem|em)(?=\/|\s)/g)];
      for (const s of sizes) {
        seen += 1;
        if (!exempt) assert.ok(!tooSmall(Number(s[1]), s[2]), `${r.selector}: font size ${s[1]}${s[2]}`);
      }
    }
  }
  assert.ok(seen > 20);
});

test('every :hover and :active sits inside @media (hover: hover)', () => {
  let rest = css;
  let found = 0;
  for (;;) {
    const m = /@media[^{]*\(hover:\s*hover\)[^{]*\{/.exec(rest);
    if (!m) break;
    const { end } = balanced(rest, m.index + m[0].length - 1);
    rest = rest.slice(0, m.index) + rest.slice(end);
    found += 1;
  }
  assert.ok(found >= 1);
  assert.ok(!/:hover|:active/.test(rest), `a :hover or :active outside @media (hover: hover): ${(/[^{}]*(:hover|:active)[^{}]*/.exec(rest) ?? [''])[0].trim()}`);
});

test('every animation and transition sits under CRT FX (data-crt="on") or inside prefers-reduced-motion: no-preference', () => {
  // The CRT FX section is marked by comments, so it is cut from the file as written; comments go after.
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
  let count = 0;
  for (;;) {
    const open = body.indexOf('{');
    if (open < 0) break;
    const head = body.slice(0, open).trim();
    const { end } = balanced(body, open);
    if (!head.startsWith('@keyframes')) {
      for (const sel of head.split(',')) assert.ok(sel.trim().startsWith(':root[data-crt="on"]'), `CRT FX rule outside data-crt: ${sel.trim()}`);
      count += 1;
    }
    body = body.slice(end);
  }
  assert.ok(count >= 4, 'the CRT effects');
  assert.equal(body.trim(), '');
});

test('screen effects (scanlines, vignette, glow) are drawn only under CRT FX on', () => {
  for (const r of rules()) {
    const effect = /var\(--(scanline|vignette|glow)\)/.test(r.body);
    if (!effect || /^:root(\[[^\]]*\])*$/.test(r.selector)) continue;
    for (const s of r.selector.split(',')) assert.ok(s.trim().startsWith(':root[data-crt="on"]'), `${s.trim()} draws a screen effect without CRT FX`);
  }
});

test('fonts: @font-face only for Alumni Sans, Atkinson Hyperlegible and IBM Plex Mono; fonts only from the tokens; every url() is ours', () => {
  const faces = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]);
  assert.equal(faces.length, 5);
  const seen = faces.map((f) => {
    const family = /font-family:\s*"(Alumni Sans|Atkinson Hyperlegible|IBM Plex Mono)";/.exec(f);
    assert.ok(family, f);
    assert.match(f, /src:\s*url\("fonts\/[a-z0-9-]+\.woff2"\) format\("woff2"\);/);
    assert.match(f, /font-display:\s*swap;/);
    return `${family[1]} ${/font-weight:\s*([^;]+);/.exec(f)[1].trim()}`;
  });
  assert.deepEqual(seen.sort(), ['Alumni Sans 400 800', 'Atkinson Hyperlegible 400', 'Atkinson Hyperlegible 700', 'IBM Plex Mono 400', 'IBM Plex Mono 700']);
  assert.match(base['--font-display'], /^"Alumni Sans", /);
  assert.equal(base['--font-label'], 'var(--font-display)');
  assert.match(base['--font-body'], /^"Atkinson Hyperlegible", /);
  assert.match(base['--font-mono'], /^"IBM Plex Mono", /);
  for (const k of ['--font-display', '--font-label', '--font-mono', '--font-body']) {
    assert.ok(base[k], k);
    assert.ok(!/url\(/i.test(base[k]), `${k}: no url in a token`);
  }
  assert.ok(!/Saira|font-stretch/.test(css), 'Saira and its stretch are gone');
  for (const m of css.matchAll(/(?<![-\w])font-family\s*:\s*([^;}]+)/g)) {
    const v = m[1].trim();
    assert.ok(['var(--font-display)', 'var(--font-label)', 'var(--font-mono)', 'var(--font-body)', 'inherit', '"Alumni Sans"', '"Atkinson Hyperlegible"', '"IBM Plex Mono"'].includes(v), `font-family: ${v}`);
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

test('forced colours: the scope icons stay visible; current tab, pressed LOOK key and button hover use Highlight', () => {
  const at = css.indexOf('@media (forced-colors: active)');
  assert.ok(at >= 0);
  const body = balanced(css, css.indexOf('{', at)).body;
  assert.ok(/\.scope-icon[^{]*\{[^}]*forced-color-adjust:\s*none[^}]*background-color:\s*CanvasText/.test(body));
  const inner = rules(body);
  const has = (sel, prop) => inner.some((r) => r.selector.split(',').map((s) => s.trim()).includes(sel) && new RegExp(prop).test(r.body));
  for (const sel of ['.tabs a[aria-current="page"]', '.tabs a[aria-current="true"]', '.look-btn[aria-pressed="true"]']) {
    assert.ok(has(sel, 'background:\\s*Highlight;') && has(sel, 'color:\\s*HighlightText'), sel);
  }
  for (const sel of ['.btn:hover', '.links a:hover', '.tabs a:hover', '.btn.solid:hover', '.links a.download:hover']) {
    assert.ok(inner.some((r) => r.media.includes('(hover: hover)') && r.selector.split(',').map((s) => s.trim()).includes(sel) && /Highlight;/.test(r.body)), sel);
  }
  assert.ok(has('.tabs a[aria-current="page"]::before', 'HighlightText'), 'the marker stays visible');
});

test('the current tab and the pressed LOOK key carry a marker drawn from borders, with no text', () => {
  const marker = rules().find((r) => r.selector.includes('.tabs a[aria-current="page"]::before') && !r.media);
  assert.ok(marker);
  assert.ok(marker.selector.includes('.look-btn[aria-pressed="true"]::before'));
  assert.match(marker.body, /content:\s*"";/);
  assert.match(marker.body, /border-color:\s*transparent transparent transparent currentColor;/);
  const current = rules().find((r) => r.selector.startsWith('.tabs a[aria-current="page"], .tabs a[aria-current="true"]') && !r.media);
  assert.match(current.body, /text-decoration-thickness:\s*3px;/);
  // Hover draws neither: no ::before and no underline on a hover rule of the tabs.
  for (const r of rules().filter((x) => /\.tabs a:hover/.test(x.selector))) {
    assert.ok(!/::before/.test(r.selector) && !/text-decoration/.test(r.body), r.selector);
  }
});
