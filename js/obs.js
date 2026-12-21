/*
 * Link between the control panel and the OBS overlay.
 *
 * OBS runs browser sources in its own embedded browser, so a normal browser tab
 * cannot share storage or tabs with it. Instead both sides talk through OBS's
 * built-in WebSocket server (OBS 28+, Tools > WebSocket Server Settings) using
 * its "BroadcastCustomEvent" request, which delivers a message to every connected
 * client. No plugins, no extra server.
 *
 * A BroadcastChannel is used as well, so a panel tab and an overlay tab in the
 * SAME browser work with no OBS at all (handy for testing).
 */
(function (root) {
  'use strict';

  // ---- SHA-256 (SubtleCrypto only exists on secure origins; this is the fallback)
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);

  function sha256Fallback(bytes) {
    const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    const len = bytes.length;
    const padded = new Uint8Array(((len + 9 + 63) >> 6) << 6);
    padded.set(bytes);
    padded[len] = 0x80;
    const dv = new DataView(padded.buffer);
    dv.setUint32(padded.length - 8, Math.floor((len * 8) / 4294967296));
    dv.setUint32(padded.length - 4, (len * 8) >>> 0);
    const w = new Uint32Array(64);
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));
    for (let off = 0; off < padded.length; off += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
      for (let i = 16; i < 64; i++) {
        const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      let [a, b, c, d, e, f, g, hh] = h;
      for (let i = 0; i < 64; i++) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = (e & f) ^ (~e & g);
        const t1 = (hh + S1 + ch + K[i] + w[i]) | 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) | 0;
        hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
    }
    const out = new Uint8Array(32);
    const odv = new DataView(out.buffer);
    for (let i = 0; i < 8; i++) odv.setUint32(i * 4, h[i]);
    return out;
  }

  function utf8(str) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
    const s = unescape(encodeURIComponent(str));
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  function toBase64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }

  async function sha256Base64(str) {
    const data = utf8(str);
    const subtle = root.crypto && root.crypto.subtle;
    if (subtle) {
      try { return toBase64(new Uint8Array(await subtle.digest('SHA-256', data))); } catch (e) { /* fall through */ }
    }
    return toBase64(sha256Fallback(data));
  }

  /** obs-websocket v5 authentication string. */
  async function authString(password, salt, challenge) {
    const secret = await sha256Base64(password + salt);
    return sha256Base64(secret + challenge);
  }

  // ------------------------------------------------------------------- Link

  class Link {
    /**
     * @param {'panel'|'overlay'} role  who is sending (each side ignores its own messages)
     * @param {{onMessage?:Function,onStatus?:Function}} handlers
     */
    constructor(role, handlers) {
      this.role = role;
      this.h = handlers || {};
      this.ws = null;
      this.cfg = null;
      this.want = false;
      this.identified = false;
      this.retry = 0;
      this.timer = null;
      this.seq = 0;
      this.state = 'idle';
      this.bc = null;
      try {
        this.bc = new BroadcastChannel('scripture-assistant');
        this.bc.onmessage = (e) => this._in(e.data);
      } catch (e) { this.bc = null; }
    }

    _status(state, detail) {
      this.state = state;
      if (this.h.onStatus) this.h.onStatus(state, detail || '');
    }

    _in(msg) {
      if (msg && typeof msg === 'object' && msg.src && msg.src !== this.role && this.h.onMessage) this.h.onMessage(msg);
    }

    /** cfg: {host, port, password} */
    connectObs(cfg) {
      this.cfg = cfg;
      this.want = true;
      this.retry = 0;
      this._open();
    }

    disconnectObs() {
      this.want = false;
      clearTimeout(this.timer);
      const ws = this.ws;
      this.ws = null;
      this.identified = false;
      if (ws) { try { ws.close(); } catch (e) { /* ignore */ } }
      this._status('idle');
    }

    _later() {
      if (!this.want) return;
      const wait = Math.min(5000, 800 + this.retry++ * 700);
      this.timer = setTimeout(() => this._open(), wait);
    }

    _open() {
      clearTimeout(this.timer);
      const host = (this.cfg.host || 'localhost').trim();
      const port = this.cfg.port || 4455;
      let ws;
      try { ws = new WebSocket('ws://' + host + ':' + port); } catch (e) {
        this._status('unreachable', String(e));
        this._later();
        return;
      }
      this.ws = ws;
      this.identified = false;
      this._status('connecting');

      ws.onmessage = async (ev) => {
        let m;
        try { m = JSON.parse(ev.data); } catch (e) { return; }
        if (this.ws !== ws) return;
        if (m.op === 0) {                       // Hello -> Identify
          const id = { rpcVersion: 1, eventSubscriptions: 1 };   // 1 = General (includes CustomEvent)
          if (m.d && m.d.authentication) {
            id.authentication = await authString(this.cfg.password || '', m.d.authentication.salt, m.d.authentication.challenge);
          }
          if (this.ws === ws) ws.send(JSON.stringify({ op: 1, d: id }));
        } else if (m.op === 2) {                // Identified
          this.identified = true;
          this.retry = 0;
          this._status('connected');
        } else if (m.op === 5) {                // Event
          if (m.d && m.d.eventType === 'CustomEvent') this._in(m.d.eventData);
        } else if (m.op === 7) {                // RequestResponse
          if (m.d && m.d.requestStatus && !m.d.requestStatus.result) {
            this._status('connected', 'OBS refused a message: ' + (m.d.requestStatus.comment || m.d.requestStatus.code));
          }
        }
      };
      ws.onclose = (ev) => {
        if (this.ws !== ws) return;
        const wasUp = this.identified;
        this.ws = null;
        this.identified = false;
        if (ev.code === 4009) { this.want = false; this._status('auth-failed'); return; }
        this._status(wasUp ? 'lost' : 'unreachable');
        this._later();
      };
      ws.onerror = () => { /* onclose follows */ };
    }

    /** Send to every other panel/overlay, via OBS and/or the local channel. */
    send(payload) {
      const msg = Object.assign({}, payload, { src: this.role });
      if (this.bc) { try { this.bc.postMessage(msg); } catch (e) { /* ignore */ } }
      if (this.ws && this.identified && this.ws.readyState === 1) {
        this.ws.send(JSON.stringify({
          op: 6,
          d: { requestType: 'BroadcastCustomEvent', requestId: 'sa-' + (++this.seq), requestData: { eventData: msg } },
        }));
      }
    }
  }

  const api = { Link, authString, sha256Fallback, toBase64, utf8 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.SALink = api;
})(typeof window !== 'undefined' ? window : globalThis);
