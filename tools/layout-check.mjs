// Layout and keyboard check in headless Edge (dev only, not published). Starts the preview server (serve.mjs) with a
// catalog, then drives Edge over the DevTools protocol:
// - layout: each page (home, list, detail, unknown id, api, api module, api keys (search opens the option table), install, safety) in both looks (Terminal,
//   Panel) and both themes, in an iframe of a harness page (headless Edge won't lay a window out narrower than about
//   492 px). Terminal runs store CRT FX on; Panel runs too, to prove nothing of it shows:
//   - phones, 390x780 and 360x640 (portrait), 740x360 (landscape) and 320x256 (400 % zoom on 1280x1024): the monitor
//     fills the frame and only its screen scrolls. Fails on horizontal overflow (page or screen), on any page
//     overflow or scroll, if the monitor or the panel strip lies outside the frame, if the screen is under 96 px tall,
//     if the slot or the case label is displayed, or if a tap at the centre of a visible control on the case or the
//     first tab doesn't reach it. Terminal: the glass effects (both pseudo-elements) must be drawn on the bezel.
//     Panel: no pseudo-element drawn on the screen or the bezel, no box shadow or radius on the monitor, CRT FX
//     hidden, and the controls on a sunken zone behind a divider. Saves <look>-<theme>-<w>x<h>-<page>-top.png,
//     scrolls the screen to its end and saves -scrolled.png: fails if the page scrolled, the bezel or the panel moved,
//     or a screen with more content than room didn't scroll.
//   - desktop, 1280x900 and 1280x600: the monitor fills the frame (at most 1080 px wide) and only its screen
//     scrolls; fails on horizontal overflow or any page scroll, and on the same look checks; saves
//     <look>-<theme>-1280-<page>-top.png and -scrolled.png (1280x600: -1280x600-).
//   - at every size, in both looks: both LOOK keys and DAY MODE (and CRT FX in Terminal) are shown, and no case key's
//     text overflows it or is clipped by the panel; once more at 1280x900 with the root font size at 20 px.
//   - fonts, per look: Alumni Sans 800, Atkinson Hyperlegible 400 and 700 and IBM Plex Mono 400 load.
//   - Terminal with CRT FX off, at 390x780 and 1280: no glass, no scanlines, no vignette, no glow (text-shadow).
//   - forced colours, per look at 390x780: the overlays are hidden and the current tab's marker has a size.
// - phone keys: on the safety page (a long page) at every phone size, the skip link after scrolling down, Tab to the
//   last control in the screen, and PageDown with focus in main each scroll the screen, never the page.
// - keyboard: on each page, in both looks and both themes, Tab through every control: the skip link comes first and
//   every focused control shows a solid outline of at least 2 px.
// - motion: in Terminal the boot types on the first home load of a session only, and a tab click plays the degauss
//   on the next page, both only without prefers-reduced-motion: reduce; in Panel neither ever plays.
// - console: any script error, CSP violation or other console error on any page.
// Exits 1 on any overflow, phone, keyboard, motion or console problem; 2 on a setup problem.
//   node tools/layout-check.mjs <out> [--catalog <dir>] [--edge <msedge.exe>]
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { SITE_ROOT, createSiteServer } from './serve.mjs';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PHONES = [[390, 780], [360, 640], [740, 360], [320, 256]];
const DESKTOP = 1280;
const DESKTOP_HEIGHTS = [900, 600];
const THEMES = ['green', 'amber'];
const LOOKS = ['terminal', 'panel'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseArgs(argv) {
  const out = { out: null, catalog: join(SITE_ROOT, 'tests', 'fixtures', 'dist', 'ok-schema2'), edge: process.env.NN_EDGE || EDGE };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--catalog') out.catalog = argv[++i];
    else if (argv[i] === '--edge') out.edge = argv[++i];
    else if (!out.out && !argv[i].startsWith('--')) out.out = argv[i];
    else throw new Error(`unknown argument: ${argv[i]}`);
  }
  if (!out.out) throw new Error('usage: node tools/layout-check.mjs <out> [--catalog <dir>] [--edge <msedge.exe>]');
  return out;
}

// The harness page: one iframe whose width the check sets. Served beside the site, same origin, never published.
const HARNESS = '<!doctype html><html><head><meta charset="utf-8"><title>layout harness</title><link rel="icon" href="data:,"></head>'
  + '<body style="margin:0;background:#777"><iframe id="f" title="page" style="display:block;border:0;width:390px;height:900px"></iframe></body></html>';

