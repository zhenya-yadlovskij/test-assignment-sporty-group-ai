import assert from 'node:assert/strict';

export class MockF1Service {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
  }

  async checkEndpoint() {
    return fetch(this.baseUrl, { signal: AbortSignal.timeout(5000) });
  }

  async sessionCollection(page, pageSize) {
    const url = new URL('/api/sessions', this.baseUrl);
    if (page !== undefined) url.searchParams.set('pagination[page]', String(page));
    if (pageSize !== undefined) url.searchParams.set('pagination[pageSize]', String(pageSize));
    return fetch(url, {
      signal: AbortSignal.timeout(5000),
    });
  }

  async filteredSessions({ sessionType, year, country, page, pageSize } = {}) {
    const url = new URL('/api/sessions', this.baseUrl);
    if (sessionType !== undefined) url.searchParams.set('filters[sessionType][$eq]', sessionType);
    if (year !== undefined) url.searchParams.set('filters[year][$eq]', String(year));
    if (country !== undefined) url.searchParams.set('filters[country][$eq]', country);
    if (page !== undefined) url.searchParams.set('pagination[page]', String(page));
    if (pageSize !== undefined) url.searchParams.set('pagination[pageSize]', String(pageSize));
    return fetch(url, { signal: AbortSignal.timeout(5000) });
  }

  async session(sessionId) {
    return fetch(new URL(`/api/sessions/${encodeURIComponent(sessionId)}`, this.baseUrl), {
      signal: AbortSignal.timeout(5000),
    });
  }

  async allSessions() {
    const sessions = [];
    let page = 1;
    let pageCount;
    do {
      const response = await this.sessionCollection(page === 1 ? undefined : page);
      assert.equal(response.status, 200, `Mock session collection page ${page} must be available`);
      const body = await response.json();
      assert.ok(Array.isArray(body.data), 'Mock session collection data must be an array');
      const pagination = body.meta?.pagination;
      assert.ok(Number.isInteger(pagination?.pageCount) && pagination.pageCount >= 0 && pagination.pageCount <= 1000,
        'Mock session collection must report a valid page count');
      assert.equal(pagination.page, page, 'Mock returned the wrong collection page');
      if (pageCount !== undefined) assert.equal(pagination.pageCount, pageCount, 'Mock page count changed during discovery');
      pageCount = pagination.pageCount;
      sessions.push(...body.data);
      page += 1;
    } while (page <= pageCount);
    return sessions;
  }
}
