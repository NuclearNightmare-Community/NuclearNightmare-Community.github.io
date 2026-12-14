// Local preview server: serves the published files (index.html, mods/, install/, api/, assets/) like GitHub Pages, and
// with --catalog <dir> serves <dir>/index.json at /catalog/index.json. Bound to 127.0.0.1 only.
//   node tools/serve.mjs [--catalog <dir>] [--port <n>]   (default port 8080; 0 picks a free one)
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const SITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLISHED = ['index.html', 'mods', 'install', 'api', 'assets'];
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

async function isFile(p) {
  try { return (await stat(p)).isFile(); } catch { return false; }
}
async function isDir(p) {
  try { return (await stat(p)).isDirectory(); } catch { return false; }
}

// The file for a URL path, a redirect for a directory without its slash, or null.
async function resolvePath(root, catalog, pathname) {
  if (pathname === '/catalog/index.json') return catalog ? { file: join(catalog, 'index.json') } : null;
  const segments = pathname.split('/').slice(1);
  if (segments.some((s) => s === '.' || s === '..' || s.includes('\\') || s.includes('\0'))) return null;
  if (pathname !== '/' && !PUBLISHED.includes(segments[0])) return null;
  const full = resolve(root, ...segments);
  if (full !== root && !full.startsWith(root + sep)) return null;
  if (pathname.endsWith('/')) return { file: join(full, 'index.html') };
  if (await isDir(full)) return { redirect: `${pathname}/` };
  return { file: full };
}

export function createSiteServer({ root = SITE_ROOT, catalog = null } = {}) {
  const rootAbs = resolve(root);
  const catalogAbs = catalog ? resolve(catalog) : null;
  return createServer(async (req, res) => {
    const send = (code, body, type = 'text/plain; charset=utf-8', extra = {}) => {
      res.writeHead(code, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache', ...extra });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'Method not allowed\n');
      let pathname;
      try {
        pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
      } catch {
        return send(400, 'Bad request\n');
      }
      const hit = await resolvePath(rootAbs, catalogAbs, pathname);
      if (hit && hit.redirect) return send(301, '', 'text/plain; charset=utf-8', { Location: hit.redirect });
      if (!hit || !(await isFile(hit.file))) return send(404, 'Not found\n');
      const type = TYPES[extname(hit.file).toLowerCase()] ?? 'application/octet-stream';
      return send(200, await readFile(hit.file), type);
    } catch {
      return send(500, 'Server error\n');
    }
  });
}

function parseArgs(argv) {
  const out = { catalog: null, port: 8080 };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--catalog') out.catalog = argv[++i];
    else if (argv[i] === '--port') out.port = Number(argv[++i]);
    else throw new Error(`unknown argument: ${argv[i]}`);
  }
  if (!Number.isInteger(out.port) || out.port < 0 || out.port > 65535) throw new Error('--port must be 0 to 65535');
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }
  const server = createSiteServer({ catalog: args.catalog });
  server.listen(args.port, '127.0.0.1', () => {
    const { port } = server.address();
    console.log(`serving ${SITE_ROOT} at http://127.0.0.1:${port}/`);
    console.log(args.catalog ? `catalog: ${resolve(args.catalog, 'index.json')} at /catalog/index.json` : 'no --catalog: /catalog/index.json is 404');
  });
}
