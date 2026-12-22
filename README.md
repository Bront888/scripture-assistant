# Scripture Assistant

Helps a church media team get Bible verses on screen fast. It listens to the preacher, puts the
verse it hears into a **preview**, and the operator presses **Enter** to send it **live** to OBS.
A typed search ("jn 3 16", "1 cor 13:4-7", or words from a verse) works as a backup.

KJV text (public domain) is bundled, so there are no API limits and verse lookup works offline.
Speech has two engines you can switch between: the **browser** engine (Chrome's built-in, needs
internet) and an **offline** engine (Vosk, runs inside the page, works with no internet and can
listen to any audio input such as the mixer line-in).

**Full install and connection guide: open `guide.html` on the site (the "Setup guide" link in the panel), or read [docs/SETUP.md](docs/SETUP.md).** Keep the two in step when you change one.

## How it fits together

```
 mixer -> laptop mic input -> Chrome (index.html)  --OBS WebSocket-->  OBS Browser Source (overlay.html)
                              operator preview + Enter                  shows the verse on the stream
```

- `index.html` is the operator's control panel (open it in Chrome or Edge).
- `sw.js` caches the panel so it opens with no internet after the first visit.
- `overlay.html` is added to OBS as a Browser Source. It is transparent and only shows the verse.
- The two talk through OBS's built-in WebSocket server, so no plugin is needed.

## Setup (once)

1. **Host the panel over HTTPS.** Chrome only allows speech recognition on secure pages, so
   deploy this repo to Vercel (import the repo, no build settings needed) or run it locally with
   `npx serve` and open `http://localhost:3000`.
2. **Turn on OBS WebSocket:** OBS > Tools > WebSocket Server Settings > Enable. Note the port
   (default 4455) and set a password.
3. **Add the overlay to OBS:** Sources > + > Browser. Paste the "Overlay address" shown in the
   panel's OBS card. Size 1920 x 1080. Do not tick "Shutdown source when not visible".
4. **Connect:** in the panel enter the OBS password and press Connect.
5. **Audio in:** send a line from the mixer to the laptop. With the offline engine, pick that input in
   the panel. With the browser engine, make it the Windows *default recording device*.
6. **Offline speech (once):** run `bash scripts/get-model.sh`, then commit and push the model file in `models/`.
   Details in [docs/SETUP.md](docs/SETUP.md).

## Keys

| Key | Action |
|---|---|
| Enter | send the preview live |
| Esc | clear the screen |
| Left / Right | previous / next verse in the preview |
| `/` or just start typing | jump to the search box |

## Tests

```
node tests/parser.test.js     # reference parser, 70 checks
node tests/voice.e2e.js       # browser-engine voice path with a faked speech engine (needs playwright)
node tests/vosk.e2e.js        # offline engine: capture, model loading and caching, working with no internet
```

## Roadmap

- [x] Offline speech engine (Vosk)
- [ ] Tune the offline engine on real church audio (accents, mixer feed)
- [ ] Verse history export, more themes and fonts
- [ ] Other public-domain translations (WEB, ASV)

## Known limits

- The browser engine needs internet and a Chromium browser. The offline engine needs a recent Chrome or Edge.
- The offline model is small (about 40 MB), so it is less accurate than the browser engine on casual speech.
- Spoken references can be misheard (accents, similar names such as Philippians / Philemon). The
  operator always confirms with Enter, and the typed search is the fallback.
