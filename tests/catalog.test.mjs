import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CATEGORIES, ICON_MAX_BYTES, MAX_MODS, MAX_VERSIONS, SCOPES, SCOPE_KEYS, catalogAge, cleanText, downloadUrl, findMod,
  iconUrl, parseIndex, releaseUrl, repoUrl, search,
} from '../assets/catalog.js';
import { dist, distNames, schema2, toOrg, vocab } from './helpers.mjs';

const ORG_URL = 'https://github.com/NuclearNightmare-Community/markers/releases/download/v0.1.0/markers-0.1.0.zip';
const pkg = { repo: 'NuclearNightmare-Community/markers' };
const ver = (url, version = '0.1.0') => ({ version, url });
const withPackages = (packages, extra = {}) => JSON.stringify({ ...schema2(), ...extra, packages });

test('vocabulary equals vocab.json (modid.ps1 $ModScopes, categories.md)', () => {
  assert.deepEqual([...SCOPE_KEYS], vocab.scopes);
  assert.deepEqual(Object.keys(SCOPES), [...vocab.scopes, 'unknown']);
  assert.deepEqual(CATEGORIES.map((c) => ({ id: c.id, label: c.label })), vocab.categories);
});

test('scope words follow the Design Notes', () => {
  assert.deepEqual(Object.values(SCOPES).map((s) => s.words), ['Just you', 'Host only', 'Host, players optional', 'Host and players', 'Unknown']);
});

test('every synced fixture parses to a list or a reason without throwing', () => {
  assert.ok(distNames.length > 50, 'the synced fixtures are present');
  for (const name of distNames) {
    for (const text of [dist(name), toOrg(dist(name))]) {
      const r = parseIndex(text);
      assert.equal(typeof r.ok, 'boolean', name);
      if (r.ok) assert.ok(Array.isArray(r.mods), name);
      else assert.ok(['malformed', 'newer', 'too-large'].includes(r.reason), `${name}: ${r.reason}`);
    }
  }
});

test('schema 2: ok-schema2 in the org namespace', () => {
  const r = parseIndex(toOrg(dist('ok-schema2')));
  assert.equal(r.ok, true);
  assert.equal(r.skipped, 0);
  assert.equal(r.truncated, 0);
  assert.equal(r.issued, '2026-10-01');
  assert.equal(r.mods.length, 1);
  const m = r.mods[0];
  assert.equal(m.displayName, 'Map Markers');
  assert.equal(m.name, 'Markers');
  assert.equal(m.description, 'Places markers on the map that every player can see.');
  assert.deepEqual(m.categories.map((c) => c.label), ['Quality of Life', 'User Interface']);
  assert.equal(m.newest.scope, 'client');
  assert.equal(SCOPES[m.newest.scope].words, 'Just you');
  assert.equal(m.newest.version, '0.1.0');
  assert.equal(m.newest.gameVersion, 'V8.1.2');
  assert.equal(m.newest.gameBuild, '26193463');
  assert.equal(m.newest.published, '2026-10-01');
  assert.equal(m.newest.download, ORG_URL);
  assert.equal(m.newest.releaseNotes, 'https://github.com/NuclearNightmare-Community/markers/releases/tag/v0.1.0');
  assert.equal(m.sourceUrl, 'https://github.com/NuclearNightmare-Community/markers');
});

test('schema 1: ok has no description or categories and nothing breaks', () => {
  const r = parseIndex(dist('ok'));
  assert.equal(r.ok, true);
  assert.equal(r.mods.length, 1);
  assert.equal(r.mods[0].description, '');
  assert.deepEqual(r.mods[0].categories, []);
  assert.equal(r.mods[0].newest.download, null, 'cawaltrip is not the org');
  assert.equal(r.mods[0].sourceUrl, 'https://github.com/cawaltrip/markers');
});

