import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, loadTerminal, vocab } from './helpers.mjs';

const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'";
// The mods page also loads the mods' icons: GitHub release assets and the host they redirect to (checked 2026-11-21).
const CSP_MODS = CSP.replace("img-src 'self';", "img-src 'self' https://github.com https://release-assets.githubusercontent.com;");
const CSP_OF = { 'index.html': CSP, 'mods/index.html': CSP_MODS, 'install/index.html': CSP };
const PAGES = ['index.html', 'mods/index.html', 'install/index.html'];
const NOTICE = 'A community-made project. Not affiliated with or endorsed by the developers of Nuclear Nightmare.';
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const scripts = readdirSync(join(ROOT, 'assets')).filter((f) => f.endsWith('.js'));

test('no HTML or code sinks in assets/*.js', () => {
  assert.deepEqual(scripts.sort(), ['catalog.js', 'mods.js', 'render.js', 'terminal.js']);
  const banned = [
    /innerHTML/, /outerHTML/, /insertAdjacentHTML/, /document\s*\.\s*write/, /\beval\s*\(/, /new\s+Function/, /\bFunction\s*\(/,
    /\.on[a-z]+\s*=(?!=)/, /setAttribute\(\s*['"`]on/i, /setAttribute\(\s*[^'"`]/, /\.src\s*=(?!=)/, /\.href\s*=(?!=)/, /createContextualFragment/,
    /DOMParser/, /setTimeout\(\s*['"`]/, /\bimport\s*\(/, /srcdoc/, /\.style\b/, /location\s*\.\s*(href|assign|replace)/,
  ];
  for (const f of scripts) {
    const src = read(`assets/${f}`);
    for (const re of banned) assert.ok(!re.test(src), `${f} matches ${re}`);
  }
});

test('render.js sets only allowlisted attributes', () => {
  const src = read('assets/render.js');
  const names = [...src.matchAll(/setAttribute\(\s*'([^']+)'/g)].map((m) => m[1]);
  assert.ok(names.length > 0);
  const img = ['src', 'alt', 'width', 'height', 'loading', 'decoding', 'referrerpolicy'];
  for (const n of names) assert.ok(['href', 'class', ...img].includes(n) || n.startsWith('aria-'), n);
  // The one src: the icon URL catalog.js built (iconUrl), set with setAttribute (a `.src =` is banned above).
  assert.deepEqual([...src.matchAll(/setAttribute\(\s*'src',\s*([^)]*)\)/g)].map((m) => m[1]), ['src']);
  assert.ok(/const src = mod\.newest\?\.icon;/.test(src));
  // Exactly one image built, by either route (createElement('img') or the el helper).
  assert.equal((src.match(/createElement\(\s*['"`]img['"`]|el\(\s*doc,\s*['"`]img['"`]/g) ?? []).length, 1);
});

test('terminal.js sets only its own attributes and builds no markup', () => {
  const src = read('assets/terminal.js');
  const names = [...src.matchAll(/(?:set|remove)Attribute\(\s*'([^']+)'/g)].map((m) => m[1]);
  assert.ok(names.length > 0);
  for (const n of names) assert.ok(['data-theme', 'data-fx', 'aria-pressed', 'hidden'].includes(n), n);
  assert.ok(!/createElement|appendChild|replaceChildren|fetch\(|XMLHttpRequest|WebSocket/.test(src));
});

test('every page has the CSP meta, the footer notice, and no inline script, style or handler', () => {
  for (const p of PAGES) {
    const html = read(p);
    assert.ok(html.includes(`<meta http-equiv="Content-Security-Policy" content="${CSP_OF[p]}">`), `${p}: CSP`);
    assert.equal((html.match(/Content-Security-Policy/g) ?? []).length, 1, `${p}: one CSP`);
    assert.ok(/<footer[^>]*>[\s\S]*<\/footer>/.test(html) && html.match(/<footer[^>]*>([\s\S]*)<\/footer>/)[1].includes(NOTICE), `${p}: footer notice`);
    assert.ok(!/<script(?![^>]*\ssrc=)/.test(html), `${p}: inline script`);
    assert.ok(!/<style/.test(html) && !/\sstyle=/.test(html), `${p}: inline style`);
    assert.ok(!/\son[a-z]+=/i.test(html), `${p}: event handler attribute`);
    assert.ok(!/\ssrc="(https?:)?\/\//.test(html), `${p}: third-party script or image`);
    assert.ok(!/<link[^>]*href="(https?:)?\/\//.test(html), `${p}: third-party stylesheet or icon`);
    for (const m of html.matchAll(/<a\s[^>]*href="((?:https?:)?\/\/[^"]*)"/g)) {
      assert.ok(m[1].startsWith('https://github.com/NuclearNightmare-Community/'), `${p}: off-site link ${m[1]}`);
    }
  }
});

test('the home page says what the mods are, links to the list and the guide, and is plainly unofficial', () => {
  const html = read('index.html');
  assert.ok(html.includes('href="mods/"') && html.includes('href="install/"'));
  assert.ok(/UE4SS/.test(html) && /base pack/.test(html) && /installer/.test(html));
  assert.ok(html.includes('community-made project. It is not affiliated with'));
});

test('the mods page has the elements mods.js uses and the category list from vocab.json', () => {
  const html = read('mods/index.html');
  for (const id of ['list-view', 'detail-view', 'search', 'category', 'status', 'mod-list', 'notes', 'detail']) {
    assert.ok(html.includes(`id="${id}"`), id);
  }
  assert.ok(/id="status"[^>]*aria-live="polite"/.test(html));
  const unescape = (s) => s.replace(/&amp;/g, '&');
  const options = [...html.matchAll(/<option value="([^"]*)">([^<]*)<\/option>/g)].map((m) => ({ id: m[1], label: unescape(m[2]) }));
  assert.deepEqual(options[0], { id: '', label: 'All categories' });
  assert.deepEqual(options.slice(1), vocab.categories);
  assert.ok(html.includes('<script type="module" src="../assets/mods.js"></script>'));
});

test('scope icons are our own plain SVGs, one per fixed key', () => {
  const icons = readdirSync(join(ROOT, 'assets', 'scope')).sort();
  assert.deepEqual(icons, ['both.svg', 'client.svg', 'host-plus.svg', 'host.svg', 'unknown.svg']);
  for (const f of icons) {
    const svg = read(`assets/scope/${f}`);
    assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'), f);
    assert.ok(!/script|href|on[a-z]+=|foreignObject|<image/i.test(svg), f);
  }
});

const UP = { 'index.html': '', 'mods/index.html': '../', 'install/index.html': '../' };
const FEEDBACK = 'https://github.com/NuclearNightmare-Community/NuclearNightmare-Community.github.io/issues';

test('every page: favicon, terminal.js in <head>, the skip link first, the tab bar in order with aria-current', () => {
  const current = { 'index.html': 'EXIT', 'mods/index.html': 'MODS', 'install/index.html': 'INSTALL' };
  for (const p of PAGES) {
    const html = read(p);
    const up = UP[p];
    const head = html.match(/<head>([\s\S]*)<\/head>/)[1];
    assert.ok(head.includes(`<link rel="icon" href="${up}assets/favicon.svg" type="image/svg+xml">`), `${p}: favicon`);
    assert.ok(head.includes(`<script src="${up}assets/terminal.js"></script>`), `${p}: terminal.js, classic and synchronous`);
    assert.ok(head.indexOf('Content-Security-Policy') < head.indexOf('terminal.js'), `${p}: CSP before any script`);
    const body = html.match(/<body>([\s\S]*)<\/body>/)[1];
    const firstFocusable = body.match(/<(a|button|input|select|textarea)\b[^>]*>/);
    assert.equal(firstFocusable[0], '<a class="skip" href="#content">', `${p}: skip link first`);
    assert.ok(body.includes('<main id="content" tabindex="-1">'), `${p}: skip target`);
    const nav = body.match(/<nav class="tabs" id="tabs" aria-label="Site">([\s\S]*?)<\/nav>/)[1];
    assert.ok(nav.includes('<span class="path" id="prompt" aria-hidden="true">'), `${p}: the prompt path is decorative`);
    const tabs = [...nav.matchAll(/<a href="([^"]*)"( aria-current="page")?>([^<]*)<\/a>/g)].map((m) => ({ href: m[1], current: Boolean(m[2]), text: m[3] }));
    assert.deepEqual(tabs.map((t) => t.text), ['MODS', 'INSTALL', 'FEEDBACK', 'EXIT'], `${p}: tab order`);
    assert.deepEqual(tabs.filter((t) => t.current).map((t) => t.text), [current[p]], `${p}: aria-current`);
    const resolve = (href) => new URL(href, `https://x.test/${p}`).href;
    assert.equal(resolve(tabs[0].href), 'https://x.test/mods/');
    assert.equal(resolve(tabs[1].href), 'https://x.test/install/');
    assert.equal(tabs[2].href, FEEDBACK);
    assert.equal(resolve(tabs[3].href), 'https://x.test/');
    const wordmark = body.match(/<a class="wordmark" href="([^"]*)">/);
    assert.ok(wordmark && resolve(wordmark[1]) === 'https://x.test/', `${p}: wordmark links home`);
    assert.ok(body.includes('<button type="button" class="theme-toggle" id="theme-toggle" aria-pressed="false" hidden>'), `${p}: theme button hidden until the script runs`);
    for (const cls of ['panel-deco', 'case-label', 'static', 'boot']) {
      for (const m of body.matchAll(new RegExp(`<[a-z]+ class="${cls}"[^>]*>`, 'g'))) assert.ok(m[0].includes('aria-hidden="true"'), `${p}: ${cls} decorative`);
    }
    assert.ok(!/data-theme/.test(html), `${p}: no theme in the markup, so no JavaScript means green`);
  }
});

test('the home page boot text is complete in the markup, decorative, and matches terminal.js', () => {
  const html = read('index.html');
  assert.ok(html.includes('<pre class="boot" id="boot" aria-hidden="true">'));
  const text = html.match(/<span id="boot-text">([^<]*)<\/span>/)[1];
  assert.equal(text, loadTerminal().BOOT_LINES.join('\n'));
  assert.ok(html.includes('<span class="boot-rest" id="boot-rest"></span>'));
  for (const p of PAGES.slice(1)) assert.ok(!read(p).includes('class="boot"'), `${p}: boot is home only`);
});

test('the install page is a walkthrough of pending steps, with no installer claims', () => {
  const html = read('install/index.html');
  const steps = [...html.matchAll(/<li class="step">[\s\S]*?<h2>([^<]*)<\/h2>[\s\S]*?<\/li>/g)].map((m) => m[1]);
  assert.deepEqual(steps, ['The base pack and the installer', 'Adding a mod', 'Uninstalling', 'Common problems']);
  assert.equal((html.match(/class="pending"/g) ?? []).length, 4);
  assert.ok(!/\.exe|download/i.test(html));
});

test('the favicon is our own plain SVG', () => {
  const svg = read('assets/favicon.svg');
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(!/script|href|on[a-z]+=|foreignObject|<image|<text|font/i.test(svg));
});

test('the published files hold no font file and no image but our SVGs', () => {
  const walk = (dir) => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(`${dir}/${d.name}`) : [`${dir}/${d.name}`]));
  const files = ['index.html', ...walk('mods'), ...walk('install'), ...walk('assets')];
  for (const f of files) assert.ok(/\.(html|css|js|svg)$/.test(f), `unexpected published file ${f}`);
  assert.deepEqual(files.filter((f) => f.endsWith('.svg')).sort(), [
    'assets/favicon.svg', 'assets/scope/both.svg', 'assets/scope/client.svg', 'assets/scope/host-plus.svg', 'assets/scope/host.svg', 'assets/scope/unknown.svg',
  ]);
});
