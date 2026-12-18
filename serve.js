// Tiny static file server (no dependencies): node serve.js  ->  http://localhost:8080
// You can also simply open web/index.html directly in a browser.
// node serve.js --site  ->  the website as on GitHub Pages: the landing page (site/) at /, the app at /app/
const http = require('http');
const fs = require('fs');
const path = require('path');
const siteMode = process.argv.includes('--site');
const port = Number(process.env.PORT) || (siteMode ? 8081 : 8080);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.wasm': 'application/wasm', '.mjs': 'text/javascript', '.zip': 'application/zip' };
http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  let root = path.join(__dirname, 'web');
  if (siteMode) {
    if (p === '/app') { res.writeHead(301, { Location: '/app/' }); return res.end(); }
    if (p.startsWith('/app/')) p = p.slice(4);
    else root = path.join(__dirname, 'site');
  }
  if (p.endsWith('/')) p += 'index.html';
  const file = path.normalize(path.join(root, p));
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
}).listen(port, () => console.log((siteMode ? 'JumperCraft website' : 'JumperCraft') + ' running at http://localhost:' + port));
