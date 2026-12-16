/* Genera los valores para Vercel: BOWL_PASSWORD_HASH, SESSION_SECRET y GESTION_TOKEN.
 * Uso: npm run secrets  (pide la clave común sin mostrarla en pantalla ni guardarla en el historial). */
import {randomBytes} from 'node:crypto';
import {createInterface} from 'node:readline';
import {hashPassword} from '../lib/auth.mjs';

function ask(question) {
  return new Promise(resolve => {
    const rl = createInterface({input: process.stdin, output: process.stdout, terminal: true});
    rl._writeToOutput = text => { if (text.startsWith(question)) process.stdout.write(text); };
    rl.question(question, answer => { rl.close(); process.stdout.write('\n'); resolve(answer); });
  });
}

const password = await ask('Clave común del bowl (mínimo 8 caracteres): ');
const again = await ask('Repítela: ');
if (password !== again) { console.error('Las claves no coinciden.'); process.exit(1); }
const hash = await hashPassword(password);
console.log(`
Copia estos tres valores en Vercel → Settings → Environment Variables (Production y Preview):

BOWL_PASSWORD_HASH=${hash}
SESSION_SECRET=${randomBytes(32).toString('base64url')}
GESTION_TOKEN=${randomBytes(32).toString('base64url')}

Guarda GESTION_TOKEN también en Gestión (Configuración → Bowl web). No lo compartas con quien arma los bowls.
`);
