const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const PORT = process.env.PORT || 3000;
const DIR = path.join(process.env.DATA_DIR || __dirname, 'data');
const PUB = path.join(__dirname, 'public');
fs.mkdirSync(DIR, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

const srv = http.createServer((q, r) => {
  let f = q.url.split('?')[0];
  if (f === '/') f = '/index.html';
  const p = path.join(PUB, path.normalize(f));
  if (!p.startsWith(PUB)) return r.writeHead(403).end();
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
  ws.on('message', m => {
    let d; try { d = JSON.parse(m); } catch { return; }
    if (d.t === 'join') {
      id = clean(d.nb); n = load(id);
      (rooms[id] ||= new Set()).add(ws);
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
      if (!S[d.b]) return; S[d.b].push(d.s);
    } else if (d.t === 'pts') {
      const s = S[d.b]?.findLast(s => s.id === d.id); if (!s) return;
      s.p.push(...d.p);
    } else if (d.t === 'del') {
      if (!S[d.b]) return; S[d.b] = S[d.b].filter(s => !d.ids.includes(s.id));
    } else return;
    for (const c of rooms[id]) if (c !== ws && c.readyState === 1) c.send(m.toString());
    save(id);
  });
  ws.on('close', () => rooms[id]?.delete(ws));
});
setInterval(() => wss.clients.forEach(c => c.ping()), 25000); // keeps connections alive behind proxies

srv.listen(PORT, () => console.log('Whiteboard running on port ' + PORT));
