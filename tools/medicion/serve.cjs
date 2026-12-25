// Servidor estático que imita el Worker de Cloudflare: URLs limpias, compresión y reglas de _headers.
// Uso: node serve.cjs <carpeta> [puerto]
const http = require('http'), fs = require('fs'), path = require('path'), zlib = require('zlib');
const ROOT = path.resolve(process.argv[2]), PORT = +process.argv[3] || 0;
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain', '.xml': 'application/xml', '.svg': 'image/svg+xml' };
const rules = [];
try {
  let cur = null;
  for (const line of fs.readFileSync(path.join(ROOT, '_headers'), 'utf8').split('\n')) {
    if (!line.trim()) continue;
    if (!/^\s/.test(line)) { cur = { re: new RegExp('^' + line.trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$'), set: {} }; rules.push(cur); }
    else { const i = line.indexOf(':'); cur.set[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim(); }
  }
} catch (_) {}
const CLEAN = { '/molino': '/molino.html', '/admin': '/admin.html', '/folleto': '/folleto.html' };
const srv = http.createServer((q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  if (CLEAN[p]) p = CLEAN[p];
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory() || /^\/(_headers|wrangler|\.)/.test(p)) { r.writeHead(404, { 'content-type': 'text/plain' }); return r.end('404'); }
  const h = { 'content-type': mime[path.extname(f)] || 'application/octet-stream' };
  const urlPath = q.url.split('?')[0] === '/index.html' ? '/' : q.url.split('?')[0];
  for (const rule of rules) if (rule.re.test(urlPath) || rule.re.test(p)) Object.assign(h, rule.set);
  let body = fs.readFileSync(f);
  const ae = q.headers['accept-encoding'] || '';
  if (/^(text\/|application\/(json|xml)|image\/svg)|javascript/.test(h['content-type'])) {
    if (/\bbr\b/.test(ae)) { body = zlib.brotliCompressSync(body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }); h['content-encoding'] = 'br'; }
    else if (/gzip/.test(ae)) { body = zlib.gzipSync(body, { level: 6 }); h['content-encoding'] = 'gzip'; }
    h.vary = 'Accept-Encoding';
  }
  h['content-length'] = body.length;
  r.writeHead(200, h); r.end(body);
}).listen(PORT, '127.0.0.1', () => console.log('PORT=' + srv.address().port));
