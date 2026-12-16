/* Clave común, sesión firmada y token de Gestión. Solo node:crypto. */
import {createHmac, pbkdf2, randomBytes, timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';

const derive = promisify(pbkdf2);
export const SESSION_COOKIE = 'hc_session';
export const SESSION_SECONDS = 12 * 60 * 60;

function safeEqual(a, b) {
  const left = Buffer.from(String(a)), right = Buffer.from(String(b));
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Formato: pbkdf2_sha256$iteraciones$salHex$hashHex (el mismo del portal de coaches). */
export async function hashPassword(password, iterations = 310000) {
  if (typeof password !== 'string' || password.length < 8) throw new Error('La clave debe tener al menos 8 caracteres.');
  const salt = randomBytes(16);
  const key = await derive(password, salt, iterations, 32, 'sha256');
  return `pbkdf2_sha256$${iterations}$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') throw new Error('BOWL_PASSWORD_HASH no tiene el formato pbkdf2_sha256$iteraciones$sal$hash.');
  const iterations = Number(parts[1]), salt = Buffer.from(parts[2], 'hex'), expected = Buffer.from(parts[3], 'hex');
  if (!Number.isSafeInteger(iterations) || iterations < 100000 || salt.length < 16 || expected.length !== 32) {
    throw new Error('BOWL_PASSWORD_HASH no es válido (mínimo 100000 iteraciones, sal de 16 bytes y hash de 32 bytes).');
  }
  if (typeof password !== 'string' || !password || password.length > 200) return false;
  const actual = await derive(password, salt, iterations, 32, 'sha256');
  return timingSafeEqual(actual, expected);
}

function requireSecret(secret) {
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('SESSION_SECRET debe tener al menos 32 caracteres.');
  return secret;
}
function sign(payload, secret) { return createHmac('sha256', requireSecret(secret)).update(payload).digest('base64url'); }

export function createSession(name, secret, now = Date.now()) {
  const payload = Buffer.from(JSON.stringify({n: name, e: Math.floor(now / 1000) + SESSION_SECONDS})).toString('base64url');
  return `${payload}.${sign(payload, secret)}`;
}

export function readSession(token, secret, now = Date.now()) {
  if (typeof token !== 'string' || token.length > 1000) return null;
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra !== undefined || !safeEqual(signature, sign(payload, secret))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (typeof data.n !== 'string' || !data.n || !Number.isSafeInteger(data.e) || data.e * 1000 <= now) return null;
    return {name: data.n};
  } catch { return null; }
}

export function sessionCookie(token, {secure = true} = {}) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly;${secure ? ' Secure;' : ''} SameSite=Strict; Max-Age=${SESSION_SECONDS}`;
}
export function clearedCookie({secure = true} = {}) {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly;${secure ? ' Secure;' : ''} SameSite=Strict; Max-Age=0`;
}

export function cookieValue(request, name = SESSION_COOKIE) {
  for (const part of (request.headers.get('cookie') || '').split(';')) {
    const index = part.indexOf('=');
    if (index > 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return null;
}

/** Bearer de Gestión, comparado en tiempo constante. */
export function hasGestionToken(request, token) {
  if (typeof token !== 'string' || token.length < 32) throw new Error('GESTION_TOKEN debe tener al menos 32 caracteres.');
  const header = request.headers.get('authorization') || '';
  return header.startsWith('Bearer ') && safeEqual(header.slice(7), token);
}

/** Las peticiones del navegador que cambian datos deben venir de esta misma página. */
export function sameOrigin(request) {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  try {
    const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || new URL(request.url).host;
    return new URL(origin).host === host;
  } catch { return false; }
}

export function clientIp(request) {
  return (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || request.headers.get('x-real-ip') || 'desconocida';
}
