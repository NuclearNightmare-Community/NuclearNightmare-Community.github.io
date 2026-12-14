import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { FIXTURES, ROOT, loadTerminal, vocab } from './helpers.mjs';

const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'";
// The mods page also loads the mods' icons: GitHub release assets and the host they redirect to (checked 2026-11-21).
const CSP_MODS = CSP.replace("img-src 'self';", "img-src 'self' https://github.com https://release-assets.githubusercontent.com;");
const CSP_OF = { 'index.html': CSP, 'mods/index.html': CSP_MODS, 'api/index.html': CSP, 'install/index.html': CSP, 'install/safety/index.html': CSP };
const PAGES = ['index.html', 'mods/index.html', 'api/index.html', 'install/index.html', 'install/safety/index.html'];
const NOTICE = 'A community-made project. Not affiliated with or endorsed by the developers of Nuclear Nightmare.';
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const scripts = readdirSync(join(ROOT, 'assets')).filter((f) => f.endsWith('.js'));

test('no HTML or code sinks in assets/*.js', () => {
  assert.deepEqual(scripts.sort(), ['api.js', 'catalog.js', 'mods.js', 'render.js', 'terminal.js']);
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
  for (const n of names) assert.ok(['data-look', 'data-theme', 'data-crt', 'data-fx', 'aria-pressed', 'hidden'].includes(n), n);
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
      // Our own repositories, and UE4SS's official one (the base pack ships it; user 2026-11-28).
      assert.ok(m[1].startsWith('https://github.com/NuclearNightmare-Community/') || m[1] === 'https://github.com/UE4SS-RE/RE-UE4SS', `${p}: off-site link ${m[1]}`);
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

const LOOK_SWITCH = '<div class="look-switch" id="look-switch" role="group" aria-labelledby="look-label" hidden><span class="look-label" id="look-label">Look</span>'
  + '<button type="button" class="look-btn" data-look="terminal" aria-pressed="true">Terminal</button>'
  + '<button type="button" class="look-btn" data-look="panel" aria-pressed="false">Panel</button></div>';
const UP = { 'index.html': '', 'mods/index.html': '../', 'api/index.html': '../', 'install/index.html': '../', 'install/safety/index.html': '../../' };
const FEEDBACK = 'https://github.com/NuclearNightmare-Community/NuclearNightmare-Community.github.io/issues';

test('every page: favicon, terminal.js in <head>, the skip link first, the tab bar in order with aria-current', () => {
  // The page itself is aria-current="page"; the safety page sits under INSTALL, so that tab marks the current section ("true").
  const current = { 'index.html': 'HOME', 'mods/index.html': 'MODS', 'api/index.html': 'API', 'install/index.html': 'INSTALL', 'install/safety/index.html': 'INSTALL' };
  const currentValue = { 'install/safety/index.html': 'true' };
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
    const tabs = [...nav.matchAll(/<a href="([^"]*)"(?: aria-current="(page|true)")?>([^<]*)<\/a>/g)].map((m) => ({ href: m[1], current: m[2], text: m[3] }));
    assert.deepEqual(tabs.map((t) => t.text), ['MODS', 'INSTALL', 'API', 'FEEDBACK', 'HOME'], `${p}: tab order`);
    assert.deepEqual(tabs.filter((t) => t.current).map((t) => [t.text, t.current]), [[current[p], currentValue[p] ?? 'page']], `${p}: aria-current`);
    const resolve = (href) => new URL(href, `https://x.test/${p}`).href;
    assert.equal(resolve(tabs[0].href), 'https://x.test/mods/');
    assert.equal(resolve(tabs[1].href), 'https://x.test/install/');
    assert.equal(resolve(tabs[2].href), 'https://x.test/api/');
    assert.equal(tabs[3].href, FEEDBACK);
    assert.equal(resolve(tabs[4].href), 'https://x.test/');
    const wordmark = body.match(/<a class="wordmark" href="([^"]*)">/);
    assert.ok(wordmark && resolve(wordmark[1]) === 'https://x.test/', `${p}: wordmark links home`);
    assert.ok(body.includes('<button type="button" class="theme-toggle" id="theme-toggle" aria-pressed="false" hidden>'), `${p}: theme button hidden until the script runs`);
    assert.ok(body.includes('<button type="button" class="theme-toggle crt-toggle" id="crt-toggle" aria-pressed="false" hidden>CRT FX</button>'), `${p}: CRT FX button hidden until the script shows it`);
    // The LOOK switch: exact markup, hidden until the script shows it, in the case panel before DAY MODE.
    const panel = body.match(/<div class="panel">([\s\S]*?)\n {2}<\/div>/)[1];
    const at = panel.indexOf(LOOK_SWITCH);
    assert.ok(at >= 0, `${p}: the LOOK switch markup`);
    assert.equal(body.split(LOOK_SWITCH).length, 2, `${p}: one LOOK switch`);
    assert.ok(at < panel.indexOf('id="theme-toggle"'), `${p}: LOOK before DAY MODE`);
    // Fonts: only Alumni Sans and Atkinson regular are preloaded, with crossorigin.
    const preloads = [...head.matchAll(/<link rel="preload"[^>]*>/g)].map((m) => m[0]);
    assert.deepEqual(preloads, [
      `<link rel="preload" href="${up}assets/fonts/alumni-sans-var.woff2" as="font" type="font/woff2" crossorigin>`,
      `<link rel="preload" href="${up}assets/fonts/atkinson-hyperlegible-regular.woff2" as="font" type="font/woff2" crossorigin>`,
    ], `${p}: font preloads`);
    assert.ok(!/data-look=|data-crt=/.test(html.replace(LOOK_SWITCH, '')), `${p}: no look or CRT state in the markup, so no JavaScript means Terminal`);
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

const EXE = 'https://github.com/NuclearNightmare-Community/base/releases/latest/download/Install-NNMods.exe';
const RELEASE = 'https://github.com/NuclearNightmare-Community/base/releases/latest';
// Visible text: tags dropped, the few entities the pages use decoded, whitespace collapsed.
const text = (html) => html.replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const main = (html) => html.match(/<main[^>]*>([\s\S]*)<\/main>/)[1];

test('the home page leads with the installer download, then the guide and the mods', () => {
  const html = read('index.html');
  const links = [...html.match(/<ul class="home-links">([\s\S]*?)<\/ul>/)[1].matchAll(/<a class="([^"]*)" href="([^"]*)">([^<]*)<\/a>/g)]
    .map((m) => ({ cls: m[1].split(' '), href: m[2], text: m[3] }));
  assert.deepEqual(links.map((l) => [l.href, l.text]), [[EXE, 'Download the installer'], ['install/', 'Install guide'], ['mods/', 'Browse the mods']]);
  assert.ok(links[0].cls.includes('btn') && links[0].cls.includes('solid'), 'the download is the solid button');
  const lede = text(html.match(/<p class="lede">([\s\S]*?)<\/p>/)[1]);
  for (const w of ['Install-NNMods.exe', 'UE4SS', 'Nucleus', 'Mod Manager', 'MANAGE MODS']) assert.ok(lede.includes(w), `lede: ${w}`);
  assert.ok(/code-signed/.test(html) && html.includes('href="install/safety/"'), 'the not-signed note links the guide and the safety page');
});

test('the install guide walks through the release flow in order, quoting the screens exactly', () => {
  const html = read('install/index.html');
  assert.ok(!/class="pending"/.test(html));
  const steps = [...html.matchAll(/<li class="step">\s*<p class="step-cmd" aria-hidden="true"><span>operator@facility:~\/install\$ <\/span>guide ([a-z-]+)<\/p>\s*<h2(?: id="[a-z-]+")?>([^<]*)<\/h2>/g)].map((m) => [m[1], m[2]]);
  // Three simple steps on top, each with a figure; everything else is a collapsed section below (user, 2026-12-13).
  assert.deepEqual(steps, [['download', '1. Download the installer'], ['run', '2. Run it'], ['start', '3. Start the game']]);
  assert.equal((html.match(/<li class="step">/g) ?? []).length, 3);
  for (const li of html.split('<li class="step">').slice(1, 4)) assert.ok(/<figure class="shot">/.test(li), 'each step has a figure');
  const more = [...html.matchAll(/<details class="more" id="([a-z-]+)">\s*<summary><span class="step-cmd" aria-hidden="true">operator@facility:~\/install\$ guide ([a-z-]+)<\/span> <span class="more-title">([^<]*)<\/span>/g)].map((m) => [m[1], m[2], m[3]]);
  assert.deepEqual(more, [
    ['add', 'add', 'Add a mod'], ['update', 'update', 'Update'], ['uninstall', 'remove', 'Uninstall or disable mods'],
    ['troubleshooting', 'help', 'Troubleshooting'], ['linux', 'linux', 'Linux and Steam Deck'],
  ]);
  // A figure is an image with a size and alt text from the site's own img/ folder, or a marked placeholder.
  for (const m of html.matchAll(/<img\b[^>]*>/g)) {
    assert.ok(/ src="img\/[a-z0-9-]+\.(png|webp)"/.test(m[0]) && / width="\d+"/.test(m[0]) && / height="\d+"/.test(m[0]) && / alt="[^"]+"/.test(m[0]), `img attributes: ${m[0]}`);
  }
  assert.ok(html.includes(`href="${EXE}"`) && html.includes(`href="${RELEASE}"`));
  const t = text(main(html));
  for (const phrase of [
    'Install UE4SS, Nucleus and Mod Manager into', 'Done. Start the game from Steam.', 'Windows protected your PC', 'More info', 'Run anyway',
    'Open File - Security Warning', 'MANAGE MODS', 'BROWSE', 'INSTALL', 'Changes apply after a restart.', 'RESTART NOW', 'QUIT GAME',
    'Updates', 'UPDATE', 'UNINSTALL', 'Uninstall', 'Uninstalled.', 'Run as administrator', 'ue4ss-backup-<date>\\', 'ue4ss-leftovers-<date>\\',
    '%LOCALAPPDATA%\\nn-mods-installer\\', 'Open log folder', 'The installer stopped unexpectedly.',
  ]) assert.ok(t.includes(phrase), `install guide: ${phrase}`);
  // The add step's order: MANAGE MODS, BROWSE, INSTALL, RESTART NOW.
  const add = text(html.match(/<details class="more" id="add">([\s\S]*?)<\/details>/)[1]);
  const at = ['MANAGE MODS', 'BROWSE', 'INSTALL', 'RESTART NOW'].map((w) => add.indexOf(w));
  assert.ok(at.every((i, k) => i >= 0 && (k === 0 || i > at[k - 1])), `add step order ${at}`);
  // The Linux and Steam Deck step: the script asset, the launcher, the launch option in both modes, the uninstall.
  const linux = text(html.match(/<details class="more" id="linux">([\s\S]*?)<\/details>/)[1]);
  for (const phrase of ['bash nn-mods-install.sh', '--install-launcher', 'Nuclear Nightmare Mods Installer', 'Gaming Mode', 'Desktop Mode', 'Launch Options',
    'WINEDLLOVERRIDES="dwmapi=n,b" %command%', '--uninstall', 'Flatpak', 'SD card']) assert.ok(linux.includes(phrase), `linux step: ${phrase}`);
  assert.ok(html.includes('href="https://github.com/NuclearNightmare-Community/base/releases/latest/download/nn-mods-install.sh"'));
  // Uninstall is by running the exe again, never by command line.
  assert.ok(!/-Uninstall/.test(html));
  assert.ok(html.includes('href="safety/"'));
});

test('the safety page explains the catalog, hashes and revocations, and shows every trusted key from verify.ps1', () => {
  const html = read('install/safety/index.html');
  const steps = [...html.matchAll(/<p class="step-cmd"><span aria-hidden="true">operator@facility:~\/install\$ <\/span>verify ([a-z-]+)<\/p>/g)].map((m) => m[1]);
  assert.deepEqual(steps, ['catalog', 'download', 'revoked', 'site', 'by-hand', 'keys']);
  assert.ok(html.includes('<span class="path" id="prompt" aria-hidden="true">operator@facility:~/install$ verify</span>'));
  const t = text(main(html));
  for (const phrase of [
    'Get-FileHash .\\Install-NNMods.exe -Algorithm SHA256', 'minisign -Vm index.json -P', 'minisign -Vm revoked.json -P',
    'Signature and comment signature verified', 'Revoked', 'UPDATE TO', 'UNINSTALL', 'does not verify catalog signatures', 'nuclearnightmare-community.base-installer',
  ]) assert.ok(t.includes(phrase), `safety page: ${phrase}`);
  assert.ok(html.includes('href="../../catalog/index.json"'), 'the catalog, same-origin');
  assert.ok(html.includes('href="../"'), 'links back to the install guide');
  const { keys } = JSON.parse(readFileSync(join(FIXTURES, 'keys.json'), 'utf8'));
  assert.deepEqual(keys.map((k) => k.role), ['release', 'backup', 'revoke']);
  const label = { release: 'Release key', backup: 'Backup release key', revoke: 'Revocation key' };
  const listed = [...html.match(/<dl class="keys">([\s\S]*?)<\/dl>/)[1].matchAll(/<dt>([^<]*)<span class="key-name">([^<]*)<\/span><\/dt>\s*<dd><code>([^<]*)<\/code><\/dd>/g)]
    .map((m) => ({ label: m[1].trim(), name: m[2], key: m[3] }));
  assert.deepEqual(listed, keys.map((k) => ({ label: label[k.role], name: k.name, key: k.key })));
  // The commands use the release and the revoke key.
  assert.ok(t.includes(`minisign -Vm index.json -P ${keys[0].key}`) && t.includes(`minisign -Vm revoked.json -P ${keys[2].key}`));
  assert.ok(t.includes(`minisign -Vm index.json -P ${keys[1].key}`), 'the backup-key fallback command');
  // Every key-shaped string on the page is one of the trusted keys.
  for (const m of html.matchAll(/\bRW[A-Za-z0-9+/]{40,}={0,2}/g)) assert.ok(keys.some((k) => k.key === m[0]), `unknown key ${m[0]}`);
});

test('no page hard-codes a version number', () => {
  for (const p of PAGES) assert.ok(!/\b\d+\.\d+\.\d+\b/.test(text(read(p))), `${p}: version number`);
});

test('the favicon is our own plain SVG', () => {
  const svg = read('assets/favicon.svg');
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(!/script|href|on[a-z]+=|foreignObject|<image|<text|font/i.test(svg));
});

// The site's only font files: Alumni Sans, Atkinson Hyperlegible and IBM Plex Mono, self-hosted with their SIL OFL 1.1
// licences (user 2026-11-28; Alumni Sans and Atkinson replace Saira, 2026-12-13).
const FONT_FILES = ['assets/fonts/OFL-Alumni-Sans.txt', 'assets/fonts/OFL-Atkinson-Hyperlegible.txt', 'assets/fonts/OFL-IBM-Plex-Mono.txt',
  'assets/fonts/alumni-sans-var.woff2', 'assets/fonts/atkinson-hyperlegible-bold.woff2', 'assets/fonts/atkinson-hyperlegible-regular.woff2',
  'assets/fonts/ibm-plex-mono-bold.woff2', 'assets/fonts/ibm-plex-mono-regular.woff2'];

// The install page's screenshots (user, 2026-12-13): the installer's own windows, the release page and a crop of the title
// menu, all taken in the test VM; the file names are fixed here so no other image slips in. TODO-user-shots.md lists the
// Windows dialogs the user still has to take.
const INSTALL_IMAGES = ['install/img/step1-download.png', 'install/img/step2-ask.png', 'install/img/step2-done.png', 'install/img/step3-title.png'];

test('the published files hold only our three fonts (with their licences) and no image but our SVGs and the install screenshots', () => {
  const walk = (dir) => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(`${dir}/${d.name}`) : [`${dir}/${d.name}`]));
  const files = ['index.html', ...walk('mods'), ...walk('install'), ...walk('api'), ...walk('assets')];
  assert.ok(files.includes('install/safety/index.html'));
  assert.deepEqual(files.filter((f) => f.startsWith('assets/fonts/')).sort(), FONT_FILES);
  assert.deepEqual(files.filter((f) => f.endsWith('.png')).sort(), INSTALL_IMAGES);
  for (const f of files.filter((x) => !x.startsWith('assets/fonts/') && !INSTALL_IMAGES.includes(x) && x !== 'install/img/TODO-user-shots.md' && x !== 'api/nucleus.json')) assert.ok(/\.(html|css|js|svg)$/.test(f), `unexpected published file ${f}`);
  assert.deepEqual(files.filter((f) => f.endsWith('.svg')).sort(), [
    'assets/favicon.svg', 'assets/scope/both.svg', 'assets/scope/client.svg', 'assets/scope/host-plus.svg', 'assets/scope/host.svg', 'assets/scope/unknown.svg',
  ]);
});
