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

## Status (2026-10-12)

Scaffold for phases 1–2, plus an uncalibrated phase 3 and a one-point phase 4
("aim"), written in the first session.

**Verified:**
- `npm run typecheck`, `npm test` (23 tests: coordinate conventions, projection,
  frame composition, relay), and `npm run build` all pass.
- Real dev server: the relay forwards both ways alongside Vite's HMR socket, and
  the MediaPipe WASM and model are served from `public/mediapipe/`.
- In Chrome on this laptop: the Face Landmarker loads on the **GPU**
  (~10–25 ms/frame), the webcam opens at **1280×720 @ 30 fps**, a face was
  tracked (readout ~yaw +17°, z ≈ 47 cm), and a second tab on `glasses.html`
  received frames over the relay (~14 ms RTT on localhost).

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
   on the glasses lag.
6. **World.** On the glasses, **aim** (tap with the diamond on the screen-centre
   target), then **world**. Look at each monitor corner. Its dot should appear
   near the display centre. If the dots are consistently too far out or in, the
   FOV guess (25°) is wrong; adjust it in Setup (phase 4 will fit it properly).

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
| `src/shared/hud.ts` | 576×288 HUD: `composeFrame` (glyphs at px → text), `layoutFrame` (inverse, for the preview), confirmed glyphs |
| `src/shared/link.ts` | Relay client used by both pages (auto-reconnect) |
| `src/tracker/geometry.ts` | Monitor model (width cm + camera offset), ray/plane hit, `HudModel` pinhole projection, `aimAt` |
| `src/tracker/frames.ts` | What each mode draws (`test`, `readout`, `aim`, `world`) |
| `src/tracker/face.ts` | MediaPipe wrapper (GPU, falls back to CPU) |
| `src/tracker/filter.ts` | One Euro filter |
| `src/tracker/main.ts` | Tracker page: loop, overlay (head cursor, aim target), HUD preview, settings |
| `src/glasses/main.ts` | Thin client |
| `src/g2/display.ts`, `src/g2/input.ts` | Copied from headgames (rules inside). Local change: `push()` returns `'ok' \| 'same' \| 'busy' \| 'fail'` |
| `scripts/setup-mediapipe.mjs` | postinstall: copies the WASM files and downloads the model into `public/mediapipe/` (git-ignored) so it works offline |

### Conventions (short version; full version in math.ts)

- **S (screen frame):** origin at the webcam, x = screen right, y = up,
  z = toward the user, in cm. The display is the plane z = 0 below the camera.
- **Angles:** yaw + = right, pitch + = up, roll + = right ear down (the same roll
  sign as the G2 IMU in headgames, for fusion later).
- **The HUD is a pinhole camera looking down −z** in the head frame, rotated by
  the `aim` offset and with an `hfovDeg` FOV.

### Controls

| | tracker keyboard | glasses |
| --- | --- | --- |
| aim capture / go to aim | Space | tap |
| modes | 1–4 | swipe up/down |
| status row | S | hold |
| monitor outline | O | — |
| fullscreen | F | — |
| exit | — | double-tap |

## Running

```bash
npm install          # also runs scripts/setup-mediapipe.mjs (needs internet once)
npm run dev          # 0.0.0.0:4173, relay included
# laptop: open http://localhost:4173/tracker.html  (NOT the LAN IP: the webcam needs a secure context)
npm run glasses      # QR for the Even App → glasses.html
npm test / npm run typecheck / npm run build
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

## Inherited rules (do not relearn them)

All of these are from `c:\git\headgames\CLAUDE.md`, and the copied g2/ files
enforce them: create the page **small**, then push frames with
`textContainerUpgrade`. Make **one bridge call at a time**. A **typeless event
means click**. **Double-tap must always exit**, checked before any readiness
gate. The font is proportional and kerned. Only the glyphs in `GLYPH`
(hud.ts) are device-confirmed. Full-screen text updates run at about 6 fps; a
sparse frame should be faster (measure it, see the test pattern).

## Next steps

See docs/PLAN.md for the phases. Immediately after the device checks above:
- **Phase 4 proper (multi-point SPAAM).** Show the crosshair at several HUD
  pixels (not only the centre). For each, the user aligns it to an on-screen
  target and taps. Fit `aim` (yaw, pitch, roll) + `hfovDeg` (+ optionally
  `eyeOffset`) by least squares over all taps. Collect taps per HUD position,
  and use targets at the screen corners and centre.
- **Vertical resolution.** If tracking is steadier than one 27 px row, add the
  confetti-engine two-container trick (second layer offset by 14 px).
- **Latency.** Once measured, consider constant-velocity prediction of yaw and
  pitch by the measured send→shown time.
- **Phase 5 content.** Virtual panels left and right of the monitor (clock,
  notifications, a text "second screen"), and look-to-expand.

## Repo

GitHub: https://github.com/JeffBreugelmans/spatialG2. The folder was first
created as `spacialG2` (typo) and renamed to `spatialG2` at the end of the
first session.
