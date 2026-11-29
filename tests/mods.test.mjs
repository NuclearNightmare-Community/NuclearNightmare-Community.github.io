import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG_URL, start } from '../assets/mods.js';
import { modsPage } from './fakedom.mjs';
import { assertSafeTree, dist, distNames, fakeFetch, linksOf, schema2, textsOf, toOrg } from './helpers.mjs';

const MESSAGE_TEXT = {
  empty: 'No mods have been published yet.',
  unreachable: 'Unable to load the mod catalog. Please try again later.',
  'too-large': 'The mod catalog exceeds the supported size limit.',
  malformed: 'Unable to read the mod catalog.',
  newer: 'The catalog uses a newer format that this website does not support.',
};

async function run(fetchFn, search = '', opts = {}) {
  const doc = modsPage();
  const state = await start({ doc, fetch: fetchFn, location: { search }, now: () => Date.parse('2026-10-04T12:00:00Z'), ...opts });
  const $ = (id) => doc.getElementById(id);
  assertSafeTree(doc.body);
  return { doc, state, $ };
}

test('fetches /catalog/index.json with no-cache', async () => {
  const f = fakeFetch(toOrg(dist('ok-schema2')));
  const { state, $ } = await run(f);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].url, CATALOG_URL);
  assert.equal(CATALOG_URL, '/catalog/index.json');
  assert.equal(f.calls[0].opts.cache, 'no-cache');
  assert.ok(f.calls[0].opts.signal, 'abortable');
  assert.deepEqual(state, { mode: 'list', kind: 'list' });
  assert.equal($('list-view').hidden, false);
  assert.equal($('detail-view').hidden, true);
  assert.deepEqual(textsOf($('mod-list'), 'mod-name'), ['Map Markers']);
  assert.equal($('status').textContent, '1 mod');
});

test('the empty live catalog shows "No mods have been published yet." and no error', async () => {
  const { state, $ } = await run(fakeFetch('{"schema":1,"serial":1,"issued":"2026-11-20T00:00:00Z","game_builds":[],"packages":[]}'));
  assert.deepEqual(state, { mode: 'list', kind: 'empty' });
  assert.equal($('status').textContent, MESSAGE_TEXT.empty);
  assert.equal($('mod-list').children.length, 0);
});

test('unreachable: network error, non-2xx, timeout', async () => {
  const cases = [
    async () => { throw new TypeError('network'); },
    fakeFetch('{}', { status: 404 }),
    fakeFetch('{}', { status: 500 }),
    async () => null,
  ];
  for (const f of cases) {
    const { state, $ } = await run(f);
    assert.equal(state.kind, 'unreachable');
    assert.equal($('status').textContent, MESSAGE_TEXT.unreachable);
    assert.equal($('mod-list').children.length, 0, 'no partial list');
  }
  let aborted = false;
  const hang = (url, opts) => new Promise(() => { opts.signal.addEventListener('abort', () => { aborted = true; }); });
  const t0 = Date.now();
  const { state } = await run(hang, '', { timeoutMs: 50 });
  assert.equal(state.kind, 'unreachable');
  assert.ok(aborted, 'the request is aborted at the timeout');
  assert.ok(Date.now() - t0 < 5000);
});

test('the default timeout is 15 s', async () => {
  const { TIMEOUT_MS } = await import('../assets/mods.js');
  assert.equal(TIMEOUT_MS, 15000);
});

