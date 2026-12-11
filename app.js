const $ = i => document.getElementById(i), uid = () => Math.random().toString(36).slice(2, 10);
// Notebook id lives in the URL hash: share the link and others join the same notebook.
// Notebook name comes from ?nb=name (old #name links still work); with neither, a new random notebook is created.
const cl = s => String(s).replace(/[^\w-]/g, '').slice(0, 40);
const nb = cl(new URLSearchParams(location.search).get('nb') || location.hash.slice(1)) || uid().slice(0, 6);
const link = () => location.origin + location.pathname + '?nb=' + nb;
try { history.replaceState(null, '', '?nb=' + nb); } catch (e) {}

const cv = $('cv'), g = cv.getContext('2d'), Lc = document.createElement('canvas'), L = Lc.getContext('2d');
let boards = [{ id: 'b1', name: 'Board 1' }], strokes = { b1: [] }, cur = 'b1', tool = 'pen';
let v = { x: 0, y: 0, k: 1 }, dpr = 1, dirty = 1, ws, cs = null, pan = null, zm = null, ready = 0;
const S = { pen: 4, eraser: 24 }, HS = {}, P = new Map(), G = { on: 1, t: 1, c: '#d0d7e2', sp: 40 };
const hs = () => HS[cur] || (HS[cur] = { u: [], r: [] });
const cc = () => (tool === 'hand' ? 'grab' : 'crosshair');

function rs() { dpr = devicePixelRatio || 1; cv.width = Lc.width = innerWidth * dpr; cv.height = Lc.height = innerHeight * dpr; dirty = 1; }
addEventListener('resize', rs); rs();

// ---------- networking ----------
function setReady(r) {
  ready = r; if (!r) cs = null;
  $('msg').hidden = !!r; $('st').style.color = r ? '#2a2' : '#d33'; $('st').title = r ? 'Live' : 'Offline';
}
function conn() {
  try { ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host); }
  catch (e) { $('msg').textContent = 'Not connected: open the server URL (e.g. http://localhost:3000), not the .html file.'; return; }
  ws.onopen = () => ws.send(JSON.stringify({ t: 'join', nb }));
  ws.onmessage = e => on(JSON.parse(e.data));
  ws.onclose = () => { setReady(0); setTimeout(conn, 1500); };
}
// Only send once the server has confirmed the notebook (drawing is disabled until then, so nothing is silently lost).
const send = o => { if (ready && ws.readyState === 1) ws.send(JSON.stringify(o)); };
function on(d) {
  const A = d.b && (strokes[d.b] || (strokes[d.b] = []));
  if (d.t === 'init') { boards = d.boards; strokes = d.strokes; if (!boards.some(b => b.id === cur)) cur = boards[0].id; tabs(); ub(); setReady(1); }
  else if (d.t === 'board') { if (!boards.some(b => b.id === d.id)) { boards.push({ id: d.id, name: d.name }); strokes[d.id] = []; tabs(); } }
  else if (d.t === 'ren') { const b = boards.find(b => b.id === d.id); if (b) { b.name = d.name; tabs(); } }
  else if (d.t === 'add') A.push(d.s);
  else if (d.t === 'pts') { let s; for (let i = A.length - 1; i >= 0; i--) if (A[i].id === d.id) { s = A[i]; break; } if (s) for (const q of d.p) s.p.push(q); }
  else if (d.t === 'del') strokes[d.b] = A.filter(s => !d.ids.includes(s.id));
  dirty = 1;
}

// ---------- edits & undo/redo ----------
// An action = {b: board, add: [strokes], rem: [strokes]}; its inverse swaps add/rem.
function ap(a) {
  const ids = new Set(a.rem.map(s => s.id));
  if (ids.size) { strokes[a.b] = (strokes[a.b] || []).filter(s => !ids.has(s.id)); send({ t: 'del', b: a.b, ids: [...ids] }); }
  a.add.forEach(s => {
    const A = strokes[a.b] || (strokes[a.b] = []);
    if (!A.some(x => x.id === s.id)) { A.push(s); send({ t: 'add', b: a.b, s }); }
  });
  dirty = 1;
}
const ub = () => { const h = hs(); $('un').disabled = !h.u.length; $('re').disabled = !h.r.length; };
const pushU = a => { const h = hs(); h.u.push(a); h.r = []; ub(); };
$('un').onclick = () => { if (!ready) return; const h = hs(), a = h.u.pop(); if (a) { ap({ b: a.b, add: a.rem, rem: a.add }); h.r.push(a); } ub(); };
$('re').onclick = () => { if (!ready) return; const h = hs(), a = h.r.pop(); if (a) { ap(a); h.u.push(a); } ub(); };
addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey)) return;
  const k = e.key.toLowerCase();
  if (k === 'z') { e.preventDefault(); $(e.shiftKey ? 're' : 'un').click(); }
  else if (k === 'y') { e.preventDefault(); $('re').click(); }
});