test('the empty catalog parses to no mods', () => {
  const r = parseIndex(JSON.stringify({ schema: 1, serial: 1, issued: '2026-11-20T00:00:00Z', game_builds: [], packages: [] }));
  assert.deepEqual({ ok: r.ok, mods: r.mods, skipped: r.skipped }, { ok: true, mods: [], skipped: 0 });
});

test('malformed: not JSON, array root, missing packages, non-integer schema', () => {
  for (const text of ['', 'not json', '[]', 'null', '42', '"x"', dist('invalid-array-root'), dist('invalid-missing-packages'),
    dist('invalid-schema-missing'), dist('invalid-schema-string'), '{"schema":1.5,"packages":[]}', '{"schema":0,"packages":[]}',
    '{"schema":2,"packages":{}}', undefined, null, 7]) {
    assert.deepEqual(parseIndex(text), { ok: false, reason: 'malformed' }, String(text).slice(0, 40));
  }
});

test('newer format: schema 3 and up', () => {
  assert.deepEqual(parseIndex(dist('schema-too-new')), { ok: false, reason: 'newer' });
  assert.deepEqual(parseIndex('{"schema":3,"packages":[]}'), { ok: false, reason: 'newer' });
  assert.deepEqual(parseIndex('{"schema":99}'), { ok: false, reason: 'newer' });
});

test('too large: text over 4 MiB is refused', () => {
  assert.deepEqual(parseIndex(' '.repeat(4 * 1024 * 1024 + 1)), { ok: false, reason: 'too-large' });
});

test('only kind "mod" is listed; unknown fields are ignored', () => {
  const base = schema2().packages[0];
  const r = parseIndex(withPackages([
    { ...base, id: 'nuclearnightmare-community.base', kind: 'base' },
    { ...base, id: 'nuclearnightmare-community.base-installer', kind: 'installer' },
    { ...base, kind: undefined, id: 'x.nokind' },
    { ...base, futureField: { a: 1 }, versions: [{ ...base.versions[0], futureField: [1, 2] }] },
  ]));
  assert.equal(r.ok, true);
  assert.deepEqual(r.mods.map((m) => m.key), ['nuclearnightmare-community.markers']);
  assert.equal(r.skipped, 0);
});

test('the newest version is versions[0]', () => {
  const base = schema2().packages[0];
  const v = base.versions[0];
  const r = parseIndex(withPackages([{ ...base, versions: [{ ...v, version: '0.3.0', url: v.url.replace(/0\.1\.0/g, '0.3.0') }, v] }]));
  assert.equal(r.mods[0].newest.version, '0.3.0');
  assert.equal(r.mods[0].newest.download, 'https://github.com/NuclearNightmare-Community/markers/releases/download/v0.3.0/markers-0.3.0.zip');
  assert.deepEqual(r.mods[0].versions.map((x) => x.version), ['0.3.0', '0.1.0']);
});

test('hostile text is kept as plain text, controls and bidi stripped', () => {
  const base = schema2().packages[0];
  const hostile = [
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    '"><a href=javascript:alert(1)>x</a>',
    'a‮evil⁦b‏c\u0000d\u0085e\u001Bf\u007F',
  ];
  const r = parseIndex(withPackages(hostile.map((h, i) => ({ ...base, id: `nuclearnightmare-community.h${i}`, displayName: h, description: h }))
    .concat([{ ...base, id: '__proto__', name: '__proto__' }, { ...base, id: 'constructor', name: 'constructor' }])));
  assert.equal(r.ok, true);
  assert.deepEqual(r.mods.map((m) => m.displayName), [hostile[0], hostile[1], hostile[2], 'aevilbcdef', 'Map Markers', 'Map Markers']);
  assert.equal(r.mods[4].id, '__proto__');
  assert.equal(findMod(r.mods, '__proto__'), r.mods[4]);
  assert.equal(findMod(r.mods, 'constructor'), r.mods[5]);
  assert.equal(findMod(r.mods, 'toString'), null);
  assert.equal(Object.prototype.polluted, undefined);
});

