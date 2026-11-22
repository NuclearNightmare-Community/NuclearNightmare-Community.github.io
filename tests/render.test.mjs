import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SCOPES, parseIndex } from '../assets/catalog.js';
import { MESSAGES, renderDetail, renderList, renderMessage, renderNotes } from '../assets/render.js';
import { FakeDocument, serialize } from './fakedom.mjs';
import { ROOT, assertSafeTree, dist, distNames, linksOf, schema2, textsOf, toOrg } from './helpers.mjs';

const fresh = () => {
  const doc = new FakeDocument();
  const view = doc.createElement('div');
  doc.body.appendChild(view);
  return { doc, view };
};
const withPackages = (packages) => JSON.stringify({ ...schema2(), packages });

test('schema 2 row: name link, description, categories, scope, version, game, download and source', () => {
  const { doc, view } = fresh();
  const r = parseIndex(toOrg(dist('ok-schema2')));
  renderList(doc, view, r.mods);
  assertSafeTree(view);
  assert.equal(textsOf(view, 'mod-name')[0], 'Map Markers');
  assert.equal(textsOf(view, 'description')[0], 'Places markers on the map that every player can see.');
  assert.deepEqual(textsOf(view, 'category'), ['Quality of Life', 'User Interface']);
  assert.equal(textsOf(view, 'scope-words')[0], 'Just you');
  const icons = [...view.walk()].filter((e) => (e.getAttribute('class') ?? '').startsWith('scope-icon'));
  assert.equal(icons.length, 1);
  assert.equal(icons[0].tagName, 'span');
  assert.equal(icons[0].getAttribute('class'), 'scope-icon scope-client');
  assert.equal(icons[0].getAttribute('aria-hidden'), 'true');
  assert.equal(icons[0].childNodes.length, 0, 'the icon is drawn by CSS and has no text');
  assert.ok(![...view.walk()].some((e) => e.tagName === 'img' || e.hasAttribute('src')));
  assert.equal(textsOf(view, 'version')[0], 'Version 0.1.0 · For V8.1.2 (build 26193463)');
  assert.deepEqual(linksOf(view), [
    { text: 'Map Markers', href: '?id=nuclearnightmare-community.markers' },
    { text: 'Download 0.1.0', href: 'https://github.com/NuclearNightmare-Community/markers/releases/download/v0.1.0/markers-0.1.0.zip' },
    { text: 'Source', href: 'https://github.com/NuclearNightmare-Community/markers' },
  ]);
});

test('schema 1 row has no description or categories', () => {
  const { doc, view } = fresh();
  renderList(doc, view, parseIndex(dist('ok')).mods);
  assertSafeTree(view);
  assert.deepEqual(textsOf(view, 'description'), []);
  assert.deepEqual(textsOf(view, 'categories'), []);
  assert.deepEqual(textsOf(view, 'no-download'), ['No download available']);
});

