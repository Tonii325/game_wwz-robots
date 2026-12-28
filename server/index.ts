import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { brotliCompress, gzip } from 'node:zlib';
import { WebSocketServer } from 'ws';
import type { RawData, WebSocket } from 'ws';
import { DT } from '../shared/constants.ts';
import { DEFAULT_DECK, parseDeck } from '../shared/robots.ts';
import { isMap } from '../shared/maps.ts';
import { isMode } from '../shared/modes.ts';
import { DIFFICULTIES, decodeInput } from '../shared/protocol.ts';
import type { ClientMsg, Difficulty } from '../shared/protocol.ts';
import { Room, send } from './room.ts';
import type { Client } from './room.ts';

const PORT = Number(process.env.PORT) || 3000;
const DEV = process.argv.includes('--dev');
const DIST = fileURLToPath(new URL('../dist', import.meta.url));
const MAX_CLIENTS = Number(process.env.MAX_CLIENTS) || 300;

/* ---------------- Archivos ---------------- */
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.json': 'application/json',
};
const PACK = { br: promisify(brotliCompress), gzip: promisify(gzip) };
const TEXT = new Set(['.html', '.js', '.css', '.svg', '.json']);
/** Cada archivo se comprime una sola vez y queda en memoria. */
const packed = new Map<string, Promise<Buffer>>();
async function serveStatic(req: IncomingMessage, res: ServerResponse) {
  if (req.url === '/salud') { res.writeHead(200).end('ok'); return; }
  let path: string;
  try { path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
  if (path === '/') path = '/index.html';
  const file = normalize(join(DIST, path));
  if (!file.startsWith(DIST + sep)) { res.writeHead(403).end(); return; }
  try {
    const info = await stat(file);
    if (!info.isFile()) throw new Error('no es un archivo');
    const accepts = String(req.headers['accept-encoding'] ?? '');
    const enc = !TEXT.has(extname(file)) ? null : /\bbr\b/.test(accepts) ? 'br' : /\bgzip\b/.test(accepts) ? 'gzip' : null;
    let body: Buffer | null = null;
    if (enc) {
      const key = `${enc} ${info.mtimeMs} ${file}`;
      if (!packed.has(key)) packed.set(key, readFile(file).then((b) => PACK[enc](b)));
      body = await packed.get(key)!;
    }
    res.writeHead(200, {
      ...(enc && { 'Content-Encoding': enc, Vary: 'Accept-Encoding' }),
      'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    if (body) res.end(body);
    else createReadStream(file).pipe(res);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('No encontrado. ¿Corriste "npm run build"?');
  }
}
let handler: (req: IncomingMessage, res: ServerResponse) => void = serveStatic;
const http = createServer((req, res) => handler(req, res));
if (DEV) {
  const { createServer: createVite } = await import('vite');
  const vite = await createVite({ configFile: fileURLToPath(new URL('../vite.config.ts', import.meta.url)), server: { middlewareMode: true, hmr: { server: http } }, appType: 'spa' });
  handler = (req, res) => vite.middlewares(req, res);
}

/* ---------------- Salas ---------------- */
const clients = new Set<Client>();
const rooms = new Set<Room>();
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function newCode(): string {
  for (;;) {
    const c = [...randomBytes(4)].map((b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
    if (![...rooms].some((r) => r.code === c)) return c;
  }
}
const cleanName = (n: unknown) =>
  (typeof n === 'string' ? n.replace(/[\p{C}]/gu, '').trim().slice(0, 16) : '') || 'Piloto';

function onMessage(c: Client, m: ClientMsg) {
  const enter = (r: Room) => {
    c.room?.leave(c, false);
    rooms.add(r);
    r.join(c);
  };
  switch (m.t) {
    case 'hello': {
      c.name = cleanName(m.name);
      c.deck = parseDeck(m.deck) ?? c.deck;
      if (typeof m.token === 'string' && /^[0-9a-f]{32}$/.test(m.token) && ![...clients].some((o) => o !== c && o.token === m.token)) c.token = m.token;
      send(c, { t: 'welcome', token: c.token, online: clients.size });
      const back = c.room ? undefined : [...rooms].find((r) => r.canReclaim(c.token));
      if (back) back.join(c);
      break;
    }
    case 'quick': {
      if (!isMode(m.mode)) return;
      enter([...rooms].filter((r) => r !== c.room && r.joinable(m.mode)).sort((a, b) => b.clients.length - a.clients.length)[0] ?? new Room(null, m.mode, null));
      break;
    }
    case 'create': {
      if (!isMode(m.mode) || !isMap(m.map)) return;
      const r = new Room(newCode(), m.mode, m.map);
      if (DIFFICULTIES.includes(m.difficulty)) r.difficulty = m.difficulty;
      enter(r);
      break;
    }
    case 'join': {
      const code = typeof m.code === 'string' ? m.code.trim().toUpperCase() : '';
      const r = [...rooms].find((x) => x.code !== null && x.code === code);
      if (!r) return send(c, { t: 'error', msg: 'No hay ninguna sala con ese código. Revisalo con quien te invitó.' });
      if (r === c.room) return;
      if (!r.hasSeat(c.token)) return send(c, { t: 'error', msg: r.playing ? 'Esa partida ya empezó y no quedan lugares. Probá cuando termine.' : 'Esa sala está llena.' });
      enter(r);
      break;
    }
    case 'config':
      c.room?.configure(c, {
        mode: isMode(m.mode) ? m.mode : undefined, map: isMap(m.map) ? m.map : undefined,
        difficulty: DIFFICULTIES.includes(m.difficulty as Difficulty) ? m.difficulty : undefined,
        bots: typeof m.bots === 'boolean' ? m.bots : undefined,
      });
      break;
    case 'team': if (m.team === 0 || m.team === 1) c.room?.setTeam(c, m.team); break;
    case 'start': {
      const err = c.room?.requestStart(c);
      if (err) send(c, { t: 'error', msg: err });
      break;
    }
    case 'leave': c.room?.leave(c, false); send(c, { t: 'left' }); break;
    case 'deploy': if (Number.isInteger(m.slot) && Number.isInteger(m.at)) c.room?.deploy(c, m.slot, m.at); break;
    case 'eject': c.room?.eject(c); break;
    case 'ping': if (typeof m.at === 'number') send(c, { t: 'pong', at: m.at }); break;
  }
}

/* ---------------- Conexiones ---------------- */
const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
http.on('upgrade', (req, socket, head) => {
  if (new URL(req.url ?? '/', 'http://x').pathname !== '/ws') { if (!DEV) socket.destroy(); return; }
  if (clients.size >= MAX_CLIENTS) { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});
const alive = new WeakSet<WebSocket>();
wss.on('connection', (ws: WebSocket) => {
  const c: Client = { ws, token: randomBytes(16).toString('hex'), name: 'Piloto', deck: DEFAULT_DECK, room: null, slot: -1, team: 0 };
  clients.add(c);
  alive.add(ws);
  ws.on('pong', () => alive.add(ws));
  // Tope de mensajes por segundo: 30 entradas más un margen amplio.
  let budget = 120, last = performance.now();
  ws.on('message', (data: RawData, isBinary: boolean) => {
    const now = performance.now();
    budget = Math.min(120, budget + ((now - last) / 1000) * 80);
    last = now;
    if (--budget < 0) { if (budget < -400) ws.close(1008, 'Demasiados mensajes'); return; }
    if (isBinary) {
      const b = data as Buffer;
      const i = decodeInput(new DataView(b.buffer, b.byteOffset, b.byteLength));
      if (i) c.room?.input(c, i);
      return;
    }
    let m: unknown;
    try { m = JSON.parse(data.toString()); } catch { return; }
    if (m && typeof m === 'object' && 't' in m) onMessage(c, m as ClientMsg);
  });
  ws.on('error', () => ws.terminate());
  ws.on('close', () => {
    clients.delete(c);
    c.room?.leave(c, true);
  });
});
setInterval(() => {
  for (const c of clients) {
    if (!alive.has(c.ws)) { c.ws.terminate(); continue; }
    alive.delete(c.ws);
    c.ws.ping();
  }
}, 15000);
let lastOnline = -1;
setInterval(() => {
  if (clients.size === lastOnline) return;
  lastOnline = clients.size;
  for (const c of clients) if (!c.room?.playing) send(c, { t: 'online', n: clients.size });
}, 3000);

/* ---------------- Reloj ---------------- */
let next = performance.now();
const emptySince = new Map<Room, number>();
function loop() {
  const now = performance.now();
  if (now - next > 500) next = now; // Se durmió la máquina: no intentar alcanzar.
  while (next <= now) {
    next += DT * 1000;
    for (const r of rooms) {
      if (r.empty) {
        // Se guarda un rato por si alguien sólo perdió la conexión.
        const t = emptySince.get(r) ?? now;
        emptySince.set(r, t);
        if (now - t > (r.playing ? 30000 : 1000)) { rooms.delete(r); emptySince.delete(r); continue; }
      } else emptySince.delete(r);
      try { r.tick(); } catch (e) {
        console.error('Una sala falló y se cerró:', e);
        for (const c of [...r.clients]) { r.leave(c, false); send(c, { t: 'error', msg: 'La partida se cortó por un error del servidor.' }); send(c, { t: 'left' }); }
        rooms.delete(r);
      }
    }
  }
  setTimeout(loop, Math.max(1, next - performance.now()));
}
loop();

http.on('error', (e: NodeJS.ErrnoException) => {
  console.error(e.code === 'EADDRINUSE' ? `El puerto ${PORT} ya está ocupado. Cerrá el otro programa o elegí otro puerto con la variable PORT.` : e);
  process.exit(1);
});
// Los servicios de hosting avisan así antes de reiniciar.
process.on('SIGTERM', () => { for (const c of clients) c.ws.close(1012, 'El servidor se reinicia'); setTimeout(() => process.exit(0), 300); });
http.listen(PORT, () => console.log(`Colosos de Cobre en http://localhost:${PORT}${DEV ? ' (desarrollo)' : ''}`));
