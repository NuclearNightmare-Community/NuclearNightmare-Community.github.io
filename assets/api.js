// The Nucleus API reference page: fetches api/nucleus.json (the export of the annotated Lua, committed with the site),
// then shows one module's functions or, with a search, the matching functions of every module. The file is treated as
// untrusted data: every string is cut to a length and goes only through textContent, hrefs are built from constants
// plus encodeURIComponent, classes are fixed. Everything is injected so tests can drive it with a fake document and
// fetch; it auto-runs only in a browser.

export const API_URL = '/api/nucleus.json';
export const TIMEOUT_MS = 15000;
export const MAX_BYTES = 2 * 1024 * 1024;
const MAX_MODULES = 500;
const MAX_FUNCTIONS = 2000;
const MAX_PARTS = 40;
const MAX_NAME = 120;
const MAX_TYPE = 300;
const MAX_TEXT = 4000;
export const PROMPT_MODULE = 'operator@facility:~/api$ cat ';

export const MESSAGES = Object.freeze({
  loading: 'Loading the API reference…',
  unreachable: 'Unable to load the API reference. Please try again later.',
  'too-large': 'The API reference exceeds the supported size limit.',
  malformed: 'Unable to read the API reference.',
  empty: 'The API reference has no modules yet.',
  'no-match': 'No functions match your search.',
  'unknown-module': 'This module could not be found in the API reference.',
});

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function parts(list) {
  return Array.isArray(list) ? list.filter(isObj).slice(0, MAX_PARTS).map((p) => ({
    name: str(p.name, MAX_NAME),
    type: str(p.type, MAX_TYPE),
    optional: p.optional === true,
    description: str(p.description, MAX_TEXT),
  })) : [];
}

// {ok: true, name, modules: [{module, description, functions: [{name, method, description, since, params, returns}]}]}
// or {ok: false, reason}. Never throws. Anything of the wrong type is dropped or emptied, not guessed.
export function parseApi(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (!isObj(data) || !Array.isArray(data.modules)) return { ok: false, reason: 'malformed' };
  const modules = [];
  let total = 0;
  for (const m of data.modules.slice(0, MAX_MODULES)) {
    if (!isObj(m) || typeof m.module !== 'string' || m.module === '') continue;
    const fns = [];
    for (const f of Array.isArray(m.functions) ? m.functions : []) {
      if (!isObj(f) || typeof f.name !== 'string' || f.name === '' || total >= MAX_FUNCTIONS) continue;
      total += 1;
      fns.push({
        name: str(f.name, MAX_NAME),
        method: f.method === true,
        description: str(f.description, MAX_TEXT),
        since: str(f.since, 40),
        params: parts(f.params),
        returns: parts(f.returns),
      });
    }
    modules.push({ module: str(m.module, MAX_NAME), description: str(m.description, MAX_TEXT), functions: fns });
  }
  if (modules.length === 0) return { ok: false, reason: 'empty' };
  return { ok: true, name: str(data.name, MAX_NAME), modules };
}

// `module.name(a, b?)` (`module:name(...)` for a method), then ` -> type name, ...` when it returns values.
export function signature(module, fn) {
  const args = fn.params.map((p) => `${p.name || '?'}${p.optional ? '?' : ''}`).join(', ');
  const rets = fn.returns.map((r) => (r.name ? `${r.type || '?'} ${r.name}` : r.type || '?')).join(', ');
  return `${module}${fn.method ? ':' : '.'}${fn.name}(${args})${rets ? ` -> ${rets}` : ''}`;
}

