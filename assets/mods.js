// The mods page: fetches the live catalog, then shows the list (search and category filter) or, with ?id=, one mod.
// Everything is injected so tests can drive it with a fake document and fetch; it auto-runs only in a browser.
import { MAX_BYTES, catalogAge, findMod, parseIndex, search } from './catalog.js';
import { renderDetail, renderList, renderMessage, renderNotes } from './render.js';

export const CATALOG_URL = '/catalog/index.json';
export const TIMEOUT_MS = 15000;
// The tab bar's prompt path on a mod's page (the list page's path is in mods/index.html).
export const PROMPT_DETAIL = 'operator@facility:~/mods$ cat ';

class TooLarge extends Error {}

// The index text, or throws: TooLarge over MAX_BYTES (by Content-Length or by the streamed count), anything else
// for a network error, a timeout or a non-2xx status.
async function fetchIndex(fetchFn, timeoutMs) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      if (controller) controller.abort();
      reject(new Error('timeout'));
    }, timeoutMs);
  });
  const work = (async () => {
    const res = await fetchFn(CATALOG_URL, {
      cache: 'no-cache',
      credentials: 'omit',
      signal: controller ? controller.signal : undefined,
    });
    if (!res || !res.ok) throw new Error('status');
    const length = Number(res.headers && typeof res.headers.get === 'function' ? res.headers.get('content-length') : NaN);
    if (Number.isFinite(length) && length > MAX_BYTES) {
      if (controller) controller.abort();
      throw new TooLarge();
    }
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
          if (controller) controller.abort();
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
    return bytes;
  })();
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
    work.catch(() => {});
  }
}

// Loads the catalog: {ok: true, ...parseIndex} or {ok: false, reason}. Never throws.
export async function loadCatalog(fetchFn, timeoutMs = TIMEOUT_MS) {
  let bytes;
  try {
    bytes = await fetchIndex(fetchFn, timeoutMs);
  } catch (e) {
    return { ok: false, reason: e instanceof TooLarge ? 'too-large' : 'unreachable' };
  }
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  return parseIndex(text);
}

function byId(doc, id) {
  const e = doc.getElementById(id);
  if (!e) throw new Error(`missing #${id}`);
  return e;
}

// Runs the page. Returns {mode: 'list'|'detail', kind} where kind is the message shown (or 'list'/'detail').
export async function start({ doc, fetch: fetchFn, location, now, timeoutMs = TIMEOUT_MS }) {
  let ui;
  try {
    ui = {
      listView: byId(doc, 'list-view'),
      detailView: byId(doc, 'detail-view'),
      search: byId(doc, 'search'),
      category: byId(doc, 'category'),
      status: byId(doc, 'status'),
      list: byId(doc, 'mod-list'),
      notes: byId(doc, 'notes'),
      detail: byId(doc, 'detail'),
    };
  } catch {
    return { mode: 'none', kind: 'missing-elements' };
  }

  let id = null;
  try {
    const params = new URLSearchParams(location && typeof location.search === 'string' ? location.search : '');
    id = params.get('id');
  } catch {
    id = null;
  }
  const mode = id !== null ? 'detail' : 'list';
  ui.listView.hidden = mode !== 'list';
  ui.detailView.hidden = mode !== 'detail';
  const target = mode === 'list' ? ui.status : ui.detail;
  renderMessage(doc, target, 'loading');

  try {
    const result = await loadCatalog(fetchFn, timeoutMs);
    if (!result.ok) {
      ui.list.replaceChildren();
      renderMessage(doc, target, result.reason);
      return { mode, kind: result.reason };
    }

    if (mode === 'detail') {
      const mod = findMod(result.mods, id);
      if (!mod) {
        renderMessage(doc, ui.detail, 'unknown-id');
        return { mode, kind: 'unknown-id' };
      }
      const nowMs = typeof now === 'function' ? now() : undefined;
      renderDetail(doc, ui.detail, mod, catalogAge(result.issued, nowMs));
      if (typeof doc.title === 'string') doc.title = `${mod.displayName} · Nuclear Nightmare community mods`;
      const prompt = doc.getElementById('prompt');
      if (prompt) prompt.textContent = `${PROMPT_DETAIL}${mod.id}`;
      return { mode, kind: 'detail' };
    }

    renderNotes(doc, ui.notes, result);
    if (result.mods.length === 0) {
      ui.list.replaceChildren();
      renderMessage(doc, ui.status, 'empty');
      return { mode, kind: 'empty' };
    }
    const update = () => {
      try {
        const shown = search(result.mods, ui.search.value, ui.category.value);
        if (shown.length === 0) {
          ui.list.replaceChildren();
          renderMessage(doc, ui.status, 'no-match');
          return 'no-match';
        }
        renderList(doc, ui.list, shown);
        ui.status.replaceChildren();
        ui.status.textContent = shown.length === result.mods.length
          ? `${shown.length} ${shown.length === 1 ? 'mod' : 'mods'}`
          : `Showing ${shown.length} of ${result.mods.length} mods`;
        return 'list';
      } catch {
        ui.list.replaceChildren();
        renderMessage(doc, ui.status, 'malformed');
        return 'malformed';
      }
    };
    ui.search.addEventListener('input', update);
    ui.category.addEventListener('change', update);
    return { mode, kind: update() };
  } catch {
    try {
      ui.list.replaceChildren();
      renderMessage(doc, target, 'malformed');
    } catch { /* nothing more to show */ }
    return { mode, kind: 'malformed' };
  }
}

if (globalThis.document && typeof globalThis.fetch === 'function') {
  start({ doc: globalThis.document, fetch: globalThis.fetch.bind(globalThis), location: globalThis.location, now: Date.now });
}
