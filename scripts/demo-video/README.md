# Placeholder demo video

A rendered stand-in for the demo video, beat for beat as docs/DEMO-SCRIPT.md:
the laptop scene and the green 576×288 HUD drawn in a canvas (demo.html), each
shot rendered frame by frame in headless Chrome and encoded with ffmpeg. Every
rendered HUD shot carries a "Simulated" tag, and each shot still to be filmed
carries a "Film:" tag naming it, so real footage can replace them one by one.

```bash
pip install playwright                 # and a Chrome, or: python -m playwright install chromium-headless-shell
python3 scripts/demo-video/render.py --out OUT \
  [--bg desk.jpg] \
  [--room3d ../resume/site/static/halo/room3d/index.html] \
  [--chrome PATH] [--jobs 3]
```

- `OUT/clips/<shot>.mp4`: one clip per beat (1920×1080, 30 fps, H.264), so an
  editor can swap any of them for footage.
- `OUT/halo-demo.mp4`: the full cut (`xx-make-it-yours` is rendered but left out).
- `--bg`: a photo of the desk behind the laptop. Not in the repo; without it a
  drawn desk is used. Its screen quad, the laptop's home point and the icon
  positions are `DESK` in demo.html, in the photo's pixels.
- `--room3d`: the three.js shots from the resume repo's site (`ROOM3D` in
  render.py): the 15 s room (the avatar at the laptop, cards opening and
  folding) after the launch splash, and the Roam to Desk shot (he walks in
  with the Roam rows on the HUD, sits, and the rows fly to their icons) at
  the start of beat 9. The page also runs on its own in a browser (it loops;
  `?shot=roam` for the second one).
- `--only <shot>` renders one shot; `--still <shot>:<t>` writes a JPEG;
  `--join` only joins clips already rendered.
- The icons come from src/shared/icons.ts (icons-json.mjs), the logo from
  docs/media/halo-logo-hires.png (the DoraHacks logo, 2048 px), the architecture from docs/architecture.svg.

Open `demo.html?icons=...` in a browser and call `renderAt('<shot>', t)` from
the console to look at one frame; `SHOTS` lists the beats and their lengths.
