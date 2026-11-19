# spatialG2 — Dev Notes

World-locked content on **Even Realities G2** glasses. The laptop webcam
tracks the wearer's head pose and the HUD draws things anchored to the real
world around the monitor, starting with a marker beside each monitor corner.

Experimental and a **portfolio piece**: it will probably never be published to
EvenHub, so favour a convincing, filmable demo over store polish. Design
rationale and the phase plan: [docs/PLAN.md](docs/PLAN.md).

The G2 IMU gives pitch and roll but **no yaw** (headgames CLAUDE.md, "There is
no yaw"). The camera supplies the heading the glasses can't.

---

## Status (2026-11-18)

All phases in docs/PLAN.md are **written** but only phases 1–2 have run on a
laptop, and **nothing has run on the glasses yet**. Session 1 (2026-10-12)
wrote the scaffold. Session 2 (2026-10-13) added multi-point calibration,
three demo scenes (`panels`, `map`, `doc`), the `/notify` endpoint, yaw/pitch
prediction and ring-vs-temple input routing. Session 2 left that work
uncommitted; it was committed on 2026-11-18.

**Verified:**
- `npm run typecheck`, `npm test` (54 tests: coordinate conventions,
  projection, frame composition, relay + /notify, calibration solver, spatial
  panels, map, doc), and `npm run build` all pass.
- Real dev server (session 1): the relay forwards both ways alongside Vite's
  HMR socket, and the MediaPipe WASM and model are served from
  `public/mediapipe/`.
- In Chrome on this laptop (session 1): the Face Landmarker loads on the
  **GPU** (~10–25 ms/frame), the webcam opens at **1280×720 @ 30 fps**, a face
  was tracked (readout ~yaw +17°, z ≈ 47 cm), and a second tab on
  `glasses.html` received frames over the relay (~14 ms RTT on localhost).
- Session 2's code has **not** been run in a browser since it was written:
  only the unit tests and the build cover it.

**NOT verified yet (do these first, in order):**
1. **Sign conventions on a real head.** On the tracker, turn right → yaw
   goes **+**. Look up → pitch **+**. Right ear down → roll **+**. Move right →
   x **+**. If one is flipped, fix it in `poseFromMediaPipe` (src/shared/math.ts),
   not downstream. The unit tests only prove internal consistency; they cannot
   prove MediaPipe's actual axes.
2. **Distance.** Sit at a tape-measured distance (e.g. 60 cm from the screen)
   and set **depth scale** until z matches. MediaPipe assumes a camera focal
   length; only z is affected (see the poseFromMediaPipe comment).
3. **Head cursor.** Fullscreen the tracker (F). The blue ring should follow
   your head around the screen. Then go to **aim** mode, put the ring on the
   target, and press Space. After that the ring should sit where you're
   pointing your nose.
4. **Glasses.** Run `npm run dev`, then `npm run glasses`, scan the QR with the
   Even App, and check the **test** pattern: four corner dots, a centre diamond
   and a ticking counter. Note the push ms and fps.
5. **Latency feel.** In **readout** mode, turn your head and watch the numbers
   on the glasses lag. Note the send→shown ms in the status; it is the upper
   bound for **lead ms** (prediction, default 0 = off).
6. **Calibration.** In **calib** mode the diamond steps through 7 HUD positions
   (`CALIB_POINTS` in calib.ts). For each, put it on the screen-centre target
   and tap (Backspace on the laptop undoes one). The fit sets aim + FOV and
   shows rms / worst px under Setup. **Write the fitted FOV down here**: the
   25° default is a guess. A few px rms is fine. Tens of px means a sign flip
   (step 1) or a bad tap.
7. **World.** Calibration switches to **world** when it finishes. Look at each
   monitor corner. Its dot should appear near the display centre.
8. **Input source.** Tap the ring, then each temple, and check the status shows
   `(ring)`, `(left)`, `(right)`. If the host leaves `eventSource` out it shows
   `(unknown)`: taps still work, but in map/doc the temple swipes then go to
   the screen instead of changing the mode.
9. **Scenes.** `panels`, `map`, `doc` (see Modes), with lead ms tuned.

## Architecture

```
laptop tab: tracker.html                     phone (Even App WebView): glasses.html     G2
webcam → MediaPipe Face Landmarker           thin client: latest-wins push of the
→ head pose in screen frame S → One Euro     tracker's frame text via
→ HUD frame for the current mode  ──relay──▶ textContainerUpgrade              ──BLE──▶ HUD
◀── touchpad input, push timings, pong ────                                    ◀── taps
```

- **All maths on the laptop.** The phone only pushes text and reports back.
- **Relay** = `server/relay.ts`, a Vite plugin at `/relay?role=tracker|glasses`
  on the dev server. The phone already loads its page from that server, so no
  address configuration is needed.
- **Messages:** `src/shared/protocol.ts`.

### Files

| path | what |
| --- | --- |
| `src/shared/math.ts` | Frames C/S/F/H, angle conventions, `poseFromMediaPipe`. **Read its header first.** |
| `src/shared/hud.ts` | 576×288 HUD: `composeFrame` (glyphs at px → text; `clip` cuts text at the edge), `layoutFrame` (inverse, for the preview), `wrapText` / `truncate`, confirmed glyphs |
| `src/shared/link.ts` | Relay client used by both pages (auto-reconnect) |
| `src/tracker/geometry.ts` | Monitor model (width cm + camera offset), ray/plane hit, `HudModel` pinhole projection and its inverse (`hudRay`, `hudFootprint`), `aimAt` |
| `src/tracker/frames.ts` | What each mode draws. Items for `panels` / `map` / `doc` are computed in main.ts and passed in as `layer` |
| `src/tracker/calib.ts` | Multi-point SPAAM: `CALIB_POINTS`, `PoseHistory` (uses the pose from *before* the tap), Levenberg–Marquardt fit of aim yaw/pitch/roll + hfovDeg |
| `src/tracker/space.ts` | World panels as billboards of fixed-size text rows, `FocusTracker` (look-to-expand: dwell 250 ms, release 700 ms), scroll bars, off-screen indicators, pins |
| `src/tracker/content.ts` | Panel contents: clock (+ time zones, focus timer), inbox (demo feed + /notify), notes (paged text) |
| `src/tracker/map.ts`, `cities.ts` | Map scene: Mercator map on the laptop; coastline and cities continue past the bezel in the HUD; city card under the head cursor |
| `src/tracker/doc.ts` | Doc scene (README + PLAN shown on the laptop): world-locked scroll bar, headings above/below the monitor, glossary notes |
| `src/tracker/face.ts` | MediaPipe wrapper (GPU, falls back to CPU) |
| `src/tracker/filter.ts` | One Euro filter; constant-velocity `Predictor` (lead ms) |
| `src/tracker/main.ts` | Tracker page: loop, sim head, overlay (head cursor, targets, footprint), map/doc stage, HUD preview, wall map, settings, input routing |
| `src/glasses/main.ts` | Thin client; forwards taps with their source (ring / left / right) |
| `src/g2/display.ts`, `src/g2/input.ts` | Copied from headgames (rules inside). Local changes: `push()` returns `'ok' \| 'same' \| 'busy' \| 'fail'`; `inputSource()` |
| `server/relay.ts` | Relay, plus `GET/POST /notify` → inbox panel, e.g. `curl -d "build passed" "localhost:4173/notify?from=CI"`. No auth: LAN demo only |
| `scripts/setup-mediapipe.mjs` | postinstall: copies the WASM files and downloads the model into `public/mediapipe/` (git-ignored) so it works offline |
| `scripts/test.mjs` | `npm test` wrapper (see Findings) |

### Conventions (short version; full version in math.ts)

- **S (screen frame):** origin at the webcam, x = screen right, y = up,
  z = toward the user, in cm. The display is the plane z = 0 below the camera.
- **Angles:** yaw + = right, pitch + = up, roll + = right ear down (the same roll
  sign as the G2 IMU in headgames, for fusion later).
- **The HUD is a pinhole camera looking down −z** in the head frame, rotated by
  the `aim` offset and with an `hfovDeg` FOV.

### Modes

Keys 1–8, in this order: `test`, `readout`, `aim` (1-point), `calib`
(multi-point), `world` (corner dots + pins), `panels` (clock left, notes
right, inbox above the monitor), `map`, `doc`. Settings persist in
localStorage (`spatialg2.settings`).

### Controls

Space on the laptop acts like a tap.

| | tracker keyboard | glasses |
| --- | --- | --- |
| tap | Space | tap. aim/calib: capture. panels: act on the focused panel, or drop a pin. map: centre on the gaze. Other modes: go to aim |
| modes | 1–8 | temple swipe up/down |
| scroll | ↑/↓ (panel, doc, map pan); ←/→ and +/− on the map | ring swipe: doc scroll, map zoom. Any swipe scrolls a focused panel |
| undo last calib tap | Backspace | — |
| status row | S | hold |
| monitor outline / HUD footprint | O / V | — |
| **sim head** (the mouse is the gaze, no camera; screen edges look past the bezel) | M | — |
| pin / clear pins | P / C | — |
| demo notification | N | — |
| hide side panel (filming) / fullscreen | H / F | — |
| exit | — | double-tap |

## Running

```bash
npm install          # also runs scripts/setup-mediapipe.mjs (needs internet once)
npm run dev          # 0.0.0.0:4173, relay included
# laptop: open http://localhost:4173/tracker.html  (NOT the LAN IP: the webcam needs a secure context)
npm run glasses      # QR for the Even App → glasses.html
npm test / npm run typecheck / npm run build   # npm test -- <vitest args> passes them through
```

- The QR may show the **Tailscale** IP (this laptop has 100.64.0.10) instead
  of the Wi-Fi one (192.168.68.79 on 2026-10-12). Pass
  `-- -i <lan-ip>` if the phone can't load it (same issue as in headgames).
- `npm install <pkg>` does not re-run the root postinstall. Run
  `node scripts/setup-mediapipe.mjs` if `public/mediapipe/` is missing.
- The tracker tab has to stay visible: `requestAnimationFrame` stops in
  background tabs.
- **Desktop-browser stand-in for the phone:** open `glasses.html` in a second
  tab. With SDK 0.0.14 the bridge resolves to a stub whose calls fail
  (create=1, every push fails), but the relay and the frame preview work. (The
  headgames notes say the bridge never resolves; that was an older SDK.)

## Findings so far

- Polling `video.currentTime` re-ran detection on duplicate frames (it reported
  85 fps from a 30 fps camera). Detection now runs once per frame via
  `requestVideoFrameCallback`.
- A frame that contains a changing counter is re-sent on every animation
  frame. The test pattern's counter is a 10 Hz clock, so it does not flood the
  relay.
- Text rows end at **270 px** (10 × 27), not 288. Anything placed at y ≥ 270
  is silently dropped.
- **vitest and drive-letter case (Windows).** With a lowercase drive letter in
  the cwd (`c:\git\…`, which VS Code and Git Bash both give), vitest loads
  twice and every suite fails with "Vitest failed to find the current suite"
  or "Cannot read properties of undefined (reading 'config')". Setting
  `test.root` does not fix it. `npm test` goes through `scripts/test.mjs`,
  which re-launches vitest from `realpathSync.native(root)`. Bare
  `npx vitest` (or a VS Code test extension) started from `c:\` still fails.

## Inherited rules (do not relearn them)

All of these are from `c:\git\headgames\CLAUDE.md`, and the copied g2/ files
enforce them: create the page **small**, then push frames with
`textContainerUpgrade`. Make **one bridge call at a time**. A **typeless event
means click**. **Double-tap must always exit**, checked before any readiness
gate. The font is proportional and kerned. Only the glyphs in `GLYPH`
(hud.ts) are device-confirmed. Full-screen text updates run at about 6 fps; a
sparse frame should be faster (measure it, see the test pattern).

## Next steps

See docs/PLAN.md for the phases. The code for all of them exists, so the next
job is the device checklist above, not more features. After that:
- **Film it.** For a laptop-only screen capture, use the sim head (M) and hide
  the side panel (H). The real demo is a shot through the lens of the panels
  and map scenes.
- **Vertical resolution.** If tracking is steadier than one 27 px row, add the
  confetti-engine two-container trick (second layer offset by 14 px).
- **Eye offset.** Not fitted, because it is nearly unobservable while sitting
  still. Revisit only if world points drift when you lean in or out.

## Repo

GitHub: https://github.com/JeffBreugelmans/spatialG2. The folder was first
created as `spacialG2` (typo) and renamed to `spatialG2` at the end of the
first session.