function startServer(catalog) {
  const site = createSiteServer({ catalog });
  const handle = site.listeners('request')[0];
  const server = createServer((req, res) => {
    if (req.url === '/__layout/harness.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(HARNESS);
      return;
    }
    handle(req, res);
  });
  return new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => ok(server));
  });
}

async function startEdge(exe, profile) {
  if (!existsSync(exe)) throw new Error(`Edge not found: ${exe} (use --edge)`);
  const proc = spawn(exe, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-sync', '--hide-scrollbars', '--window-size=1400,1000', 'about:blank',
  ], { stdio: 'ignore' });
  const portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 100; i++) {
    if (existsSync(portFile)) {
      const [port, path] = readFileSync(portFile, 'utf8').split(/\r?\n/);
      if (port && path) return { proc, url: `ws://127.0.0.1:${port}${path}` };
    }
    await sleep(100);
  }
  proc.kill();
  throw new Error('Edge did not open its DevTools port');
}

// A minimal DevTools protocol client over Node's built-in WebSocket (flat sessions).
function cdp(url) {
  const ws = new WebSocket(url);
  let id = 0;
  const pending = new Map();
  const handlers = [];
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { ok, fail } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) fail(new Error(`${msg.error.message}`));
      else ok(msg.result);
    } else if (msg.method) {
      for (const h of handlers) h(msg);
    }
  });
  const ready = new Promise((ok, fail) => {
    ws.addEventListener('open', ok, { once: true });
    ws.addEventListener('error', () => fail(new Error('DevTools connection failed')), { once: true });
  });
  return {
    ready,
    on: (h) => handlers.push(h),
    send(method, params = {}, sessionId) {
      const msg = { id: ++id, method, params };
      if (sessionId) msg.sessionId = sessionId;
      ws.send(JSON.stringify(msg));
      return new Promise((ok, fail) => pending.set(msg.id, { ok, fail }));
    },
    close: () => ws.close(),
  };
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    return 2;
  }
  let out;
  let PAGES;
  let server;
  try {
    out = resolve(args.out);
    mkdirSync(out, { recursive: true });
    const fixture = JSON.parse(readFileSync(join(args.catalog, 'index.json'), 'utf8'));
    const modId = fixture.packages.find((p) => p.kind === 'mod')?.id;
    PAGES = [
      ['home', '/'],
      ['list', '/mods/'],
      ...(modId ? [['detail', `/mods/?id=${encodeURIComponent(modId)}`]] : []),
      ['unknown-id', '/mods/?id=no.such-mod'],
      ['api', '/api/'],
      ['api-module', '/api/?m=nucleus.settings'],
      ['api-keys', '/api/?q=rowHeight'],
      ['install', '/install/'],
      ['safety', '/install/safety/'],
    ];
    server = await startServer(args.catalog);
  } catch (e) {
    console.error(`setup: ${e.message}`);
    return 2;
  }
  const origin = `http://127.0.0.1:${server.address().port}`;
  const profile = mkdtempSync(join(tmpdir(), 'nn-layout-'));
  let edge;
  let client;
  const problems = [];
  try {
    edge = await startEdge(args.edge, profile);
    client = cdp(edge.url);
    await client.ready;
    const { targetId } = await client.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await client.send('Target.attachToTarget', { targetId, flatten: true });
    const send = (m, p) => client.send(m, p, sessionId);
    let where = 'start';
    client.on((msg) => {
      if (msg.sessionId !== sessionId) return;
      if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params.exceptionDetails;
        problems.push(`console: ${where}: script error: ${d.exception?.description ?? d.text}`);
      } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
        problems.push(`console: ${where}: ${msg.params.entry.source}: ${msg.params.entry.text} ${msg.params.entry.url ?? ''}`);
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        problems.push(`console: ${where}: console.error: ${msg.params.args.map((a) => a.value ?? a.description).join(' ')}`);
      }
    });
    await send('Runtime.enable');
    await send('Log.enable');
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
    const evaluate = async (expression) => {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(`evaluate failed: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
      return r.result.value;
    };
    const navigate = async (url) => {
      const loaded = new Promise((ok) => client.on((m) => { if (m.sessionId === sessionId && m.method === 'Page.loadEventFired') ok(); }));
      await send('Page.navigate', { url });
      await loaded;
    };
    // Waits until the mods page has replaced its loading message (or 5 s pass).
    const settle = (doc) => `(async () => { for (let i = 0; i < 50; i++) { const s = ${doc}.getElementById('status'), d = ${doc}.getElementById('detail');
      const t = (s ? s.textContent : '') + (d ? d.textContent : ''); if (!/Loading/.test(t)) break; await new Promise(r => setTimeout(r, 100)); }
      await new Promise(r => setTimeout(r, 150)); })()`;

    // ---- Layout: screenshots in a frame, reduced motion so they are stable.
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await navigate(`${origin}/__layout/harness.html`);
    const frame = `document.getElementById('f')`;
    const loadFrame = async (theme, width, height, path, look = 'terminal', crt = 'on') => {
      await evaluate(`localStorage.setItem('nn-site-theme', ${JSON.stringify(theme)}); localStorage.setItem('nn-site-look', ${JSON.stringify(look)});
        localStorage.setItem('nn-site-crt', ${JSON.stringify(crt)}); sessionStorage.setItem('nn-site-booted', '1'); true`);
      await evaluate(`(async () => { const f = ${frame}; f.style.width = '${width}px'; f.style.height = '${height}px';
        await new Promise((ok) => { f.addEventListener('load', ok, { once: true }); f.src = ${JSON.stringify(path)}; }); return true; })()`);
      await evaluate(settle(`${frame}.contentDocument`));
    };
    const shoot = async (file, width, height) => {
      const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } });
      writeFileSync(file, Buffer.from(shot.data, 'base64'));
    };
    // Scroll offsets of the frame's page (window, html and body, which can each scroll programmatically).
    const PAGE_SCROLL = `(w.scrollX + w.scrollY + e.scrollLeft + e.scrollTop + b.scrollLeft + b.scrollTop)`;
    // The look's state inside the frame: which pseudo-elements draw, the monitor's and the screen's shadows, CRT FX
    // and the panel zone's face and rule (colours resolved through a probe element).
    const LOOK_STATE = `(() => { const w = ${frame}.contentWindow, d = w.document, q = (s) => d.querySelector(s);
      const cs = (el, p) => w.getComputedStyle(el, p);
      const probe = (v) => { const x = d.createElement('i'); x.style.color = 'var(' + v + ')'; d.body.appendChild(x); const c = cs(x).color; x.remove(); return c; };
      const drawn = [];
      for (const s of ['.screen', '.bezel']) for (const p of ['::before', '::after']) { const st = cs(q(s), p); if (st.content !== 'none' && st.display !== 'none') drawn.push(s + p); }
      const scr = q('.screen'), mon = q('.monitor'), pan = q('.panel'), crt = q('#crt-toggle');
      return { drawn,
        glass: ['::before', '::after'].every((p) => cs(q('.bezel'), p).content !== 'none' && cs(q('.bezel'), p).display !== 'none' && cs(scr, p).display === 'none'),
        monShadow: cs(mon).boxShadow, monRadius: cs(mon).borderTopLeftRadius, scrShadow: cs(scr).boxShadow, scrText: cs(scr).textShadow,
        crtShown: !!crt && crt.getClientRects().length > 0,
        panelBg: cs(pan).backgroundColor, sunken: probe('--sunken'), divider: probe('--divider'),
        panelLeft: cs(pan).borderLeftWidth + ' ' + cs(pan).borderLeftStyle + ' ' + cs(pan).borderLeftColor,
        panelTop: cs(pan).borderTopWidth + ' ' + cs(pan).borderTopStyle + ' ' + cs(pan).borderTopColor,
        missing: ['#look-switch [data-look="terminal"]', '#look-switch [data-look="panel"]', '#theme-toggle', '#crt-toggle']
          .filter((s) => { const el = q(s); return !el || !el.getClientRects().length; }),
        keys: (() => { const pr = pan.getBoundingClientRect();
          return [...d.querySelectorAll('.panel .theme-toggle, .panel .look-btn')].filter((el) => el.getClientRects().length).flatMap((el) => {
            const r = el.getBoundingClientRect(), name = (el.textContent || '').trim(), out = [];
            if (el.scrollWidth > el.clientWidth) out.push(name + ' text overflows (' + el.scrollWidth + ' > ' + el.clientWidth + ')');
            if (r.left < pr.left - 0.5 || r.right > pr.right + 0.5 || r.top < pr.top - 0.5 || r.bottom > pr.bottom + 0.5) out.push(name + ' clipped by the panel');
            return out; }); })() };
    })()`;
    // Phone metrics inside the frame: page and screen overflow, page scroll, where the monitor, panel and bezel sit,
    // whether the slot or case label is displayed, and whether the glass effects are drawn on the bezel.
    const PHONE_STATE = `(() => { const w = ${frame}.contentWindow, d = w.document, e = d.documentElement, b = d.body;
      const q = (s) => d.querySelector(s);
      const r = (el) => { const x = el.getBoundingClientRect(); return { top: x.top, bottom: x.bottom, left: x.left, right: x.right }; };
      const shown = (s) => [...d.querySelectorAll(s)].some((el) => w.getComputedStyle(el).display !== 'none');
      const scr = q('.screen');
      return { theme: e.getAttribute('data-theme'), look: e.getAttribute('data-look'), vh: w.innerHeight, vw: w.innerWidth,
        sw: Math.max(e.scrollWidth, b.scrollWidth), cw: e.clientWidth, sh: Math.max(e.scrollHeight, b.scrollHeight), ch: e.clientHeight,
        pageScroll: ${PAGE_SCROLL},
        scrSW: scr.scrollWidth, scrCW: scr.clientWidth, scrSH: scr.scrollHeight, scrCH: scr.clientHeight, scrTop: scr.scrollTop,
        monitor: r(q('.monitor')), panel: r(q('.panel')), bezel: r(q('.bezel')),
        deco: shown('.slot, .case-label'),
        ...${LOOK_STATE},
        blocked: ['#tabs a', '#look-switch [data-look="terminal"]', '#look-switch [data-look="panel"]', '#theme-toggle', '#crt-toggle'].filter((s) => {
          const el = q(s); if (!el || !el.getClientRects().length) return false;
          // A control inside the screen is first scrolled into view by the screen alone (at 320x256 the tabs can sit
          // below it), then the screen goes back.
          const keep = scr.scrollTop;
          if (scr.contains(el)) { const er = el.getBoundingClientRect(), sr = scr.getBoundingClientRect(); scr.scrollTop += er.top - sr.top - (sr.height - er.height) / 2; }
          const x = el.getBoundingClientRect(); const hit = d.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2);
          scr.scrollTop = keep; return !hit || !el.contains(hit); }) };
    })()`;
    // The look's own checks, as problems: Terminal draws the glass on the bezel; Panel draws no effect, no monitor
    // shadow or radius, hides CRT FX, and puts the controls on a sunken zone behind a divider.
    const lookProblems = (s, look, wide) => {
      const bad = [];
      if (s.look !== look) bad.push(`data-look is ${s.look}`);
      const required = s.missing.filter((m) => look === 'terminal' || m !== '#crt-toggle');
      if (required.length) bad.push(`not shown: ${required.join(', ')}`);
      if (s.keys.length) bad.push(`case keys: ${s.keys.join('; ')}`);
      if (look === 'terminal') {
        if (!s.glass) bad.push('the glass effects are not drawn on the bezel');
        if (!s.crtShown) bad.push('CRT FX is hidden');
      } else {
        if (s.drawn.length) bad.push(`pseudo-elements drawn: ${s.drawn.join(', ')}`);
        if (s.monShadow !== 'none' || s.monRadius !== '0px') bad.push(`monitor box-shadow ${s.monShadow}, radius ${s.monRadius}`);
        if (s.scrShadow !== 'none' || s.scrText !== 'none') bad.push(`screen box-shadow ${s.scrShadow}, text-shadow ${s.scrText}`);
        if (s.crtShown) bad.push('CRT FX is shown');
        if (s.panelBg !== s.sunken) bad.push(`panel zone ${s.panelBg}, not sunken ${s.sunken}`);
        const rule = wide ? s.panelLeft : s.panelTop;
        if (rule !== `1px solid ${s.divider}`) bad.push(`panel zone ${wide ? 'left' : 'top'} border ${rule}, not a 1px ${s.divider} divider`);
      }
      return bad;
    };
    for (const look of LOOKS) for (const theme of THEMES) {
      // Phones: a fixed frame; the monitor fills it and only the screen scrolls. Shot at the top and scrolled to the end.
      for (const [width, height] of PHONES) {
        for (const [name, path] of PAGES) {
          where = `${look} ${theme} ${width}x${height} ${name}`;
          await loadFrame(theme, width, height, path, look);
          const top = await evaluate(PHONE_STATE);
          const bad = lookProblems(top, look, false);
          if (top.theme !== theme) bad.push(`data-theme is ${top.theme}`);
          if (top.sw > top.cw) bad.push(`page scrollWidth ${top.sw} > clientWidth ${top.cw}`);
          if (top.scrSW > top.scrCW) bad.push(`screen scrollWidth ${top.scrSW} > clientWidth ${top.scrCW}`);
          if (top.sh > top.ch) bad.push(`page scrollHeight ${top.sh} > clientHeight ${top.ch}`);
          if (top.pageScroll !== 0) bad.push(`page scrolled by ${top.pageScroll}`);
          for (const part of ['monitor', 'panel']) {
            const x = top[part];
            if (x.top < 0 || x.left < 0 || x.bottom > top.vh || x.right > top.vw) bad.push(`${part} outside the frame (${Math.round(x.top)}..${Math.round(x.bottom)} of ${top.vh})`);
          }
          if (top.vh - top.monitor.bottom > 12) bad.push(`monitor ends ${Math.round(top.vh - top.monitor.bottom)} px above the frame's bottom`);
          if (top.deco) bad.push('the slot or the case label is displayed');
          if (top.scrCH < 96) bad.push(`screen only ${top.scrCH} px tall`);
          if (top.blocked.length) bad.push(`a tap at the centre of ${top.blocked.join(', ')} doesn't reach it`);
          await sleep(100);
          await shoot(join(out, `${look}-${theme}-${width}x${height}-${name}-top.png`), width, height);
          await evaluate(`(() => { const s = ${frame}.contentDocument.querySelector('.screen'); s.scrollTop = s.scrollHeight; return true; })()`);
          await sleep(100);
          const end = await evaluate(PHONE_STATE);
          if (end.pageScroll !== 0) bad.push(`page scrolled by ${end.pageScroll} after scrolling the screen`);
          if (JSON.stringify(end.bezel) !== JSON.stringify(top.bezel) || JSON.stringify(end.panel) !== JSON.stringify(top.panel)) bad.push('the bezel or the panel moved when the screen scrolled');
          if (end.scrSH > end.scrCH && !(end.scrTop > 0)) bad.push(`screen content taller than the screen (${end.scrSH} > ${end.scrCH}) but it did not scroll`);
          await shoot(join(out, `${look}-${theme}-${width}x${height}-${name}-scrolled.png`), width, height);
          for (const b of bad) problems.push(`phone: ${where}: ${b}`);
          console.log(`${bad.length ? 'FAIL' : 'ok  '} ${where.padEnd(40)} screen ${top.scrCH} of ${top.scrSH} px, scrolled to ${end.scrTop}; page ${top.sh} of ${top.ch}`);
        }
      }
      // Desktop: like phones, the monitor fills the window (at most 1080 px wide) and only the screen scrolls.
      const width = DESKTOP;
      for (const height of DESKTOP_HEIGHTS) for (const [name, path] of PAGES) {
        const size = height === 900 ? `${width}` : `${width}x${height}`;
        where = `${look} ${theme} ${size}px ${name}`;
        await loadFrame(theme, width, height, path, look);
        const m = await evaluate(`(() => { const d = ${frame}.contentDocument; const e = d.documentElement, b = d.body;
          const s = d.querySelector('.screen'), mon = d.querySelector('.monitor');
          return { sw: Math.max(e.scrollWidth, b.scrollWidth), cw: e.clientWidth, sh: Math.max(e.scrollHeight, b.scrollHeight), ch: e.clientHeight,
            theme: e.getAttribute('data-theme'), look: e.getAttribute('data-look'), monW: mon.getBoundingClientRect().width, scrSH: s.scrollHeight, scrCH: s.clientHeight,
            ov: getComputedStyle(s).overflowY, ...${LOOK_STATE} }; })()`);
        const bad = lookProblems(m, look, true);
        if (m.sw > m.cw) bad.push(`scrollWidth ${m.sw} > clientWidth ${m.cw}`);
        if (m.sh > m.ch) bad.push(`page scrollHeight ${m.sh} > clientHeight ${m.ch}`);
        if (m.monW > 1080.5) bad.push(`monitor ${m.monW} px wide, over 1080`);
        if (m.ov !== 'auto') bad.push(`screen overflow-y ${m.ov}, not auto`);
        if (m.theme !== theme) bad.push(`data-theme is ${m.theme}`);
        await shoot(join(out, `${look}-${theme}-${size}-${name}-top.png`), width, height);
        await evaluate(`(() => { const s = ${frame}.contentDocument.querySelector('.screen'); s.scrollTop = s.scrollHeight; return true; })()`);
        await sleep(100);
        await shoot(join(out, `${look}-${theme}-${size}-${name}-scrolled.png`), width, height);
        for (const b of bad) problems.push(`desktop: ${where}: ${b}`);
        console.log(`${bad.length ? 'FAIL' : 'ok  '} ${where.padEnd(40)} screen ${m.scrCH} of ${m.scrSH} px; page ${m.sh} of ${m.ch}; monitor ${Math.round(m.monW)} px`);
      }
    }

    // ---- A larger default font (root 20 px) at 1280x900, per look: the case keys grow with their text, unclipped.
    for (const look of LOOKS) {
      where = `${look} root-20px 1280x900 home`;
      await loadFrame('green', DESKTOP, 900, '/', look);
      await evaluate(`(async () => { ${frame}.contentDocument.documentElement.style.fontSize = '20px'; await new Promise((r) => setTimeout(r, 150)); return true; })()`);
      const s = await evaluate(LOOK_STATE);
      const bad = [];
      const required = s.missing.filter((m) => look === 'terminal' || m !== '#crt-toggle');
      if (required.length) bad.push(`not shown: ${required.join(', ')}`);
      if (s.keys.length) bad.push(`case keys: ${s.keys.join('; ')}`);
      await shoot(join(out, `${look}-green-1280-root20-home.png`), DESKTOP, 900);
      for (const b of bad) problems.push(`root 20px: ${where}: ${b}`);
      console.log(`${bad.length ? 'FAIL' : 'ok  '} ${where.padEnd(40)} keys ${s.keys.length ? s.keys.join('; ') : 'fit'}`);
    }

    // ---- Fonts, per look: every face the type roles use loads (document.fonts.load finds a face, then check is true).
    for (const look of LOOKS) {
      where = `${look} fonts 1280x900 home`;
      await loadFrame('green', DESKTOP, 900, '/', look);
      const fonts = await evaluate(`(async () => { const f = ${frame}.contentDocument.fonts; await f.ready; const out = {};
        for (const spec of ['800 16px "Alumni Sans"', '400 16px "Atkinson Hyperlegible"', '700 16px "Atkinson Hyperlegible"', '400 16px "IBM Plex Mono"']) {
          let faces = 0; try { faces = (await f.load(spec)).length; } catch { faces = -1; } out[spec] = faces > 0 && f.check(spec); }
        return out; })()`);
      const failed = Object.entries(fonts).filter(([, ok]) => !ok).map(([spec]) => spec);
      for (const spec of failed) problems.push(`fonts: ${where}: ${spec} did not load`);
      console.log(`${failed.length ? 'FAIL' : 'ok  '} ${where.padEnd(40)} ${Object.keys(fonts).length - failed.length} of ${Object.keys(fonts).length} faces loaded`);
    }

    // ---- Terminal with CRT FX off: no glass, scanlines, vignette or glow, on the screen or the bezel.
    for (const [width, height] of [[390, 780], [DESKTOP, 900]]) {
      where = `terminal crt-off ${width}x${height} home`;
      await loadFrame('green', width, height, '/', 'terminal', 'off');
      const s = await evaluate(LOOK_STATE);
      const crtAttr = await evaluate(`${frame}.contentDocument.documentElement.getAttribute('data-crt')`);
      const bad = [];
      if (crtAttr !== 'off') bad.push(`data-crt is ${crtAttr}`);
      if (s.drawn.length) bad.push(`pseudo-elements drawn: ${s.drawn.join(', ')}`);
      if (s.scrShadow !== 'none' || s.scrText !== 'none') bad.push(`screen box-shadow ${s.scrShadow}, text-shadow ${s.scrText}`);
      await shoot(join(out, `terminal-green-crt-off-${width}-home.png`), width, height);
      for (const b of bad) problems.push(`crt-off: ${where}: ${b}`);
      console.log(`${bad.length ? 'FAIL' : 'ok  '} ${where.padEnd(40)} effects drawn: ${s.drawn.join(', ') || 'none'}; text-shadow ${s.scrText}`);
    }

    // ---- Forced colours, per look: the overlays are hidden and the current tab's marker keeps a size.
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }, { name: 'forced-colors', value: 'active' }] });
    for (const look of LOOKS) {
      where = `forced-colors ${look} 390x780 home`;
      await loadFrame('green', 390, 780, '/', look);
      const f = await evaluate(`(() => { const w = ${frame}.contentWindow, d = w.document, b = d.querySelector('.bezel'), s = d.querySelector('.screen');
        const drawn = []; for (const [n, el] of [['bezel', b], ['screen', s]]) for (const p of ['::before', '::after']) {
          const st = w.getComputedStyle(el, p); if (st.content !== 'none' && st.display !== 'none') drawn.push(n + p); }
        const m = w.getComputedStyle(d.querySelector('#tabs a[aria-current]'), '::before');
        return { drawn, marker: { display: m.display, left: parseFloat(m.borderLeftWidth), top: parseFloat(m.borderTopWidth), color: m.borderLeftColor } }; })()`);
      const bad = [];
      if (f.drawn.length) bad.push(`overlays drawn: ${f.drawn.join(', ')}`);
      if (f.marker.display === 'none' || !(f.marker.left > 0 && f.marker.top > 0) || /rgba\(0, 0, 0, 0\)|transparent/.test(f.marker.color)) bad.push(`current-tab marker ${JSON.stringify(f.marker)}`);
      await shoot(join(out, `forced-${look}-390x780-home.png`), 390, 780);
      for (const b of bad) problems.push(`forced: ${where}: ${b}`);
      console.log(`${bad.length ? 'FAIL' : 'ok  '} ${where.padEnd(40)} overlays ${f.drawn.join(', ') || 'none'}; marker ${f.marker.left}x${f.marker.top * 2} ${f.marker.color}`);
    }
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }, { name: 'forced-colors', value: 'none' }] });

    // ---- Phone keys: on a long page (safety) at every phone size, the skip link, Tab to the last control and PageDown
    // scroll the screen, never the page.
    const press = async (key, code, vk, text) => {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, ...(text ? { text } : {}) });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk });
    };
    const LONG = PAGES.find(([n]) => n === 'safety') ?? PAGES[0];
    const SCROLL_STATE = `(() => { const w = ${frame}.contentWindow, d = w.document, e = d.documentElement, b = d.body, s = d.querySelector('.screen');
      const a = d.activeElement, sr = s.getBoundingClientRect(), ar = a ? a.getBoundingClientRect() : null;
      return { pageScroll: ${PAGE_SCROLL}, scrTop: s.scrollTop, max: s.scrollHeight - s.clientHeight, isLast: a === window.__last,
        active: a ? (a.id || a.tagName.toLowerCase() + ':' + (a.textContent || '').trim().slice(0, 30)) : null,
        inView: !!ar && ar.top >= sr.top - 1 && ar.bottom <= sr.bottom + 1, topInView: !!ar && ar.top >= sr.top - 1 && ar.top < sr.bottom }; })()`;
    for (const [width, height] of PHONES) {
      where = `phone keys ${width}x${height} ${LONG[0]}`;
      await loadFrame('green', width, height, LONG[1]);
      const bad = [];
      // The skip link, activated with Enter after the screen was scrolled to its end.
      await evaluate(`(() => { const w = ${frame}.contentWindow, d = w.document, s = d.querySelector('.screen'); s.scrollTop = s.scrollHeight;
        w.focus(); d.querySelector('.skip').focus({ preventScroll: true }); return true; })()`);
      const before = await evaluate(SCROLL_STATE);
      await press('Enter', 'Enter', 13, '\r');
      await sleep(400);
      const skip = await evaluate(SCROLL_STATE);
      if (!(before.max > 0)) bad.push(`the screen has nothing to scroll (${before.max} px)`);
      if (skip.active !== 'content' || !skip.topInView || !(skip.scrTop < before.scrTop) || skip.pageScroll !== 0) {
        bad.push(`skip link: focus ${skip.active}, top of main in view ${skip.topInView}, screen ${before.scrTop} -> ${skip.scrTop}, page ${skip.pageScroll}`);
      }
      // Tab from the second-last to the last control in the screen, with the screen at the top.
      await evaluate(`(() => { const d = ${frame}.contentDocument, s = d.querySelector('.screen'); s.scrollTop = 0;
        const all = [...s.querySelectorAll('a[href], button, input, select, textarea')].filter((el) => el.getClientRects().length);
        all[all.length - 2].focus({ preventScroll: true }); window.__last = all[all.length - 1]; return true; })()`);
      await press('Tab', 'Tab', 9);
      await sleep(300);
      const last = await evaluate(SCROLL_STATE);
      if (!last.isLast || !last.inView || !(last.scrTop > 0) || last.pageScroll !== 0) {
        bad.push(`Tab to the last control: reached it ${last.isLast} (${last.active}), in view ${last.inView}, screen ${last.scrTop}, page ${last.pageScroll}`);
      }
      // PageDown with focus in main and the screen at the top.
      await evaluate(`(() => { const d = ${frame}.contentDocument; d.querySelector('.screen').scrollTop = 0; d.getElementById('content').focus({ preventScroll: true }); return true; })()`);
      await press('PageDown', 'PageDown', 34);
      await sleep(600);
      const pd = await evaluate(SCROLL_STATE);
      if (!(pd.scrTop > 0) || pd.pageScroll !== 0) bad.push(`PageDown: screen ${pd.scrTop}, page ${pd.pageScroll}`);
      for (const b of bad) problems.push(`phone: ${where}: ${b}`);
      console.log(`${bad.length ? 'FAIL' : 'ok  '} ${where.padEnd(32)} skip link ${before.scrTop} -> ${skip.scrTop}; last control at ${last.scrTop}; PageDown to ${pd.scrTop}`);
    }

    // ---- Keyboard: top-level pages, motion allowed, Tab through every control.
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    const tab = async () => {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    };
    const focused = `(() => { const e = document.activeElement; if (!e || e === document.body) return null; const s = getComputedStyle(e);
      return { tag: e.tagName.toLowerCase(), cls: e.getAttribute('class') || '', text: (e.tagName === 'SELECT' || e.tagName === 'INPUT' ? e.id : (e.textContent || '').trim()).slice(0, 40),
        visible: e.matches(':focus-visible'), style: s.outlineStyle, width: parseFloat(s.outlineWidth) }; })()`;
    for (const look of LOOKS) for (const theme of THEMES) {
      await navigate(`${origin}/__layout/harness.html`);
      await evaluate(`localStorage.setItem('nn-site-theme', ${JSON.stringify(theme)}); localStorage.setItem('nn-site-look', ${JSON.stringify(look)}); true`);
      for (const [name, path] of PAGES) {
        where = `keyboard ${look} ${theme} ${name}`;
        await navigate(origin + path);
        await evaluate(settle('document'));
        const seen = [];
        for (let i = 0; i < 60; i++) {
          await tab();
          const f = await evaluate(focused);
          if (!f) break;
          const key = `${f.tag}.${f.cls}:${f.text}`;
          if (seen.length && key === seen[0]) break;
          seen.push(key);
          if (i === 0 && f.cls !== 'skip') problems.push(`keyboard: ${where}: first focus is ${key}, not the skip link`);
          if (!f.visible || f.style !== 'solid' || !(f.width >= 2)) problems.push(`keyboard: ${where}: ${key} has outline ${f.style} ${f.width}px (focus-visible ${f.visible})`);
        }
        console.log(`keyboard ${look.padEnd(8)} ${theme.padEnd(5)} ${name.padEnd(10)} ${seen.length} stops: ${seen.map((s) => s.split(':').pop() || s).join(' | ')}`);
      }
    }

    // ---- Motion: the boot types on the first home load only and the degauss follows a tab click, both only when
    // motion is allowed.
    for (const look of LOOKS) for (const motion of ['no-preference', 'reduce']) {
      where = `motion ${look} ${motion}`;
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: motion }] });
      await navigate(`${origin}/`);
      await evaluate(`sessionStorage.clear(); localStorage.removeItem('nn-site-crt'); localStorage.setItem('nn-site-look', ${JSON.stringify(look)}); true`);
      await navigate(`${origin}/`);
      const typing = await evaluate(`document.getElementById('boot-rest').textContent.length > 0`);
      await sleep(3500);
      const done = await evaluate(`document.getElementById('boot-rest').textContent === '' && document.getElementById('boot-text').textContent.split('\\n').length === 4`);
      await navigate(`${origin}/`);
      const again = await evaluate(`document.getElementById('boot-rest').textContent.length > 0`);
      const clicked = new Promise((ok) => client.on((m) => { if (m.sessionId === sessionId && m.method === 'Page.loadEventFired') ok(); }));
      await evaluate(`document.querySelector('#tabs a[href="install/"]').click(); true`);
      await clicked;
      const fx = await evaluate(`document.documentElement.getAttribute('data-fx')`);
      await sleep(600);
      const fxAfter = await evaluate(`document.documentElement.getAttribute('data-fx')`);
      const want = motion === 'no-preference' && look === 'terminal' ? { typing: true, fx: 'degauss' } : { typing: false, fx: null };
      const ok = typing === want.typing && done && again === false && fx === want.fx && fxAfter === null;
      if (!ok) problems.push(`motion: ${where}: typing ${typing}, complete ${done}, typed again ${again}, degauss ${fx} then ${fxAfter}`);
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${where.padEnd(32)} boot typed ${typing}, then complete ${done}, second home load typed ${again}; degauss ${fx} then ${fxAfter}`);
    }
  } catch (e) {
    console.error(`setup: ${e.message}`);
    return 2;
  } finally {
    // Browser.close ends every Edge process (killing the parent alone leaves its children holding connections).
    if (client) {
      await Promise.race([client.send('Browser.close').catch(() => {}), sleep(3000)]);
      try { client.close(); } catch { /* closed */ }
    }
    if (edge) {
      await Promise.race([new Promise((ok) => edge.proc.once('exit', ok)), sleep(3000)]);
      if (edge.proc.exitCode === null) edge.proc.kill();
    }
    server.closeAllConnections();
    server.close();
    await sleep(500);
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Edge may still hold it */ }
  }

  if (problems.length) {
    console.log(`\n${problems.length} problem(s):`);
    for (const p of problems) console.log(`  ${p}`);
    return 1;
  }
  console.log('\nlayout-check: no overflow, keyboard ok, motion ok, no console errors');
  return 0;
}

process.exit(await main());