// Modules (with only their matching functions) for a query: every function whose module or name contains each
// word of the query, case-insensitive. An empty query keeps everything.
export function search(modules, query) {
  const words = String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  if (words.length === 0) return modules;
  const out = [];
  for (const m of modules) {
    const fns = m.functions.filter((f) => {
      const hay = `${m.module} ${f.name}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    if (fns.length) out.push({ ...m, functions: fns });
  }
  return out;
}

function el(doc, tag, className, text) {
  const e = doc.createElement(tag);
  if (className) e.setAttribute('class', className);
  if (text !== undefined && text !== null && text !== '') e.textContent = text;
  return e;
}

const moduleHref = (m) => `?m=${encodeURIComponent(m.module)}`;

// The side list: one link per module with its function count; the open module is aria-current.
export function renderModules(doc, view, modules, current) {
  const ul = el(doc, 'ul', 'api-modules');
  for (const m of modules) {
    const li = el(doc, 'li');
    const a = el(doc, 'a', 'api-module-link', m.module);
    a.setAttribute('href', moduleHref(m));
    if (m.module === current) a.setAttribute('aria-current', 'true');
    li.appendChild(a);
    li.appendChild(el(doc, 'span', 'api-count', ` ${m.functions.length}`));
    ul.appendChild(li);
  }
  view.replaceChildren(ul);
}

function paramList(doc, title, items, withOptional) {
  const dl = el(doc, 'dl', 'api-parts');
  dl.setAttribute('aria-label', title);
  for (const p of items) {
    const dt = el(doc, 'dt');
    dt.appendChild(el(doc, 'code', 'api-name', p.name || '?'));
    if (p.type) dt.appendChild(el(doc, 'span', 'api-type', ` ${p.type}`));
    if (withOptional && p.optional) dt.appendChild(el(doc, 'span', 'api-optional', ' optional'));
    dl.appendChild(dt);
    if (p.description) dl.appendChild(el(doc, 'dd', null, p.description));
  }
  return dl;
}

// One function: signature, since, description, parameters, returns. Absent parts are left out.
export function renderFunction(doc, module, fn) {
  const art = el(doc, 'article', 'api-fn');
  const h = el(doc, 'h3', 'api-sig');
  h.appendChild(el(doc, 'code', null, signature(module, fn)));
  art.appendChild(h);
  if (fn.since) art.appendChild(el(doc, 'p', 'api-since', `Since ${fn.since}`));
  if (fn.description) art.appendChild(el(doc, 'p', 'description', fn.description));
  if (fn.params.length) {
    art.appendChild(el(doc, 'h4', 'api-sub', 'Parameters'));
    art.appendChild(paramList(doc, 'Parameters', fn.params, true));
  }
  if (fn.returns.length) {
    art.appendChild(el(doc, 'h4', 'api-sub', 'Returns'));
    art.appendChild(paramList(doc, 'Returns', fn.returns, false));
  }
  return art;
}

// The main pane: for each module shown, its heading, description and functions.
export function renderFunctions(doc, view, modules) {
  const sections = [];
  for (const m of modules) {
    const sec = el(doc, 'section', 'api-section');
    sec.appendChild(el(doc, 'h2', 'api-module', m.module));
    if (m.description) sec.appendChild(el(doc, 'p', 'description', m.description));
    for (const f of m.functions) sec.appendChild(renderFunction(doc, m.module, f));
    sections.push(sec);
  }
  view.replaceChildren(...sections);
}

export function renderMessage(doc, view, kind) {
  view.replaceChildren(el(doc, 'p', 'message', MESSAGES[kind] ?? MESSAGES.malformed));
}

class TooLarge extends Error {}

async function fetchText(fetchFn, timeoutMs) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      if (controller) controller.abort();
      reject(new Error('timeout'));
    }, timeoutMs);
  });
  const work = (async () => {
    const res = await fetchFn(API_URL, { cache: 'no-cache', credentials: 'omit', signal: controller ? controller.signal : undefined });
    if (!res || !res.ok) throw new Error('status');
    const length = Number(res.headers && typeof res.headers.get === 'function' ? res.headers.get('content-length') : NaN);
    if (Number.isFinite(length) && length > MAX_BYTES) throw new TooLarge();
    let bytes;
    if (res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      const chunks = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_BYTES) {
          try { await reader.cancel(); } catch { /* already closed */ }
          throw new TooLarge();
        }
        chunks.push(value);
      }
      bytes = new Uint8Array(total);
      let at = 0;
      for (const c of chunks) { bytes.set(c, at); at += c.byteLength; }
    } else {
      bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.byteLength > MAX_BYTES) throw new TooLarge();
    }
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      return null;
    }
  })();
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
    work.catch(() => {});
  }
}

// Loads the reference: {ok: true, ...parseApi} or {ok: false, reason}. Never throws.
export async function loadApi(fetchFn, timeoutMs = TIMEOUT_MS) {
  let text;
  try {
    text = await fetchText(fetchFn, timeoutMs);
  } catch (e) {
    return { ok: false, reason: e instanceof TooLarge ? 'too-large' : 'unreachable' };
  }
  if (text === null) return { ok: false, reason: 'malformed' };
  return parseApi(text);
}

function byId(doc, id) {
  const e = doc.getElementById(id);
  if (!e) throw new Error(`missing #${id}`);
  return e;
}

// Runs the page. Returns {kind}: 'module' | 'search' | 'no-match' | 'unknown-module' | a load failure reason | 'missing-elements'.
export async function start({ doc, fetch: fetchFn, location, timeoutMs = TIMEOUT_MS }) {
  let ui;
  try {
    ui = { search: byId(doc, 'search'), status: byId(doc, 'status'), modules: byId(doc, 'modules'), functions: byId(doc, 'functions') };
  } catch {
    return { kind: 'missing-elements' };
  }
  let wanted = null;
  try {
    wanted = new URLSearchParams(location && typeof location.search === 'string' ? location.search : '').get('m');
  } catch {
    wanted = null;
  }
  renderMessage(doc, ui.status, 'loading');
  try {
    const result = await loadApi(fetchFn, timeoutMs);
    if (!result.ok) {
      renderMessage(doc, ui.status, result.reason);
      return { kind: result.reason };
    }
    const all = result.modules;
    const current = wanted === null ? all[0].module : wanted;
    const open = all.find((m) => m.module === current);
    if (open && wanted !== null) {
      const prompt = doc.getElementById('prompt');
      if (prompt) prompt.textContent = `${PROMPT_MODULE}${current}`;
      if (typeof doc.title === 'string') doc.title = `${current} · Nucleus API · Nuclear Nightmare community mods`;
    }
    const update = () => {
      try {
        const query = String(ui.search.value ?? '');
        if (query.trim() === '') {
          renderModules(doc, ui.modules, all, current);
          if (!open) {
            ui.functions.replaceChildren();
            renderMessage(doc, ui.status, 'unknown-module');
            return 'unknown-module';
          }
          renderFunctions(doc, ui.functions, [open]);
          const n = open.functions.length;
          ui.status.replaceChildren();
          ui.status.textContent = `${current}: ${n} ${n === 1 ? 'function' : 'functions'}`;
          return 'module';
        }
        const shown = search(all, query);
        renderModules(doc, ui.modules, shown, null);
        if (shown.length === 0) {
          ui.functions.replaceChildren();
          renderMessage(doc, ui.status, 'no-match');
          return 'no-match';
        }
        renderFunctions(doc, ui.functions, shown);
        const n = shown.reduce((a, m) => a + m.functions.length, 0);
        ui.status.replaceChildren();
        ui.status.textContent = `${n} matching ${n === 1 ? 'function' : 'functions'} in ${shown.length} ${shown.length === 1 ? 'module' : 'modules'}`;
        return 'search';
      } catch {
        ui.functions.replaceChildren();
        renderMessage(doc, ui.status, 'malformed');
        return 'malformed';
      }
    };
    ui.search.addEventListener('input', update);
    return { kind: update() };
  } catch {
    try { renderMessage(doc, ui.status, 'malformed'); } catch { /* nothing more to show */ }
    return { kind: 'malformed' };
  }
}

if (globalThis.document && typeof globalThis.fetch === 'function') {
  start({ doc: globalThis.document, fetch: globalThis.fetch.bind(globalThis), location: globalThis.location });
}
