# spatialG2 — Plan

## Idea

The G2 shows a small, monochrome, **head-locked** HUD. If we know where the
head is and which way it points relative to the laptop monitor, we can draw
HUD content that appears **fixed in the room**: beside the monitor's corners
first, then whole virtual panels "outside" the screen.

The G2's own IMU can't do this. It is an accelerometer only: pitch and roll,
no yaw. A webcam on the monitor can, and the monitor is a convenient,
already-calibrated anchor.

## Decisions and why

### Tracking: MediaPipe Face Landmarker, not a fiducial marker (to start)

- Gives a full 6DoF head transform at 30 fps, in the browser, with nothing
  attached to the glasses. Same TS/Vite stack as the other G2 projects.
- **Weak spots:** depth comes from an assumed face size and camera focal
  length (corrected by a single depth-scale factor), and the rotation jitters
  a few degrees (One Euro filter).
- **Fallback:** an ArUco/ChArUco tag (2–3 cm) clipped to the glasses' bridge
  + solvePnP with calibrated intrinsics (the method from aura-vision-ai). It is
  more precise, but it looks worse on camera and becomes unreadable past ~60°
  of yaw.
- The offset between "face" and "glasses display" doesn't need to be measured:
  calibration absorbs it.

### Communication: a relay on the existing dev server

The Even App WebView already loads its page from the laptop's Vite server
(QR sideload), so a WebSocket relay on that same server needs no addresses or
pairing. The phone is a **thin client**: the laptop composes the finished HUD
text, so all the maths and debugging stays in desktop devtools, and the laptop
can show a live preview of the HUD (good for the portfolio video).

### Calibration: align a crosshair, don't "look at" corners

The camera tracks the head, not the eyes. You can look at a corner with your
eyes alone, so "look at each corner" is ambiguous. Instead the glasses show a
crosshair at a known HUD pixel, you turn your head until it sits on a target
on the monitor, and you tap. Each tap gives (head pose, HUD pixel, 3D target).
With several taps at different HUD pixels and targets, solve for the
head→display rotation and the display's FOV. This is **SPAAM** (Tuceryan &
Navab, 2000), the classic optical see-through HMD calibration.

The only physical measurement is the monitor's lit width in cm, plus the
camera's height above the top edge. A built-in webcam sits in the screen
plane, so that places every screen pixel relative to the camera.

### Rendering: text glyphs at pixel positions

Same as confetti-engine's confetti: rows of 27 px, horizontal position from
5 px spaces, device-confirmed glyphs only. Image containers are too slow over
BLE.

## Phases

| # | goal | status |
| --- | --- | --- |
| 1 | Tracker: webcam → pose readout, head cursor on screen. Judge jitter and range with the G2 on. | scaffolded, runs on the laptop |
| 2 | Pipe: phone thin client + relay. Test pattern; measure RTT, push time, fps. | scaffolded, relay verified without glasses |
| 3 | Rough world-lock: project corner markers with the spec FOV guess. | scaffolded (`world` mode) |
| 4 | Crosshair (SPAAM) calibration. | written: 1-point `aim` and 7-point `calib` (fits aim + FOV); not run on device |
| 5 | Demo content: virtual side panels (clock, notifications, "second screen" text), look-to-expand. | written: `panels`, plus `map` and `doc` scenes; not run on device |

## Known limits

- **Latency:** camera + inference (~50 ms) + relay + G2 text push (~60 ms+)
  is about 150–250 ms. Content trails fast head turns and settles when you stop.
  Fine for markers and panels.
- **Tracking band:** works while the webcam sees the face, about ±45–60°
  around the monitor. Not 360°.
- **Depth mismatch:** the HUD's virtual image distance ≠ monitor distance
  (~50 cm), so overlaying exactly *on* a corner is hard. Markers *beside*
  corners and panels *outside* the monitor avoid the problem.
- **Resolution:** ~5 px horizontal, 27 px vertical (14 px with a second
  layer), so roughly 0.2° × 1.2° at a 25° FOV. Tracking noise dominates.
