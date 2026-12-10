import assert from 'node:assert/strict';

export class BettingBackend {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
  }

  async sessionCollection(page) {
    const url = new URL('/api/events', this.baseUrl);
    if (page !== undefined) url.searchParams.set('pagination[page]', String(page));
    return fetch(url, {
      signal: AbortSignal.timeout(5000),
    });
  }

  async findSession(id) {
    let page = 1;
    let pageCount;
    do {
      const response = await this.sessionCollection(page === 1 ? undefined : page);
      assert.equal(response.status, 200, `Backend session collection page ${page} must be available`);
      const body = await response.json();
      assert.ok(Array.isArray(body.data), 'Backend session collection data must be an array');
      const found = body.data.find((session) => session.id === id);
      if (found) return found;
      const pagination = body.meta?.pagination;
      assert.ok(Number.isInteger(pagination?.pageCount) && pagination.pageCount >= 0 && pagination.pageCount <= 1000,
        'Backend session collection must report a valid page count');
      assert.equal(pagination.page, page, 'Backend returned the wrong collection page');
      if (pageCount !== undefined) assert.equal(pagination.pageCount, pageCount, 'Backend page count changed during discovery');
      pageCount = pagination.pageCount;
      page += 1;
    } while (page <= pageCount);
    return undefined;
  }

  async filteredSessions({ sessionType, year, country }) {
    const url = new URL('/api/events', this.baseUrl);
    if (sessionType !== undefined) url.searchParams.set('filters[sessionType][$eq]', sessionType);
    if (year !== undefined) url.searchParams.set('filters[year][$eq]', String(year));
    if (country !== undefined) url.searchParams.set('filters[country][$eq]', country);
    return fetch(url, { signal: AbortSignal.timeout(5000) });
  }
}
