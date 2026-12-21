# Scripture Assistant

Helps a church media team get Bible verses on screen fast. It listens to the preacher, puts the
verse it hears into a **preview**, and the operator presses **Enter** to send it **live** to OBS.
A typed search ("jn 3 16", "1 cor 13:4-7", or words from a verse) works as a backup.

KJV text (public domain) is bundled, so there are no API limits and verse lookup works offline.

## How it fits together

```
 mixer -> laptop mic input -> Chrome (index.html)  --OBS WebSocket-->  OBS Browser Source (overlay.html)
                              operator preview + Enter                  shows the verse on the stream
```

- `index.html` is the operator's control panel (open it in Chrome or Edge).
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
5. **Audio in:** send a line from the mixer to the laptop and make it the Windows *default
   recording device* (Sound settings > Input). Chrome's built-in speech recognition listens to that device.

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
node tests/voice.e2e.js       # voice path with a faked speech engine (needs playwright)
```

## Roadmap

- [ ] Offline speech engine (Vosk) for when the church internet is down
- [ ] Verse history export, more themes and fonts
- [ ] Other public-domain translations (WEB, ASV)

## Known limits

- Browser speech recognition needs internet and a Chromium browser.
- Spoken references can be misheard (accents, similar names such as Philippians / Philemon). The
  operator always confirms with Enter, and the typed search is the fallback.
