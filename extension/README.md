# Halo look and grab (Chrome extension)

Point at an image on any web page with your head, hold the G2 touchpad, say
where it goes, nod. This extension is the part that sees the page: it draws
Halo's head-gaze dot on the tab in front while you hold, outlines the image
under it, and on release sends that image to the Halo dev server. The server
waits for what you said and your nod; the extension never saves or sends
anything itself.

## Load it (unpacked)

1. Start Halo as usual: `npm run dev`, then open
   `http://localhost:4173/tracker.html` and press **9** (halo).
2. In Chrome, open `chrome://extensions`, switch on **Developer mode** (top
   right), click **Load unpacked** and pick this `extension/` folder.
3. Click the puzzle icon in the toolbar and pin **Halo look and grab**. Its
   popup should say **connected**. If the dev server runs on another port or
   machine, type its address there (default `http://localhost:4173`) and save.
4. Without it connected, a hold on the glasses says "No browser extension
   connected." and the tracker's log says so too.

After editing a file here, click the reload arrow on the extension's card in
`chrome://extensions` and reload the page you're testing on.

## Use it

1. Put the tracker tab in the background and open the page with the image
   (it keeps tracking with its tab hidden).
2. On the glasses, with no card open, **hold** the touchpad. A green dot
   follows your head on the page, and the image nearest it gets an outline.
3. While holding, say where it goes:
   - "Send this logo to halobot" → the Halo Telegram bot posts it in your own chat.
   - "Use this logo for UnitedXR" → saved into the conferences repo on a new branch.
4. Release. The glasses show what was picked and where it goes, e.g.
   "UnitedXR logo / to conferences · data/logos/unitedxr.png / nod to save".
5. **Nod** (or tap) to go ahead, then "saving... tap to cancel" for 1.5 s.
   **Shake** cancels at any point. Nothing happens before the nod.

## What it can pick

`<img>` (including `srcset`), `<picture>`, inline `<svg>` (serialized as SVG),
`<canvas>` (as PNG, unless the canvas is tainted) and CSS `background-image`.
Within 60 px of the dot the largest visible one wins, because head pose is
coarse. Page-sized backgrounds are skipped.

## Limits

- **Primary screen only.** The tracker maps the gaze onto the monitor model
  in Setup; the extension converts that to page coordinates from the window's
  position. A window on a second screen, or a zoomed page, puts the dot off.
- **Top frame only.** Images inside iframes are not picked.
- **Permissions.** It asks for "read and change all your data on all
  websites" because it has to draw on any page and read the image's bytes
  from any site. It only talks to the Halo server address in its popup, and
  only sends the one image you held on.
- Pages that block extensions (the Chrome Web Store, `chrome://` pages) show
  no dot.
