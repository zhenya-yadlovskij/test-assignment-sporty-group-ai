import { spawn, execFile as execFileCallback } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const execFile = promisify(execFileCallback);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Each run owns a uniquely named, disposable container and its own Java processes.
// No existing database, container, or service is ever stopped or reset.
export class SuiteLifecycle {
  constructor() {
    this.container = `f1-acceptance-${randomUUID()}`;
    this.children = [];
    this.containerAttempted = false;
  }

  async build() {
    await execFile('./gradlew', [':backend:bootJar', ':mock-f1-service:bootJar'], {
      cwd: root, timeout: 180_000, maxBuffer: 10 * 1024 * 1024,
    });
  }

  async start({ startBackend = true } = {}) {
    try {
      await this.build();
      this.containerAttempted = true;
      await execFile('docker', [
        'run', '--detach', '--name', this.container,
        '--publish', '127.0.0.1::5432',
        '--env', 'POSTGRES_DB=f1_acceptance',
        '--env', 'POSTGRES_USER=f1',
        '--env', 'POSTGRES_PASSWORD=f1',
        'postgres:16-alpine',
      ], { timeout: 180_000 });

      const deadline = Date.now() + 60_000;
      while (true) {
        try {
          await execFile('docker', ['exec', this.container, 'pg_isready', '-U', 'f1', '-d', 'f1_acceptance']);
          break;
        } catch (error) {
          if (Date.now() >= deadline) throw new Error('Test PostgreSQL did not become ready', { cause: error });
          await pause(500);
        }
      }
      const { stdout } = await execFile('docker', ['port', this.container, '5432/tcp']);
      const port = stdout.trim().match(/:(\d+)$/)?.[1];
      if (!port) throw new Error(`Could not determine test PostgreSQL port: ${stdout}`);
      this.database = {
        host: '127.0.0.1',
        port: Number(port),
        database: 'f1_acceptance',
        user: 'f1',
        password: 'f1',
      };

      this.mockUrl = await this.startJava('mock-f1-service/build/libs/mock-f1-service.jar', {
        MOCK_F1_PORT: '0',
      });
      if (startBackend) await this.startBackend(this.mockUrl);
      return { mockUrl: this.mockUrl, backendUrl: this.backendUrl };
    } catch (error) {
      try {
        await this.stop();
      } catch (cleanupError) {
        throw new AggregateError([error, cleanupError], 'Suite startup and cleanup failed');
      }
      throw error;
    }
  }

  async startBackend(mockUrl) {
    if (this.backendStartAttempted) throw new Error('Suite backend has already been started or attempted');
    if (!this.database || !mockUrl) throw new Error('Backend database and mock endpoint are required');
    this.backendStartAttempted = true;
    this.backendUrl = await this.startJava('backend/build/libs/backend.jar', {
      BACKEND_PORT: '0',
      DATABASE_URL: `jdbc:postgresql://${this.database.host}:${this.database.port}/${this.database.database}`,
      DATABASE_USER: this.database.user,
      DATABASE_PASSWORD: this.database.password,
      F1_SERVICE_URL: mockUrl,
    });
    return this.backendUrl;
  }

  startJava(jar, env) {
    return new Promise((resolve, reject) => {
      const child = spawn('java', ['-jar', path.join(root, jar)], {
        cwd: root, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'],
      });
      this.children.push(child);
      let output = '';
      let port;
      let settled = false;
      const timer = setTimeout(() => finish(new Error(`Timed out starting ${jar}\n${output}`)), 60_000);
      function finish(error) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (error) reject(error);
        else resolve(`http://127.0.0.1:${port}`);
      }
      const capture = (chunk) => {
        output = (output + chunk.toString()).slice(-32_000);
        port ||= output.match(/Tomcat started on port (\d+)/)?.[1];
        if (port && /Started \S+ in [\d.]+ seconds/.test(output)) finish();
      };
      child.stdout.on('data', capture);
      child.stderr.on('data', capture);
      child.on('error', finish);
      child.on('exit', (code, signal) => finish(new Error(`${jar} exited (${code ?? signal})\n${output}`)));
    });
  }

  async stop() {
    for (const child of this.children.reverse()) {
      if (child.exitCode !== null || child.signalCode !== null) continue;
      const exited = new Promise((resolve) => child.once('exit', resolve));
      child.kill('SIGTERM');
      let timer;
      await Promise.race([exited, new Promise((resolve) => {
        timer = setTimeout(() => { child.kill('SIGKILL'); resolve(); }, 5000);
      })]);
      clearTimeout(timer);
    }
    this.children = [];
    // The random name belongs only to this run, even if docker run failed midway.
    if (this.containerAttempted) {
      await execFile('docker', ['rm', '-f', this.container], { timeout: 30_000 }).catch((error) => {
        if (!/No such container/.test(error.stderr || '')) throw error;
      });
      this.containerAttempted = false;
    }
    this.backendUrl = undefined;
    this.backendStartAttempted = false;
    this.mockUrl = undefined;
    this.database = undefined;
  }
}
