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
- `--room3d`: the 15 s three.js explainer (the avatar at the laptop, the icons,
  cards opening and folding), from the resume repo's site. It is cut in after
  the launch splash. It also runs on its own in a browser (it loops).
- `--only <shot>` renders one shot; `--still <shot>:<t>` writes a JPEG;
  `--join` only joins clips already rendered.
- The icons come from src/shared/icons.ts (icons-json.mjs), the logo from
  assets/halo-icon.png, the architecture from docs/architecture.svg.

Open `demo.html?icons=...` in a browser and call `renderAt('<shot>', t)` from
the console to look at one frame; `SHOTS` lists the beats and their lengths.
