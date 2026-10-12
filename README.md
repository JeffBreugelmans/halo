# spatialG2

**World-locked content on Even Realities G2 smart glasses, using nothing but
the laptop's webcam.**

The G2 has a small head-locked HUD and an IMU that knows pitch and roll but
not heading. spatialG2 tracks the wearer's head with the webcam (MediaPipe
Face Landmarker), works out where the glasses are pointing relative to the
monitor, and draws HUD content that stays put in the room, starting with a
marker beside each corner of the screen.

An experiment and portfolio piece. Design notes: [docs/PLAN.md](docs/PLAN.md).
Engineering notes and status: [CLAUDE.md](CLAUDE.md).

## How it works

```
laptop: webcam → head pose → project world anchors → HUD text frame
          │ WebSocket relay (on the Vite dev server)
phone:  Even App WebView, thin client → G2 display
          ▲ touchpad taps go back the same way (calibration, mode switching)
```

## Running

Needs the [EvenHub CLI](https://hub.evenrealities.com) and paired G2 glasses.

```bash
npm install
npm run dev        # serves 0.0.0.0:4173 with the relay
npm run glasses    # QR → scan with the Even App
```

Then open **http://localhost:4173/tracker.html** on the laptop (localhost,
because the webcam needs a secure context), press **F** for fullscreen, and
enter your monitor's width in cm under Setup.

On the glasses: **tap** to aim/calibrate, **swipe** to change mode, **hold**
to toggle the status row, and **double-tap** to exit.
