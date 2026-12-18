import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { API_URL, MAX_BYTES, MESSAGES, loadApi, parseApi, renderFunction, renderModules, search, signature, start } from '../assets/api.js';
import { FakeDocument, serialize } from './fakedom.mjs';
import { ROOT, assertSafeTree, fakeFetch, linksOf, textsOf } from './helpers.mjs';

const COMMITTED = readFileSync(join(ROOT, 'api', 'nucleus.json'), 'utf8');

const sample = () => ({
  name: 'Nucleus',
  modules: [
    {
      module: 'nucleus.ui',
      description: 'The UI.',
      functions: [
        {
          name: 'show', method: false, description: 'Shows it.', since: '0.3.0',
          params: [{ name: 'id', type: 'string', optional: false, description: 'the id' }, { name: 'opts', type: 'table', optional: true, description: '' }],
          returns: [{ type: 'boolean', name: 'ok', description: 'true when shown' }],
        },
        { name: 'hide', method: true, description: '', since: '', params: [], returns: [] },
      ],
    },
    { module: 'nucleus.net', description: '', functions: [{ name: 'send', method: false, description: 'Sends.', since: '0.1.0', params: [], returns: [] }] },
  ],
});

function page() {
  const doc = new FakeDocument();
  const add = (parent, tag, id) => {
    const e = doc.createElement(tag);
    e.setAttribute('id', id);
    parent.appendChild(e);
    return e;
  };
  add(doc.body, 'span', 'prompt');
  add(doc.body, 'input', 'search');
  add(doc.body, 'div', 'status');
  add(doc.body, 'nav', 'modules');
  add(doc.body, 'div', 'functions');
  return doc;
}

async function run(body, query = '', opts = {}) {
  const doc = page();
  const state = await start({ doc, fetch: fakeFetch(typeof body === 'string' ? body : JSON.stringify(body)), location: { search: query }, ...opts });
  assertSafeTree(doc.body);
  return { doc, state, $: (id) => doc.getElementById(id) };
}

test('signature: module.name(params) -> returns, a colon for a method, ? for optional', () => {
  const r = parseApi(JSON.stringify(sample()));
  const [show, hide] = r.modules[0].functions;
  assert.equal(signature('nucleus.ui', show), 'nucleus.ui.show(id, opts?) -> boolean ok');
  assert.equal(signature('nucleus.ui', hide), 'nucleus.ui:hide()');
});

test('the default page shows the first module: every function with params, returns, description and since', async () => {
  const { $, state } = await run(sample());
  assert.equal(state.kind, 'module');
  assert.equal($('status').textContent, 'nucleus.ui: 2 functions');
  assert.deepEqual(textsOf($('modules'), 'api-module-link'), ['nucleus.ui', 'nucleus.net']);
  assert.deepEqual(textsOf($('functions'), 'api-sig'), ['nucleus.ui.show(id, opts?) -> boolean ok', 'nucleus.ui:hide()']);
  assert.deepEqual(textsOf($('functions'), 'api-since'), ['Since 0.3.0']);
  assert.deepEqual(textsOf($('functions'), 'description'), ['The UI.', 'Shows it.']);
  assert.deepEqual(textsOf($('functions'), 'api-name'), ['id', 'opts', 'ok']);
  assert.deepEqual(textsOf($('functions'), 'api-optional'), [' optional']);
  assert.deepEqual(linksOf($('modules')).map((l) => l.href), ['?m=nucleus.ui', '?m=nucleus.net']);
  const current = [...$('modules').walk()].filter((e) => e.getAttribute('aria-current') === 'true');
  assert.equal(current.length, 1);
  assert.equal(current[0].textContent, 'nucleus.ui');
});

test('fetches the committed file with no-cache and credentials omitted', async () => {
  const f = fakeFetch(JSON.stringify(sample()));
  await start({ doc: page(), fetch: f, location: { search: '' } });
  assert.equal(API_URL, '/api/nucleus.json');
  assert.equal(f.calls[0].url, API_URL);
  assert.equal(f.calls[0].opts.cache, 'no-cache');
  assert.equal(f.calls[0].opts.credentials, 'omit');
});