// ---------- drawing ----------
const pt = e => [(e.clientX - v.x) / v.k, (e.clientY - v.y) / v.k];
const gm = () => { const [a, b] = [...P.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 }; };
function hit(s, q, r) {
  const p = s.p;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[i + 1] || a, dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / l)) : 0;
    if (Math.hypot(q[0] - a[0] - t * dx, q[1] - a[1] - t * dy) <= r) return 1;
  }
}
function wh(p) { // whole-line eraser
  const r = S.eraser / 2 / v.k;
  for (const s of (strokes[cs.b] || []).slice())
    if (!s.e && hit(s, p, r + s.w / 2)) { cs.gx.push(s); ap({ b: cs.b, add: [], rem: [s] }); }
}
function fl() {
  if (!cs || !cs.s) return;
  clearTimeout(cs.tm); cs.tm = 0;
  if (cs.pend.length) { send({ t: 'pts', b: cs.b, id: cs.s.id, p: cs.pend }); cs.pend = []; }
}
function endDraw() {
  if (!cs) return;
  if (cs.s) { fl(); pushU({ b: cs.b, add: [cs.s], rem: [] }); }
  else if (cs.gx.length) pushU({ b: cs.b, add: [], rem: cs.gx });
  cs = null;
}
function zoomAt(x, y, f) {
  const k = Math.min(8, Math.max(0.1, v.k * f)); f = k / v.k;
  v.x = x - (x - v.x) * f; v.y = y - (y - v.y) * f; v.k = k; dirty = 1;
  $('zl').textContent = Math.round(k * 100) + '%';
}
$('zl').onclick = () => { v = { x: 0, y: 0, k: 1 }; zoomAt(0, 0, 1); };

cv.onpointerdown = e => {
  cv.setPointerCapture(e.pointerId); P.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (P.size > 1) { endDraw(); pan = null; zm = gm(); return; }
  if (tool === 'hand' || e.button === 1) { pan = 1; cv.style.cursor = 'grabbing'; return; }
  if (e.button || !ready) return;
  const p = pt(e);
  if (tool === 'pen' || $('em').value === 'p') {
    const s = { id: uid(), c: $('col').value, w: S[tool] / v.k, e: tool === 'eraser' ? 1 : 0, p: [p] };
    cs = { s, b: cur, pend: [], tm: 0 };
    (strokes[cur] || (strokes[cur] = [])).push(s); send({ t: 'add', b: cur, s }); dirty = 1;
  } else { cs = { gx: [], b: cur }; wh(p); }
};
cv.onpointermove = e => {
  const o = P.get(e.pointerId); if (!o) return;
  const dx = e.clientX - o.x, dy = e.clientY - o.y; o.x = e.clientX; o.y = e.clientY;
  if (P.size > 1) { // two fingers: vertical swipe/pinch = zoom, horizontal = pan
    const n = gm();
    if (zm) { v.x += n.x - zm.x; zoomAt(n.x, n.y, Math.exp(-(n.y - zm.y) * 0.006) * n.d / zm.d); }
    zm = n; return;
  }
  if (pan) { v.x += dx; v.y += dy; dirty = 1; return; }
  if (!cs) return;
  const p = pt(e);
  if (cs.s) { cs.s.p.push(p); cs.pend.push(p); dirty = 1; if (!cs.tm) cs.tm = setTimeout(fl, 40); }
  else wh(p);
};
cv.onpointerup = cv.onpointercancel = e => {
  P.delete(e.pointerId); if (P.size < 2) zm = null;
  if (!P.size) { pan = null; cv.style.cursor = cc(); }
  endDraw();
};
cv.addEventListener('wheel', e => { // trackpad two-finger swipe up/down (or mouse wheel) = zoom
  e.preventDefault(); v.x -= e.deltaX;
  zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)));
}, { passive: false });

