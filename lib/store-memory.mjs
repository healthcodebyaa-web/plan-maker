/* Almacén en memoria con la misma interfaz que store-neon.mjs. Solo para pruebas y desarrollo local. */
const copy = value => (value === null || value === undefined ? value : structuredClone(value));

export function createMemoryStore() {
  const menus = new Map(), orders = new Map(), attempts = new Map();
  return {
    async getMenu() {
      const latest = Math.max(0, ...menus.keys());
      return latest ? copy(menus.get(latest)) : null;
    },
    async getMenuRevision(revision) { return copy(menus.get(revision) ?? null); },
    async insertMenu(menu) {
      if (menus.has(menu.revision)) throw new Error('revision repetida');
      menus.set(menu.revision, copy(menu));
    },
    async insertOrder(order) {
      for (const existing of orders.values()) if (existing.client_request_id === order.client_request_id) return {conflict: 'request'};
      if (orders.has(order.id)) return {conflict: 'id'};
      orders.set(order.id, copy(order));
      return {inserted: true};
    },
    async getOrder(id) { return copy(orders.get(id) ?? null); },
    async getOrderByRequest(requestId) {
      for (const order of orders.values()) if (order.client_request_id === requestId) return copy(order);
      return null;
    },
    async listOrdersByCreator(name, since) {
      return [...orders.values()].filter(order => order.created_by === name && order.created_at >= since)
        .sort((a, b) => b.created_at.localeCompare(a.created_at)).map(copy);
    },
    async listOrdersByStatus(statuses) {
      return [...orders.values()].filter(order => statuses.includes(order.status))
        .sort((a, b) => a.created_at.localeCompare(b.created_at)).map(copy);
    },
    async updateOrderStatus(id, from, changes, now) {
      const order = orders.get(id);
      if (!order || !from.includes(order.status)) return null;
      Object.assign(order, changes, {status_at: now});
      return copy(order);
    },
    async purge(now, {closedBefore, pendingBefore}) {
      let purged = 0, expired = 0;
      for (const order of orders.values()) {
        if (order.status === 'pending' && order.created_at < pendingBefore) {
          Object.assign(order, {status: 'withdrawn', status_at: now, reason: 'Vencida sin ingresar (60 días).'});
          expired++;
        }
        if (['ingested', 'discarded', 'withdrawn'].includes(order.status) && order.person && order.status_at < closedBefore) {
          order.person = null;
          purged++;
        }
      }
      return {purged, expired};
    },
    async countLoginFailures(ip, windowStart) { return attempts.get(`${ip}|${windowStart}`) ?? 0; },
    async addLoginFailure(ip, windowStart) {
      const key = `${ip}|${windowStart}`;
      attempts.set(key, (attempts.get(key) ?? 0) + 1);
      return attempts.get(key);
    },
  };
}
