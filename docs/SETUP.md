# Setup guide

How to get Scripture Assistant running on a church computer, connected to OBS, listening to the
mixer, and working even when the internet is down.

There are two parts: a **one-time job for you** (put the offline speech model into the repo), and a
**short first-time setup on each church computer**.

---

## Part 1 - once, by you (the developer)

You do this on your own PC, not at church.

### 1. Download the offline speech model into the repo

```bash
git checkout main && git pull
bash scripts/get-model.sh
```

This saves `models/vosk-model-small-en-us-0.15.tar.gz` (about 40 MB). The script checks the file
is a real model before keeping it, and it tries a second source if the first fails. If both fail it
tells you what went wrong. If you prefer, you can download the file in a browser yourself and save
it under that exact name in `models/`.

### 2. Commit and push it

```bash
git add models/vosk-model-small-en-us-0.15.tar.gz
git commit -m "Add offline speech model"
git push
```

GitHub accepts files up to 100 MB, so a 40 MB model is fine. Vercel redeploys on every push.

### 3. Deploy on Vercel

Import the GitHub repo in Vercel. No build command, no framework: it is a plain static site.
You get an `https://...vercel.app` address. The church computers only need to open that address.
**Nothing has to be installed on them.**

> Why https matters: Chrome only allows microphone access (and offline speech) on `https://` pages
> and on `localhost`. A Vercel address is https, so it just works.

---

## Part 2 - first time on each church computer

Needs internet **once**, to download the speech model. After that it works with no internet.

1. Open **Google Chrome** (or Edge). Go to your Vercel address.
   Do **not** use a Private/Incognito window, because it forgets the model when closed.
2. In the **Voice** card, set **Engine** to **Offline (no internet needed)**.
3. Press **Refresh** next to *Audio input*, allow the microphone, then choose the input the
   mixer is plugged into (see "Connecting the mixer" below).
4. Press **Start listening**. The first time, a bar shows the model downloading (about 40 MB).
   When the pill at the top turns green and says **Listening (offline)**, it is ready.
5. **Test it with the internet off.** Turn off Wi-Fi, reload the page, press Start listening and
   say "John chapter three verse sixteen". The page should still open, and the verse should
   appear in the preview.

The panel and the speech model are stored in the browser. They stay until someone clears the
site data for that address, so don't do that on the church computer.

---

## Connecting the mixer

The offline engine lets you pick the exact input, so the mixer does **not** have to be the Windows
default microphone.

1. **Cable:** from a mixer output (aux send, matrix, record/tape out or a USB output) to the
   laptop's line-in or a USB audio adapter. Send the **preacher's microphone** on its own if you
   can. A feed with only the preacher is far more accurate than the full band-and-choir mix.
2. **Windows:** Settings > System > Sound > Input. Select the input and speak. The bar should move.
3. **In the panel:** choose the same input under *Audio input*. Watch the level bar under it:
   - It should move when the preacher speaks and sit around the middle, not at the far right.
   - Always at the far right means the signal is too hot (turn the mixer send down).
   - Barely moving means it is too quiet (turn the send up, or raise the input level in Windows).
4. The **Listen for Bible words only** option makes the engine hear only book names, numbers and
   words like "chapter" and "verse". It can be more accurate for references, but the transcript
   then shows `[unk]` for everything else. It is new and untried in a real church, so test with
   and without it and keep whichever gets the verses right more often.

---

## Connecting to OBS

### 1. Turn on OBS's WebSocket server (once)

In OBS: **Tools > WebSocket Server Settings**. Tick **Enable WebSocket server**, leave the port at
**4455**, tick **Enable Authentication** and set a password. (OBS 28 or newer has this built in.)

### 2. Add the overlay to OBS (once per scene collection)

1. In OBS, under *Sources* press **+ > Browser**.
2. Untick *Local file* and paste the **Overlay address** from the panel's *OBS Connection* card
   (use the Copy button). Set **Width 1920, Height 1080**.
3. Leave *Shutdown source when not visible* **unticked**, so the overlay stays connected.
4. Put the source above your camera in the scene.

### 3. Connect the panel

In the panel's *OBS Connection* card, type the password and press **Connect**. The pill at the top
turns green and says **OBS connected**. Type `jn 3 16`, press **Enter**, and the verse appears in
OBS. Press **Esc** to clear it.

The panel remembers the connection and reconnects by itself next time.

### If OBS is on a different computer from the panel

Chrome blocks an `https://` page from talking to a plain `ws://` address on another computer. Two
ways around it:

- Run the panel on the **same computer as OBS** (easiest), or
- Serve the panel from the church network instead of Vercel. On the OBS computer, open a terminal
  in the project folder and run `python3 -m http.server 8000` (or `py -m http.server 8000` on
  Windows). Open `http://<that computer's address>:8000`. Note that microphone access then only
  works on that computer itself (where the address is `localhost`).

---

## Running it locally instead of Vercel

Useful for testing, or if you never want to depend on a website:

```bash
git clone https://github.com/Bront888/scripture-assistant
cd scripture-assistant
python3 -m http.server 8000        # Windows: py -m http.server 8000
```

Open **http://localhost:8000** in Chrome (not the IP address, because only `localhost` counts as
secure for the microphone). Use `http://localhost:8000/overlay.html` as the OBS Browser Source address.

---

## During the service

| Key | What it does |
|---|---|
| Enter | Send the preview on screen |
| Esc | Clear the screen |
| Left / Right | Previous / next verse in the preview |
| `/` or just start typing | Jump to the search box |

The preview fills in by itself when a verse is heard. Nothing goes on screen until you press Enter.

---

## Troubleshooting

| What you see | What to do |
|---|---|
| *Could not load the offline speech model* | The model file is not on the site yet. Do Part 1, or connect to the internet for the first start. |
| *Microphone blocked* | Click the padlock in Chrome's address bar and allow the microphone, then Start listening again. |
| The level bar never moves | Wrong input chosen. Press Refresh and pick the mixer input, and check the cable and the mixer send. |
| It hears words but misses the verse | Say-and-check against the *Transcript* box. Try the Bible-words option, move the mic send closer to the preacher, or type the reference as a backup. |
| First start is slow | The model downloads (about 40 MB) and unpacks once. After that it starts in a few seconds. |
| *OBS: cannot reach OBS* | OBS is not running, the WebSocket server is off, or the port is wrong. |
| *OBS: wrong password* | Re-enter the password from OBS's WebSocket Server Settings. |
| Overlay does not update in OBS | In OBS, right-click the browser source > Refresh. Check the panel shows **OBS connected**. |
| Panel looks old after an update | Reload the page twice. The browser's saved copy is refreshed on the second load. |

---

## Trying a different speech model

Different models suit different accents. The panel will load any Vosk model that is a `.tar.gz`
built for the browser (the same format as the default). To try one without changing any code,
add its address to the page address:

```
https://your-site.vercel.app/?model=https://example.com/some-model.tar.gz
```

That address is tried first, and the built-in model is the fallback. The address has to allow
cross-origin downloads. Smaller models are faster but less accurate, and larger ones are slower
to load. To make a model permanent, save it in `models/` under the default file name.

---

## Updating

Push changes to GitHub and Vercel redeploys. The church computer picks up the new version the
next time it opens the page with internet. With no internet it keeps using the saved copy.