test('?m= opens that module and sets the prompt and the title', async () => {
  const { $, state, doc } = await run(sample(), '?m=nucleus.net');
  assert.equal(state.kind, 'module');
  assert.deepEqual(textsOf($('functions'), 'api-sig'), ['nucleus.net.send()']);
  assert.equal($('prompt').textContent, 'operator@facility:~/api$ cat nucleus.net');
  assert.ok(doc.title.startsWith('nucleus.net'));
});

test('an unknown module shows a message and keeps the side list', async () => {
  const { $, state } = await run(sample(), '?m=__proto__');
  assert.equal(state.kind, 'unknown-module');
  assert.equal($('status').textContent, MESSAGES['unknown-module']);
  assert.equal(textsOf($('modules'), 'api-module-link').length, 2);
  assert.equal($('functions').children.length, 0);
});

test('search filters by module and function name across modules, case-insensitively, and restores on clearing', async () => {
  const { $, state } = await run(sample());
  assert.equal(state.kind, 'module');
  const input = $('search');
  input.value = 'SEND';
  input.dispatch('input');
  assert.deepEqual(textsOf($('functions'), 'api-sig'), ['nucleus.net.send()']);
  assert.deepEqual(textsOf($('modules'), 'api-module-link'), ['nucleus.net']);
  assert.equal($('status').textContent, '1 matching function in 1 module');
  input.value = 'ui show';
  input.dispatch('input');
  assert.deepEqual(textsOf($('functions'), 'api-sig'), ['nucleus.ui.show(id, opts?) -> boolean ok']);
  input.value = 'zzz';
  input.dispatch('input');
  assert.equal($('status').textContent, MESSAGES['no-match']);
  assert.equal($('functions').children.length, 0);
  input.value = '  ';
  input.dispatch('input');
  assert.equal($('status').textContent, 'nucleus.ui: 2 functions');
});

