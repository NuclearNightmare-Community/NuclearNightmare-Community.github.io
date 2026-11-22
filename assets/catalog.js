// The catalog model: turns the untrusted index.json text into a bounded, cleaned view model.
// Pure: no DOM, no network. Every trust decision the site makes lives here, so it can be tested on its own.
// Format: spec-distribution-v0/index-format.md (schema 1 and 2). The page is not a trust gate (the manager is):
// it skips or truncates bad entries instead of refusing the whole index, and never claims to verify signatures.
// A mod's icon (spec-mod-manager-v2 story 10) isn't verified either: browsers can't read GitHub release assets from
// script (no CORS on the redirect), so its SHA-256 can't be checked here. The page shows it only through <img> (no
// script context), from a URL that passes the same rule as a download; a blocked or failed load leaves the letter tile.

export const ORG = 'NuclearNightmare-Community';
export const MAX_BYTES = 4 * 1024 * 1024; // the format's response limit
export const MAX_MODS = 500;
export const MAX_VERSIONS = 50;
export const MAX_SCHEMA = 2;
export const CAPS = Object.freeze({ name: 64, description: 280, id: 128, version: 32 });
export const ICON_MAX_BYTES = 262144; // $ModIconMaxBytes in tools/release/modid.ps1

// Scope keys ($ModScopes in tools/release/modid.ps1) plus 'unknown' for anything else. The icon is a site-owned
// file chosen from this fixed key set, never from index text.
export const SCOPES = Object.freeze({
  client: Object.freeze({ words: 'Just you', meaning: 'Works on its own, whether you host or join', icon: 'client.svg' }),
  host: Object.freeze({ words: 'Host only', meaning: "Only the host needs it; players who join don't", icon: 'host.svg' }),
  'host-plus': Object.freeze({ words: 'Host, players optional', meaning: 'The host needs it; players who have it get more', icon: 'host-plus.svg' }),
  both: Object.freeze({ words: 'Host and players', meaning: 'The host and every player need it', icon: 'both.svg' }),
  unknown: Object.freeze({ words: 'Unknown', meaning: "This mod doesn't say where it runs", icon: 'unknown.svg' }),
});
export const SCOPE_KEYS = Object.freeze(['client', 'host', 'host-plus', 'both']);

// Category ids and labels, exactly as spec-mod-manager-v2/categories.md (case-sensitive ids).
export const CATEGORIES = Object.freeze([
  ['gameplay', 'Gameplay'],
  ['content', 'Content'],
  ['visuals', 'Visuals'],
  ['audio', 'Audio'],
  ['ui', 'User Interface'],
  ['qol', 'Quality of Life'],
  ['tools', 'Utilities & Tools'],
  ['library', 'Libraries & Frameworks'],
  ['performance', 'Performance & Optimization'],
  ['multiplayer', 'Multiplayer & Networking'],
  ['localization', 'Localization'],
  ['overhaul', 'Overhauls'],
  ['bug-fixes', 'Bug Fixes'],
  ['maps', 'Maps'],
].map(([id, label]) => Object.freeze({ id, label })));
const CATEGORY_LABELS = new Map(CATEGORIES.map((c) => [c.id, c.label]));

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;
const REPO = /^([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100})$/;
const FILE = /^[A-Za-z0-9._-]{1,128}$/;
const DOWNLOAD = /^https:\/\/github\.com\/([^/?#@:%\\]+)\/([^/?#@:%\\]+)\/releases\/download\/v([^/?#@:%\\]+)\/([^/?#@:%\\]+)$/;
const SHA256 = /^[0-9a-fA-F]{64}$/;
const PNG = /\.png$/i;
// C0 and C1 controls, DEL, and the bidi controls (U+200E/F, U+202A-202E, U+2066-2069).
const STRIP = /[\u0000-\u001F\u007F-\u009F‎‏‪-‮⁦-⁩]/g;
// A lone (unpaired) surrogate: the string isn't well-formed UTF-16.
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})T/;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (o, k) => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);

export const isSemver = (v) => typeof v === 'string' && v.length <= 256 && SEMVER.test(v);

// Text for display: strips control and bidi-control characters and truncates by code point (never splitting a
// surrogate pair) to `max`, ending in '…' when cut. Anything that isn't a string becomes ''.
export function cleanText(value, max) {
  if (typeof value !== 'string') return '';
  // Only the first max+1 code points survive, so a huge string is cut first (each code point is <= 2 units;
  // stripped characters are single units, so keep a generous margin for them). The cut never leaves half a
  // surrogate pair, and a cut string always ends in '…'.
  const limit = max * 8 + 64;
  const cut = value.length > limit;
  let s = value;
  if (cut) {
    const end = /[\uD800-\uDBFF]/.test(value[limit - 1]) ? limit - 1 : limit;
    s = value.slice(0, end);
  }
  s = s.replace(STRIP, '').trim();
  const points = Array.from(s);
  if (points.length <= max && !cut) return s;
  return points.slice(0, Math.max(0, max - 1)).join('').trimEnd() + '…';
}