test('cleanText truncates by code point with an ellipsis and never splits a surrogate pair', () => {
  assert.equal(cleanText('abcdef', 4), 'abc…');
  assert.equal(cleanText('abcd', 4), 'abcd');
  const emoji = '\u{1F600}'.repeat(10);
  const out = cleanText(emoji, 5);
  assert.equal(out, '\u{1F600}'.repeat(4) + '…');
  assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(out));
  assert.equal(cleanText(123, 5), '');
  assert.equal(cleanText(null, 5), '');
  assert.equal(cleanText('  x \n', 5), 'x');
  assert.equal(Array.from(cleanText('x'.repeat(100000), 280)).length, 280);
});

test('over-long: names, descriptions, ids and versions are capped; 500 mods; 50 versions', () => {
  const base = schema2().packages[0];
  const v = base.versions[0];
  const long = 'L'.repeat(100000);
  const versions = Array.from({ length: 1000 }, (_, i) => ({ ...v, version: `0.0.${1000 - i}`, game: { version: 'V'.repeat(100), build: '9'.repeat(100) } }));
  const r1 = parseIndex(withPackages([{ ...base, displayName: long, name: long, description: long, versions }]));
  const m = r1.mods[0];
  assert.equal(Array.from(m.displayName).length, 64);
  assert.ok(m.displayName.endsWith('…'));
  assert.equal(Array.from(m.name).length, 64);
  assert.equal(Array.from(m.description).length, 280);
  assert.equal(m.versions.length, MAX_VERSIONS);
  assert.equal(m.versionsOmitted, 950);
  assert.equal(Array.from(m.newest.gameVersion).length, 32);
  assert.equal(Array.from(m.newest.gameBuild).length, 32);

  const longVersion = parseIndex(withPackages([{ ...base, versions: [{ ...v, version: '1.0.0-' + 'a'.repeat(100) }] }]));
  assert.equal(Array.from(longVersion.mods[0].newest.version).length, 32);

  const tiny = (i) => ({ id: `nuclearnightmare-community.m${i}`, name: `M${i}`, kind: 'mod', repo: `NuclearNightmare-Community/m${i}`, versions: [{ version: '1.0.0' }] });
  const r2 = parseIndex(withPackages(Array.from({ length: 10000 }, (_, i) => tiny(i))));
  assert.equal(r2.ok, true);
  assert.equal(r2.mods.length, MAX_MODS);
  assert.equal(r2.truncated, 10000 - MAX_MODS);
  assert.equal(r2.skipped, 0);
});

test('bad entries are skipped and counted; a later duplicate id in any case is skipped', () => {
  const base = schema2().packages[0];
  const v = base.versions[0];
  const bad = [
    { ...base, id: undefined },
    { ...base, id: 42 },
    { ...base, id: '' },
    { ...base, id: 'x'.repeat(129) },
    { ...base, id: 'a.noname', name: undefined },
    { ...base, id: 'a.numname', name: 7 },
    { ...base, id: 'a.blankname', name: '\u0000‮' },
    { ...base, id: 'a.noversions', versions: undefined },
    { ...base, id: 'a.emptyversions', versions: [] },
    { ...base, id: 'a.objversions', versions: { 0: v } },
    { ...base, id: 'a.badfirst', versions: ['0.1.0'] },
    { ...base, id: 'a.numversion', versions: [{ ...v, version: 1 }] },
    { ...base, id: 'NuclearNightmare-Community.MARKERS' },
    'not an object',
    null,
    [base],
  ];
  const r = parseIndex(withPackages([base, ...bad]));
  assert.equal(r.ok, true);
  assert.deepEqual(r.mods.map((m) => m.key), ['nuclearnightmare-community.markers']);
  assert.equal(r.skipped, bad.length);
  const d = parseIndex(dist('invalid-duplicate-package'));
  assert.equal(d.ok, true);
  assert.equal(d.mods.length, 1);
  assert.equal(d.skipped, 1);
  // The site compares ids only case-insensitively (the story's rule), not through the full id normalizer, so the
  // 'GitHub.com/CawalTrip.Markers' spelling is listed as its own row; the verifier, not the page, is the trust gate.
  const n = parseIndex(dist('invalid-duplicate-normalized'));
  assert.equal(n.ok, true);
  assert.equal(n.mods.length, 2);
});

