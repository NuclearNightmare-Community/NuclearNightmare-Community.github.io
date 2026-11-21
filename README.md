# Nuclear Nightmare community mods site

The public site for the Nuclear Nightmare community mods, served by GitHub Pages at the root of
`https://nuclearnightmare-community.github.io/`. It is a community-made project, not affiliated with or endorsed by
the game's developers.

- `index.html`: what the mods are, with links to the mod list and the install guide.
- `mods/`: the mod list and each mod's page (`mods/?id=<id>`). The page reads the live signed catalog at
  `/catalog/index.json` (the `NuclearNightmare-Community/catalog` repo's Pages site) in the browser, so publishing a
  new catalog changes the list with no site deploy. It treats the catalog as untrusted input: text is shown as text
  only, sizes and counts are bounded, and only release assets of `NuclearNightmare-Community` repos are linked as
  downloads. The page doesn't check signatures; the mod manager and installer do.
- `install/`: the install guide (a placeholder for now).
- `assets/`: plain CSS and ES-module JavaScript. `catalog.js` holds every trust decision (no DOM), `render.js` builds
  the DOM with `createElement` and `textContent` only, and `mods.js` fetches and wires the page.

Plain static files: no build step, no dependencies, no third-party requests (each page sets a strict
Content-Security-Policy).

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
`tests/fixtures/` is a synced copy of the catalog format's verifier fixtures and vocabulary, written by
`tools/site/sync-fixtures.ps1` in the maintainers' workspace; don't edit it by hand. Hostile and over-long variants
are built in the test code.

## Publishing (maintainer, one time)

1. Create the public repo `NuclearNightmare-Community/NuclearNightmare-Community.github.io` (empty: no README,
   license or `.gitignore`).
2. Add it as `origin` and push `main`.
3. In the repo's Settings, Pages, set Source to "GitHub Actions".

After that, every push to `main` runs `.github/workflows/pages.yml`: the tests, then a deploy of `index.html`,
`mods/`, `install/` and `assets/` only. A failing test stops the deploy.

## License

MIT, see `LICENSE`.
