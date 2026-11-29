// DOM building for the mods page. Text from the index goes only through textContent; attributes are only
// href/class/aria-*, plus src/alt/width/height/loading/decoding/referrerpolicy on the icon's <img>, with values from
// catalog.js builders (src only from iconUrl) or the constants here.
import { SCOPES } from './catalog.js';

// The scope icon's class names, one per fixed SCOPES key. site.css draws each as a CSS mask in currentColor.
const SCOPE_KEYS_ALL = Object.freeze(Object.keys(SCOPES));

export const MESSAGES = Object.freeze({
  loading: 'Loading the mod catalog…',
  empty: 'No mods have been published yet.',
  unreachable: 'Unable to load the mod catalog. Please try again later.',
  'too-large': 'The mod catalog exceeds the supported size limit.',
  malformed: 'Unable to read the mod catalog.',
  newer: 'The catalog uses a newer format that this website does not support.',
  'no-match': 'No mods match your search or filters.',
  'unknown-id': 'This mod could not be found in the catalog.',
});

function el(doc, tag, className, text) {
  const e = doc.createElement(tag);
  if (className) e.setAttribute('class', className);
  if (text !== undefined && text !== null && text !== '') e.textContent = text;
  return e;
}

function link(doc, href, text, className) {
  const a = el(doc, 'a', className, text);
  a.setAttribute('href', href);
  return a;
}

function detailHref(mod) {
  return `?id=${encodeURIComponent(mod.key)}`;
}

function scopeLine(doc, key) {
  // The class comes from the fixed key list, never from the index text itself.
  const fixed = SCOPE_KEYS_ALL.find((k) => k === key) ?? 'unknown';
  const scope = SCOPES[fixed];
  const p = el(doc, 'p', 'scope');
  const icon = el(doc, 'span', `scope-icon scope-${fixed}`);
  icon.setAttribute('aria-hidden', 'true');
  p.appendChild(icon);
  p.appendChild(el(doc, 'span', 'scope-words', scope.words));
  p.appendChild(el(doc, 'span', 'scope-meaning', ` (${scope.meaning})`));
  return p;
}

// The mod's tile: the first code point of its display name, uppercased and cut to one code point (ß gives S), and over it the newest version's icon once
// that has loaded (iconUrl, a checked release asset). Decorative: the name is next to it. A failed load removes the
// image, so the letter shows. 64x64 in site.css whatever the image's own size.
function iconTile(doc, mod) {
  const tile = el(doc, 'span', 'icon-tile');
  tile.setAttribute('aria-hidden', 'true');
  const letter = el(doc, 'span', 'icon-letter', Array.from((Array.from(mod.displayName)[0] ?? '?').toUpperCase())[0]);
  tile.appendChild(letter);
  const src = mod.newest?.icon;
  if (src) {
    const img = el(doc, 'img', 'icon-img');
    img.setAttribute('alt', '');
    img.setAttribute('width', '64');
    img.setAttribute('height', '64');
    img.setAttribute('loading', 'lazy');
    img.setAttribute('decoding', 'async');
    img.setAttribute('referrerpolicy', 'no-referrer');
    img.addEventListener('load', () => tile.setAttribute('class', 'icon-tile loaded'));
    img.addEventListener('error', () => {
      tile.setAttribute('class', 'icon-tile');
      tile.replaceChildren(letter);
    });
    img.setAttribute('src', src);
    tile.appendChild(img);
  }
  return tile;
}

// The tile and the name heading side by side.
function head(doc, mod, heading) {
  const div = el(doc, 'div', 'mod-head');
  div.appendChild(iconTile(doc, mod));
  div.appendChild(heading);
  return div;
}

function categoryList(doc, mod) {
  const ul = el(doc, 'ul', 'categories');
  ul.setAttribute('aria-label', 'Categories');
  for (const c of mod.categories) ul.appendChild(el(doc, 'li', 'category', c.label));
  return ul;
}

function gameText(v) {
  if (!v.gameVersion && !v.gameBuild) return 'Unknown';
  if (!v.gameBuild) return v.gameVersion;
  return `${v.gameVersion || 'Unknown'} (build ${v.gameBuild})`;
}

function downloadCell(doc, v, label) {
  if (v.download) return link(doc, v.download, label, 'download');
  return el(doc, 'span', 'no-download', 'No download available');
}