test('unknown categories are dropped; a mod with none left shows none', () => {
  const base = schema2().packages[0];
  const r = parseIndex(withPackages([
    { ...base, categories: ['qol', 'QOL', 'nope', 'qol', 'ui', 'audio', 'maps'] },
    { ...base, id: 'x.none', categories: ['nope', 7, null, '__proto__'] },
    { ...base, id: 'x.str', categories: 'qol' },
  ]));
  assert.deepEqual(r.mods[0].categories.map((c) => c.id), ['qol', 'ui', 'audio']);
  assert.deepEqual(r.mods[1].categories, []);
  assert.deepEqual(r.mods[2].categories, []);
  const u = parseIndex(toOrg(dist('invalid-categories-unknown')));
  assert.equal(u.ok, true);
});

test('scope outside the fixed keys is unknown', () => {
  const base = schema2().packages[0];
  const v = base.versions[0];
  const scopes = ['client', 'host', 'host-plus', 'both', 'all', 'Client', '../evil', '', undefined, 7, 'constructor', '__proto__'];
  const r = parseIndex(withPackages(scopes.map((s, i) => ({ ...base, id: `x.s${i}`, versions: [{ ...v, scope: s }] }))));
  assert.deepEqual(r.mods.map((m) => m.newest.scope), ['client', 'host', 'host-plus', 'both', ...Array(8).fill('unknown')]);
});

