import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, vocab } from './helpers.mjs';

const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'";
const PAGES = ['index.html', 'mods/index.html', 'install/index.html'];
const NOTICE = 'A community-made project. Not affiliated with or endorsed by the developers of Nuclear Nightmare.';
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const scripts = readdirSync(join(ROOT, 'assets')).filter((f) => f.endsWith('.js'));

test('no HTML or code sinks in assets/*.js', () => {
  assert.deepEqual(scripts.sort(), ['catalog.js', 'mods.js', 'render.js']);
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
  for (const n of names) assert.ok(['href', 'src', 'alt', 'class'].includes(n) || n.startsWith('aria-'), n);
});

test('every page has the CSP meta, the footer notice, and no inline script, style or handler', () => {
  for (const p of PAGES) {
    const html = read(p);
    assert.ok(html.includes(`<meta http-equiv="Content-Security-Policy" content="${CSP}">`), `${p}: CSP`);
    assert.ok(/<footer[^>]*>[\s\S]*<\/footer>/.test(html) && html.match(/<footer[^>]*>([\s\S]*)<\/footer>/)[1].includes(NOTICE), `${p}: footer notice`);
    assert.ok(!/<script(?![^>]*\ssrc=)/.test(html), `${p}: inline script`);
    assert.ok(!/<style/.test(html) && !/\sstyle=/.test(html), `${p}: inline style`);
    assert.ok(!/\son[a-z]+=/i.test(html), `${p}: event handler attribute`);
    assert.ok(!/(src|href)="(https?:)?\/\//.test(html), `${p}: third-party resource`);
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