// One row per mod: icon tile and display name (linking to its page), description, categories, scope, newest version,
// game version and build, download and source links.
export function renderList(doc, view, mods) {
  const ul = el(doc, 'ul', 'mod-list');
  for (const mod of mods) {
    const li = el(doc, 'li', 'mod');
    const h = el(doc, 'h2', 'mod-name');
    h.appendChild(link(doc, detailHref(mod), mod.displayName));
    li.appendChild(head(doc, mod, h));
    if (mod.description) li.appendChild(el(doc, 'p', 'description', mod.description));
    if (mod.categories.length) li.appendChild(categoryList(doc, mod));
    const v = mod.newest;
    li.appendChild(scopeLine(doc, v.scope));
    li.appendChild(el(doc, 'p', 'version', `Version ${v.version || 'unknown'} · Game version ${gameText(v)}`));
    const links = el(doc, 'p', 'links');
    links.appendChild(downloadCell(doc, v, `Download ${v.version}`));
    if (mod.sourceUrl) {
      links.appendChild(doc.createTextNode(' '));
      links.appendChild(link(doc, mod.sourceUrl, 'Source code', 'source'));
    }
    li.appendChild(links);
    ul.appendChild(li);
  }
  view.replaceChildren(ul);
}

// The mod's own page: everything in its row plus the id, the version history and the catalog date.
export function renderDetail(doc, view, mod, updated) {
  const article = el(doc, 'article', 'mod-detail');
  article.appendChild(link(doc, './', '← All mods', 'back'));
  article.appendChild(head(doc, mod, el(doc, 'h1', 'mod-name', mod.displayName)));
  article.appendChild(el(doc, 'p', 'mod-id', mod.id));
  if (mod.description) article.appendChild(el(doc, 'p', 'description', mod.description));
  if (mod.categories.length) article.appendChild(categoryList(doc, mod));
  const v = mod.newest;
  article.appendChild(scopeLine(doc, v.scope));
  article.appendChild(el(doc, 'p', 'version', `Latest version ${v.version || 'unknown'} · Game version ${gameText(v)}`));
  const links = el(doc, 'p', 'links');
  links.appendChild(downloadCell(doc, v, `Download ${v.version}`));
  if (mod.sourceUrl) {
    links.appendChild(doc.createTextNode(' '));
    links.appendChild(link(doc, mod.sourceUrl, 'Source code', 'source'));
  }
  article.appendChild(links);

  article.appendChild(el(doc, 'h2', null, 'Version history'));
  const table = el(doc, 'table', 'versions');
  const thead = doc.createElement('thead');
  const hr = doc.createElement('tr');
  for (const h of ['Version', 'Release date', 'Game version', 'Scope', 'Download', 'Release notes']) hr.appendChild(el(doc, 'th', null, h));
  thead.appendChild(hr);
  table.appendChild(thead);
  const tbody = doc.createElement('tbody');
  for (const ver of mod.versions) {
    const tr = doc.createElement('tr');
    tr.appendChild(el(doc, 'td', null, ver.version || 'unknown'));
    tr.appendChild(el(doc, 'td', null, ver.published || '—'));
    tr.appendChild(el(doc, 'td', null, gameText(ver)));
    tr.appendChild(el(doc, 'td', null, (SCOPES[ver.scope] ?? SCOPES.unknown).words));
    const dl = doc.createElement('td');
    dl.appendChild(downloadCell(doc, ver, 'Download'));
    tr.appendChild(dl);
    const rn = doc.createElement('td');
    if (ver.releaseNotes) rn.appendChild(link(doc, ver.releaseNotes, 'Release notes'));
    else rn.textContent = '—';
    tr.appendChild(rn);
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  const scroller = el(doc, 'div', 'versions-scroll');
  scroller.appendChild(table);
  article.appendChild(scroller);
  if (mod.versionsOmitted > 0) {
    article.appendChild(el(doc, 'p', 'note', `${mod.versionsOmitted} older ${mod.versionsOmitted === 1 ? 'version is' : 'versions are'} omitted.`));
  }
  if (updated) article.appendChild(el(doc, 'p', 'updated', `Catalog updated ${updated}`));
  view.replaceChildren(article);
}

// A fixed message by kind (MESSAGES); 'unknown-id' adds a link back to the list.
export function renderMessage(doc, view, kind) {
  const text = Object.prototype.hasOwnProperty.call(MESSAGES, kind) ? MESSAGES[kind] : MESSAGES.malformed;
  const p = el(doc, 'p', 'message', text);
  if (kind === 'unknown-id') {
    p.appendChild(doc.createTextNode(' '));
    p.appendChild(link(doc, './', 'Back to all mods'));
  }
  view.replaceChildren(p);
}

// The notes under a list: entries skipped as unreadable and mods beyond the shown maximum.
export function renderNotes(doc, view, result) {
  const parts = [];
  if (result.truncated > 0) {
    parts.push(el(doc, 'p', 'note', `The catalog display is limited to ${result.mods.length} mods. ${result.truncated} additional ${result.truncated === 1 ? 'mod is' : 'mods are'} not displayed.`));
  }
  if (result.skipped > 0) {
    parts.push(el(doc, 'p', 'note', `${result.skipped} unreadable catalog ${result.skipped === 1 ? 'entry was' : 'entries were'} skipped.`));
  }
  view.replaceChildren(...parts);
}