test('downloadUrl accepts only a release asset of the package repo under the org', () => {
  assert.equal(downloadUrl(pkg, ver(ORG_URL)), ORG_URL);
  assert.equal(downloadUrl(pkg, ver(ORG_URL.replace('NuclearNightmare-Community', 'nuclearnightmare-community'))),
    ORG_URL.replace('NuclearNightmare-Community', 'nuclearnightmare-community'), 'owner is case-insensitive');
  assert.equal(downloadUrl({ repo: 'nuclearnightmare-community/markers' }, ver(ORG_URL)), ORG_URL);
  const pre = 'https://github.com/NuclearNightmare-Community/markers/releases/download/v1.0.0-rc.1+b.2/markers-1.0.0-rc.1.zip';
  assert.equal(downloadUrl(pkg, ver(pre, '1.0.0-rc.1+b.2')), pre);
  const bad = [
    'http://github.com/NuclearNightmare-Community/markers/releases/download/v0.1.0/markers-0.1.0.zip',
    'https://example.com/NuclearNightmare-Community/markers/releases/download/v0.1.0/markers-0.1.0.zip',
    'https://github.com.evil.com/NuclearNightmare-Community/markers/releases/download/v0.1.0/markers-0.1.0.zip',
    'https://github.com/someone/markers/releases/download/v0.1.0/markers-0.1.0.zip',
    'https://github.com/NuclearNightmare-Community/other/releases/download/v0.1.0/markers-0.1.0.zip',
    'https://github.com/NuclearNightmare-Community/Markers/releases/download/v0.1.0/markers-0.1.0.zip',
    'https://github.com/NuclearNightmare-Community/markers/releases/download/v0.2.0/markers-0.1.0.zip',
    'https://github.com/NuclearNightmare-Community/markers/releases/download/0.1.0/markers-0.1.0.zip',
    'https://github.com/NuclearNightmare-Community/markers/releases/latest/download/markers-0.1.0.zip',
    'https://github.com/NuclearNightmare-Community/markers/releases/download/v0.1.0/..',
    'https://github.com/NuclearNightmare-Community/markers/releases/download/v0.1.0/.',
    'https://github.com/NuclearNightmare-Community/../releases/download/v0.1.0/markers-0.1.0.zip',
    'https://github.com/NuclearNightmare-Community/markers/releases/download/v0.1.0/sub/markers-0.1.0.zip',
    ORG_URL + '?x',
    ORG_URL + '#x',
    ORG_URL + '?',
    ORG_URL.replace('markers-0.1.0', 'markers%2e0.1.0'),
    ORG_URL.replace('0.1.0.zip', '%2e%2e'),
    ORG_URL.replace('https://github.com', 'https://user@github.com'),
    ORG_URL.replace('https://github.com', 'https://user:pw@github.com'),
    ORG_URL.replace('https://github.com', 'https://github.com:443'),
    ORG_URL.replace('https://', 'HTTPS://'),
    ORG_URL.replace('github.com', 'GitHub.com'),
    ORG_URL.replace('markers-0.1.0.zip', 'markers 0.1.0.zip'),
    ORG_URL.replace('markers-0.1.0.zip', 'm\\..\\x.zip'),
    ORG_URL.replace('markers-0.1.0.zip', 'x'.repeat(129)),
    ' ' + ORG_URL,
    ORG_URL + '\n',
    'javascript:alert(1)//https://github.com/NuclearNightmare-Community/markers/releases/download/v0.1.0/x.zip',
    'https:github.com/NuclearNightmare-Community/markers/releases/download/v0.1.0/markers-0.1.0.zip',
    '//github.com/NuclearNightmare-Community/markers/releases/download/v0.1.0/markers-0.1.0.zip',
    42, null, undefined, {},
  ];
  for (const u of bad) assert.equal(downloadUrl(pkg, ver(u)), null, String(u));
  assert.equal(downloadUrl(pkg, ver(ORG_URL, '0.1')), null, 'version must be semver');
  assert.equal(downloadUrl(pkg, ver(ORG_URL, 'v0.1.0')), null);
  assert.equal(downloadUrl({ repo: 'someone/markers' }, ver(ORG_URL)), null, 'the package repo must be under the org');
  assert.equal(downloadUrl({ repo: 'markers' }, ver(ORG_URL)), null);
  assert.equal(downloadUrl({}, ver(ORG_URL)), null);
  assert.equal(downloadUrl(null, null), null);
});

test('bad URL fixtures show the version with no download, in the org namespace too', () => {
  for (const name of ['url-http', 'url-other-host', 'url-other-repo', 'url-wrong-tag', 'url-dotdot-file', 'url-latest']) {
    for (const text of [dist(name), toOrg(dist(name))]) {
      const r = parseIndex(text);
      assert.equal(r.ok, true, name);
      assert.equal(r.mods.length, 1, name);
      assert.equal(r.mods[0].newest.version, '0.1.0', name);
      assert.equal(r.mods[0].newest.download, null, name);
    }
  }
});

test('repoUrl and releaseUrl are built only from a valid owner/name and semver', () => {
  assert.equal(repoUrl('NuclearNightmare-Community/markers'), 'https://github.com/NuclearNightmare-Community/markers');
  assert.equal(repoUrl('someone/x.y_z-1'), 'https://github.com/someone/x.y_z-1');
  for (const r of ['markers', 'a/b/c', 'cawaltrip/..', 'cawaltrip/.', '-x/y', 'a b/c', 'a/<b>', 'javascript:alert(1)', 'a/b?x', 'a/b#x', '', null, 3, 'x'.repeat(40) + '/y']) {
    assert.equal(repoUrl(r), null, String(r));
    assert.equal(releaseUrl(r, '0.1.0'), null, String(r));
  }
  assert.equal(releaseUrl('NuclearNightmare-Community/markers', '0.1.0'), 'https://github.com/NuclearNightmare-Community/markers/releases/tag/v0.1.0');
  for (const v of ['0.1', '01.0.0', 'v0.1.0', '0.1.0/../x', '0.1.0?x', '', null]) assert.equal(releaseUrl('a/b', v), null, String(v));
  assert.equal(parseIndex(dist('invalid-repo-dotdot')).mods[0].sourceUrl, null);
  assert.equal(parseIndex(dist('invalid-repo-format')).mods[0].sourceUrl, null);
});