// 'owner/name' when `repo` is a valid GitHub repo name, else null.
function parseRepo(repo) {
  if (typeof repo !== 'string') return null;
  const m = REPO.exec(repo);
  if (!m || m[2] === '.' || m[2] === '..') return null;
  return { owner: m[1], name: m[2] };
}

export function repoUrl(repo) {
  return parseRepo(repo) ? `https://github.com/${repo}` : null;
}

export function releaseUrl(repo, version) {
  return parseRepo(repo) && isSemver(version) ? `https://github.com/${repo}/releases/tag/v${version}` : null;
}

// `raw` when it is a release asset of the package's own repo under the org, tagged v<version> (the version's), with a
// plain file name and nothing else (no userinfo, port, query, fragment or %-escape); else null.
function releaseAsset(pkg, ver, raw) {
  try {
    if (!isObject(pkg) || !isObject(ver)) return null;
    const repo = parseRepo(own(pkg, 'repo'));
    const version = own(ver, 'version');
    if (!repo || repo.owner.toLowerCase() !== ORG.toLowerCase() || !isSemver(version)) return null;
    if (typeof raw !== 'string' || raw.length > 2048) return null;
    const m = DOWNLOAD.exec(raw);
    if (!m) return null;
    const [, owner, name, tag, file] = m;
    if (owner.toLowerCase() !== ORG.toLowerCase() || name !== repo.name || tag !== version) return null;
    if (!FILE.test(file) || file === '.' || file === '..') return null;
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.hostname !== 'github.com' || u.username || u.password || u.port || u.search || u.hash) return null;
    const rebuilt = `https://github.com/${owner}/${name}/releases/download/v${version}/${file}`;
    return u.pathname === `/${owner}/${name}/releases/download/v${version}/${file}` && u.href === rebuilt ? rebuilt : null;
  } catch {
    return null;
  }
}

// The download link for one version (its url), or null: releaseAsset's rule.
export function downloadUrl(pkg, ver) {
  return isObject(ver) ? releaseAsset(pkg, ver, own(ver, 'url')) : null;
}

// The icon URL for one version, or null: an `icon` object with an integer size of 1 to ICON_MAX_BYTES and a 64-hex
// sha256, whose url passes releaseAsset's rule with a file ending .png (any case). The hash isn't checked (see top).
export function iconUrl(pkg, ver) {
  try {
    if (!isObject(ver)) return null;
    const icon = own(ver, 'icon');
    if (!isObject(icon)) return null;
    const size = own(icon, 'size');
    const sha = own(icon, 'sha256');
    if (!Number.isInteger(size) || size < 1 || size > ICON_MAX_BYTES) return null;
    if (typeof sha !== 'string' || !SHA256.test(sha)) return null;
    const url = releaseAsset(pkg, ver, own(icon, 'url'));
    return url && PNG.test(url) ? url : null;
  } catch {
    return null;
  }
}

