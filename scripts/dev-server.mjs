/*
 * Servidor local para probar el bowl sin Vercel ni Neon: sirve public/ y la API con un almacén en memoria.
 * Uso: npm run dev   →  http://127.0.0.1:3000  ·  clave: healthcode-dev
 * Los datos se pierden al cerrar. El menú de ejemplo usa coaches ficticios.
 */
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {join, normalize, extname} from 'node:path';
import {randomBytes} from 'node:crypto';
import {handle} from '../lib/app.mjs';
import {createMemoryStore} from '../lib/store-memory.mjs';
import {hashPassword} from '../lib/auth.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const PUBLIC = join(ROOT, 'public');
const PASSWORD = process.env.DEV_PASSWORD || 'healthcode-dev';
const TYPES = {'.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml'};
const config = JSON.parse(await readFile(join(ROOT, 'vercel.json'), 'utf8'));
const csp = config.headers[0].headers.find(header => header.key === 'Content-Security-Policy').value;

const env = {BOWL_PASSWORD_HASH: await hashPassword(PASSWORD), SESSION_SECRET: randomBytes(32).toString('hex'),
  GESTION_TOKEN: process.env.GESTION_TOKEN || 'dev-gestion-token-0123456789abcdef0123', COOKIE_INSECURE: '1'};
const store = createMemoryStore();
await store.insertMenu(JSON.parse(await readFile(join(ROOT, 'scripts', 'menu-ejemplo.json'), 'utf8')));

async function toRequest(req, base) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  return new Request(new URL(req.url, base), {method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body});
}

const server = createServer(async (req, res) => {
  const base = `http://${req.headers.host}`;
  const url = new URL(req.url, base);
  res.setHeader('Content-Security-Policy', csp);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  try {
    if (url.pathname.startsWith('/api/')) {
      const rawCatalog = JSON.parse(await readFile(join(PUBLIC, 'ingredientes.json'), 'utf8'));
      const response = await handle(await toRequest(req, base), {store, env, rawCatalog});
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
      return;
    }
    const path = normalize(join(PUBLIC, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname)));
    if (!path.startsWith(PUBLIC)) { res.writeHead(403).end(); return; }
    const data = await readFile(path);
    res.writeHead(200, {'Content-Type': TYPES[extname(path)] || 'application/octet-stream', 'Cache-Control': 'no-store'});
    res.end(data);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'EISDIR') { res.writeHead(404).end('No encontrado'); return; }
    console.error(error);
    res.writeHead(500).end('Error');
  }
});

const port = Number(process.env.PORT || 3000);
server.listen(port, '127.0.0.1', () => {
  console.log(`\n  Bowl web (local) · http://127.0.0.1:${server.address().port}\n  Clave: ${PASSWORD}\n  Token de Gestión: ${env.GESTION_TOKEN}\n  Datos en memoria: se pierden al cerrar (Control + C).\n`);
});
