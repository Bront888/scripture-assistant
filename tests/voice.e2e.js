const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  // fake speech engine: the test pushes transcripts the way Chrome would (interim first, then final)
  await ctx.addInitScript(() => {
    window.__recs = [];
    window.SpeechRecognition = window.webkitSpeechRecognition = class {
      constructor() { window.__recs.push(this); }
      start() { setTimeout(() => this.onstart && this.onstart(), 10); }
      stop() { setTimeout(() => this.onend && this.onend(), 10); }
    };
    window.__say = (text, final) => {
      const r = window.__recs[window.__recs.length - 1];
      const res = [{ 0: { transcript: text }, isFinal: !!final, length: 1 }];
      r.onresult({ resultIndex: 0, results: res });
    };
  });
  const panel = await ctx.newPage();
  const errors = []; panel.on('pageerror', (e) => errors.push(e.message));
  await panel.goto('file://' + require('path').resolve(__dirname, '..', 'index.html') + '');
  const out = [];
  const ok = (n, c, x) => out.push((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : ''));

  await panel.click('#btnMic');
  await panel.waitForFunction(() => document.getElementById('pillMic').textContent.includes('Listening'));
  ok('mic pill shows Listening', true);

  // interim words arrive piece by piece, as in real speech
  await panel.evaluate(() => window.__say('brothers and sisters turn with me to first Corinthians', false));
  ok('no preview from book name alone', (await panel.textContent('#pvLabel')) === 'Nothing yet');
  await panel.evaluate(() => window.__say('brothers and sisters turn with me to first Corinthians chapter thirteen', false));
  ok('chapter heard -> preview opens at verse 1', (await panel.textContent('#pvLabel')) === '1 Corinthians 13:1', await panel.textContent('#pvLabel'));
  ok('provisional note shown', (await panel.textContent('#pvNote')).includes('waiting'));
  await panel.evaluate(() => window.__say('brothers and sisters turn with me to first Corinthians chapter thirteen verse four', false));
  ok('verse heard -> preview jumps to 13:4', (await panel.textContent('#pvLabel')) === '1 Corinthians 13:4', await panel.textContent('#pvLabel'));
  ok('not live yet (operator decides)', (await panel.textContent('#lvBadge')) === 'OFF');
  await panel.evaluate(() => window.__say('brothers and sisters turn with me to first Corinthians chapter thirteen verse four through seven', true));
  ok('range heard', (await panel.textContent('#pvLabel')) === '1 Corinthians 13:4-7', await panel.textContent('#pvLabel'));

  // operator presses Enter on the page (focus is not in a field)
  await panel.locator('#btnLive').click();
  ok('Go Live works after voice', (await panel.textContent('#lvBadge')) === 'LIVE');

  // later speech without a reference must not change anything
  await panel.evaluate(() => window.__say('and God is good all the time', true));
  ok('plain speech leaves preview alone', (await panel.textContent('#pvLabel')) === '1 Corinthians 13:4-7');

  // typing wins over voice
  await panel.fill('#search', 'ps 1');
  await panel.evaluate(() => window.__say('now open to Romans chapter eight verse twenty eight', true));
  ok('voice does not interrupt typing', (await panel.textContent('#pvLabel')) !== 'Romans 8:28', await panel.textContent('#pvLabel'));

  // auto-fill off
  await panel.fill('#search', '');
  await panel.uncheck('#auto');
  await panel.evaluate(() => window.__say('turn to Acts chapter two verse thirty eight', true));
  ok('auto-fill off ignores speech', (await panel.textContent('#pvLabel')) !== 'Acts 2:38', await panel.textContent('#pvLabel'));

  // chrome ends the session by itself: the panel must restart it
  await panel.check('#auto');
  const before = await panel.evaluate(() => window.__recs.length);
  await panel.evaluate(() => { const r = window.__recs[window.__recs.length - 1]; r.onend(); });
  await panel.waitForFunction((n) => window.__recs.length > n, before, { timeout: 3000 });
  ok('auto-restarts when Chrome ends the session', true);

  // permission denied is reported plainly
  await panel.evaluate(() => { const r = window.__recs[window.__recs.length - 1]; r.onerror({ error: 'not-allowed' }); });
  ok('mic blocked message', (await panel.textContent('#voiceMsg')).includes('Microphone blocked'));

  console.log(out.join('\n'));
  console.log('page errors:', errors.length ? errors.join(' | ') : 'none');
  await browser.close();
})().catch((e) => { console.error('CRASH', e); process.exit(1); });
