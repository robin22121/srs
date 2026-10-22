import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../dist/', import.meta.url));
const port = Number(process.env.PORT ?? 8081);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.ttf': 'font/ttf', '.wasm': 'application/wasm', '.db': 'application/octet-stream' };

async function find(p) {
  for (const c of [p, p + '.html', join(p, 'index.html')]) {
    try { if ((await stat(c)).isFile()) return c; } catch {}
  }
  return null;
}

createServer(async (req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = await find(join(root, normalize(url)));
  if (!file || !file.startsWith(root)) { res.writeHead(404).end('not found'); return; }
  // expo-sqlite 웹(wa-sqlite 워커)은 SharedArrayBuffer 가 필요 → 교차 출처 격리 헤더
  res.writeHead(200, {
    'content-type': types[extname(file)] ?? 'application/octet-stream',
    'cross-origin-embedder-policy': 'credentialless',
    'cross-origin-opener-policy': 'same-origin',
  });
  res.end(await readFile(file));
}).listen(port, () => console.log(`serving dist on http://localhost:${port}`));