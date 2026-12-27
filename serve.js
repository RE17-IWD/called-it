// Local server: public/ plus the two API functions.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  try {
    const m = pathname.match(/^\/api\/(topic|rule)$/);
    if (m) {
      let body = ''; for await (const c of req) { body += c; if (body.length > 50000) break; }
      const mod = await import(path.join(root, 'api', `${m[1]}.js`));
      const r = await mod.default.fetch(new Request('http://localhost' + pathname, { method: req.method, headers: { 'content-type': 'application/json' }, body: req.method === 'POST' ? body : undefined }));
      res.writeHead(r.status, Object.fromEntries(r.headers)); return res.end(await r.text());
    }
    const file = path.join(root, 'public', path.normalize(pathname === '/' ? '/index.html' : decodeURIComponent(pathname)));
    if (!file.startsWith(path.join(root, 'public'))) throw 0;
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': (types[path.extname(file)] ?? 'application/octet-stream') + '; charset=utf-8' }); res.end(data);
  } catch { res.writeHead(404); res.end('not found'); }
}).listen(process.env.PORT || 3000, () => console.log(`http://localhost:${process.env.PORT || 3000}`));
