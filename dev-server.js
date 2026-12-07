// Lokal server: node --env-file=.env dev-server.js
const http = require('http');
const fs = require('fs');
const path = require('path');
const { getStats, register } = require('./lib/core');

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const STATIC = ['index.html', 'logo.svg'];
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png' };

const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };

http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/api/stats') return json(res, 200, await getStats());

  if (req.method === 'POST' && req.url === '/api/register') {
    let body = '';
    req.on('data', c => { body += c; if (body.length > 1e5) req.destroy(); });
    req.on('end', async () => {
      let d; try { d = JSON.parse(body); } catch { return json(res, 400, { error: "Noto'g'ri so'rov" }); }
      const { status, body: out } = await register(d);
      json(res, status, out);
    });
    return;
  }

  // faqat sayt fayllari beriladi (.env va kod fayllari hech qachon)
  let file = req.url.split('?')[0].replace(/^\//, '') || 'index.html';
  if (!STATIC.includes(file)) { res.writeHead(404); return res.end('Topilmadi'); }
  const full = path.join(ROOT, file);
  fs.readFile(full, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Topilmadi'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream' });
    res.end(buf);
  });
}).listen(PORT, () => console.log(`✅ Iqtidor Olimpiadasi: http://localhost:${PORT}`));
