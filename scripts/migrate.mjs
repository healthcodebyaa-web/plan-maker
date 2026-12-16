/* Crea las tablas en Neon. Uso: DATABASE_URL=... npm run db:migrate  (o con un archivo .env). */
import {readFileSync, existsSync} from 'node:fs';
import {neon} from '@neondatabase/serverless';

if (!process.env.DATABASE_URL && existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split('\n')) {
    const match = line.match(/^\s*DATABASE_URL\s*=\s*"?([^"\n]+)"?\s*$/);
    if (match) process.env.DATABASE_URL = match[1];
  }
}
if (!process.env.DATABASE_URL) { console.error('Falta DATABASE_URL. Ejecuta `vercel env pull .env` o defínela antes del comando.'); process.exit(1); }

const sql = neon(process.env.DATABASE_URL);
const schema = readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8')
  .split('\n').filter(line => !line.trim().startsWith('--')).join('\n');
const statements = schema.split(';').map(statement => statement.trim()).filter(Boolean);
for (const statement of statements) {
  await sql.query(statement);
  console.log('✓', statement.split('\n')[0]);
}
console.log('Base lista.');
