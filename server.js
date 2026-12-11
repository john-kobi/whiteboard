const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const PORT = process.env.PORT || 3000;
const DIR = path.join(process.env.DATA_DIR || __dirname, 'data');
// Works with files in a public/ folder OR all in the same folder as server.js (only these two files are ever served)
const PUB = fs.existsSync(path.join(__dirname, 'public')) ? path.join(__dirname, 'public') : __dirname;
const ALLOW = new Set(['/index.html', '/app.js']);
try { fs.mkdirSync(DIR, { recursive: true }); } catch (e) { console.warn('Cannot create data dir:', e.message); }
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

const srv = http.createServer((q, r) => {
  let f = q.url.split('?')[0];
  if (f === '/') f = '/index.html';
  const p = path.join(PUB, path.normalize(f));
  if (!ALLOW.has(f)) return r.writeHead(404).end('Not found');
  fs.readFile(p, (e, d) => {
    if (e) return r.writeHead(404).end('Not found');
    r.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }).end(d);
  });
});

// Notebooks: { boards:[{id,name}], strokes:{boardId:[stroke]} } — kept in memory, saved to data/<id>.json
const nbs = {}, rooms = {}, timers = {};
const clean = s => String(s).replace(/[^\w-]/g, '').slice(0, 40) || 'main';
function load(id) {
  if (nbs[id]) return nbs[id];
  let n;
  try { n = JSON.parse(fs.readFileSync(path.join(DIR, id + '.json'))); }
  catch { n = { boards: [{ id: 'b1', name: 'Board 1' }], strokes: { b1: [] } }; }
  return (nbs[id] = n);
}
function save(id) {
  clearTimeout(timers[id]);
  timers[id] = setTimeout(() => {
    const n = nbs[id];
    fs.writeFile(path.join(DIR, id + '.json'), JSON.stringify(n), () => {});
  }, 1000);
}

const wss = new WebSocketServer({ server: srv, maxPayload: 2 * 1024 * 1024 });
wss.on('connection', ws => {
  let id, n;
  ws.on('message', m => { try {
    let d; try { d = JSON.parse(m); } catch { return; }
    if (d.t === 'join') {
      id = clean(d.nb); n = load(id);
      (rooms[id] = rooms[id] || new Set()).add(ws);
      ws.send(JSON.stringify({ t: 'init', boards: n.boards, strokes: n.strokes }));
      return;
    }
    if (!n) return;
    const S = n.strokes;
    if (d.t === 'board') {
      if (typeof d.id !== 'string' || n.boards.length >= 50 || S[d.id]) return;
      n.boards.push({ id: d.id.slice(0, 40), name: String(d.name).slice(0, 40) }); S[d.id] = [];
    } else if (d.t === 'ren') {
      const b = n.boards.find(b => b.id === d.id); if (!b) return;
      b.name = String(d.name).slice(0, 40);
    } else if (d.t === 'add') {
      if (!S[d.b] || !d.s || !Array.isArray(d.s.p)) return; S[d.b].push(d.s);
    } else if (d.t === 'pts') {
      const A = S[d.b]; let s;
      if (A) for (let i = A.length - 1; i >= 0; i--) if (A[i].id === d.id) { s = A[i]; break; }
      if (!s || !Array.isArray(d.p)) return;
      for (const q of d.p) s.p.push(q);
    } else if (d.t === 'del') {
      if (!S[d.b]) return; S[d.b] = S[d.b].filter(s => !d.ids.includes(s.id));
    } else return;
    for (const c of rooms[id]) if (c !== ws && c.readyState === 1) c.send(m.toString());
    save(id);
  } catch (e) { console.error(e); } });
  ws.on('close', () => rooms[id]?.delete(ws));
});
setInterval(() => wss.clients.forEach(c => c.ping()), 25000); // keeps connections alive behind proxies

// never crash on a bad message; flush notebooks to disk when the host stops/restarts us
process.on('uncaughtException', e => console.error(e));
function flush() { for (const id in nbs) { try { fs.writeFileSync(path.join(DIR, id + '.json'), JSON.stringify(nbs[id])); } catch (e) {} } }
process.on('SIGTERM', () => { flush(); process.exit(0); });
process.on('SIGINT', () => { flush(); process.exit(0); });

srv.listen(PORT, () => console.log('Whiteboard running on port ' + PORT));
