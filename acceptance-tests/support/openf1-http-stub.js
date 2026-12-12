import http from 'node:http';

// A local, deterministic OpenF1-shaped fixture. Acceptance tests must never
// contact the public OpenF1 API.
export class OpenF1HttpStub {
  constructor(sessions, {
    statusCode = 200,
    body = sessions,
    drivers = [],
    driversStatusCode = 200,
    driversResponseBody,
  } = {}) {
    this.statusCode = statusCode;
    this.body = body;
    this.drivers = drivers;
    this.driversStatusCode = driversStatusCode;
    this.driversResponseBody = driversResponseBody;
    this.server = http.createServer((request, response) => {
      const url = new URL(request.url, 'http://127.0.0.1');
      if (request.method !== 'GET' || !['/v1/sessions', '/v1/drivers'].includes(url.pathname)) {
        response.writeHead(404, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ detail: 'Not found' }));
        return;
      }

      const isDriversRequest = url.pathname === '/v1/drivers';
      const sessionKey = url.searchParams.get('session_key');
      const meetingKey = url.searchParams.get('meeting_key');
      const body = isDriversRequest
        ? this.driversResponseBody ?? this.drivers.filter((driver) => {
          if (sessionKey !== null) return String(driver.session_key) === sessionKey;
          if (meetingKey !== null) {
            const session = this.body.find((item) => String(item.session_key) === String(driver.session_key));
            return String(session?.meeting_key) === meetingKey;
          }
          return true;
        })
        : this.body;
      response.writeHead(isDriversRequest ? this.driversStatusCode : this.statusCode, {
        'content-type': 'application/json',
      });
      response.end(JSON.stringify(body));
    });
  }

  async start() {
    await new Promise((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(0, '127.0.0.1', resolve);
    });
    return `http://127.0.0.1:${this.server.address().port}`;
  }

  async stop() {
    if (!this.server.listening) return;
    await new Promise((resolve, reject) => {
      this.server.close((error) => error ? reject(error) : resolve());
      this.server.closeAllConnections();
    });
  }
}
