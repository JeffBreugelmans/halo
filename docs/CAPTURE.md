# Filming the HUD: capture.html

The G2 has no camera and no public way to record what the lens shows, so a
phone filming the glasses sees almost nothing. Here the HUD is just text
frames on the relay, so `capture.html` joins the relay as a listener, draws
each frame the way the glasses lay it out, adds it over a camera feed and
records the result.

```
tracker.html ──frame──▶ relay ──▶ glasses.html ──▶ G2
                          │   ◀── shown (seq, ok)
                          └──▶ capture.html  (role=viewer: listens, never sends)
                                 camera + HUD (additive) → MediaRecorder → .mp4/.webm
```

- **Timing.** With a glasses page connected, the overlay shows a frame only
  when the glasses report its push succeeded (`shown`), so the video carries the
  real BLE delay and never shows a frame the glasses dropped. Without glasses it
  shows frames as sent. Settings → timing can force either.
- **Look.** Glyph positions come from `layoutFrame` (device font metrics), drawn
  in green with an additive blend and a little glow. The drawing font is a
  stand-in, so the glyph shapes differ slightly from the device.
- **Taps.** Glasses input (tap, swipe, ring or touchpad) shows as a small label in
  the corner of the video. Turn it off in settings.
- Nothing it does reaches the tracker or the glasses.

## Three ways to use it

1. **Laptop, phone as webcam.** Open `http://localhost:4173/capture.html` and pick
   the phone in Settings → device (Windows Phone Link camera, Camo or DroidCam;
   Continuity Camera on a Mac). The laptop webcam stays free for head tracking.
2. **OBS.** Add a Browser Source with
   `http://localhost:4173/capture.html?bg=transparent&ui=0` (1920×1080) above
   your camera source. OBS does the compositing, recording and sound. Position
   the HUD first in a normal tab: the placement is saved in localStorage, which
   the OBS source does not share, so pass it in the URL instead if needed later.
3. **On the phone.** The camera needs https off localhost. With Tailscale on both
   devices and HTTPS certificates enabled for the tailnet:
   `tailscale serve --bg 4173`, then open
   `https://<laptop>.<tailnet>.ts.net/capture.html` on the phone (Vite allows
   `.ts.net` hosts). The relay WebSocket goes over the same address. Record, then
   use **share** to save the clip to Photos.

Put the HUD where the lens would be: drag it, pinch or scroll to size it,
arrow keys to nudge. **R** records, **H** hides the controls.

**S** (or **still**) saves three PNGs of the moment: `-hud` is the HUD alone at
576 × 288, green on black with no glow, the shape Even Hub's simulator exports
for listing screenshots; `-scene-2x1` is the frame cropped to the same 2:1 shape
around the HUD; `-scene` is the full frame. The tracker's **K** saves the
`-hud` kind alone (on transparent, like the simulator). From a finished
recording, `npm run stills -- <video> [seconds ...] [--cy 0.42]` pulls full
frames and 2:1 crops with ffmpeg; without times it uses the film beats
(TODO-JEFF.md, "Screenshots for the Even Hub listing").

URL options: `bg=camera|black|transparent`, `ui=0`, `sync=auto|sent|shown`,
`facing=user|environment`, `relay=<ws(s) url>`.

## Other G2 apps

`src/capture/tap.ts` is a dependency-free file to copy into another app's
glasses page. Call `tap.frame(text)` after each `textContainerUpgrade`; it sends
the frame to this dev server's relay as a `source`, which only capture pages
hear. Run spatialG2's `npm run dev` on the laptop and open capture.html as
above. The capture page draws one full-screen text container, which fits apps
built the confetti-engine way; apps with image containers would need the
message extended.

For simulator-only footage, the Even Hub simulator also serves the current
glasses framebuffer at `GET /api/screenshot/glasses` when started with
`--automation-port` (simulator README).

## Future: standalone passthrough simulator (parked, Nov 26)

Jeff's idea, parked for after the hackathon: a phone passthrough view of the
glasses as its own project, sitting between the VS Code simulator and
QR-code runs on real glasses. You hold the phone up, see the room through its
camera, and any Even Hub app's HUD floats where the lens would be, so you can
test layout, legibility and timing against a real background without the
glasses on.

- **v1 can be a web page.** A phone page over HTTPS (like capture.html with
  `tailscale serve`) already gets the rear camera and a relay connection, so it
  may cover the first version before any iPhone app is needed. A native app
  only earns its place for things a page can't do well: ARKit head or device
  pose to world-lock the HUD, steady background recording, or living inside the
  Even App flow.
- **Works for every app only with an SDK mirror.** Today each app has to send
  its frames itself (`src/capture/tap.ts`). A HUD mirror stream from the Even
  Hub SDK or Even App (what is on the lens right now, all containers including
  images, timestamped) would make it work for any app with no code changes.
  Candidate for one of the hackathon's API feature requests.

## Not verified yet

Written and unit-tested; the relay part runs in `npm run smoke`. It has not been
opened in a browser yet (no browser in the session that wrote it), and the
phone route over Tailscale is untried. First run: open the tracker, then
capture.html at localhost with bg=black, and check the HUD matches the tracker's
preview.
