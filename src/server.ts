import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json',
  '.ktx2': 'image/ktx2', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.txt': 'text/plain', '.map': 'application/json',
  '.bin': 'application/octet-stream', '.data': 'application/octet-stream',
};

export type Served = { url: string; port: number; close(): Promise<void> };

type Handler = (pathname: string) => { status: number; headers: Record<string, string>; body: string } | null;

function listen(server: Server, host: string): Promise<Served> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, host, () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        url: `http://${host}:${port}/`,
        port,
        close: () => new Promise<void>((done) => { server.closeAllConnections(); server.close(() => done()); }),
      });
    });
  });
}

/**
 * Serves a folder over HTTP on a free port. Used to audit a local build
 * (`game-audit ./dist`) and by the tests.
 */
export function serveFolder(root: string, options: { headers?: Record<string, string>; prefix?: string; host?: string } = {}): Promise<Served> {
  const base = path.resolve(root);
  const prefix = options.prefix ?? '/';
  const server = createServer((request, response) => {
    let pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://x').pathname);
    if (!pathname.startsWith(prefix)) { response.writeHead(404).end('Not found'); return; }
    pathname = '/' + pathname.slice(prefix.length);
    let file = path.join(base, pathname);
    // Never serve anything outside the folder.
    if (!file.startsWith(base)) { response.writeHead(403).end('Forbidden'); return; }
    if (existsSync(file) && statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!existsSync(file)) { response.writeHead(404).end('Not found'); return; }
    response.writeHead(200, {
      'content-type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
      'content-length': String(statSync(file).size),
      'cache-control': 'no-store',
      ...options.headers,
    });
    createReadStream(file).pipe(response);
  });
  return listen(server, options.host ?? '127.0.0.1');
}

/** Serves pages generated in code. Used for the iframe wrapper in the embedding check. */
export function servePages(handler: Handler, host = 'localhost'): Promise<Served> {
  const server = createServer((request, response) => {
    const result = handler(new URL(request.url ?? '/', 'http://x').pathname);
    if (!result) { response.writeHead(404).end('Not found'); return; }
    response.writeHead(result.status, result.headers).end(result.body);
  });
  return listen(server, host);
}
