/* Almacén sobre Neon Postgres (DATABASE_URL). Esquema en db/schema.sql. */
import {neon} from '@neondatabase/serverless';

function iso(value) { return value instanceof Date ? value.toISOString() : value; }
function toOrder(row) {
  if (!row) return null;
  return {id: row.id, client_request_id: row.client_request_id, created_at: iso(row.created_at), created_by: row.created_by,
    menu_revision: row.menu_revision, status: row.status, status_at: iso(row.status_at), program_id: row.program_id,
    reason: row.reason, person: row.person, plan: row.plan, items: row.items, quoted: row.quoted};
}

export function createNeonStore(databaseUrl) {
  if (!databaseUrl) throw new Error('Falta DATABASE_URL. Conecta la base Neon desde el Marketplace de Vercel.');
  const sql = neon(databaseUrl);
  return {
    async getMenu() {
      const rows = await sql`SELECT body FROM menu ORDER BY revision DESC LIMIT 1`;
      return rows[0]?.body ?? null;
    },
    async getMenuRevision(revision) {
      const rows = await sql`SELECT body FROM menu WHERE revision = ${revision}`;
      return rows[0]?.body ?? null;
    },
    async insertMenu(menu) {
      await sql`INSERT INTO menu (revision, published_at, body) VALUES (${menu.revision}, ${menu.published_at}, ${JSON.stringify(menu)}::jsonb)`;
    },
    async insertOrder(order) {
      const rows = await sql`
        INSERT INTO orders (id, client_request_id, created_at, created_by, menu_revision, status, status_at, program_id, reason, person, plan, items, quoted)
        VALUES (${order.id}, ${order.client_request_id}, ${order.created_at}, ${order.created_by}, ${order.menu_revision}, ${order.status},
                ${order.status_at}, ${order.program_id}, ${order.reason}, ${JSON.stringify(order.person)}::jsonb, ${JSON.stringify(order.plan)}::jsonb,
                ${JSON.stringify(order.items)}::jsonb, ${JSON.stringify(order.quoted)}::jsonb)
        ON CONFLICT DO NOTHING RETURNING id`;
      if (rows.length) return {inserted: true};
      const byRequest = await sql`SELECT 1 FROM orders WHERE client_request_id = ${order.client_request_id}`;
      return {conflict: byRequest.length ? 'request' : 'id'};
    },
    async getOrder(id) { return toOrder((await sql`SELECT * FROM orders WHERE id = ${id}`)[0]); },
    async getOrderByRequest(requestId) { return toOrder((await sql`SELECT * FROM orders WHERE client_request_id = ${requestId}`)[0]); },
    async listOrdersByCreator(name, since) {
      return (await sql`SELECT * FROM orders WHERE created_by = ${name} AND created_at >= ${since} ORDER BY created_at DESC LIMIT 200`).map(toOrder);
    },
    async listOrdersByStatus(statuses) {
      return (await sql`SELECT * FROM orders WHERE status = ANY(${statuses}) ORDER BY created_at ASC LIMIT 500`).map(toOrder);
    },
    async updateOrderStatus(id, from, changes, now) {
      const rows = await sql`
        UPDATE orders SET status = ${changes.status}, status_at = ${now},
          program_id = ${changes.program_id ?? null}, reason = ${changes.reason ?? null}
        WHERE id = ${id} AND status = ANY(${from}) RETURNING *`;
      return toOrder(rows[0]);
    },
    async purge(now, {closedBefore, pendingBefore}) {
      const expired = await sql`
        UPDATE orders SET status = 'withdrawn', status_at = ${now}, reason = 'Vencida sin ingresar (60 días).'
        WHERE status = 'pending' AND created_at < ${pendingBefore} RETURNING id`;
      const purged = await sql`
        UPDATE orders SET person = NULL
        WHERE status IN ('ingested', 'discarded', 'withdrawn') AND person IS NOT NULL AND status_at < ${closedBefore} RETURNING id`;
      await sql`DELETE FROM login_attempts WHERE window_start < ${closedBefore}`;
      return {purged: purged.length, expired: expired.length};
    },
    async countLoginFailures(ip, windowStart) {
      const rows = await sql`SELECT count FROM login_attempts WHERE ip = ${ip} AND window_start = ${windowStart}`;
      return rows[0]?.count ?? 0;
    },
    async addLoginFailure(ip, windowStart) {
      const rows = await sql`
        INSERT INTO login_attempts (ip, window_start, count) VALUES (${ip}, ${windowStart}, 1)
        ON CONFLICT (ip, window_start) DO UPDATE SET count = login_attempts.count + 1 RETURNING count`;
      return rows[0].count;
    },
  };
}
