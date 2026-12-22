/*
 * Speech engines. Each engine has the same small interface:
 *   const e = new Engine({ onTranscript(text), onState(state, detail), ... });
 *   e.start(); e.stop();
 * onTranscript gets a rolling window of the most recent speech (final + interim),
 * so a reference split across two sentences is still found.
 *
 * States: 'idle' | 'loading' | 'starting' | 'listening' | 'error' | 'unsupported'
 *
 * BrowserSpeech - Chrome's built-in recognition. Needs internet, listens to the Windows default mic.
 * VoskEngine    - Vosk running in WebAssembly inside the page. Works with no internet once the
 *                 model file is cached, and can listen to any audio input (e.g. the mixer line-in).
 */
(function (root) {
  'use strict';

  const WINDOW = 600; // characters of recent speech kept for reference matching

  // ============================================================ browser engine

  class BrowserSpeech {
    static supported() {
      return !!(root.SpeechRecognition || root.webkitSpeechRecognition);
    }

    constructor(opts) {
      this.lang = opts.lang || 'en-US';
      this.onTranscript = opts.onTranscript || function () {};
      this.onState = opts.onState || function () {};
      this.want = false;
      this.rec = null;
      this.finalText = '';
      this.restartTimer = null;
      this.fatal = false;
    }

    start() {
      if (!BrowserSpeech.supported()) { this.onState('unsupported'); return; }
      this.want = true;
      this.fatal = false;
      this._begin();
    }

    stop() {
      this.want = false;
      clearTimeout(this.restartTimer);
      if (this.rec) { try { this.rec.stop(); } catch (e) { /* ignore */ } }
      this.onState('idle');
    }

    setLang(lang) {
      this.lang = lang;
      if (this.want) { try { this.rec && this.rec.stop(); } catch (e) { /* restarts via onend */ } }
    }

    _begin() {
      const R = root.SpeechRecognition || root.webkitSpeechRecognition;
      const rec = new R();
      this.rec = rec;
      rec.lang = this.lang;
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      this.onState('starting');

      rec.onstart = () => this.onState('listening');
      rec.onresult = (e) => {
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) this.finalText = (this.finalText + ' ' + r[0].transcript).slice(-WINDOW);
          else interim += ' ' + r[0].transcript;
        }
        this.onTranscript((this.finalText + ' ' + interim).trim().slice(-WINDOW));
      };
      rec.onerror = (e) => {
        if (e.error === 'no-speech' || e.error === 'aborted') return;
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
          this.fatal = true; this.want = false;
          this.onState('error', 'Microphone blocked. Allow the microphone for this page, then press Start again.');
        } else if (e.error === 'language-not-supported') {
          this.fatal = true; this.want = false;
          this.onState('error', 'This language is not supported by the browser engine. Try English (US).');
        } else if (e.error === 'network') {
          this.onState('error', 'The browser speech service cannot be reached (no internet). Switch the engine to Offline.');
        } else if (e.error === 'audio-capture') {
          this.fatal = true; this.want = false;
          this.onState('error', 'No microphone found. Check the default recording device in Windows.');
        } else {
          this.onState('error', 'Speech error: ' + e.error);
        }
      };
      rec.onend = () => {
        if (this.rec !== rec) return;
        if (this.want && !this.fatal) {
          this.restartTimer = setTimeout(() => { if (this.want) this._begin(); }, 300); // Chrome ends sessions on its own
        } else if (!this.fatal) {
          this.onState('idle');
        }
      };
      try { rec.start(); } catch (e) { this.onState('error', String(e)); }
    }
  }

  // ============================================================ offline engine

  // Tried in order. The first is the copy hosted with the site (run scripts/get-model.sh once).
  const MODEL_FILE = 'vosk-model-small-en-us-0.15.tar.gz';
  const DEFAULT_MODEL_URLS = [
    'models/' + MODEL_FILE,
    'https://ccoreilly.github.io/vosk-browser/models/' + MODEL_FILE,
  ];
  const MODEL_CACHE = 'sa-models';
  const MIN_MODEL_BYTES = 5 * 1024 * 1024;

  // Runs on the audio thread; hands the page small blocks of mono samples.
  const WORKLET_SRC = [
    'class SACapture extends AudioWorkletProcessor {',
    '  constructor() { super(); this.buf = new Float32Array(2048); this.n = 0; }',
    '  process(inputs) {',
    '    const ch = inputs[0] && inputs[0][0];',
    '    if (ch) {',
    '      for (let i = 0; i < ch.length; i++) {',
    '        this.buf[this.n++] = ch[i];',
    '        if (this.n === this.buf.length) { this.port.postMessage(this.buf.slice(0)); this.n = 0; }',
    '      }',
    '    }',
    '    return true;',
    '  }',
    '}',
    "registerProcessor('sa-capture', SACapture);",
  ].join('\n');

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      if (root.Vosk && root.Vosk.Model) { resolve(); return; }
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => (root.Vosk && root.Vosk.Model ? resolve() : reject(new Error('The speech engine file loaded but is not usable.')));
      s.onerror = () => reject(new Error('Could not load the speech engine file (' + src + ').'));
      document.head.appendChild(s);
    });
  }

  /**
   * Get the model as a blob: URL, from the browser cache when we have it, otherwise download it
   * (with progress) and cache it so the next start works with no internet.
   * Resolves { blobUrl, cached }.
   */
  async function fetchModel(url, onProgress) {
    let cache = null;
    try { cache = root.caches ? await root.caches.open(MODEL_CACHE) : null; } catch (e) { cache = null; }
    if (cache) {
      try {
        const hit = await cache.match(url);
        if (hit) {
          const b = await hit.blob();
          if (b.size >= MIN_MODEL_BYTES) return { blobUrl: URL.createObjectURL(b), cached: true };
        }
      } catch (e) { /* fall through to the network */ }
    }
    const res = await fetch(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const total = parseInt(res.headers.get('content-length') || '0', 10);
    let blob;
    if (res.body && res.body.getReader) {
      const reader = res.body.getReader();
      const chunks = [];
      let got = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        got += value.length;
        if (onProgress) onProgress(got, total);
      }
      blob = new Blob(chunks, { type: 'application/gzip' });
    } else {
      blob = await res.blob();
      if (onProgress) onProgress(blob.size, blob.size);
    }
    if (blob.size < MIN_MODEL_BYTES) throw new Error('that file is only ' + blob.size + ' bytes, so it is not a speech model');
    if (cache) {
      try { await cache.put(url, new Response(blob, { headers: { 'content-type': 'application/gzip' } })); } catch (e) { /* storage full or blocked */ }
    }
    return { blobUrl: URL.createObjectURL(blob), cached: false };
  }

  /**
   * Start the model in its worker and wait for it. Vosk's own createModel() never settles if the
   * model file is damaged, so this adds the missing error and time-out handling and kills the worker.
   */
  function createModelSafe(url, timeoutMs) {
    return new Promise((resolve, reject) => {
      const model = new root.Vosk.Model(url);
      let done = false;
      const kill = () => {
        try { model.terminate(); } catch (e) { /* ignore */ }
        try { if (model.worker) model.worker.terminate(); } catch (e) { /* ignore */ }
      };
      const finish = (err) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (err) { kill(); reject(err); } else resolve(model);
      };
      const timer = setTimeout(() => finish(new Error('the model did not finish loading in ' + Math.round(timeoutMs / 1000) + ' s, so the file may be damaged')), timeoutMs);
      model.on('load', (m) => finish(m && m.result ? null : new Error('the model file was rejected as invalid')));
      model.on('error', (m) => finish(new Error((m && m.error) || 'the model failed to start')));
      if (model.worker && model.worker.addEventListener) {
        model.worker.addEventListener('error', (ev) => finish(new Error((ev && ev.message) || 'the speech worker crashed')));
      }
    });
  }

  function friendlyAudioError(e) {
    const n = e && e.name;
    if (n === 'NotAllowedError' || n === 'SecurityError') return 'Microphone blocked. Allow audio input for this page, then press Start again.';
    if (n === 'NotFoundError') return 'No audio input was found. Plug in the mixer / sound card and press Refresh.';
    if (n === 'NotReadableError') return 'The audio input is busy in another program. Close it and try again.';
    return (e && e.message) || String(e);
  }

  /** List audio inputs. If askPermission, opens the mic briefly so the browser reveals device names. */
  async function listInputs(askPermission) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return [];
    if (askPermission) {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: true });
        s.getTracks().forEach((t) => t.stop());
      } catch (e) { /* the list below will just have no names */ }
    }
    const all = await navigator.mediaDevices.enumerateDevices();
    return all.filter((d) => d.kind === 'audioinput' && d.deviceId !== 'communications')
      .map((d, i) => ({ id: d.deviceId, label: d.label || 'Audio input ' + (i + 1) }));
  }

  class VoskEngine {
    static supported() {
      return !!((root.AudioContext || root.webkitAudioContext) && root.Worker &&
        typeof WebAssembly === 'object' && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    }

    /**
     * opts: onTranscript, onState, onProgress(received,total,source), onLevel(0..1),
     *       deviceId, grammar (array of words or null), modelUrls, libUrl
     */
    constructor(opts) {
      this.onTranscript = opts.onTranscript || function () {};
      this.onState = opts.onState || function () {};
      this.onProgress = opts.onProgress || function () {};
      this.onLevel = opts.onLevel || function () {};
      this.deviceId = opts.deviceId || '';
      this.grammar = opts.grammar || null;
      this.modelUrls = (opts.modelUrls || DEFAULT_MODEL_URLS).map((u) => new URL(u, root.location.href).href);
      this.libUrl = opts.libUrl || 'vendor/vosk.js';
      this.modelTimeout = (opts.modelTimeoutSec || 90) * 1000;
      this.model = null;
      this.rec = null;
      this.ctx = null;
      this.stream = null;
      this.nodes = [];
      this.want = false;
      this.run = 0;
      this.finalText = '';
      this.lastLevel = 0;
      this.notice = '';
    }

    setDevice(id) { this.deviceId = id || ''; }
    setGrammar(words) { this.grammar = words || null; }

    async start() {
      this.want = true;
      const run = ++this.run;
      const stale = () => !this.want || run !== this.run;
      this.finalText = '';
      try {
        this.onState('loading', 'Loading the offline speech engine\u2026');
        await loadScript(this.libUrl);
        if (stale()) return;
        if (!this.model) this.model = await this._loadModel(stale);
        if (stale()) return;
        this.onState('starting');
        await this._openAudio(stale);
        if (stale()) { this._closeAudio(); return; }
        this.onState('listening', this.notice);
      } catch (e) {
        if (stale()) return;
        this.want = false;
        this._closeAudio();
        this.onState('error', (e && e.message) || String(e));
      }
    }

    stop() {
      this.want = false;
      this.run++;
      this._closeAudio();
      this.onState('idle');
    }

    async _loadModel(stale) {
      const failures = [];
      for (const url of this.modelUrls) {
        if (stale()) return null;
        let blobUrl = null;
        try {
          const label = /^https?:\/\/(localhost|127\.|\[::1\])/.test(url) || url.startsWith(root.location.origin) ? 'this site' : new URL(url).host;
          this.onState('loading', 'Getting the speech model from ' + label + '\u2026');
          const got = await fetchModel(url, (a, b) => this.onProgress(a, b, label));
          blobUrl = got.blobUrl;
          this.onState('loading', got.cached ? 'Starting the speech model\u2026' : 'Unpacking the speech model (a few seconds)\u2026');
          const model = await createModelSafe(blobUrl, this.modelTimeout);
          URL.revokeObjectURL(blobUrl);
          return model;
        } catch (e) {
          if (blobUrl) URL.revokeObjectURL(blobUrl);
          failures.push(new URL(url).host + ': ' + ((e && e.message) || e));
        }
      }
      const hosted = failures.length ? failures.join(' | ') : 'no model address';
      throw new Error('Could not load the offline speech model (' + hosted + '). ' +
        'Run scripts/get-model.sh once (see docs/SETUP.md), or connect to the internet for the first start.');
    }

    async _openAudio(stale) {
      const audio = { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true };
      let usedFallback = false;
      if (this.deviceId) audio.deviceId = { exact: this.deviceId };
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({ audio });
      } catch (e) {
        if (this.deviceId && (e.name === 'OverconstrainedError' || e.name === 'NotFoundError')) {
          delete audio.deviceId; usedFallback = true;
          this.stream = await navigator.mediaDevices.getUserMedia({ audio }).catch((e2) => { throw new Error(friendlyAudioError(e2)); });
        } else {
          throw new Error(friendlyAudioError(e));
        }
      }
      if (stale()) return;
      const AC = root.AudioContext || root.webkitAudioContext;
      try { this.ctx = new AC({ sampleRate: 16000 }); } catch (e) { this.ctx = new AC(); }
      if (this.ctx.state === 'suspended') { try { await this.ctx.resume(); } catch (e) { /* user gesture rules */ } }
      const rate = this.ctx.sampleRate;

      const grammar = this.grammar && this.grammar.length ? JSON.stringify(this.grammar.concat(['[unk]'])) : undefined;
      const rec = grammar ? new this.model.KaldiRecognizer(rate, grammar) : new this.model.KaldiRecognizer(rate);
      this.rec = rec;
      rec.on('result', (m) => {
        const t = m && m.result && m.result.text;
        if (t) { this.finalText = (this.finalText + ' ' + t).trim().slice(-WINDOW); this.onTranscript(this.finalText); }
      });
      rec.on('partialresult', (m) => {
        const p = m && m.result && m.result.partial;
        if (p) this.onTranscript((this.finalText + ' ' + p).trim().slice(-WINDOW));
      });
      rec.on('error', (m) => { this.onState('error', 'Speech engine error: ' + (m && m.error)); });

      const feed = (samples) => {
        if (!this.rec) return;
        let sum = 0;
        for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
        this.onLevel(Math.min(1, Math.sqrt(sum / samples.length) * 4));
        try { this.rec.acceptWaveformFloat(samples, rate); } catch (e) { /* recognizer was removed */ }
      };

      const source = this.ctx.createMediaStreamSource(this.stream);
      const sink = this.ctx.createGain();
      sink.gain.value = 0;                     // keeps the graph running without playing the sound back
      sink.connect(this.ctx.destination);
      this.nodes = [source, sink];

      let worklet = false;
      if (this.ctx.audioWorklet && root.AudioWorkletNode) {
        try {
          const url = URL.createObjectURL(new Blob([WORKLET_SRC], { type: 'application/javascript' }));
          await this.ctx.audioWorklet.addModule(url);
          URL.revokeObjectURL(url);
          const node = new AudioWorkletNode(this.ctx, 'sa-capture', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1 });
          node.port.onmessage = (ev) => feed(ev.data);
          source.connect(node); node.connect(sink);
          this.nodes.push(node);
          worklet = true;
        } catch (e) { worklet = false; }
      }
      if (!worklet) {
        const node = this.ctx.createScriptProcessor(4096, 1, 1);
        node.onaudioprocess = (ev) => feed(new Float32Array(ev.inputBuffer.getChannelData(0)));
        source.connect(node); node.connect(sink);
        this.nodes.push(node);
      }

      const track = this.stream.getAudioTracks()[0];
      if (track) track.onended = () => { if (this.want) { this.want = false; this._closeAudio(); this.onState('error', 'The audio input was disconnected.'); } };
      this.notice = usedFallback ? 'The saved audio input was not found, so the default input is being used.' : '';
    }

    _closeAudio() {
      this.nodes.forEach((n) => { try { n.disconnect(); } catch (e) { /* ignore */ } });
      this.nodes = [];
      if (this.stream) { this.stream.getTracks().forEach((t) => { t.onended = null; t.stop(); }); this.stream = null; }
      if (this.ctx) { try { this.ctx.close(); } catch (e) { /* ignore */ } this.ctx = null; }
      if (this.rec) { try { this.rec.remove(); } catch (e) { /* ignore */ } this.rec = null; }
      this.onLevel(0);
    }
  }

  root.SAVoice = { BrowserSpeech, VoskEngine, listInputs, DEFAULT_MODEL_URLS, MODEL_FILE };
})(typeof window !== 'undefined' ? window : globalThis);