test('hostile text is rendered as text only: no element or attribute comes from it', () => {
  const base = schema2().packages[0];
  const hostile = ['<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '"><a href=javascript:alert(1)>x</a>', 'x‮y'];
  const r = parseIndex(withPackages([
    ...hostile.map((h, i) => ({ ...base, id: `nuclearnightmare-community.h${i}`, displayName: h, description: h, versions: [{ ...base.versions[0], version: h, scope: h, game: { version: h, build: h } }] })),
    { ...base, id: '__proto__', name: '__proto__', displayName: undefined },
    { ...base, id: 'x.y"><b>', name: 'n' },
  ]));
  const { doc, view } = fresh();
  renderList(doc, view, r.mods);
  assertSafeTree(view);
  const tags = new Set([...view.walk()].map((e) => e.tagName));
  assert.deepEqual([...tags].sort(), ['a', 'div', 'h2', 'li', 'p', 'span', 'ul']);
  const iconClasses = [...view.walk()].map((e) => e.getAttribute('class') ?? '').filter((c) => c.startsWith('scope-icon'));
  assert.equal(iconClasses.length, r.mods.length);
  assert.ok(iconClasses.every((c) => c === 'scope-icon scope-unknown' || c === 'scope-icon scope-client'), 'hostile scopes fall back to the unknown icon');
  assert.ok(iconClasses.slice(0, hostile.length).every((c) => c === 'scope-icon scope-unknown'));
  assert.deepEqual(textsOf(view, 'mod-name').slice(0, 3), hostile.slice(0, 3));
  assert.ok(serialize(view).includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!serialize(view).includes('<script'));
  const hrefs = linksOf(view).map((l) => l.href);
  assert.ok(hrefs.includes('?id=__proto__'));
  assert.ok(hrefs.includes('?id=x.y%22%3E%3Cb%3E'));
  assert.ok(hrefs.every((h) => !h.startsWith('javascript')));
  for (const id of ['detail', 'list']) {
    const d = fresh();
    if (id === 'detail') renderDetail(d.doc, d.view, r.mods[2], '2026-10-01');
    else renderList(d.doc, d.view, r.mods.slice(2, 3));
    assertSafeTree(d.view);
    assert.equal(textsOf(d.view, 'scope-words')[0], 'Unknown');
  }
});

test('detail page: id, version history table, release notes, catalog date and the back link', () => {
  const base = schema2().packages[0];
  const v = base.versions[0];
  const r = parseIndex(withPackages([{ ...base, versions: [
    { ...v, version: '0.2.0', scope: 'both', url: v.url.replace(/0\.1\.0/g, '0.2.0'), published: '2026-11-01T00:00:00Z' },
    { ...v, url: 'http://evil.example/x.zip' },
  ] }]));
  const { doc, view } = fresh();
  renderDetail(doc, view, r.mods[0], '2026-10-01, 3 days ago');
  assertSafeTree(view);
  assert.equal(textsOf(view, 'mod-name')[0], 'Map Markers');
  assert.equal(textsOf(view, 'mod-id')[0], 'nuclearnightmare-community.markers');
  assert.equal(textsOf(view, 'updated')[0], 'Catalog updated 2026-10-01, 3 days ago');
  const table = [...view.walk()].find((e) => e.tagName === 'table');
  assert.equal(table.parentNode.getAttribute('class'), 'versions-scroll', 'the table scrolls inside a div, keeping its table semantics');
  const rows = [...view.walk()].filter((e) => e.tagName === 'tr').map((tr) => tr.children.map((c) => c.textContent));
  assert.deepEqual(rows, [
    ['Version', 'Date', 'Game', 'Scope', 'Download', 'Release notes'],
    ['0.2.0', '2026-11-01', 'V8.1.2 (build 26193463)', 'Host and players', 'Download', 'Release notes'],
    ['0.1.0', '2026-10-01', 'V8.1.2 (build 26193463)', 'Just you', 'No download available', 'Release notes'],
  ]);
  const hrefs = linksOf(view).map((l) => l.href);
  assert.deepEqual(hrefs, [
    './',
    'https://github.com/NuclearNightmare-Community/markers/releases/download/v0.2.0/markers-0.2.0.zip',
    'https://github.com/NuclearNightmare-Community/markers',
    'https://github.com/NuclearNightmare-Community/markers/releases/download/v0.2.0/markers-0.2.0.zip',
    'https://github.com/NuclearNightmare-Community/markers/releases/tag/v0.2.0',
    'https://github.com/NuclearNightmare-Community/markers/releases/tag/v0.1.0',
  ]);
  assert.ok(!hrefs.some((h) => h.includes('changelog') || h.includes('nexus')));
});

test('detail page notes versions left out', () => {
  const base = schema2().packages[0];
  const versions = Array.from({ length: 60 }, (_, i) => ({ ...base.versions[0], version: `0.0.${60 - i}` }));
  const r = parseIndex(withPackages([{ ...base, versions }]));
  const { doc, view } = fresh();
  renderDetail(doc, view, r.mods[0], null);
  assert.equal([...view.walk()].filter((e) => e.tagName === 'tr').length, 51);
  assert.deepEqual(textsOf(view, 'note'), ['10 older versions are not shown.']);
  assert.deepEqual(textsOf(view, 'updated'), []);
});

test('messages: fixed text by kind; unknown-id links back; an unknown kind falls back', () => {
  for (const [kind, text] of Object.entries(MESSAGES)) {
    const { doc, view } = fresh();
    renderMessage(doc, view, kind);
    assertSafeTree(view);
    assert.ok(view.textContent.startsWith(text), kind);
  }
  const { doc, view } = fresh();
  renderMessage(doc, view, 'unknown-id');
  assert.deepEqual(linksOf(view), [{ text: 'Back to the mod list', href: './' }]);
  assert.equal(view.textContent, "That mod isn't in the catalog. Back to the mod list");
  const f = fresh();
  renderMessage(f.doc, f.view, '__proto__');
  assert.equal(f.view.textContent, MESSAGES.malformed);
  assert.equal(MESSAGES.empty, 'No mods are published yet.');
  assert.equal(MESSAGES.unreachable, "The mod list couldn't be loaded right now. Try again later.");
  assert.equal(MESSAGES['too-large'], 'The catalog is too large to show.');
  assert.equal(MESSAGES.malformed, "The mod list couldn't be read.");
  assert.equal(MESSAGES.newer, 'The catalog uses a newer format than this site understands.');
  assert.equal(MESSAGES['no-match'], 'No mods match.');
});

test('notes count skipped entries and mods not shown', () => {
  const { doc, view } = fresh();
  renderNotes(doc, view, { mods: new Array(500), skipped: 2, truncated: 9500 });
  assert.deepEqual(textsOf(view, 'note'), ['500 mods are shown; 9500 more are not shown.', "2 catalog entries couldn't be read and were skipped."]);
  renderNotes(doc, view, { mods: [], skipped: 1, truncated: 0 });
  assert.deepEqual(textsOf(view, 'note'), ["1 catalog entry couldn't be read and was skipped."]);
  renderNotes(doc, view, { mods: [], skipped: 0, truncated: 0 });
  assert.equal(view.children.length, 0);
});

test('every synced fixture renders a safe tree (list and detail), raw and in the org namespace', () => {
  for (const name of distNames) {
    for (const text of [dist(name), toOrg(dist(name))]) {
      const r = parseIndex(text);
      if (!r.ok) continue;
      const { doc, view } = fresh();
      renderList(doc, view, r.mods);
      assertSafeTree(view);
      for (const m of r.mods) {
        const d = fresh();
        renderDetail(d.doc, d.view, m, r.issued);
        assertSafeTree(d.view);
      }
    }
  }
});

test('every scope key gets its own icon class and words, on the list and on the detail page', () => {
  const base = schema2().packages[0];
  for (const key of Object.keys(SCOPES)) {
    const r = parseIndex(withPackages([{ ...base, versions: [{ ...base.versions[0], scope: key }] }]));
    assert.equal(r.mods.length, 1, key);
    for (const page of ['list', 'detail']) {
      const { doc, view } = fresh();
      if (page === 'list') renderList(doc, view, r.mods);
      else renderDetail(doc, view, r.mods[0], '2026-10-01');
      assertSafeTree(view);
      const line = [...view.walk()].find((e) => e.getAttribute('class') === 'scope');
      const icon = line.children.find((e) => (e.getAttribute('class') ?? '').startsWith('scope-icon'));
      assert.equal(icon.getAttribute('class'), `scope-icon scope-${key}`, `${page} ${key}`);
      assert.equal(textsOf(line, 'scope-words')[0], SCOPES[key].words, `${page} ${key}`);
    }
  }
});

test("site.css's phone labels for the version table match renderDetail's columns, in order", () => {
  const css = readFileSync(join(ROOT, 'assets', 'site.css'), 'utf8');
  const labels = [...css.matchAll(/\.versions td:nth-child\((\d+)\)::before\s*\{\s*content:\s*"([^"]*)"/g)]
    .map((m) => [Number(m[1]), m[2]]).sort((a, b) => a[0] - b[0]);
  const { doc, view } = fresh();
  renderDetail(doc, view, parseIndex(toOrg(dist('ok-schema2'))).mods[0], '2026-10-01');
  const heads = [...view.walk()].filter((e) => e.tagName === 'th').map((e) => e.textContent);
  assert.deepEqual(labels.map(([n]) => n), heads.map((_, i) => i + 1), 'one label per column, numbered 1..n');
  // The CSS uppercases the labels; "Notes" is the short form of "Release notes".
  const short = { 'release notes': 'notes' };
  assert.deepEqual(labels.map(([, t]) => t.toLowerCase()), heads.map((h) => short[h.toLowerCase()] ?? h.toLowerCase()));
});
