import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { createSiteServer } from '../tools/serve.mjs';
import { DIST } from './helpers.mjs';

async function withServer(fn) {
  const server = createSiteServer({ catalog: join(DIST, 'ok-schema2') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(base);
  } finally {
    await new Promise((r) => server.close(r));
  }
}

test('the preview server answers each page with the right content type', async () => {
  await withServer(async (base) => {
    const want = {
      '/': 'text/html',
      '/mods/': 'text/html',
      '/mods/?id=cawaltrip.markers': 'text/html',
      '/install/': 'text/html',
      '/api/': 'text/html',
      '/api/nucleus.json': 'application/json',
      '/assets/mods.js': 'text/javascript',
      '/assets/site.css': 'text/css',
      '/assets/scope/client.svg': 'image/svg+xml',
      '/catalog/index.json': 'application/json',
    };
    for (const [path, type] of Object.entries(want)) {
      const res = await fetch(base + path);
      assert.equal(res.status, 200, path);
      assert.ok(res.headers.get('content-type').startsWith(type), `${path}: ${res.headers.get('content-type')}`);
      await res.arrayBuffer();
    }
    const cat = await (await fetch(base + '/catalog/index.json')).json();
    assert.equal(cat.packages[0].id, 'cawaltrip.markers');
  });
});

test('the preview server serves only the published files', async () => {
  await withServer(async (base) => {
    for (const path of ['/tests/catalog.test.mjs', '/tools/serve.mjs', '/package.json', '/README.md', '/.git/config',
      '/assets/../package.json', '/assets/%2e%2e/package.json', '/assets/..%5cpackage.json', '/nope']) {
      const res = await fetch(base + path, { redirect: 'manual' });
      assert.ok([400, 404].includes(res.status), `${path}: ${res.status}`);
      await res.arrayBuffer();
    }
    const res = await fetch(base + '/mods', { redirect: 'manual' });
    assert.equal(res.status, 301);
    assert.equal(res.headers.get('location'), '/mods/');
  });
});
