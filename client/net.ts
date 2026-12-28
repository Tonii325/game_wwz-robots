import type { ClientMsg, InputFrame, ServerMsg, Snapshot } from '../shared/protocol.ts';
import { decodeSnapshot, encodeInput } from '../shared/protocol.ts';
import { store } from './store.ts';

export class Net {
  ping = 0;
  connected = false;
  onMessage: (m: ServerMsg) => void = () => {};
  onSnapshot: (s: Snapshot) => void = () => {};
  onStatus: (up: boolean) => void = () => {};
  private ws: WebSocket | null = null;
  private retry = 0;

  connect() {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    this.ws = ws;
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => { this.connected = true; this.retry = 0; this.hello(); this.onStatus(true); };
    ws.onmessage = (e) => {
      if (e.data instanceof ArrayBuffer) { this.onSnapshot(decodeSnapshot(e.data)); return; }
      const m = JSON.parse(e.data as string) as ServerMsg;
      if (m.t === 'pong') { this.ping = Math.round(performance.now() - m.at); return; }
      // El token deja volver a la misma partida si se corta la conexión. Es por pestaña.
      if (m.t === 'welcome') sessionStorage.setItem('token', m.token);
      this.onMessage(m);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.connected = false;
      this.onStatus(false);
      setTimeout(() => this.connect(), Math.min(5000, 600 * 1.6 ** this.retry++));
    };
  }
  start() {
    this.connect();
    setInterval(() => this.send({ t: 'ping', at: performance.now() }), 2000);
  }
  hello() { this.send({ t: 'hello', name: store.name, deck: store.deck, token: sessionStorage.getItem('token') ?? undefined }); }
  send(m: ClientMsg) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m)); }
  input(i: InputFrame) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(encodeInput(i)); }
}
export const net = new Net();