// ---------- rendering ----------
function ds(c, s) {
  c.globalCompositeOperation = s.e ? 'destination-out' : 'source-over';
  c.strokeStyle = c.fillStyle = s.c; c.lineWidth = s.w; c.lineCap = c.lineJoin = 'round';
  const p = s.p; c.beginPath();
  if (p.length === 1) { c.arc(p[0][0], p[0][1], s.w / 2, 0, 7); c.fill(); return; }
  c.moveTo(p[0][0], p[0][1]);
  for (let i = 1; i < p.length - 1; i++) c.quadraticCurveTo(p[i][0], p[i][1], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2);
  c.lineTo(p[p.length - 1][0], p[p.length - 1][1]); c.stroke();
}
function grid() {
  const s = G.sp * v.k * dpr; if (s < 6) return;
  g.beginPath(); g.strokeStyle = G.c; g.lineWidth = Math.max(0.5, G.t * v.k * dpr);
  const ox = ((v.x * dpr) % s + s) % s, oy = ((v.y * dpr) % s + s) % s;
  for (let x = ox; x < cv.width; x += s) { g.moveTo(x, 0); g.lineTo(x, cv.height); }
  for (let y = oy; y < cv.height; y += s) { g.moveTo(0, y); g.lineTo(cv.width, y); }
  g.stroke();
}
function render() {
  requestAnimationFrame(render); if (!dirty) return; dirty = 0;
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
  if (G.on) grid();
  L.setTransform(1, 0, 0, 1, 0, 0); L.clearRect(0, 0, Lc.width, Lc.height);
  L.setTransform(dpr * v.k, 0, 0, dpr * v.k, dpr * v.x, dpr * v.y);
  (strokes[cur] || []).forEach(s => ds(L, s));
  g.drawImage(Lc, 0, 0);
}

// ---------- UI ----------
function tabs() {
  const b = $('boards'); b.innerHTML = '';
  boards.forEach(x => {
    const t = document.createElement('button'); t.textContent = x.name; t.className = x.id === cur ? 'on' : '';
    t.title = 'Double-click to rename';
    t.onclick = () => { cur = x.id; tabs(); ub(); dirty = 1; };
    t.ondblclick = () => { const n = prompt('Rename board', x.name); if (n) { x.name = n.slice(0, 40); send({ t: 'ren', id: x.id, name: x.name }); tabs(); } };
    b.append(t);
  });
  const a = document.createElement('button'); a.textContent = '+ New board';
  a.onclick = () => {
    const bd = { id: 'b' + uid(), name: 'Board ' + (boards.length + 1) };
    boards.push(bd); strokes[bd.id] = []; cur = bd.id; send({ t: 'board', ...bd }); tabs(); ub(); dirty = 1;
  };
  b.append(a);
}
function setTool(t) {
  tool = t;
  document.querySelectorAll('[data-t]').forEach(b => b.classList.toggle('on', b.dataset.t === t));
  $('sz').value = S[t] || 4; $('em').hidden = t !== 'eraser'; $('col').hidden = t !== 'pen'; $('sw').hidden = t === 'hand';
  cv.style.cursor = cc();
}
document.querySelectorAll('[data-t]').forEach(b => b.onclick = () => setTool(b.dataset.t));
$('sz').oninput = e => { if (S[tool]) S[tool] = +e.target.value; };
$('gb').onclick = () => { $('gp').hidden = !$('gp').hidden; };
$('gon').onchange = e => { G.on = e.target.checked; dirty = 1; };
$('gt').oninput = e => { G.t = +e.target.value; dirty = 1; };
$('gs').oninput = e => { G.sp = +e.target.value; dirty = 1; };
$('gc').oninput = e => { G.c = e.target.value; dirty = 1; };
$('sh').onclick = async () => {
  try { await navigator.clipboard.writeText(link()); $('sh').textContent = '✔ Copied'; }
  catch { prompt('Copy this link to invite others', link()); }
  setTimeout(() => { $('sh').textContent = '🔗 Share'; }, 1500);
};

$('nbn').value = nb;
$('nbn').onchange = e => { const n = cl(e.target.value); if (n) location.search = '?nb=' + n; };
setTool('pen'); tabs(); ub(); render(); conn();
