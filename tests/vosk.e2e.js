// Offline engine end-to-end test. Run with: node tests/vosk.e2e.js   (needs playwright)
//
// Uses Chrome's fake microphone and a stand-in model file, so it checks everything around the
// speech model (loading, caching, offline use, audio capture, device handling, UI) but not the
// recognition quality of the real model.
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const MODEL_PATH = '/models/vosk-model-small-en-us-0.15.tar.gz';

// ---- stand-in model: a gzip tar over 5 MB with the files a real model has
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sa-model-'));
fs.mkdirSync(path.join(tmp, 'm/am'), { recursive: true });
fs.mkdirSync(path.join(tmp, 'm/conf'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'm/am/final.mdl'), require('crypto').randomBytes(6 * 1024 * 1024));
fs.writeFileSync(path.join(tmp, 'm/conf/model.conf'), 'x');
execSync('tar czf model.tar.gz m', { cwd: tmp });
const FAKE_MODEL = fs.readFileSync(path.join(tmp, 'model.tar.gz'));

const hits = {};
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(req.url.split('?')[0]);
  hits[p] = (hits[p] || 0) + 1;
  if (p === MODEL_PATH || p === '/alt/good.tar.gz') {
    res.writeHead(200, { 'content-type': 'application/gzip', 'content-length': FAKE_MODEL.length });
    return res.end(FAKE_MODEL);
  }
  const f = path.join(ROOT, p === '/' ? 'index.html' : p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nope'); }
  res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

const STUB = `
window.__vosk = { models: [], chunks: 0, lastLen: 0, lastType: '', rate: 0, sr: 0, grammar: undefined, removed: false, rec: null };
window.Vosk = { Model: class {
  constructor(url) { __vosk.models.push(url); this.h = {}; setTimeout(() => this.h.load && this.h.load({ event: 'load', result: true }), 30); }
  on(ev, f) { this.h[ev] = f; }
  terminate() {}
  get KaldiRecognizer() { return class {
    constructor(rate, grammar) { __vosk.rate = rate; __vosk.grammar = grammar; this.h = {}; __vosk.rec = this; }
    on(ev, f) { this.h[ev] = f; }
    acceptWaveformFloat(buf, sr) { __vosk.chunks++; __vosk.lastLen = buf.length; __vosk.lastType = buf.constructor.name; __vosk.sr = sr; }
    remove() { __vosk.removed = true; }
  }; }
} };
`;

const results = [];
const ok = (name, cond, extra) => results.push((cond ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? '  ' + extra : ''));

async function newContext(browser, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, permissions: ['microphone'], ...opts });
  await ctx.route('**/ccoreilly.github.io/**', (r) => r.abort());      // keep the test off the public internet
  return ctx;
}

