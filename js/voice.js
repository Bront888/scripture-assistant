/*
 * Speech engines. Each engine has the same small interface:
 *   const e = new Engine({ lang, onTranscript(text), onState(state, detail) });
 *   e.start(); e.stop();
 * onTranscript gets a rolling window of the most recent speech (final + interim),
 * so a reference split across two sentences is still found.
 *
 * States: 'idle' | 'starting' | 'listening' | 'error' | 'unsupported'
 */
(function (root) {
  'use strict';

  const WINDOW = 600; // characters of recent speech kept for reference matching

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
          this.onState('error', 'The browser speech service cannot be reached (no internet). Use the offline engine.');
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

  root.SAVoice = { BrowserSpeech };
})(typeof window !== 'undefined' ? window : globalThis);
