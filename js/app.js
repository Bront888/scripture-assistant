/* Scripture Assistant - control panel */
(function () {
  'use strict';

  var S = window.Scripture;
  var BOOKS = window.KJV;
  var $ = function (id) { return document.getElementById(id); };

  // ------------------------------------------------------------ settings store
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem('sa.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem('sa.' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } }
  };
  var settings = {
    obs: Object.assign({ host: 'localhost', port: 4455, password: '' }, store.get('obs', {})),
    style: Object.assign({ layout: 'lower', theme: 'dark', scale: 100, bg: 80 }, store.get('style', {})),
    voice: Object.assign({ auto: true, lang: 'en-US', engine: 'browser', deviceId: '', grammar: false }, store.get('voice', {})),
    obsAuto: store.get('obsAuto', false)
  };

  var preview = null;       // {bookIndex, chapter, verseStart, verseEnd, provisional}
  var live = null;
  var history = store.get('history', []);
  var results = [];
  var sel = -1;
  var lastVoiceKey = '';

  // ------------------------------------------------------------------- verses
  function verseList(ref) {
    var chapter = BOOKS[ref.bookIndex].chapters[ref.chapter - 1] || [];
    var s = ref.verseStart || 1;
    var e = ref.verseEnd || s;
    var out = [];
    for (var v = s; v <= e && v <= chapter.length; v++) out.push({ n: v, text: chapter[v - 1] });
    return out;
  }
  function labelOf(ref) { return S.buildLabel(ref); }
  function normalize(ref) {
    var r = { bookIndex: ref.bookIndex, chapter: ref.chapter, verseStart: ref.verseStart, verseEnd: ref.verseEnd || null, provisional: false };
    if (r.verseStart == null) { r.verseStart = 1; r.verseEnd = null; r.provisional = true; }
    return r;
  }
  function fillVerses(el, verses) {
    el.textContent = '';
    var multi = verses.length > 1;
    verses.forEach(function (v, i) {
      if (multi) { var s = document.createElement('sup'); s.textContent = v.n; el.appendChild(s); }
      el.appendChild(document.createTextNode(v.text + (i < verses.length - 1 ? ' ' : '')));
    });
  }

  function step(ref, d) {
    var b = ref.bookIndex, c = ref.chapter, v;
    if (d > 0) {
      v = (ref.verseEnd || ref.verseStart) + 1;
      if (v > BOOKS[b].chapters[c - 1].length) {
        if (c < BOOKS[b].chapters.length) { c++; v = 1; }
        else if (b < BOOKS.length - 1) { b++; c = 1; v = 1; }
        else v = BOOKS[b].chapters[c - 1].length;
      }
    } else {
      v = ref.verseStart - 1;
      if (v < 1) {
        if (c > 1) { c--; v = BOOKS[b].chapters[c - 1].length; }
        else if (b > 0) { b--; c = BOOKS[b].chapters.length; v = BOOKS[b].chapters[c - 1].length; }
        else v = 1;
      }
    }
    return { bookIndex: b, chapter: c, verseStart: v, verseEnd: null, provisional: false };
  }

  // ------------------------------------------------------------ rendering
  function renderPreview() {
    var has = !!preview;
    $('btnLive').disabled = !has;
    if (!has) return;
    $('pvLabel').textContent = labelOf(preview);
    $('pvLabel').classList.remove('muted');
    var el = $('pvText');
    el.classList.remove('muted');
    fillVerses(el, verseList(preview));
    el.scrollTop = 0;
    $('pvNote').textContent = preview.provisional ? 'Showing verse 1 - waiting for the verse number' : '';
  }

  function renderLive() {
    var on = !!live;
    $('btnClear').disabled = !on;
    $('lvBadge').textContent = on ? 'LIVE' : 'OFF';
    $('lvBadge').className = 'badge ' + (on ? 'on' : 'off');
    document.querySelector('.card.live').classList.toggle('on', on);
    if (on) {
      $('lvLabel').textContent = labelOf(live);
      var el = $('lvText'); el.classList.remove('muted');
      fillVerses(el, verseList(live));
    } else {
      $('lvLabel').textContent = '\u2014';
      var e2 = $('lvText'); e2.classList.add('muted');
      e2.textContent = 'Nothing is showing in OBS.';
    }
  }

  function renderHistory() {
    var ul = $('history');
    ul.textContent = '';
    if (!history.length) {
      var li = document.createElement('li'); li.className = 'muted'; li.textContent = 'Verses you show will be listed here.'; ul.appendChild(li); return;
    }
    history.slice(0, 15).forEach(function (h) {
      var li = document.createElement('li');
      var a = document.createElement('div'); a.textContent = labelOf(h);
      var t = document.createElement('span'); t.textContent = h.time || '';
      li.appendChild(a); li.appendChild(t);
      li.title = 'Click to preview, double-click to show';
      li.addEventListener('click', function () { setPreview(h); });
      li.addEventListener('dblclick', function () { setPreview(h); goLive(); });
      ul.appendChild(li);
    });
  }

  // ------------------------------------------------------------- core actions
  function setPreview(ref) {
    if (!ref) return;
    preview = normalize(ref);
    renderPreview();
  }

  function payloadFor(ref) {
    return { type: 'show', id: Date.now(), label: labelOf(ref), version: 'KJV', verses: verseList(ref), style: settings.style };
  }

  function goLive() {
    if (!preview) return;
    live = { bookIndex: preview.bookIndex, chapter: preview.chapter, verseStart: preview.verseStart, verseEnd: preview.verseEnd, provisional: false };
    link.send(payloadFor(live));
    renderLive();
    var d = new Date();
    var time = (d.getHours() < 10 ? '0' : '') + d.getHours() + ':' + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes();
    var entry = { bookIndex: live.bookIndex, chapter: live.chapter, verseStart: live.verseStart, verseEnd: live.verseEnd, time: time };
    if (!history.length || labelOf(history[0]) !== labelOf(entry)) history.unshift(entry);
    history = history.slice(0, 30);
    store.set('history', history);
    renderHistory();
  }

  function clearLive() {
    link.send({ type: 'clear' });
    live = null;
    renderLive();
  }

  function stepPreview(d) {
    if (!preview) return;
    preview = step(preview, d);
    renderPreview();
  }

  // ------------------------------------------------------------------- search
  var allLower = null;
  function textSearch(q) {
    if (!allLower) {
      allLower = [];
      BOOKS.forEach(function (b, bi) { b.chapters.forEach(function (c, ci) { c.forEach(function (t, vi) { allLower.push([bi, ci + 1, vi + 1, t.toLowerCase()]); }); }); });
    }
    var phrase = q.toLowerCase().replace(/\s+/g, ' ').trim();
    var words = phrase.split(' ').filter(function (w) { return w.length > 1; });
    if (!words.length) return [];
    var exact = [], loose = [];
    for (var i = 0; i < allLower.length && exact.length < 40; i++) {
      var t = allLower[i][3];
      if (t.indexOf(phrase) !== -1) exact.push(allLower[i]);
      else if (loose.length < 40 && words.every(function (w) { return t.indexOf(w) !== -1; })) loose.push(allLower[i]);
    }
    return exact.concat(loose).slice(0, 40).map(function (r) {
      return { bookIndex: r[0], chapter: r[1], verseStart: r[2], verseEnd: null, text: BOOKS[r[0]].chapters[r[1] - 1][r[2] - 1] };
    });
  }

  function hideResults() { results = []; sel = -1; $('results').hidden = true; $('results').textContent = ''; }
  function showResults(list) {
    results = list; sel = list.length ? 0 : -1;
    var ul = $('results'); ul.textContent = '';
    list.forEach(function (r, i) {
      var li = document.createElement('li');
      var b = document.createElement('b'); b.textContent = labelOf(r);
      li.appendChild(b);
      li.appendChild(document.createTextNode(r.text.length > 110 ? r.text.slice(0, 110) + '\u2026' : r.text));
      li.addEventListener('mousedown', function (e) { e.preventDefault(); pick(i); });
      ul.appendChild(li);
    });
    ul.hidden = !list.length;
    markSel();
  }
  function markSel() {
    var items = $('results').children;
    for (var i = 0; i < items.length; i++) items[i].classList.toggle('sel', i === sel);
    if (items[sel]) items[sel].scrollIntoView({ block: 'nearest' });
  }
  function pick(i) {
    var r = results[i]; if (!r) return;
    setPreview(r);
    hideResults();
    $('search').value = '';
    setHint('');
  }
  function setHint(text, err) { var h = $('hint'); h.textContent = text; h.className = 'hint' + (err ? ' err' : ''); }
  function flashBad() { var s = $('search'); s.classList.remove('bad'); void s.offsetWidth; s.classList.add('bad'); }

  function onSearchInput() {
    var q = $('search').value.trim();
    hideResults(); setHint('');
    if (!q) return;
    var ref = S.parseReference(q);
    if (ref) {
      setPreview(ref);
      if (ref.warning) setHint(ref.warning, true);
      else setHint('Press Enter to show ' + ref.label + ' on screen');
      return;
    }
    if (q.length >= 4) {
      var found = textSearch(q);
      if (found.length) { showResults(found); setHint(found.length + ' verse' + (found.length > 1 ? 's' : '') + ' found - use the arrow keys, Enter to preview'); }
      else setHint('No match', true);
    }
  }

  $('search').addEventListener('input', onSearchInput);
  $('search').addEventListener('keydown', function (e) {
    var open = !$('results').hidden;
    if (open && e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(results.length - 1, sel + 1); markSel(); return; }
    if (open && e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); markSel(); return; }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (open && sel >= 0) { pick(sel); return; }
      var q = $('search').value.trim();
      if (q) {
        var ref = S.parseReference(q);
        if (!ref || ref.warning) { flashBad(); return; }
      }
      if (!preview) { flashBad(); return; }
      goLive();
      $('search').value = ''; setHint(''); hideResults();
    }
  });
  $('search').addEventListener('blur', function () {
    setTimeout(function () { if (document.activeElement !== $('search')) hideResults(); }, 150);
  });

  // ----------------------------------------------------------------- buttons
  $('btnLive').addEventListener('click', function () { goLive(); $('search').focus(); });
  $('btnClear').addEventListener('click', function () { clearLive(); $('search').focus(); });
  $('btnPrev').addEventListener('click', function () { stepPreview(-1); $('search').focus(); });
  $('btnNext').addEventListener('click', function () { stepPreview(1); $('search').focus(); });

  document.addEventListener('keydown', function (e) {
    var t = e.target;
    var field = t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA');
    if (e.key === 'Escape') {
      clearLive(); $('search').value = ''; setHint(''); hideResults();
      return;
    }
    if (field) return;
    var onButton = t && t.tagName === 'BUTTON';
    if (e.key === 'Enter' && !onButton) { e.preventDefault(); goLive(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); stepPreview(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); stepPreview(-1); }
    else if (e.key === '/') { e.preventDefault(); $('search').focus(); }
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { $('search').focus(); }
  });

  // ------------------------------------------------------------------- voice
  var engine = null;          // the active engine object
  var engineKind = null;      // 'browser' | 'vosk'
  var micOn = false;
  var level = 0;

  function setPill(id, cls, text) {
    var p = $(id); p.className = 'pill ' + cls; p.querySelector('b').textContent = text;
  }

  function showMsg(id, text, cls) {
    var m = $(id);
    m.hidden = !text; m.className = 'msg' + (cls ? ' ' + cls : ''); m.textContent = text || '';
  }

  function onVoiceState(state, detail) {
    showMsg('voiceMsg', '');
    var prog = $('modelProgress');
    if (state !== 'loading') { prog.hidden = true; showMsg('modelMsg', ''); }
    if (state === 'listening') {
      setPill('pillMic', 'ok', engineKind === 'vosk' ? 'Listening (offline)' : 'Listening');
      if (detail) showMsg('voiceMsg', detail, '');
    }
    else if (state === 'loading') { setPill('pillMic', 'busy', 'Loading speech model\u2026'); showMsg('modelMsg', detail || 'Loading\u2026', ''); }
    else if (state === 'starting') { setPill('pillMic', 'busy', 'Mic starting\u2026'); }
    else if (state === 'idle') { setPill('pillMic', '', 'Mic off'); micOn = false; }
    else if (state === 'unsupported') {
      setPill('pillMic', 'bad', 'Not supported'); micOn = false;
      showMsg('voiceMsg', 'This browser has no speech recognition. Open the panel in Google Chrome or Edge, or switch the engine to Offline.', 'err');
    } else if (state === 'error') {
      setPill('pillMic', 'bad', 'Mic problem');
      showMsg('voiceMsg', detail || 'Speech error', 'err');
      if (!engine || !engine.want) micOn = false;
    }
    $('btnMic').textContent = micOn ? 'Stop listening' : 'Start listening';
    $('btnMic').classList.toggle('mic-on', micOn);
  }

  function onTranscript(text) {
    var tr = $('transcript');
    tr.textContent = text.slice(-300);
    tr.scrollTop = tr.scrollHeight;
    if (!settings.voice.auto) return;
    var ref = S.findInSpeech(text);
    if (!ref) return;
    if (ref.label === lastVoiceKey) return;
    lastVoiceKey = ref.label;
    $('heard').textContent = 'Heard: ' + ref.label + (ref.complete ? '' : ' \u2026 waiting for the verse');
    if ($('search').value.trim()) return;           // the operator is typing, do not interrupt
    setPreview(ref);
  }

  function onModelProgress(got, total, source) {
    var prog = $('modelProgress');
    prog.hidden = false;
    if (total > 0) {
      prog.max = 100; prog.value = Math.round((got / total) * 100);
      showMsg('modelMsg', 'Downloading the speech model from ' + source + ': ' + (got / 1048576).toFixed(0) + ' of ' + (total / 1048576).toFixed(0) + ' MB (first time only)', '');
    } else {
      prog.removeAttribute('value');
      showMsg('modelMsg', 'Downloading the speech model from ' + source + ': ' + (got / 1048576).toFixed(0) + ' MB (first time only)', '');
    }
  }

  function onLevel(v) {
    level = v;
    $('meterBar').style.width = Math.round(v * 100) + '%';
  }

  function modelUrlsFromPage() {
    var custom = new URLSearchParams(location.search).get('model');
    var urls = window.SAVoice.DEFAULT_MODEL_URLS.slice();
    return custom ? [custom].concat(urls) : urls;
  }

  function makeEngine(kind) {
    if (kind === 'vosk') {
      return new window.SAVoice.VoskEngine({
        onTranscript: onTranscript, onState: onVoiceState, onProgress: onModelProgress, onLevel: onLevel,
        deviceId: settings.voice.deviceId, grammar: settings.voice.grammar ? S.vocabulary() : null,
        modelUrls: modelUrlsFromPage(),
        modelTimeoutSec: parseInt(new URLSearchParams(location.search).get('modeltimeout') || '90', 10)
      });
    }
    return new window.SAVoice.BrowserSpeech({ lang: settings.voice.lang, onTranscript: onTranscript, onState: onVoiceState });
  }

  function applyEngineUi() {
    var vosk = settings.voice.engine === 'vosk';
    $('voskOpts').hidden = !vosk;
    $('lang').hidden = vosk;
    $('browserNote').hidden = vosk;
    if (vosk && !window.SAVoice.VoskEngine.supported()) {
      showMsg('voiceMsg', 'The offline engine needs a recent Chrome or Edge on a secure page (https:// or localhost).', 'err');
    } else if (!vosk) { showMsg('voiceMsg', ''); }
  }

  function fillDevices(list) {
    var sel = $('device');
    var keep = settings.voice.deviceId || '';
    sel.textContent = '';
    var def = document.createElement('option'); def.value = ''; def.textContent = 'Default input'; sel.appendChild(def);
    list.forEach(function (d) {
      var o = document.createElement('option'); o.value = d.id; o.textContent = d.label; sel.appendChild(o);
    });
    sel.value = keep;
    if (sel.value !== keep) sel.value = '';
  }
  function refreshDevices(ask) {
    return window.SAVoice.listInputs(!!ask).then(fillDevices).catch(function () { /* no devices API */ });
  }

  function stopEngine() {
    if (engine && micOn) engine.stop();
    micOn = false;
    onLevel(0);
  }

  $('btnMic').addEventListener('click', function () {
    if (micOn) { stopEngine(); onVoiceState('idle'); $('search').focus(); return; }
    var kind = settings.voice.engine;
    if (!engine || engineKind !== kind) { engine = makeEngine(kind); engineKind = kind; }
    if (kind === 'vosk') { engine.setDevice(settings.voice.deviceId); engine.setGrammar(settings.voice.grammar ? S.vocabulary() : null); }
    lastVoiceKey = '';
    micOn = true;
    engine.start();
    if (kind === 'browser') onVoiceState('starting');
    $('btnMic').textContent = 'Stop listening';
    $('btnMic').classList.add('mic-on');
    $('search').focus();
  });

  $('engine').value = settings.voice.engine;
  $('engine').addEventListener('change', function () {
    stopEngine(); onVoiceState('idle');
    settings.voice.engine = $('engine').value; store.set('voice', settings.voice); store.set('engineChosen', true);
    applyEngineUi();
    if (settings.voice.engine === 'vosk') refreshDevices(false);
  });
  $('device').addEventListener('change', function () {
    settings.voice.deviceId = $('device').value; store.set('voice', settings.voice);
    if (micOn && engineKind === 'vosk') { stopEngine(); $('btnMic').click(); }   // restart on the new input
  });
  $('btnDevices').addEventListener('click', function () { refreshDevices(true); });
  $('grammar').checked = !!settings.voice.grammar;
  $('grammar').addEventListener('change', function () {
    settings.voice.grammar = $('grammar').checked; store.set('voice', settings.voice);
    if (micOn && engineKind === 'vosk') { stopEngine(); $('btnMic').click(); }
  });
  $('lang').value = settings.voice.lang;
  $('lang').addEventListener('change', function () {
    settings.voice.lang = $('lang').value; store.set('voice', settings.voice);
    if (engine && engineKind === 'browser') engine.setLang(settings.voice.lang);
  });
  $('auto').checked = settings.voice.auto;
  $('auto').addEventListener('change', function () { settings.voice.auto = $('auto').checked; store.set('voice', settings.voice); });

  // --------------------------------------------------------------- OBS link
  var link = new window.SALink.Link('panel', {
    onMessage: function (m) {
      if (m.type === 'hello') {                      // an overlay just opened or reconnected
        link.send({ type: 'style', style: settings.style });
        if (live) link.send(payloadFor(live)); else link.send({ type: 'clear' });
      }
    },
    onStatus: onObsStatus
  });

  var obsText = {
    idle: ['', 'Not connected'],
    connecting: ['busy', 'Connecting\u2026'],
    connected: ['ok', 'Connected to OBS'],
    'auth-failed': ['bad', 'Wrong password'],
    unreachable: ['bad', 'Cannot reach OBS'],
    lost: ['bad', 'Connection lost - retrying']
  };
  function onObsStatus(state, detail) {
    var t = obsText[state] || ['', state];
    var pillText = state === 'connected' ? 'OBS connected' : state === 'idle' ? 'OBS not connected' : 'OBS: ' + t[1].toLowerCase();
    setPill('pillObs', t[0], pillText);
    var m = $('obsMsg');
    m.className = 'msg inline' + (state === 'connected' ? ' ok' : (t[0] === 'bad' ? ' err' : ''));
    var extra = '';
    if (state === 'unreachable') extra = ' In OBS open Tools \u203A WebSocket Server Settings, tick Enable, and check the port.';
    if (state === 'auth-failed') extra = ' Check the password in OBS Tools \u203A WebSocket Server Settings.';
    m.textContent = t[1] + (detail && state === 'connected' ? ' (' + detail + ')' : '') + extra;
    var connecting = state === 'connecting' || state === 'connected' || state === 'lost' || state === 'unreachable';
    $('btnObs').textContent = connecting ? 'Disconnect' : 'Connect';
    if (state === 'connected') { link.send({ type: 'style', style: settings.style }); }
  }

  function readObsFields() {
    settings.obs.host = $('obsHost').value.trim() || 'localhost';
    settings.obs.port = parseInt($('obsPort').value, 10) || 4455;
    settings.obs.password = $('obsPw').value;
    store.set('obs', settings.obs);
    updateOverlayUrl();
  }
  function overlayUrl(extra) {
    var u = new URL('overlay.html', location.href);
    var o = settings.obs;
    if (o.host && o.host !== 'localhost') u.searchParams.set('host', o.host);
    if (String(o.port) !== '4455') u.searchParams.set('port', o.port);
    if (o.password) u.searchParams.set('pw', o.password);
    if (extra) Object.keys(extra).forEach(function (k) { u.searchParams.set(k, extra[k]); });
    return u.href;
  }
  function updateOverlayUrl() {
    $('overlayUrl').value = overlayUrl();
    $('testLink').href = overlayUrl({ debug: 1, port: 0 });
  }

  $('obsHost').value = settings.obs.host;
  $('obsPort').value = settings.obs.port;
  $('obsPw').value = settings.obs.password;
  ['obsHost', 'obsPort', 'obsPw'].forEach(function (id) { $(id).addEventListener('input', readObsFields); });
  updateOverlayUrl();

  $('btnObs').addEventListener('click', function () {
    if (link.want) { link.disconnectObs(); settings.obsAuto = false; store.set('obsAuto', false); return; }
    readObsFields();
    link.connectObs(settings.obs);
    settings.obsAuto = true; store.set('obsAuto', true);
  });
  $('btnCopy').addEventListener('click', function () {
    var inp = $('overlayUrl'); inp.select();
    var done = function () { $('btnCopy').textContent = 'Copied'; setTimeout(function () { $('btnCopy').textContent = 'Copy'; }, 1500); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(inp.value).then(done, function () { document.execCommand('copy'); done(); });
    else { document.execCommand('copy'); done(); }
  });

  // -------------------------------------------------------------- look options
  function bindStyle() {
    $('optLayout').value = settings.style.layout;
    $('optTheme').value = settings.style.theme;
    $('optScale').value = settings.style.scale; $('outScale').textContent = settings.style.scale + '%';
    $('optBg').value = settings.style.bg; $('outBg').textContent = settings.style.bg + '%';
    var changed = function () {
      settings.style.layout = $('optLayout').value;
      settings.style.theme = $('optTheme').value;
      settings.style.scale = parseInt($('optScale').value, 10);
      settings.style.bg = parseInt($('optBg').value, 10);
      $('outScale').textContent = settings.style.scale + '%';
      $('outBg').textContent = settings.style.bg + '%';
      store.set('style', settings.style);
      link.send({ type: 'style', style: settings.style });
    };
    ['optLayout', 'optTheme', 'optScale', 'optBg'].forEach(function (id) { $(id).addEventListener('input', changed); });
  }
  bindStyle();

  // ------------------------------------------------------------------- start
  renderHistory();
  renderLive();
  if (!store.get('engineChosen', false) && navigator.onLine === false) settings.voice.engine = 'vosk';   // no internet: start on the offline engine
  $('engine').value = settings.voice.engine;
  applyEngineUi();
  if (settings.voice.engine === 'vosk') refreshDevices(false);
  else if (!window.SAVoice.BrowserSpeech.supported()) onVoiceState('unsupported');
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('sw.js').catch(function () { /* offline caching is optional */ });
  }
  if (settings.obsAuto) link.connectObs(settings.obs);
  $('search').focus();
})();
