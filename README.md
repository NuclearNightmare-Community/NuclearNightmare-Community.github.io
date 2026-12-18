# Nuclear Nightmare community mods site

The public site for the Nuclear Nightmare community mods, served by GitHub Pages at the root of
`https://nuclearnightmare-community.github.io/`. It is a community-made project, not affiliated with or endorsed by
the game's developers.

- `index.html`: what the mods are, with links to the mod list and the install guide.
- `mods/`: the mod list and each mod's page (`mods/?id=<id>`). The page reads the live signed catalog at
  `/catalog/index.json` (the `NuclearNightmare-Community/catalog` repo's Pages site) in the browser, so publishing a
  new catalog changes the list with no site deploy. It treats the catalog as untrusted input: text is shown as text
  only, sizes and counts are bounded, and only release assets of `NuclearNightmare-Community` repos are linked as
  downloads. The page doesn't check signatures; the mod manager and installer do. Each mod shows a 64x64 tile: the
  first letter of its name, or the newest version's icon (a `.png` release asset passing the same rule as a download)
  once that image has loaded. Browsers can't read GitHub release assets from script, so the page can't check the
  icon's SHA-256: it shows the image only through `<img>`, and `mods/index.html`'s CSP allows images from
  `github.com` and `release-assets.githubusercontent.com` (the asset redirect host) for it. A blocked or failed load
  leaves the letter.
- `api/`: the Nucleus API reference for mod authors, rendered by `assets/api.js` from `api/nucleus.json`, a committed
  export of the annotations in Nucleus's Lua (workspace `tools/api-docs/export.ps1 -Root mods/Nucleus/lua/pkg -Public
  mods/Nucleus/api.json -Out <file>` on Nucleus `main`; `tools/release/prepare.ps1` does this after each Nucleus release, from the release tag, as a local commit `API reference: Nucleus <version>` on `main` that the maintainer pushes; for a one-off, copy the output over `api/nucleus.json`). The
  file is read as untrusted data like the catalog: text only, lengths and counts bounded. Modules are listed beside
  the functions (`api/?m=<module>`), and the search box filters by module and function name or by the name of a key in an option table the function takes (`api/?q=rowHeight` opens that table). A parameter or return typed with an option table gets a native `<details>` list of its keys (type, optional, since, description; tables nested in keys, to three levels) from the export's `types`.
- `index.html` also carries the "Download the installer" button: the latest `Install-NNMods.exe` from the
  `base` repo's releases (`releases/latest/download/Install-NNMods.exe`; the asset name never changes, so no version
  is written anywhere on the site).
- `install/`: the install guide, a terminal walkthrough of the installer and the Mod Manager (download, run, add a
  mod, update, uninstall, common problems). Words seen on screen are quoted exactly as the installer and the Mod
  Manager show them.
- `install/safety/`: how downloads stay safe: the signed catalog, hashes, revocations, checking a download by hand,
  and the three trusted public keys. The keys come from `tests/fixtures/keys.json` (synced from the workspace's
  `verify.ps1`); `tests/sinks.test.mjs` fails until the page shows exactly those keys.
- `assets/`: plain CSS and JavaScript. `catalog.js` holds every trust decision (no DOM), `render.js` builds
  the DOM with `createElement` and `textContent` only, and `mods.js` fetches and wires the page (these three are ES
  modules). `site.css` is the whole look, `terminal.js` its small page script, `favicon.svg` our mark, and `scope/`
  the scope icons (Set A from the mod manager, as one-colour SVG masks).

## The look: Terminal and Panel

The site has two looks behind one **LOOK** switch on the case panel, so testers can compare them (the design
language's "Site look test"): **Terminal**, the default, puts each page on the screen of a drawn CRT monitor (a tab
bar with a prompt path, mods as folders, a mod's page as a file view); **Panel** is flat, built from Nucleus's roles:
a near-black (or, with DAY MODE, light grey) card on a backdrop, hairline rules, plates and one red accent, with no
monitor, bezel or screen effects. Both looks have the same pages, words, DOM and geometry: the controls sit beside
the screen on wide screens and in a strip under it on phones, and only the screen scrolls. In Panel the control panel
is a fixed zone on the `sunken` face behind a divider.

**Colours** are role tokens in `site.css` (`--panel`, `--surface`, `--plate`, `--sunken`, `--text`, `--strong`,
`--dim`, `--disabled`, `--divider`, `--control-frame`, `--accent`, `--accent-ink`, `--focus`, `--custom`, `--ok`,
`--warn`, `--error`, `--info`, `--separator` with `--separator-style`, `--backdrop`), set once per look and theme:
`:root` (Terminal green), `[data-theme="amber"]` (Terminal amber), `[data-look="panel"]` (Panel dark) and
`[data-look="panel"][data-theme="amber"]` (Panel day). Components read only roles; the skin (desk, monitor, bezel,
screen effects, case and keys) reads its own tokens. Spacing is the scale `--space-xs` to `--space-xxl` (4, 8, 12,
16, 24, 32 px); type is in rem. `tests/theme.test.mjs` checks, in all four combinations, every text role and status
ink at 4.5:1 (WCAG AA), the focus ring and control frames at 3:1, and disabled text at 3:1. It also checks the accent
(a fill, mark or underline) at 3:1 on every face in Panel, and `--divider` at 3:1 in Terminal, where the screen's rules
are its only borders. Panel's `--divider` and `--separator` are rules between zones and rows only, decorative and not
contrast-checked, as the design language says; every control there is framed in `--control-frame`. It also checks that
no readable text is under 14 px.

**Fonts.** Three self-hosted fonts in `assets/fonts/`, each with its SIL OFL 1.1 licence beside it, and no other:
Alumni Sans for headings, tabs, buttons and captions (`--font-display`, `--font-label`), Atkinson Hyperlegible for
running text (`--font-body`), IBM Plex Mono for code, commands, the prompt path and the boot text (`--font-mono`).
Plex Mono ships unmodified (only re-encoded to WOFF2), because its licence reserves the name "Plex" for unmodified
copies. Neither Alumni Sans's nor Atkinson Hyperlegible's licence names a Reserved Font Name, so both are subset:

| Shipped file | Source in `google/fonts`, at commit | Source SHA-256 | Shipped SHA-256 |
|---|---|---|---|
| `alumni-sans-var.woff2` | `ofl/alumnisans/AlumniSans[wght].ttf` at `9f8863f59281e444a6273b30fa23cbc59eac304d` | `9255d5201c7aba5bf1bde1e8521f0fee691f0588b83f40db228a5f9bbaacfbc4` | `2ba276a026565c2bfeb5eaf46e58809a274b69134a4e849995b3e8d1c34d7660` |
| `atkinson-hyperlegible-regular.woff2` | `ofl/atkinsonhyperlegible/AtkinsonHyperlegible-Regular.ttf` at `1b22086d13bdbbf5ec63d01a39a49246e4ac355f` | `7fb917c89019896d0b52ee84b7cbb3304c18cb90b19a62f5e32712bd23e97669` | `4631c4726ca61306a1724a9835b23bdd08003706de303d9db54aa152c974100d` |
| `atkinson-hyperlegible-bold.woff2` | `ofl/atkinsonhyperlegible/AtkinsonHyperlegible-Bold.ttf` at `1b22086d13bdbbf5ec63d01a39a49246e4ac355f` | `5a3b0c8cc8ca545155150b4512a1fa248298df121c50d6557e651e61fbdab92f` | `fd5fb13e78ca8fa3b3fb908fd63c6fc739bc38eb0f745ac90699e4bcf2a4669a` |

The commits are the latest to touch each file (`gh api "repos/google/fonts/commits?path=<file>&per_page=1"`), and
the files fetched from `https://raw.githubusercontent.com/google/fonts/<commit>/<file>` match the source hashes. Built
outside the repo with fontTools 4.69.1 and brotli 1.2.1: Alumni Sans's weight axis is first limited to 400-800, then
each file is cut to Latin and a few punctuation marks and arrows. The instancer stamps the build time into the font,
so `SOURCE_DATE_EPOCH` is fixed to make the Alumni Sans file reproducible (two builds gave the shipped hash):

```sh
export SOURCE_DATE_EPOCH=1765584000
R="uv run --with fonttools==4.69.1 --with brotli==1.2.1"
U="U+0000-00FF,U+2013-2014,U+2018-201D,U+2022,U+2026,U+2039-203A,U+2190-2193,U+2197"
$R fonttools varLib.instancer "AlumniSans[wght].ttf" wght=400:800 -o alumni-limited.ttf
$R pyftsubset alumni-limited.ttf --unicodes="$U" --layout-features='*' --flavor=woff2 --output-file=alumni-sans-var.woff2
$R pyftsubset AtkinsonHyperlegible-Regular.ttf --unicodes="$U" --layout-features='*' --flavor=woff2 --output-file=atkinson-hyperlegible-regular.woff2
$R pyftsubset AtkinsonHyperlegible-Bold.ttf --unicodes="$U" --layout-features='*' --flavor=woff2 --output-file=atkinson-hyperlegible-bold.woff2
```

Only Alumni Sans and Atkinson regular are preloaded (with `crossorigin`). The old system stacks stay as fallbacks.

- **The LOOK switch** (TERMINAL, PANEL) sits on the case panel before DAY MODE. The pressed key is inverted and
  carries the same marker as the current tab. The choice is stored in `localStorage` under `nn-site-look`
  (`terminal` or `panel`; anything else counts as Terminal) and is on `<html data-look>` before the first paint.
  Switching is live: to Panel turns the CRT effects off without storing that, completes a typing boot text and hides
  CRT FX; back to Terminal restores the stored (or default) CRT FX state and shows CRT FX again.
- **Themes.** DAY MODE switches either look to its day theme (Terminal amber, Panel light) and stores the choice in
  `localStorage` under `nn-site-theme` (`green` or `amber`; anything else counts as no choice).
- **CRT FX** (Terminal only): the scanlines, the vignette and the glow (text shadow), the home page's boot text typing
  once per tab session (`sessionStorage` `nn-site-booted`), a short degauss on the next page after a click on a
  MODS, INSTALL, API or HOME tab (`nn-site-degauss`), the screen's flicker and the cursor's blink. They are all drawn
  only under `data-crt="on"` on `<html>`, set from the CRT FX button (stored in `localStorage` `nn-site-crt`); until
  a visitor presses it, it follows the browser: off under `prefers-reduced-motion: reduce`, else on. CRT FX off
  leaves a plain phosphor screen. Panel never plays any of them, whatever is stored. Every CRT animation sits in the
  `crt-fx:start`/`crt-fx:end` section of `site.css`, and the UI transitions (hover fades) inside
  `prefers-reduced-motion: no-preference`; hover looks sit inside `@media (hover: hover)`, so a tap never leaves one
  stuck. `tests/theme.test.mjs` checks all three.
- **The current tab** is marked by shape as well as colour: a small triangle drawn in CSS (no glyph, nothing read
  aloud) and a 3 px underline; hover draws neither. Under forced colours the current tab, the pressed LOOK key and
  button hovers use `Highlight`/`HighlightText`.
- **Without JavaScript** every page shows Terminal green with no screen effects, the full boot text and working
  links; the LOOK, DAY MODE and CRT FX controls stay hidden. Only the mod list needs JavaScript. With storage blocked
  the controls still work for the current page.

Plain static files: no build step, no dependencies, no third-party scripts, styles or fonts (each page sets a strict
Content-Security-Policy; only the mods page loads images from GitHub, the mods' icons).

## Preview locally

Needs Node.js 22 or later (`npm test` relies on Node expanding `tests/*.test.mjs` itself on Windows).

```sh
node tools/serve.mjs --catalog tests/fixtures/dist/ok-schema2
```

Then open `http://127.0.0.1:8080/`. `--catalog <dir>` serves `<dir>/index.json` at `/catalog/index.json`; point it at
any folder holding an `index.json` (for example a checkout of the catalog repo). `--port <n>` picks another port. The
server listens on 127.0.0.1 only and serves just the published files.

## Tests

```sh
npm test            # or: node --test tests/*.test.mjs
```

The tests use only Node's built-in test runner and a small fake DOM (`tests/fakedom.mjs`). Everything under
`tests/fixtures/` is a synced copy of the catalog format's verifier fixtures, vocabulary and trusted public keys, written by
`tools/site/sync-fixtures.ps1` in the maintainers' workspace; don't edit it by hand. Hostile and over-long variants
are built in the test code.

### Layout check (Windows, Microsoft Edge)

```sh
node tools/layout-check.mjs <out-folder> [--catalog <dir>] [--edge <msedge.exe>]
```

Starts the preview server (by default with `tests/fixtures/dist/ok-schema2`) and drives headless Edge over the
DevTools protocol. Each page (home, list, detail, unknown id, API, an API module, install, safety) loads in both looks
and both themes in an iframe (headless Edge won't lay a window out narrower than about 492 px); Terminal runs store
CRT FX on:
- phone viewports 390x780 and 360x640 (portrait), 740x360 (landscape) and 320x256 (400 % zoom on 1280x1024), where
  the monitor fills the frame and only its screen scrolls. It fails on any horizontal overflow, any page scroll, a
  monitor or panel strip outside the frame, a screen under 96 px tall, or a control on the case (both LOOK keys
  included) or the first tab that a tap at its centre doesn't reach. Terminal must draw its glass effects on the
  bezel; Panel must draw no pseudo-element on the screen or the bezel and no shadow or radius on the monitor, hide CRT
  FX, and put the controls on a sunken zone behind a divider. It saves `<look>-<theme>-<w>x<h>-<page>-top.png`,
  scrolls the screen to its end and saves `-scrolled.png`. On the safety page, at every phone size, the skip link,
  Tab to the last control and PageDown must scroll the screen and never the page.
- 1280x900 and 1280x600 (a short wide window), with the same look checks; it fails on horizontal overflow or a page
  scroll and saves `<look>-<theme>-1280-<page>-top.png` (1280x600: `-1280x600-`) and `-scrolled.png`.
- At every size, in both looks: both LOOK keys and DAY MODE (and CRT FX in Terminal) must be shown, and no case key's
  text may overflow it or be clipped by the panel; once more at 1280x900 with the root font size at 20 px.
- Fonts, per look: Alumni Sans 800, Atkinson Hyperlegible 400 and 700 and IBM Plex Mono 400 must load.
- Terminal with CRT FX off, at 390x780 and 1280: no glass, scanlines, vignette or glow.
- Forced colours, per look: the overlays are hidden and the current tab's marker keeps a size.

All screenshots go to `<out-folder>`. It also tabs through every page in both looks and themes (the skip link must
come first, every focused control must show a solid ring of 2 px or more), checks the boot typing and the degauss
with and without reduced motion (and that Panel plays neither), and fails on any console error or CSP violation. Exit
code 0 means all passed, 1 a problem (listed at the end), 2 a setup failure. Dev only: it isn't published.

## Publishing (maintainer, one time)

1. Create the public repo `NuclearNightmare-Community/NuclearNightmare-Community.github.io` (empty: no README,
   license or `.gitignore`).
2. Add it as `origin` and push `main`.
3. In the repo's Settings, Pages, set Source to "GitHub Actions".

After that, every push to `main` runs `.github/workflows/pages.yml`: the tests, then a deploy of `index.html`,
`mods/`, `install/`, `api/` and `assets/` only. A failing test stops the deploy.

## License

MIT, see `LICENSE`.