test('search matches display name, name, description and id, case-insensitively; category matches any', () => {
  const base = schema2().packages[0];
  const r = parseIndex(withPackages([
    { ...base, id: 'nuclearnightmare-community.hud-clock', name: 'HudClock', displayName: 'HUD Clock', description: 'Shows the time.', categories: ['ui', 'qol'] },
    { ...base, id: 'nuclearnightmare-community.whistle-mute', name: 'WhistleMute', displayName: 'Whistle Emote Mute', description: 'Silences the whistle.', categories: ['audio', 'qol'] },
    { ...base, id: 'nuclearnightmare-community.nucleus', name: 'Nucleus', displayName: 'Nucleus (Mod Core)', description: 'The shared core.', categories: ['library'] },
  ]));
  const keys = (q, c) => search(r.mods, q, c).map((m) => m.key.split('.')[1]);
  assert.deepEqual(keys('', ''), ['hud-clock', 'whistle-mute', 'nucleus']);
  assert.deepEqual(keys('hud clock', ''), ['hud-clock']);
  assert.deepEqual(keys('HUDCLOCK', ''), ['hud-clock']);
  assert.deepEqual(keys('whistle', ''), ['whistle-mute']);
  assert.deepEqual(keys('shared core', ''), ['nucleus']);
  assert.deepEqual(keys('nuclearnightmare-community.nucleus', ''), ['nucleus']);
  assert.deepEqual(keys('  hud  ', ''), ['hud-clock']);
  assert.deepEqual(keys('', 'qol'), ['hud-clock', 'whistle-mute']);
  assert.deepEqual(keys('', 'audio'), ['whistle-mute']);
  assert.deepEqual(keys('hud', 'audio'), []);
  assert.deepEqual(keys('zzz', ''), []);
  assert.deepEqual(keys('', 'not-a-category'), ['hud-clock', 'whistle-mute', 'nucleus']);
  assert.deepEqual(keys(null, undefined), ['hud-clock', 'whistle-mute', 'nucleus']);
  assert.deepEqual(search(null, 'x', ''), []);
});

test('findMod caps the untrusted id at 128, lowercases it, and compares to lowercased ids', () => {
  const r = parseIndex(toOrg(dist('ok-schema2')));
  assert.equal(findMod(r.mods, 'nuclearnightmare-community.markers'), r.mods[0]);
  assert.equal(findMod(r.mods, 'NuclearNightmare-Community.MARKERS'), r.mods[0]);
  assert.equal(findMod(r.mods, 'nope'), null);
  assert.equal(findMod(r.mods, 'nuclearnightmare-community.markers' + 'x'.repeat(200)), null);
  assert.equal(findMod(r.mods, ''), null);
  assert.equal(findMod(r.mods, null), null);
  assert.equal(findMod(null, 'x'), null);
  const longId = 'a.' + 'b'.repeat(126);
  const r2 = parseIndex(withPackages([{ ...schema2().packages[0], id: longId }]));
  assert.equal(findMod(r2.mods, longId + 'zzz'), r2.mods[0], 'only the first 128 characters count');
});