test('hostile text is rendered as text only: no element or attribute comes from it', async () => {
  const hostile = ['<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '"><a href=javascript:alert(1)>x</a>', 'x‮y'];
  const data = {
    name: hostile[0],
    modules: hostile.map((h) => ({
      module: h,
      description: h,
      functions: [{ name: h, method: false, description: h, since: h, params: [{ name: h, type: h, optional: false, description: h }], returns: [{ type: h, name: h, description: h }] }],
    })),
  };
  for (const query of ['', `?m=${encodeURIComponent(hostile[1])}`, '?m=%22%3E%3Cb%3E']) {
    const { doc, $ } = await run(data, query);
    assertSafeTree(doc.body);
    for (const e of doc.body.walk()) assert.ok(!['script', 'img', 'a'].includes(e.tagName) || e.tagName === 'a', `unexpected <${e.tagName}>`);
    const html = serialize($('modules')) + serialize($('functions'));
    assert.ok(!html.includes('<script>') && !html.includes('<img '), 'escaped');
    for (const l of linksOf($('modules'))) assert.match(l.href, /^\?m=[A-Za-z0-9%._~!*'()-]*$/);
  }
  const input = page();
  const r = await start({ doc: input, fetch: fakeFetch(JSON.stringify(data)), location: { search: '' } });
  assert.equal(r.kind, 'module');
  input.getElementById('search').value = '<script>';
  input.getElementById('search').dispatch('input');
  assertSafeTree(input.body);
});

test('missing fields: a bare function still renders; wrong types are dropped', () => {
  const r = parseApi(JSON.stringify({
    modules: [
      { module: 'a.b', functions: [{ name: 'f' }, { name: 5 }, null, 'x', { name: '' }, { name: 'g', params: 'no', returns: [null, { type: 'string' }], since: 3, description: { x: 1 } }] },
      { module: 7 },
      null,
      { module: '' },
    ],
  }));
  assert.equal(r.ok, true);
  assert.equal(r.modules.length, 1);
  const [f, g] = r.modules[0].functions;
  assert.deepEqual(r.modules[0].functions.map((x) => x.name), ['f', 'g']);
  assert.deepEqual(f, { name: 'f', method: false, description: '', since: '', params: [], returns: [] });
  assert.deepEqual(g.returns, [{ name: '', type: 'string', optional: false, description: '' }]);
  assert.equal(g.since, '');
  assert.equal(g.description, '');
  const doc = new FakeDocument();
  const art = renderFunction(doc, 'a.b', g);
  assertSafeTree(art);
  assert.deepEqual(textsOf(art, 'api-sig'), ['a.b.g() -> string']);
  assert.deepEqual(textsOf(art, 'api-since'), []);
  assert.deepEqual(textsOf(art, 'description'), []);
});

test('lengths and counts are bounded', () => {
  const big = 'x'.repeat(100000);
  const r = parseApi(JSON.stringify({ modules: [{ module: big, description: big, functions: [{ name: big, description: big, since: big, params: Array.from({ length: 500 }, () => ({ name: big, type: big, description: big })) }] }] }));
  const m = r.modules[0];
  assert.ok(m.module.length <= 120 && m.description.length <= 4000);
  assert.ok(m.functions[0].name.length <= 120 && m.functions[0].since.length <= 40);
  assert.equal(m.functions[0].params.length, 40);
  assert.ok(m.functions[0].params[0].type.length <= 300);
  const many = parseApi(JSON.stringify({ modules: Array.from({ length: 900 }, (_, i) => ({ module: `m${i}`, functions: [{ name: 'f' }, { name: 'g' }, { name: 'h' }] })) }));
  assert.equal(many.modules.length, 500);
  assert.equal(many.modules.reduce((a, x) => a + x.functions.length, 0), 1500);
});

test('bad files give one message and never throw', async () => {
  const cases = [
    ['not json', 'malformed'], ['[]', 'malformed'], ['{"modules":"x"}', 'malformed'], ['null', 'malformed'], ['{"modules":[]}', 'empty'], ['{"modules":[{"module":1}]}', 'empty'],
  ];
  for (const [body, kind] of cases) {
    const { $, state } = await run(body);
    assert.equal(state.kind, kind, body);
    assert.equal($('status').textContent, MESSAGES[kind]);
  }
  const bad = await start({ doc: page(), fetch: fakeFetch(new Uint8Array([0xff, 0xfe, 0x7b])), location: { search: '' } });
  assert.equal(bad.kind, 'malformed');
});

test('fetch failures: network error, bad status, too large, timeout', async () => {
  const run2 = async (fetchFn, opts) => {
    const doc = page();
    const state = await start({ doc, fetch: fetchFn, location: { search: '' }, ...opts });
    return { state, text: doc.getElementById('status').textContent };
  };
  assert.equal((await run2(async () => { throw new TypeError('network'); })).state.kind, 'unreachable');
  assert.equal((await run2(fakeFetch('{}', { status: 404 }))).state.kind, 'unreachable');
  const length = await run2(fakeFetch('{}', { headers: { 'content-length': String(MAX_BYTES + 1) } }));
  assert.equal(length.state.kind, 'too-large');
  assert.equal(length.text, MESSAGES['too-large']);
  assert.equal((await run2(fakeFetch(new Uint8Array(MAX_BYTES + 1)))).state.kind, 'too-large');
  const hang = await run2(() => new Promise(() => {}), { timeoutMs: 20 });
  assert.equal(hang.state.kind, 'unreachable');
  assert.deepEqual(await loadApi(async () => { throw new Error('x'); }), { ok: false, reason: 'unreachable' });
});

test('missing page elements do nothing', async () => {
  const doc = new FakeDocument();
  assert.deepEqual(await start({ doc, fetch: fakeFetch('{}'), location: { search: '' } }), { kind: 'missing-elements' });
});

test('search helper: empty query keeps everything, words are ANDed, no mutation', () => {
  const r = parseApi(JSON.stringify(sample()));
  assert.equal(search(r.modules, ''), r.modules);
  assert.equal(search(r.modules, 'ui').length, 1);
  assert.equal(search(r.modules, 'nucleus').length, 2);
  assert.equal(search(r.modules, 'nucleus zzz').length, 0);
  assert.equal(r.modules[0].functions.length, 2);
  const doc = new FakeDocument();
  const view = doc.createElement('div');
  renderModules(doc, view, r.modules, 'nucleus.net');
  assert.deepEqual(textsOf(view, 'api-count'), [' 2', ' 1']);
});

test('the committed api/nucleus.json parses: every module has a name, every function a name, a since and a description', () => {
  const r = parseApi(COMMITTED);
  assert.equal(r.ok, true);
  assert.equal(r.name, 'Nucleus');
  assert.ok(r.modules.length > 10);
  const raw = JSON.parse(COMMITTED);
  assert.equal(r.modules.length, raw.modules.length, 'nothing dropped');
  for (const [i, m] of r.modules.entries()) {
    assert.equal(m.functions.length, raw.modules[i].functions.length, `${m.module}: nothing dropped`);
    for (const f of m.functions) {
      assert.ok(f.since, `${m.module}.${f.name}: since`);
      assert.ok(f.description, `${m.module}.${f.name}: description`);
    }
  }
  assert.ok(COMMITTED.length < MAX_BYTES / 2, 'room to grow under the size cap');
  assert.ok(!COMMITTED.includes('\r'), 'LF only');
});

test('the committed file renders in the page without a failure, for every module', async () => {
  const r = parseApi(COMMITTED);
  for (const m of r.modules) {
    const { state, doc } = await run(COMMITTED, `?m=${encodeURIComponent(m.module)}`);
    assert.equal(state.kind, 'module', m.module);
    assert.equal(textsOf(doc.getElementById('functions'), 'api-sig').length, m.functions.length, m.module);
  }
});

// ---- option tables ("types") ----

const withTypes = () => ({
  ...sample(),
  types: [
    {
      name: 'Fx.Opts', description: 'Options for show.', fields: [
        { name: 'rowHeight', type: 'number', optional: true, description: 'height of a row', since: '0.29.0' },
        { name: 'inner', type: 'Fx.Inner?', optional: true, description: 'nested', since: null },
        { name: '<b>evil</b>', type: '"a"|"b"', optional: false, description: '<img src=x onerror=alert(1)>', since: null },
      ],
    },
    { name: 'Fx.Inner', description: '', fields: [{ name: 'back', type: 'Fx.Opts', optional: true, description: 'cycle', since: null }, { name: 'leaf', type: 'string', optional: false, description: '', since: null }] },
    { name: 'Fx.Unused', description: '', fields: [{ name: 'zzz', type: 'string', optional: false, description: '', since: null }] },
  ],
});
const withOptsParam = () => {
  const d = withTypes();
  d.modules[0].functions[0].params[1] = { name: 'opts', type: 'Fx.Opts|nil', optional: true, description: 'the options' };
  return d;
};

test('parseApi keeps the types as a Map; a missing or bad types is empty, not a failure', () => {
  const r = parseApi(JSON.stringify(withTypes()));
  assert.equal(r.types.size, 3);
  assert.equal(r.types.get('Fx.Opts').fields[0].since, '0.29.0');
  assert.equal(parseApi(JSON.stringify(sample())).types.size, 0);
  assert.equal(parseApi(JSON.stringify({ ...sample(), types: 'no' })).types.size, 0);
  assert.equal(parseApi(JSON.stringify({ ...sample(), types: [null, 3, { name: '' }, { name: 'A', fields: 'x' }, { name: 'B', fields: [null, { name: 5 }, { name: 'k' }] }] })).types.size, 2);
});

test('a parameter typed with a class gets a keys list: name, type, optional mark, since, description; nested classes once', async () => {
  const { $ } = await run(withOptsParam());
  const f = $('functions');
  assert.deepEqual(textsOf(f, 'api-keys-title'), ['Fx.Opts keys (3)', 'Fx.Inner keys (2)']);
  assert.deepEqual(textsOf(f, 'api-name'), ['id', 'opts', 'rowHeight', 'inner', 'back', 'leaf', '<b>evil</b>', 'ok']);
  assert.deepEqual(textsOf(f, 'api-key-since'), [' since 0.29.0']);
  assert.ok(textsOf(f, 'api-optional').includes(' required'));
  assert.ok(textsOf(f, 'description').includes('Options for show.'));
  const open = [...f.walk()].filter((e) => e.tagName === 'details' && e.hasAttribute('open'));
  assert.equal(open.length, 0, 'closed without a search');
});

test('hostile key names, types and descriptions stay text', async () => {
  const { doc } = await run(withOptsParam());
  assertSafeTree(doc.body);
  assert.ok(!serialize(doc.body).includes('<img'));
  assert.ok(serialize(doc.body).includes('&lt;img src=x onerror=alert(1)&gt;'));
});

test('searching a key name finds the function that takes the class and opens the table', async () => {
  const { $, doc } = await run(withOptsParam());
  $('search').value = 'rowheight';
  $('search').dispatch('input');
  assertSafeTree(doc.body);
  assert.deepEqual(textsOf($('functions'), 'api-sig'), ['nucleus.ui.show(id, opts?) -> boolean ok']);
  const open = [...$('functions').walk()].filter((e) => e.tagName === 'details' && e.hasAttribute('open'));
  assert.ok(open.length >= 1);
  $('search').value = 'leaf';
  $('search').dispatch('input');
  assert.equal(textsOf($('functions'), 'api-sig').length, 1, 'a key of a nested class is found too');
  $('search').value = 'zzz';
  $('search').dispatch('input');
  assert.equal($('status').textContent, MESSAGES['no-match'], 'a class no function reaches is not a hit');
});

test('search with types: words are ANDed across name and keys; no types means names only', () => {
  const r = parseApi(JSON.stringify(withOptsParam()));
  assert.deepEqual(search(r.modules, 'show rowheight', r.types).map((m) => m.module), ['nucleus.ui']);
  assert.deepEqual(search(r.modules, 'send rowheight', r.types), []);
  assert.deepEqual(search(r.modules, 'rowheight'), []);
});

test('a class cycle does not hang and the depth is bounded', () => {
  const types = [];
  for (let i = 0; i < 12; i += 1) types.push({ name: `T${i}`, fields: [{ name: `k${i}`, type: `T${(i + 1) % 12}`, optional: true }] });
  const d = { modules: [{ module: 'm', functions: [{ name: 'f', params: [{ name: 'o', type: 'T0' }] }] }], types };
  const r = parseApi(JSON.stringify(d));
  const doc = new FakeDocument();
  const art = renderFunction(doc, 'm', r.modules[0].functions[0], { types: r.types, words: [], memo: new Map() });
  const titles = [...art.walk()].filter((e) => e.getAttribute('class') === 'api-keys-title');
  assert.equal(titles.length, 3);
  assert.deepEqual(search(r.modules, 'k11', r.types).map((m) => m.module), ['m'], 'a key deep in a chain is still found');
});

test('?q= fills the search box and shows the matches', async () => {
  const { $, state } = await run(withOptsParam(), '?q=rowHeight');
  assert.equal(state.kind, 'search');
  assert.equal($('search').value, 'rowHeight');
});

test('the committed file: ScreenOpenOpts and ListOpts keys are on the page, and no module page is huge', async () => {
  const r = parseApi(COMMITTED);
  assert.ok(r.types.size > 10, 'the export carries types');
  const key = (cls, k) => r.types.get(cls)?.fields.some((f) => f.name === k);
  assert.ok(key('Nucleus.Ui.ScreenOpenOpts', 'over') && key('Nucleus.Ui.ScreenOpenOpts', 'returnTo'));
  assert.ok(key('Nucleus.Ui.ListOpts', 'entry') && key('Nucleus.Ui.ListOpts', 'rowHeight'));
  const { $ } = await run(COMMITTED, '?q=rowHeight');
  const sigs = textsOf($('functions'), 'api-sig');
  assert.ok(sigs.some((s) => s.startsWith('nucleus.ui.list.create(')), sigs.join('\n'));
  assert.ok(textsOf($('functions'), 'api-keys-title').some((t) => t.startsWith('Nucleus.Ui.ListOpts keys')));
  for (const m of r.modules) {
    const { doc } = await run(COMMITTED, `?m=${encodeURIComponent(m.module)}`);
    assert.ok([...doc.body.walk()].length < 20000, `${m.module}: node count`);
  }
});