test('too large: by Content-Length and by streamed count, and the read is aborted', async () => {
  const big = '{"schema":1,"packages":[' + ' '.repeat(4 * 1024 * 1024) + ']}';
  const byHeader = fakeFetch('{"schema":1,"packages":[]}', { headers: { 'content-length': String(4 * 1024 * 1024 + 1) } });
  let r = await run(byHeader);
  assert.equal(r.state.kind, 'too-large');
  assert.equal(r.$('status').textContent, MESSAGE_TEXT['too-large']);

  let reads = 0;
  let cancelled = false;
  const streamed = async () => ({
    ok: true,
    headers: { get: () => null },
    body: {
      getReader: () => ({
        read: async () => { reads++; return { done: false, value: new Uint8Array(1024 * 1024) }; },
        cancel: async () => { cancelled = true; },
      }),
    },
  });
  r = await run(streamed);
  assert.equal(r.state.kind, 'too-large');
  assert.equal(reads, 5, 'stops at the first chunk past 4 MiB');
  assert.ok(cancelled);

  r = await run(fakeFetch(big));
  assert.equal(r.state.kind, 'too-large');

  const noStream = async () => ({ ok: true, headers: { get: () => null }, arrayBuffer: async () => new TextEncoder().encode(big).buffer });
  r = await run(noStream);
  assert.equal(r.state.kind, 'too-large');

  const exact = '{"schema":1,"packages":[]' + ' '.repeat(4 * 1024 * 1024 - 26) + '}';
  r = await run(fakeFetch(exact));
  assert.equal(r.state.kind, 'empty', 'exactly 4 MiB is allowed');
});

test('malformed: not JSON, array root, missing packages, non-integer schema, bad UTF-8', async () => {
  for (const body of ['not json', '[]', '{"schema":1}', '{"schema":"1","packages":[]}', new Uint8Array([0x7b, 0xff, 0x7d])]) {
    const { state, $ } = await run(fakeFetch(body));
    assert.equal(state.kind, 'malformed');
    assert.equal($('status').textContent, MESSAGE_TEXT.malformed);
  }
});

test('newer format', async () => {
  const { state, $ } = await run(fakeFetch(dist('schema-too-new')));
  assert.equal(state.kind, 'newer');
  assert.equal($('status').textContent, MESSAGE_TEXT.newer);
});

test('search and category filter keep only matching rows; none left shows "No mods match your search or filters."', async () => {
  const base = schema2().packages[0];
  const body = JSON.stringify({ ...schema2(), packages: [
    { ...base, id: 'nuclearnightmare-community.hud-clock', name: 'HudClock', displayName: 'HUD Clock', description: 'Shows the time.', categories: ['ui', 'qol'] },
    { ...base, id: 'nuclearnightmare-community.whistle-mute', name: 'WhistleMute', displayName: 'Whistle Emote Mute', description: 'Silences the whistle.', categories: ['audio', 'qol'] },
  ] });
  const { $ } = await run(fakeFetch(body));
  const names = () => textsOf($('mod-list'), 'mod-name');
  assert.deepEqual(names(), ['HUD Clock', 'Whistle Emote Mute']);
  $('search').value = 'hud clock';
  $('search').dispatch('input');
  assert.deepEqual(names(), ['HUD Clock']);
  assert.equal($('status').textContent, 'Showing 1 of 2 mods');
  $('search').value = '';
  $('category').value = 'audio';
  $('category').dispatch('change');
  assert.deepEqual(names(), ['Whistle Emote Mute']);
  $('search').value = 'hud';
  $('search').dispatch('input');
  assert.deepEqual(names(), []);
  assert.equal($('status').textContent, 'No mods match your search or filters.');
  $('search').value = '';
  $('category').value = '';
  $('category').dispatch('change');
  assert.deepEqual(names(), ['HUD Clock', 'Whistle Emote Mute']);
  assert.equal($('status').textContent, '2 mods');
});

test('over-long: 500 rows and a note for the rest; skipped entries are counted', async () => {
  const tiny = (i) => ({ id: `nuclearnightmare-community.m${i}`, name: `M${i}`, kind: 'mod', repo: `NuclearNightmare-Community/m${i}`, versions: [{ version: '1.0.0' }] });
  const body = JSON.stringify({ schema: 2, packages: [...Array.from({ length: 10000 }, (_, i) => tiny(i)), { id: 3 }, { kind: 'mod' }] });
  const { $ } = await run(fakeFetch(body));
  assert.equal($('mod-list').children[0].children.length, 500);
  assert.deepEqual(textsOf($('notes'), 'note'), ['The catalog display is limited to 500 mods. 9500 additional mods are not displayed.', '1 unreadable catalog entry was skipped.']);
});