function isoDay(value) {
  if (typeof value !== 'string') return null;
  const m = ISO_DATE.exec(value);
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  if (Number.isNaN(t)) return null;
  return new Date(t).toISOString().slice(0, 10) === `${m[1]}-${m[2]}-${m[3]}` ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

// "2026-11-21" or "2026-11-21, 3 days ago" when `nowMs` is given; null for a missing or malformed date.
export function catalogAge(issued, nowMs) {
  if (!issued) return null;
  if (typeof nowMs !== 'number' || !Number.isFinite(nowMs)) return issued;
  const days = Math.floor((nowMs - Date.parse(`${issued}T00:00:00Z`)) / 86400000);
  if (!Number.isFinite(days) || days < 0) return issued;
  if (days === 0) return `${issued}, today`;
  return `${issued}, ${days} ${days === 1 ? 'day' : 'days'} ago`;
}

function viewVersion(pkg, ver) {
  const scopeRaw = own(ver, 'scope');
  const scope = typeof scopeRaw === 'string' && SCOPE_KEYS.includes(scopeRaw) ? scopeRaw : 'unknown';
  const game = isObject(own(ver, 'game')) ? own(ver, 'game') : {};
  const version = own(ver, 'version');
  return {
    version: cleanText(version, CAPS.version),
    scope,
    gameVersion: cleanText(own(game, 'version'), CAPS.version),
    gameBuild: cleanText(own(game, 'build'), CAPS.version),
    published: isoDay(own(ver, 'published')),
    download: downloadUrl(pkg, ver),
    icon: iconUrl(pkg, ver),
    releaseNotes: releaseUrl(own(pkg, 'repo'), version),
  };
}

function viewCategories(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const out = [];
  for (let i = 0; i < value.length && i < 16 && out.length < 3; i++) {
    const id = value[i];
    if (typeof id === 'string' && CATEGORY_LABELS.has(id) && !seen.has(id)) {
      seen.add(id);
      out.push({ id, label: CATEGORY_LABELS.get(id) });
    }
  }
  return out;
}

// One package to a view model, or null when it is a bad entry (missing or wrongly typed id, name or versions).
function viewMod(pkg) {
  const id = own(pkg, 'id');
  const name = own(pkg, 'name');
  const versions = own(pkg, 'versions');
  // Measured in UTF-16 units, like findMod's cut of ?id=; a lone surrogate can't be put in a link.
  if (typeof id !== 'string' || id.length < 1 || id.length > CAPS.id || LONE_SURROGATE.test(id)) return null;
  if (typeof name !== 'string' || cleanText(name, CAPS.name) === '') return null;
  if (!Array.isArray(versions) || versions.length < 1) return null;
  if (!isObject(versions[0]) || typeof own(versions[0], 'version') !== 'string') return null;
  const shown = [];
  for (let i = 0; i < versions.length && shown.length < MAX_VERSIONS; i++) {
    const v = versions[i];
    if (isObject(v) && typeof own(v, 'version') === 'string') shown.push(viewVersion(pkg, v));
  }
  const total = versions.filter((v) => isObject(v) && typeof own(v, 'version') === 'string').length;
  const display = cleanText(own(pkg, 'displayName'), CAPS.name);
  const cleanName = cleanText(name, CAPS.name);
  const repo = own(pkg, 'repo');
  return {
    key: id.toLowerCase(),
    id: cleanText(id, CAPS.id),
    name: cleanName,
    displayName: display || cleanName,
    description: cleanText(own(pkg, 'description'), CAPS.description),
    categories: viewCategories(own(pkg, 'categories')),
    sourceUrl: repoUrl(repo),
    versions: shown,
    versionsOmitted: total - shown.length,
    newest: shown[0],
  };
}

// The index text to {ok: true, mods, skipped, truncated, issued} or {ok: false, reason}, where reason is
// 'too-large', 'malformed' or 'newer'. Never throws.
export function parseIndex(text) {
  try {
    if (typeof text !== 'string') return { ok: false, reason: 'malformed' };
    if (text.length > MAX_BYTES) return { ok: false, reason: 'too-large' };
    let root;
    try {
      root = JSON.parse(text);
    } catch {
      return { ok: false, reason: 'malformed' };
    }
    if (!isObject(root)) return { ok: false, reason: 'malformed' };
    const schema = own(root, 'schema');
    if (!Number.isInteger(schema) || schema < 1) return { ok: false, reason: 'malformed' };
    if (schema > MAX_SCHEMA) return { ok: false, reason: 'newer' };
    const packages = own(root, 'packages');
    if (!Array.isArray(packages)) return { ok: false, reason: 'malformed' };

    const mods = [];
    const ids = new Set();
    let skipped = 0;
    let truncated = 0;
    for (const pkg of packages) {
      if (!isObject(pkg)) { skipped++; continue; }
      const id = own(pkg, 'id');
      const key = typeof id === 'string' ? id.toLowerCase() : null;
      if (own(pkg, 'kind') !== 'mod') {
        if (key !== null) ids.add(key);
        continue;
      }
      const mod = key !== null && ids.has(key) ? null : viewMod(pkg);
      if (key !== null) ids.add(key);
      if (!mod) { skipped++; continue; }
      if (mods.length >= MAX_MODS) { truncated++; continue; }
      mods.push(mod);
    }
    return { ok: true, mods, skipped, truncated, issued: isoDay(own(root, 'issued')) };
  } catch {
    return { ok: false, reason: 'malformed' };
  }
}

// Mods whose display name, name, description or id contains `q` (case-insensitive) and, when `category` is set,
// that list that category anywhere.
export function search(mods, q, category) {
  if (!Array.isArray(mods)) return [];
  const needle = typeof q === 'string' ? q.slice(0, 200).trim().toLowerCase() : '';
  const cat = typeof category === 'string' && CATEGORY_LABELS.has(category) ? category : '';
  return mods.filter((m) => {
    if (cat && !m.categories.some((c) => c.id === cat)) return false;
    if (!needle) return true;
    return [m.displayName, m.name, m.description, m.id].some((s) => s.toLowerCase().includes(needle));
  });
}

// The mod for an untrusted ?id= value: capped at 128 characters, lowercased, compared to the lowercased ids.
export function findMod(mods, id) {
  if (!Array.isArray(mods) || typeof id !== 'string') return null;
  const key = id.slice(0, CAPS.id).toLowerCase();
  return mods.find((m) => m.key === key) ?? null;
}
