import http from 'node:http';

// Forwards to the actual suite mock while recording traffic on the configured
// backend-to-mock HTTP boundary.
export class MockF1Proxy {
  constructor(upstream) {
    this.upstream = new URL(upstream);
    this.requests = [];
    this.server = http.createServer((request, response) => {
      this.requests.push({ method: request.method, path: new URL(request.url, this.upstream).pathname });
      const target = new URL(request.url, this.upstream);
      const forwarded = http.request(target, {
        method: request.method,
        headers: { ...request.headers, host: target.host },
      }, (upstreamResponse) => {
        response.writeHead(upstreamResponse.statusCode, upstreamResponse.headers);
        upstreamResponse.pipe(response);
      });
      forwarded.on('error', (error) => {
        if (!response.headersSent) response.writeHead(502);
        response.end(`Mock F1 proxy error: ${error.message}`);
      });
      request.pipe(forwarded);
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
