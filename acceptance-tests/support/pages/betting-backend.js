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
    const listing = await this.findSessionListing(id);
    return listing?.session;
  }

  async findSessionListing(id) {
    let page = 1;
    let pageCount;
    do {
      const response = await this.sessionCollection(page === 1 ? undefined : page);
      assert.equal(response.status, 200, `Backend session collection page ${page} must be available`);
      const body = await response.json();
      assert.ok(Array.isArray(body.data), 'Backend session collection data must be an array');
      const found = body.data.find((session) => session.id === id);
      if (found) return { session: found, response, body };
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

  async filteredSessions({ sessionType, year, country, page, pageSize }) {
    const url = new URL('/api/events', this.baseUrl);
    if (sessionType !== undefined) url.searchParams.set('filters[sessionType][$eq]', sessionType);
    if (year !== undefined) url.searchParams.set('filters[year][$eq]', String(year));
    if (country !== undefined) url.searchParams.set('filters[country][$eq]', country);
    if (page !== undefined) url.searchParams.set('pagination[page]', String(page));
    if (pageSize !== undefined) url.searchParams.set('pagination[pageSize]', String(pageSize));
    return fetch(url, { signal: AbortSignal.timeout(5000) });
  }

  async placeBet(bet) {
    return fetch(new URL('/api/bets', this.baseUrl), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ data: bet }),
      signal: AbortSignal.timeout(5000),
    });
  }

  async submitOutcome(sessionId, winnerDriverId) {
    return fetch(new URL(`/api/events/${encodeURIComponent(sessionId)}/outcome`, this.baseUrl), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ data: { winnerDriverId } }),
      signal: AbortSignal.timeout(5000),
    });
  }
}
