'use strict';
// Tiny PocketBase client (superuser). Only used inside the server network.

function createPb({ url, email, password, fetchImpl = fetch }) {
  let token = null;
  let tokenAt = 0;

  async function auth() {
    if (token && Date.now() - tokenAt < 30 * 60 * 1000) return token;
    const res = await fetchImpl(url + '/api/collections/_superusers/auth-with-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identity: email, password }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error('PocketBase login failed: HTTP ' + res.status);
    token = (await res.json()).token;
    tokenAt = Date.now();
    return token;
  }

  async function call(method, path, body) {
    const t = await auth();
    const res = await fetchImpl(url + path, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: t },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error('PocketBase ' + method + ' ' + path + ' failed: HTTP ' + res.status + ' ' + text.slice(0, 200));
    }
    return res.status === 204 ? null : res.json();
  }

  // Lists all records matching a filter (follows pages).
  async function list(collection, { filter = '', sort = '', expand = '', fields = '' } = {}) {
    const out = [];
    for (let page = 1; page < 100; page++) {
      const q = new URLSearchParams({ page: String(page), perPage: '200' });
      if (filter) q.set('filter', filter);
      if (sort) q.set('sort', sort);
      if (expand) q.set('expand', expand);
      if (fields) q.set('fields', fields);
      const r = await call('GET', '/api/collections/' + collection + '/records?' + q);
      out.push(...r.items);
      if (page >= r.totalPages) break;
    }
    return out;
  }

  const create = (collection, data) => call('POST', '/api/collections/' + collection + '/records', data);
  const update = (collection, id, data) =>
    call('PATCH', '/api/collections/' + collection + '/records/' + encodeURIComponent(id), data);

  const remove = (collection, id) => call('DELETE', '/api/collections/' + collection + '/records/' + encodeURIComponent(id));

  return { list, create, update, remove };
}

module.exports = { createPb };