test('catalogAge shows the date and how old it is', () => {
  const day = Date.parse('2026-11-21T10:00:00Z');
  assert.equal(catalogAge('2026-11-21', day), '2026-11-21, today');
  assert.equal(catalogAge('2026-11-20', day), '2026-11-20, 1 day ago');
  assert.equal(catalogAge('2026-10-11', day), '2026-10-11, 41 days ago');
  assert.equal(catalogAge('2026-12-01', day), '2026-12-01');
  assert.equal(catalogAge('2026-11-21'), '2026-11-21');
  assert.equal(catalogAge(null, day), null);
  assert.equal(parseIndex('{"schema":1,"issued":"2026-13-45T00:00:00Z","packages":[]}').issued, null);
  assert.equal(parseIndex('{"schema":1,"issued":"<b>","packages":[]}').issued, null);
});

test('an id with a lone surrogate is a bad entry; the other mods still list', () => {
  const base = schema2().packages[0];
  for (const bad of ['a.\uD800', 'a.\uDC00b', '\uDBFF']) {
    const r = parseIndex(withPackages([{ ...base, id: bad }, base]));
    assert.deepEqual(r.mods.map((m) => m.key), ['nuclearnightmare-community.markers'], JSON.stringify(bad));
    assert.equal(r.skipped, 1);
  }
  const ok = parseIndex(withPackages([{ ...base, id: 'a.\u{1F600}' }]));
  assert.equal(ok.mods.length, 1, 'a proper pair is fine');
});

test('ids are capped in UTF-16 units on both sides, so a listed astral id always finds its page', () => {
  const base = schema2().packages[0];
  const fits = 'a.' + '\u{1F600}'.repeat(63); // 128 units, 65 code points
  const over = 'b.' + '\u{1F600}'.repeat(64); // 130 units
  const r = parseIndex(withPackages([{ ...base, id: fits }, { ...base, id: over }]));
  assert.deepEqual(r.mods.map((m) => m.key), [fits]);
  assert.equal(r.skipped, 1);
  assert.equal(findMod(r.mods, fits), r.mods[0]);
  assert.equal(findMod(r.mods, decodeURIComponent(encodeURIComponent(fits))), r.mods[0]);
});

test('cleanText: a pre-sliced string keeps its ellipsis and never ends in half a surrogate pair', () => {
  // max 64 pre-slices at 64 * 8 + 64 = 576 units.
  assert.equal(cleanText('x' + '\u0000'.repeat(10000), 64), 'x…');
  const s = 'b' + '\u0000'.repeat(574) + '\u{1F600}' + 'z'.repeat(100); // the pair straddles unit 576
  const out = cleanText(s, 64);
  assert.equal(out, 'b…');
  assert.ok(!/[\uD800-\uDFFF]/.test(out));
  assert.equal(Array.from(cleanText('\u{1F600}'.repeat(100000), 64)).length, 64);
});

// spec-mod-manager-v2 story 10: the icon, per version; the site shows the newest version's.
const ICON_URL = 'https://github.com/NuclearNightmare-Community/markers/releases/download/v0.1.0/markers-0.1.0-icon.png';
const SHA = 'ab'.repeat(32);
const iconVer = (icon, version = '0.1.0') => ({ version, url: ORG_URL, icon });

