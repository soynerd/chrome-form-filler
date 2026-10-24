import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const FIXTURES_DIR = path.resolve(import.meta.dirname);

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

export interface FixtureServers {
  originA: string;
  originB: string;
  close: () => Promise<void>;
}

function createFixtureServer(port: number, label: string): Promise<http.Server> {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0] || '/';
      if (urlPath === '/health') {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end(`ok:${label}`);
        return;
      }
      if (urlPath === '/submitted' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<!doctype html><html><body><h1>Application submitted</h1><p role="status">Thank you for applying to our synthetic test form.</p></body></html>');
        return;
      }
      const safeName = urlPath === '/' ? 'site-a.html' : urlPath.replace(/^\/+/, '');
      const filePath = path.join(FIXTURES_DIR, safeName);
      if (!filePath.startsWith(FIXTURES_DIR) || !fs.existsSync(filePath)) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not found');
        return;
      }
      const ext = path.extname(filePath);
      res.writeHead(200, { 'Content-Type': MIME[ext] ?? 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.on('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

export async function startFixtureServers(portA = 4173, portB = 4174): Promise<FixtureServers> {
  const [serverA, serverB] = await Promise.all([
    createFixtureServer(portA, 'A'),
    createFixtureServer(portB, 'B'),
  ]);
  return {
    originA: `http://127.0.0.1:${portA}`,
    originB: `http://127.0.0.1:${portB}`,
    close: async () => {
      await Promise.all([
        new Promise<void>((resolve) => serverA.close(() => resolve())),
        new Promise<void>((resolve) => serverB.close(() => resolve())),
      ]);
    },
  };
}