(async () => {
  await new Promise((r) => server.listen(0, r));
  const base = 'http://localhost:' + server.address().port + '/';
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const errors = [];

  // =============================== 1. stubbed engine: capture, results, caching, offline
  let ctx = await newContext(browser);
  await ctx.route('**/vendor/vosk.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB }));
  let page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base);

  await page.selectOption('#engine', 'vosk');
  ok('offline options shown', await page.isVisible('#voskOpts'));
  ok('language picker hidden for offline', !(await page.isVisible('#lang')));
  await page.click('#btnMic');
  await page.waitForFunction(() => document.getElementById('pillMic').textContent.includes('Listening (offline)'), null, { timeout: 15000 });
  ok('listening (offline)', true);
  ok('model handed over as a blob URL', (await page.evaluate(() => __vosk.models[0])).startsWith('blob:'));
  ok('model downloaded once', hits[MODEL_PATH] === 1, 'hits=' + hits[MODEL_PATH]);
  await page.waitForFunction(() => __vosk.chunks > 5, null, { timeout: 8000 });
  const cap = await page.evaluate(() => ({ len: __vosk.lastLen, type: __vosk.lastType, rate: __vosk.rate, sr: __vosk.sr }));
  ok('audio reaches the recognizer', cap.len === 2048 && cap.type === 'Float32Array', JSON.stringify(cap));
  ok('recognizer rate matches audio rate (16 kHz)', cap.rate === 16000 && cap.sr === 16000);
  ok('no grammar by default', (await page.evaluate(() => __vosk.grammar)) === undefined);
  let peak = 0;
  for (let i = 0; i < 40 && peak < 5; i++) { peak = Math.max(peak, parseInt(await page.evaluate(() => document.getElementById('meterBar').style.width) || '0', 10)); await page.waitForTimeout(100); }
  ok('level meter moves with the audio', peak > 0, 'peak=' + peak + '%');

  await page.evaluate(() => __vosk.rec.h.partialresult({ result: { partial: 'turn with me to first corinthians chapter thirteen' } }));
  ok('partial result opens chapter in preview', (await page.textContent('#pvLabel')) === '1 Corinthians 13:1', await page.textContent('#pvLabel'));
  await page.evaluate(() => __vosk.rec.h.partialresult({ result: { partial: 'turn with me to first corinthians chapter thirteen verse four through seven' } }));
  ok('verse range from partial result', (await page.textContent('#pvLabel')) === '1 Corinthians 13:4-7', await page.textContent('#pvLabel'));
  await page.evaluate(() => __vosk.rec.h.result({ result: { text: 'turn with me to first corinthians chapter thirteen verse four through seven' } }));
  await page.evaluate(() => __vosk.rec.h.partialresult({ result: { partial: 'now john three sixteen' } }));
  ok('final text then new partial still parsed', (await page.textContent('#pvLabel')) === 'John 3:16', await page.textContent('#pvLabel'));
  await page.screenshot({ path: path.join(tmp, 'panel-offline.png') });

  await page.click('#btnMic');
  ok('stop releases the recognizer', await page.evaluate(() => __vosk.removed));
  ok('pill back to Mic off', (await page.textContent('#pillMic')).includes('Mic off'));

  // grammar switch
  await page.check('#grammar');
  await page.click('#btnMic');
  await page.waitForFunction(() => document.getElementById('pillMic').textContent.includes('Listening'), null, { timeout: 15000 });
  const g = JSON.parse(await page.evaluate(() => __vosk.grammar));
  ok('bible-words grammar passed to recognizer', Array.isArray(g) && g.includes('chapter') && g.includes('corinthians') && g.includes('[unk]'), g.length + ' entries');
  ok('model reused in the same session', (await page.evaluate(() => __vosk.models.length)) === 1);
  await page.click('#btnMic');
  await page.uncheck('#grammar');

  // device list: fake device appears and can be chosen
  await page.click('#btnDevices');
  await page.waitForFunction(() => document.getElementById('device').options.length > 1, null, { timeout: 5000 });
  const opts = await page.$$eval('#device option', (o) => o.map((x) => x.textContent));
  ok('audio inputs listed with names', opts.length > 1 && !/^Audio input/.test(opts[1]), JSON.stringify(opts));
  const devId = await page.$eval('#device', (s) => s.options[1].value);
  await page.selectOption('#device', devId);
  await page.click('#btnMic');
  await page.waitForFunction(() => document.getElementById('pillMic').textContent.includes('Listening'), null, { timeout: 15000 });
  ok('starts on a chosen input', true);
  await page.click('#btnMic');
  // a saved device that no longer exists falls back to the default input
  await page.evaluate(() => { localStorage.setItem('sa.voice', JSON.stringify({ engine: 'vosk', auto: true, lang: 'en-US', deviceId: 'gone-device-id', grammar: false })); });
  await page.reload();
  await page.click('#btnMic');
  await page.waitForFunction(() => document.getElementById('pillMic').textContent.includes('Listening'), null, { timeout: 15000 });
  ok('missing saved input falls back to default', (await page.textContent('#voiceMsg')).includes('default input'), await page.textContent('#voiceMsg'));
  await page.click('#btnMic');
  await page.evaluate(() => { localStorage.setItem('sa.voice', JSON.stringify({ engine: 'vosk', auto: true, lang: 'en-US', deviceId: '', grammar: false })); });

  // --- cache + service worker: reload, go offline, reload again, start
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(1500);
  await page.reload();
  await page.click('#btnMic');
  await page.waitForFunction(() => document.getElementById('pillMic').textContent.includes('Listening'), null, { timeout: 15000 });
  ok('after reload the model comes from cache (no second download)', hits[MODEL_PATH] === 1, 'hits=' + hits[MODEL_PATH]);
  await page.click('#btnMic');
  await ctx.setOffline(true);
  await page.reload();
  ok('panel opens with no internet (service worker)', (await page.title()) === 'Scripture Assistant');
  await page.fill('#search', 'jn 3 16');
  ok('verse lookup works offline', (await page.textContent('#pvLabel')) === 'John 3:16');
  await page.click('#btnMic');
  await page.waitForFunction(() => document.getElementById('pillMic').textContent.includes('Listening (offline)'), null, { timeout: 15000 });
  ok('offline speech starts with no internet', true);
  await page.click('#btnMic');
  await ctx.setOffline(false);
  await ctx.close();

  // =============================== 2. custom ?model= address is tried first, then the site copy
  ctx = await newContext(browser);
  await ctx.route('**/vendor/vosk.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB }));
  page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base + '?model=' + encodeURIComponent(base + 'alt/missing.tar.gz'));
  await page.selectOption('#engine', 'vosk');
  const before = hits[MODEL_PATH];
  await page.click('#btnMic');
  await page.waitForFunction(() => document.getElementById('pillMic').textContent.includes('Listening'), null, { timeout: 15000 });
  ok('?model= address tried first', hits['/alt/missing.tar.gz'] === 1);
  ok('falls back to the copy hosted with the site', hits[MODEL_PATH] === before + 1);
  await ctx.close();

  // =============================== 3. the real library: loads, and a bad model is reported clearly
  ctx = await newContext(browser);
  page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('real-lib: ' + e.message));
  await page.goto(base + '?modeltimeout=10');
  await page.selectOption('#engine', 'vosk');
  await page.click('#btnMic');
  await page.waitForFunction(() => document.getElementById('pillMic').textContent.includes('Mic problem') || document.getElementById('pillMic').textContent.includes('Listening'), null, { timeout: 60000 });
  const real = await page.evaluate(() => ({ lib: typeof Vosk === 'object' && typeof Vosk.createModel === 'function', pill: document.getElementById('pillMic').textContent, msg: document.getElementById('voiceMsg').textContent }));
  ok('real vosk.js loads in Chrome', real.lib);
  ok('a model that is not a real model is reported, not crashed', real.pill.includes('Mic problem') && real.msg.includes('Could not load the offline speech model'), real.msg.slice(0, 160));
  ok('button returns to Start after the error', (await page.textContent('#btnMic')) === 'Start listening');
  await ctx.close();

  // =============================== 4. no model file anywhere -> helpful message
  ctx = await newContext(browser);
  await ctx.route('**/models/**', (r) => r.fulfill({ status: 404, body: 'nope' }));
  await ctx.route('**/vendor/vosk.js', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB }));
  page = await ctx.newPage();
  await page.goto(base);
  await page.selectOption('#engine', 'vosk');
  await page.click('#btnMic');
  await page.waitForFunction(() => document.getElementById('pillMic').textContent.includes('Mic problem'), null, { timeout: 30000 });
  const msg = await page.textContent('#voiceMsg');
  ok('missing model gives next-step message', msg.includes('get-model.sh'), msg.slice(0, 140));
  await ctx.close();

  console.log(results.join('\n'));
  console.log('page errors:', errors.length ? errors.join(' | ') : 'none');
  console.log('screenshot:', path.join(tmp, 'panel-offline.png'));
  await browser.close();
  server.close();
  process.exit(results.some((r) => r.startsWith('FAIL')) || errors.length ? 1 : 0);
})().catch((e) => { console.error('CRASH', e); process.exit(1); });