test('iconUrl accepts only a checked icon object whose url is a .png release asset of the package repo under the org', () => {
  assert.equal(ICON_MAX_BYTES, 262144);
  assert.equal(iconUrl(pkg, iconVer({ url: ICON_URL, sha256: SHA, size: 1 })), ICON_URL);
  assert.equal(iconUrl(pkg, iconVer({ url: ICON_URL, sha256: SHA.toUpperCase(), size: 262144, extra: 'ignored' })), ICON_URL);
  const upper = ICON_URL.replace('-icon.png', '-icon.PNG');
  assert.equal(iconUrl(pkg, iconVer({ url: upper, sha256: SHA, size: 5 })), upper);
  const bad = {
    'no icon': undefined,
    'a string': ICON_URL,
    'an array': [ICON_URL],
    null: null,
    'no url': { sha256: SHA, size: 5 },
    'no sha256': { url: ICON_URL, size: 5 },
    'short sha256': { url: ICON_URL, sha256: 'abc', size: 5 },
    'sha256 not hex': { url: ICON_URL, sha256: 'g'.repeat(64), size: 5 },
    'no size': { url: ICON_URL, sha256: SHA },
    'size 0': { url: ICON_URL, sha256: SHA, size: 0 },
    'size over': { url: ICON_URL, sha256: SHA, size: 262145 },
    'size 1.5': { url: ICON_URL, sha256: SHA, size: 1.5 },
    'size string': { url: ICON_URL, sha256: SHA, size: '5' },
    jpg: { url: ICON_URL.replace('.png', '.jpg'), sha256: SHA, size: 5 },
    'other repo': { url: ICON_URL.replace('/markers/', '/other/'), sha256: SHA, size: 5 },
    'other owner': { url: ICON_URL.replace('NuclearNightmare-Community', 'someone'), sha256: SHA, size: 5 },
    'wrong tag': { url: ICON_URL.replace('/v0.1.0/', '/v0.0.9/'), sha256: SHA, size: 5 },
    'other host': { url: ICON_URL.replace('github.com', 'example.com'), sha256: SHA, size: 5 },
    http: { url: ICON_URL.replace('https:', 'http:'), sha256: SHA, size: 5 },
    query: { url: `${ICON_URL}?x=1`, sha256: SHA, size: 5 },
    fragment: { url: `${ICON_URL}#x`, sha256: SHA, size: 5 },
    'percent escape': { url: ICON_URL.replace('icon', 'ic%6Fn'), sha256: SHA, size: 5 },
    userinfo: { url: ICON_URL.replace('https://', 'https://a@'), sha256: SHA, size: 5 },
    'javascript url': { url: 'javascript:alert(1)//.png', sha256: SHA, size: 5 },
    'data url': { url: 'data:image/png;base64,AAAA', sha256: SHA, size: 5 },
    'a number': { url: 5, sha256: SHA, size: 5 },
  };
  for (const [k, icon] of Object.entries(bad)) assert.equal(iconUrl(pkg, iconVer(icon)), null, k);
  assert.equal(iconUrl({ repo: 'someone/markers' }, iconVer({ url: ICON_URL, sha256: SHA, size: 5 })), null, 'package outside the org');
  assert.equal(iconUrl(pkg, null), null);
  assert.equal(iconUrl(null, iconVer({ url: ICON_URL, sha256: SHA, size: 5 })), null);
  const getter = iconVer({ get url() { throw new Error('x'); }, sha256: SHA, size: 5 });
  assert.equal(iconUrl(pkg, getter), null, 'never throws');
});

test('the icon fixtures: ok-icon gives the newest version an icon in the org namespace; the bad ones none', () => {
  const ok = parseIndex(toOrg(dist('ok-icon')));
  assert.equal(ok.ok, true);
  assert.equal(ok.mods[0].newest.icon, ICON_URL);
  assert.equal(parseIndex(dist('ok-icon')).mods[0].newest.icon, null, 'outside the org: no icon');
  assert.equal(parseIndex(toOrg(dist('ok-schema2'))).mods[0].newest.icon, null, 'no icon field');
  for (const name of distNames.filter((n) => /^(invalid|url)-icon-/.test(n))) {
    const r = parseIndex(toOrg(dist(name)));
    assert.equal(r.ok, true, name);
    assert.equal(r.mods[0].newest.icon, null, name);
  }
});

test('the newest version (versions[0]) carries the icon shown; an older one keeps its own', () => {
  const base = schema2().packages[0];
  const v0 = base.versions[0];
  const v2 = { ...v0, version: '0.2.0', url: ORG_URL.replaceAll('0.1.0', '0.2.0') };
  const r = parseIndex(withPackages([{ ...base, versions: [v2, { ...v0, icon: { url: ICON_URL, sha256: SHA, size: 9 } }] }]));
  assert.equal(r.mods[0].newest.icon, null);
  assert.equal(r.mods[0].versions[1].icon, ICON_URL);
});