test('detail view: ?id= picks the mod case-insensitively; the id is never echoed', async () => {
  const { state, $, doc } = await run(fakeFetch(toOrg(dist('ok-schema2'))), '?id=NuclearNightmare-Community.MARKERS');
  assert.deepEqual(state, { mode: 'detail', kind: 'detail' });
  assert.equal($('list-view').hidden, true);
  assert.equal($('detail-view').hidden, false);
  assert.equal(textsOf($('detail'), 'mod-name')[0], 'Map Markers');
  assert.equal(textsOf($('detail'), 'updated')[0], 'Catalog updated 2026-10-01, 3 days ago');
  assert.ok(!doc.body.textContent.includes('MARKERS'));
  assert.equal(doc.title, 'Map Markers · Nuclear Nightmare community mods');
});

test('unknown id: "That mod isn\'t in the catalog." with a link back; hostile ids are not echoed', async () => {
  for (const q of ['?id=nope', '?id=%3Cscript%3Ealert(1)%3C%2Fscript%3E', '?id=' + 'x'.repeat(10000), '?id=', '?id=__proto__']) {
    const { state, $, doc } = await run(fakeFetch(toOrg(dist('ok-schema2'))), q);
    assert.equal(state.kind, 'unknown-id', q.slice(0, 30));
    assert.equal($('detail').textContent, 'This mod could not be found in the catalog. Back to all mods');
    assert.deepEqual(linksOf($('detail')), [{ text: 'Back to all mods', href: './' }]);
    assert.ok(!doc.body.textContent.includes('script') && !doc.body.textContent.includes('xxxx'));
  }
});

test('detail view shows catalog errors in the detail area', async () => {
  const { state, $ } = await run(async () => { throw new Error('x'); }, '?id=a.b');
  assert.deepEqual(state, { mode: 'detail', kind: 'unreachable' });
  assert.equal($('detail').textContent, MESSAGE_TEXT.unreachable);
});

test('every synced fixture: start never throws and shows a list or a message', async () => {
  for (const name of distNames) {
    for (const text of [dist(name), toOrg(dist(name))]) {
      for (const q of ['', '?id=cawaltrip.markers', '?id=nuclearnightmare-community.markers']) {
        const { state, $ } = await run(fakeFetch(text), q);
        assert.ok(['list', 'empty', 'malformed', 'newer', 'too-large', 'detail', 'unknown-id'].includes(state.kind), `${name} ${q}: ${state.kind}`);
        const shown = state.mode === 'list' ? $('status').textContent : $('detail').textContent;
        assert.ok(shown.length > 0, `${name}: something is shown`);
      }
    }
  }
});

test('a page missing its elements does nothing and does not throw', async () => {
  const { FakeDocument } = await import('./fakedom.mjs');
  const state = await start({ doc: new FakeDocument(), fetch: fakeFetch('{}'), location: { search: '' } });
  assert.equal(state.kind, 'missing-elements');
});

test('a package whose id has a lone surrogate is skipped; the rest of the list renders', async () => {
  const base = schema2().packages[0];
  const body = JSON.stringify({ ...schema2(), packages: [{ ...base, id: 'a.\uD800', name: 'Bad' }, base] });
  const { state, $ } = await run(fakeFetch(body));
  assert.equal(state.kind, 'list');
  assert.deepEqual(textsOf($('mod-list'), 'mod-name'), ['Map Markers']);
  assert.deepEqual(textsOf($('notes'), 'note'), ['1 unreadable catalog entry was skipped.']);
});

test('the prompt path names the mod on its page (canonical id, as text); the list and unknown ids keep the page path', async () => {
  const listPath = 'operator@facility:~/mods$ ls';
  for (const [q, want] of [
    ['?id=NuclearNightmare-Community.MARKERS', 'operator@facility:~/mods$ cat nuclearnightmare-community.markers'],
    ['', listPath],
    ['?id=%3Cb%3Ex', listPath],
  ]) {
    const doc = modsPage();
    const prompt = doc.createElement('span');
    prompt.setAttribute('id', 'prompt');
    prompt.textContent = listPath;
    doc.body.appendChild(prompt);
    await start({ doc, fetch: fakeFetch(toOrg(dist('ok-schema2'))), location: { search: q }, now: () => 0 });
    assert.equal(prompt.textContent, want, q);
    assert.equal(prompt.children.length, 0);
  }
});
