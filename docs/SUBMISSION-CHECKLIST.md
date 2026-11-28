# Submission checklist (Sat Nov 28)

What is left before the Heads Up submission, in order. Deadline: **Sun Nov 29,
11:59 AM PT**. The step-by-step detail for the takes is in
[TODO-JEFF.md](../TODO-JEFF.md) ("Saturday Nov 28: before the first take",
sections 7 and 8), and the beats are in [DEMO-SCRIPT.md](DEMO-SCRIPT.md).

## On the laptop first

- [ ] **Local clones point at the new repo name:**
  `git remote set-url origin https://github.com/JeffBreugelmans/halo.git`,
  then `git pull`. A clone from before the history rewrite (Nov 27) must be
  cloned fresh, not pulled or pushed.
- [ ] **Hosted preview** (jeffxr.pages.dev/halo/app/, gets the preview room
  fix so the mouse can look above the laptop): in this repo `npm run build:web`,
  copy `dist-web/*` to the resume repo's `site/static/halo/app/`.
- [ ] **Resume repo:** `git pull` (the 3D page's materials, occlusion and
  polish), replace leftover `spatialG2` links with `halo`, then
  `python site/build.py`, remove the stale `dist/halo/app/assets/tracker-*.js`,
  commit, and deploy from the resume repo:
  `npx wrangler pages deploy site/dist --project-name jeffxr --branch main`.
  Check /halo, /halo/room3d/ and /halo/app/tracker.html?preview live.

## Film the real glasses footage

Close `.env.local` and clear the terminal before any shot that shows the
laptop screen. Shots, 50 to 60 s in total, phone camera held inside the
glasses:

- [ ] Roam walk-in: the stacked rows while walking to the desk.
- [ ] Sit-down fly-in: the rows fly to their icons (press **L** if the face
  isn't found fast enough).
- [ ] Reply to Philippe: swipe to a draft, nod to send.
- [ ] The reply landing in Telegram on another device.
- [ ] Look around the icons one by one.
- [ ] Events: nod to keep one, thumbs-up at the webcam to keep the next,
  then hold and say "skip" (or swipe to skip and tap). This replaces the
  point-swipe dismiss: finger swipes are gone.
- [ ] Hold to talk.
- [ ] Arrange from the glasses: tap then hold to open the menu, pick
  **Arrange icons**, look at an icon, hold, turn to a new spot (a real
  object), let go, then pick **Save arrangement** in the menu (or tap) to
  finish. Fallback: A on the laptop.
- [ ] Over the shoulder, with the laptop showing the face tracking.

## Edit and submit

- [ ] Edit the final video from `halo-demo-v2.mp4` (simulated POV and 3D
  shots) plus the real footage, under 3 minutes.
- [ ] Upload to YouTube; add it to the DoraHacks BUIDL ("+ Video") and embed
  it on jeffxr.pages.dev/halo (resume repo `site/src/raw/halo.html`, build,
  deploy).
- [ ] DoraHacks: Track 4 (AI Assistants & Work), repo link, description;
  optional `.ehpk` (`npm run ehpk`). Submit before Sun Nov 29, 11:59 AM PT.
