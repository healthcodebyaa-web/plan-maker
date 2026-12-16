/*
 * Única función de Vercel. vercel.json reescribe /api/(.*) hacia aquí con ?route=$1
 * y lib/app.mjs resuelve la ruta. Variables: BOWL_PASSWORD_HASH, SESSION_SECRET, GESTION_TOKEN, DATABASE_URL.
 */
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {handle} from '../lib/app.mjs';
import {createNeonStore} from '../lib/store-neon.mjs';

let store, rawCatalog;
function deps() {
  store ??= createNeonStore(process.env.DATABASE_URL);
  rawCatalog ??= JSON.parse(readFileSync(join(process.cwd(), 'public', 'ingredientes.json'), 'utf8'));
  return {store, rawCatalog, env: process.env};
}

async function serve(request) {
  try {
    return await handle(request, deps());
  } catch (error) {
    console.error('[bowl-api] configuración', error);
    return Response.json({error: 'El servidor no está configurado. Revisa las variables de entorno en Vercel.', code: 'config'}, {status: 500});
  }
}

export const GET = serve;
export const POST = serve;
export const PUT = serve;
