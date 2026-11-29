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

## Halo (hackathon build, 2026-11-26)

### Pick up here (Sun 2026-11-29): done and submitted

Jeff, Nov 29: "done with the project now". The final cut (~3 min) is on
YouTube (https://www.youtube.com/watch?v=OalUe-uEZCw); the README links it
and the BUIDL is submitted. jeffxr.pages.dev/halo embeds it (#video, top of
"On the real glasses", with a "Watch the demo" button in the hero), its
status note says Nov 29, Duet's through-the-lens clips are live, and
/halo/app/ was rebuilt from `main` (the dashboard); deployed Nov 29. The
GitHub repo has its About text, website link, topics and social preview
image (docs/halo-room.jpg, uploaded by Jeff), the tag
`heads-up-2026` (fbef926) marks the submitted state, and the merged
`claude/*` branches are deleted (only `main` is left). Nothing is left for the hackathon; later ideas are under "Claude's to-dos" and in
docs/NEXT-MENU-AND-POLISH.md.

Sat Nov 28: Jeff filmed the demo ("everything worked well"). Same day: the README's hero still (docs/halo-room.jpg) was
re-rendered from the current 3D explainer (resume repo room3d, t = 9.2 s, the
spark card), replacing the older all-green render; Duet's submission GIFs are
in docs/media/ (docs/media/README.md).

Tracker page layout (Sat Nov 28, Jeff liked Duet's laptop shots in the cut):
in every mode but map and doc the side panel is the whole page (`body.dash`,
set in main.ts showStage): the HUD preview big on the left with the modes and
Halo status under it; webcam + pose, wall map and the glasses' numbers on the
right; controls, setup, calibration, space and the log further down. Map and
doc keep the side panel. The HUD and wall canvases draw at their shown size
(`fitCanvas`), and the HUD footprint outline is drawn on the screen only with
the panel hidden (H) or in map / doc, since it would cross the cards.
Where these notes say "side panel", they mean this panel.

### Before that (end of Fri 2026-11-27): dev work is done

Sarturday morning and I am currently recording 

Jeff, Fri night: "the dev work for this demo is done". Saturday is for the
**demo recording**, the **web page** and the **DoraHacks BUIDL page**
(TODO-JEFF.md sections 7 and 8, docs/DEMO-SCRIPT.md). Don't add features;
fix only what breaks while filming, and keep `npm test` and `npm run smoke`
green. Everything is on `main` in both repos; the repo is public at
github.com/JeffBreugelmans/halo; the page is jeffxr.pages.dev/halo (the only
copy maintained). When the final video is on YouTube: embed it on the page
(resume repo `site/src/raw/halo.html`, build, deploy) and link it from the
BUIDL.

Built Fri, not yet confirmed on the glasses (decide before a take whether
each one is in or switched off): the corner icon with the text layer in
front of it; double-tap closes a card; thumbs-up re-arms only when lowered;
the ±4.2°
square zone (his browser needs 4.2 typed in); the phone controls in the Even
App ("phone app looks good").

Sat Nov 28, Jeff's last device checks before filming: arranging works with
the ring; the glasses menu item reads "Save arrangement" while arranging
(glasses/main.ts menuFor, Display.setMenu: one page rebuild, then the corner
icon again); the corner icon, double-tap and calibration are confirmed; the
finger swipes are gone (a sideways swipe read as a yes), the thumbs-up stays
(whole hand in view, so at about face height). Reload the phone page after
pulling.

Calibration fits no roll since Sat Nov 28 (Jeff: it is about direction, not
tilt; the fitted roll tilted the room on the HUD and the wall preview). calib.ts
keeps the aim's roll at 0, and loadSettings zeroes a saved one. The head's own
roll from the webcam is unchanged.

Spark (Nov 27 night, over `ssh spark`): fresh clone at `~/git/halo`, the
Claude Code hooks installed (merged into the existing `~/.claude/settings.json`,
backup `settings.json.bak`), HALO_URL = the laptop's tailnet name, not
written here since the repo is public. `--test` reached the laptop; no real
session has run through it yet (beat 8 is the first).

### Before that: end of Thu 2026-11-26

Jeff submits **Saturday evening** his time (travelling, 16" laptop below eye
level). Fri: open device items and rehearsal; Sat: film, edit, submit
(TODO-JEFF.md sections 0, 7, 8; docs/DEMO-SCRIPT.md). **Everything is on
`main`** in spatialG2 and in the resume repo; all merged `claude/*` branches
are deleted. Ask any new session (cloud, Duet) to merge back into `main`, and
run `npm run smoke` on the laptop after pulling cloud work (no Chrome there).

**Thursday Nov 26, in short:**
- Morning cloud work fast-forwarded in: negated spoken answers, public-repo
  prep (`.env.example`, `HALO_STT_TOKEN`), level 1 without keys, numbered
  replies ("two"), nod by shape + "nod once" setup step, look and grab (Chrome
  extension), pairing by code, `build:web` / `?preview`.
- Fixed on the laptop: the pairing code crashed the tracker on load (smoke
  failed 20 checks; `linkReady` guard); Philippe's follow-up repeated after being
  answered and fired for live Telegram chats.
- New: **arrange mode** (A; hold grabs the icon in the box, it follows the
  sight line on the screen plane, release drops; R resets, Esc cancels or
  finishes; `settings.haloIcons`). Jeff put icons on real objects: a film
  beat now (DEMO-SCRIPT "Make it yours", printed props for every icon).
- On the glasses: calibration rerun (numbers not recorded), U setup with the
  sight line and nod step, arrange mode, pairing with `HALO_PAIRING=on`. Jeff:
  "works pretty well, still takes a little practice".
- Web: Halo for G2 artifact v5; **jeffxr.pages.dev/halo** and the hosted
  preview at **/halo/app/** are live (resume repo moved from OneDrive to
  `c:\git\resume`, Jeff's local work merged into its `main`, build.py writes
  LF). Deployed from this laptop with
  `npx wrangler pages deploy site/dist --project-name jeffxr --branch main`.
- Checks on `main`: typecheck clean, 286 tests, smoke 80/80, build and
  build:web pass.

**New Fri Nov 27 (cloud):** the card icon, pixel art in the HUD's top
right while a card is open (see "Card icon" below; try it first on the
glasses, untick "card icon in the corner" if it misbehaves). 292 tests,
typecheck, build and build:web pass; smoke's relay checks pass in the cloud,
its browser checks (two new icon checks) need `npm run smoke` on the laptop.
On the laptop after the pull (Fri): smoke 82/82, 292 tests, typecheck, build
and build:web pass. Fixed: `npm test` read `.env.local` through vite.config.ts
(vitest loads it), so `HALO_PAIRING=on` failed 4 relay tests; the config now
skips the env copy in mode `test`, as it already did for smoke.

**History rewritten Fri Nov 27** (before making the repo public): git
filter-repo replaced the STT proxy's host, the laptop's Tailscale IP and
Jeff's Telegram chat id in every old commit (now `<your-stt-host>`,
`100.64.0.10`, `123456789`); `main` was force-pushed (76 commits, same
files). **Any clone from before that is stale: clone fresh, and never merge
or push a branch that starts from the old history** (it brings the old
commits back). Backup of the old history: `c:\git\spatialG2-before-scrub-2026-11-27.bundle`.
Keep those values out of the repo (`.env.local` only).

**Open, in order:** `.env.local` still has `HALO_PAIRING=on` (set back to
`auto` with a full restart, or stay paired; check a reload keeps the pair);
calibration numbers and world-mode corners; the panel gap Jeff likes (make it
the default); Telegram reply from the glasses; mic B/s; ring hold in arrange
mode. The repo is **public** since Nov 27 (late; github.com/JeffBreugelmans/halo,
secrets scan of all 95 commits clean first). Both Claude Docs pages
("Halo demo video script", "Halo: Heads Up submission") were synced on Nov 27
from a cloud session with the Docs connector; resync them the same way after
later changes (they can't be edited from a VS Code session).

**Found Thursday, worth knowing:**
- Claude Docs pages are edited only through the Docs connector; republishing
  the artifact does nothing to their text.
- `HALO_PAIRING` (and other `.env.local` changes) need a **full** restart to
  turn off: a Vite self-restart keeps the old value in `process.env`.
- In bash on this laptop, `grep $'\r'` matched every file (the pattern got
  mangled): count CRs with Node instead.

### Wednesday Nov 25 (first device night)

Jeff's words: "already working really well"; after a few tries he finds
the icons by muscle memory instead of chasing them.

**Ran on the glasses tonight** (laptop + G2, phone over
Tailscale): Halo with the box + hold bar, voice "keep" through the Spark's
Whisper, Telegram messages arriving (from the allowed chat), Confetti picks
kept and skipped as Halo Bot's reactions, the tracker running with its tab
hidden, and the box corners ┌ ┐ └ ┘ rendering (Jeff saw "the boxes").

**State of the branch** (then `claude/project-thread-c19pm7`; **everything is on `main` since Nov 26**): `npm test`
215 passing, `npm run smoke` 0 failures (it now also checks the hidden-tab
pump), typecheck clean.

**Thu 2026-11-26:** everything is merged into `main` and all `claude/*` branches are deleted; work on `main`. Before that the branch was fast-forwarded to `claude/halo-pairing`
(cloud work that morning: negated answers, public-repo prep, numbered replies,
nod by shape + "nod once" setup step, look and grab, pairing by code). On the
laptop: typecheck clean, 281 tests, build and build:web pass. `npm run smoke`
failed 20 checks at first: the pairing code crashed the tracker on load
(RelayLink's constructor calls onState before `link` exists; fixed in
main.ts by declaring the pairing state first and a `linkReady` guard). After
the fix smoke is 80/80. None of the morning's features have run on the
glasses yet.

**Built tonight, not yet tried on the glasses:** the sight point (open zone at
the natural line of sight); the calibration midpoint prompts and the vertical
line target; the rectangle layout was tried, the 4° zone and sight point weren't.

**Next on the device** (TODO-JEFF.md section 0): set monitor width and panel
gap (5 to 6 cm) and "open a card within" (a ±4.2° square since Nov 27); calibrate
(write FOV and rms here); world-mode corners; then U to record the sight line;
Telegram reply; mic B/s for `MIC_RATE`.

**Claude's to-dos:**
- Make Jeff's chosen panel gap Halo's default once he has one (it is a shared
  setting with the panels scene; consider a Halo-only gap if they differ).
- Done Nov 26: the [Halo for G2](https://claude.ai/artifact/AzRyjqnYajUeNAJNhn3SwG)
  page (v5) and its copy at jeffxr.pages.dev/halo (resume repo, deployed with
  the hosted laptop page at /halo/app/). The "Halo: Heads Up submission" and
  "Halo demo video script" Claude Docs pages were synced Nov 27 (Docs
  connector, cloud session).
- **Website pass, done Nov 27 (late):** jeffxr.pages.dev/halo reordered (3D
  explainer in the hero, then problem, try it, loop, frames in two columns,
  make it yours with the arrange frame, inputs, how it works, tracks, and
  "Run it yourself" with the pairing box), today's names and gestures in the
  page and its demo code, the 3D explainer's labels, the hosted /halo/app/
  rebuilt (preview now opens in Halo; hand model included), footer link to
  /halo. Deployed and checked live. The "Halo for G2" artifact is v6 (same
  page without the site head and pair bar; the 3D explainer is a linked still
  there, since artifacts cannot embed other sites), and is frozen there: see
  the next note. Still out of date: the two
  Claude Docs pages (Duet). www.jeffxr.com/halo is a 404 (only
  jeffxr.pages.dev serves it), so the page's canonical tag and the glasses'
  pairing screen (glasses/main.ts PAIR_WHERE) say jeffxr.pages.dev/halo
  since Nov 27 (Jeff). Duet must pull the resume repo before editing room3d again.
  `site/build.py` does not delete old files in `site/dist`: after a
  build:web copy, remove the stale `dist/halo/app/assets/tracker-*.js`.
- Done Nov 27: /halo leads with Duet's 3D explainer (`#in-the-room`, resume
  repo `site/static/halo/room3d/`, live at /halo/room3d/), and the page
  describes the thumbs-up, not the head shake or finger swipes.
- After a change that matters for the hosted page (jeffxr.pages.dev/halo/app/):
  `npm run build:web`, copy `dist-web/*` to `c:\git\resume\site\static\halo\app\`,
  `python site/build.py`, commit only those files, deploy (Jeff OKs deploys).
  The /halo page in the resume repo (`site/src/raw/halo.html`) is the only
  copy we maintain. The "Halo for G2" artifact on claude.ai stays private and
  frozen at v6 (Jeff, Nov 27): the submission links to jeffxr.pages.dev/halo,
  and the artifact has nothing the page lacks, so don't update it.
- If the world-mode corner dots drift outward: calibration option B (move 4 of
  the 7 targets to the screen corners so tracker gain / depth errors stop
  hiding in the fitted FOV). Agreed with Jeff to measure first.
- After the hackathon: fill the glasses' context menu (SDK `menuObject`, up to
  10 items: Arrange, Reset icons, Focus, Quiet 30 min, Run setup, How to use,
  Unpair...) and make the phone and laptop pages less "dev". Plan in
  docs/NEXT-MENU-AND-POLISH.md (Jeff's note, Nov 26); check on the device
  first how the menu opens and whether frame pushes draw over it.
- Later, not this week: Jeff's home monitor is a curved LG 5K2K; the screen
  model is a flat plane (S frame), so that setup needs a curved screen.

**Found tonight, worth knowing:**
- Stopping `npm run dev` from a Claude background task (TaskStop) can leave the
  Vite child running on Windows; the next start lands on 4174 and two Telegram
  pollers fight (409). Kill by port before restarting.
- Vite restarts the server in-process when `vite.config.ts` or `.env.local`
  changes; the bot pollers now hand over through `globalThis`, verified.
- `npm run smoke` used to read `.env.local` (spent Claude tokens, signed in to
  the bots); it now sets `HALO_SMOKE` and clears those variables.
- In the G2 font (pretext metrics), `|` is missing (4 px); ┌ ┐ └ ┘ are there and
  confirmed on the device.

For the Even Realities "Heads Up" hackathon (deadline Sun Nov 29, 11:59 AM PT;
Track 4, AI Assistants & Work). Mode 9 `halo`: five world-locked icons around
the monitor (chat left, proxie right, repo / spark / events above). Facing one
opens a head-locked card; a slot with anything waiting (read or not, since
Nov 27) draws an edge arrow toward its icon until it is answered.
Chat cards get a Claude summary and drafts; hold to talk sends speech to Claude.
The events card is a keep/skip queue. Nod or a webcam thumbs-up = yes; no is
the dismiss / skip choice (swipe, tap) or said out loud (see "Hand gestures"
below; the head shake was dropped Nov 27, the finger swipes Nov 28). Sources are
scripted mocks (haloSources.ts) plus live ones through server/hub.ts:
`POST /halo/ask` holds the request until Jeff answers (used by
scripts/halo-hook.mjs, the Claude Code hook), and server/discord.ts polls a
channel for the events slot when `DISCORD_BOT_TOKEN` and
`DISCORD_EVENTS_CHANNEL_ID` are set (setup in README; it reads Confetti Bot's
one-message-per-event format), and server/telegram.ts long-polls Jeff's bot
`@halo_g2_bot` for the chat slot when `TELEGRAM_BOT_TOKEN` is set (replies go
back with sendMessage; `TELEGRAM_ALLOWED_CHAT_IDS` limits who can reach the
glasses; `npm run telegram:check` lists chat ids). Items reach the tracker
as `haloItem` / `haloGone` over the relay; the tracker fetches `/halo/items`
when the link opens and POSTs `/halo/outcome` when Jeff resolves a live item.
A slot with a live source gets no mock items. `/notify?slot=` is fire-and-forget.
The hook is built for Claude Code on Jeff's **DGX Spark**: it fetches itself
from `GET /halo/hook.mjs`, `--install` writes the hooks with `HALO_URL` baked
in, `--test` sends a fake prompt. `HALO_LIVE_SLOTS=repo` keeps mocks out of
that slot from the start (README, "Claude Code on the glasses").
Demo timelines: `SCRIPTS` in haloSources.ts, `tour` (default, with
follow-ups) and `film` (the demo video's staged timeline, no follow-ups, no
repo items). Picked in the side panel; **G** or `POST /halo/take` starts a
filming take (halo mode, film script, T0).
Launch shows the Halo icon in glyphs (`SPLASH_MS`) with a slot-status line;
first run (setting `haloOnboarded`) asks for an aim tap then a look at each
icon, hold skips, the film script skips it. The side panel links a slot to a
backend (`POST /halo/link`, server/link.ts: telegram, claude-code, discord,
webhook, demo; no keys, it says what's missing or gives the command); the
icon shows × unlinked, ★ when it connects (claude-code connects once the hook
is fetched or asks). Focus mode (`haloFocus`, default on) holds non-urgent
items while busy: `POST /halo/activity` pings (`npm run activity`,
scripts/halo-activity.mjs, OS idle time, unverified on Windows/macOS), the B
key, or a script's `focus` windows (film: 88–108 s); `urgent` items and asks
break through. Revise by voice: a style word ("shorter", "warmer", "more
formal"…) on hold rewrites the selected draft (assist kind `revise`,
`localRevise` offline); nothing sends without a nod or tap. Numbered
replies (2026-11-26): a chat card numbers its first `MAX_NUMBERED` (3)
replies; a spoken "three" / "number 2" / "the first one" / "#3" moves the ◆
there (`pickNumber`, local, no Claude) and "2, shorter" picks and revises;
"to" / "too" / "for" count only alone or after "number". Roam (was "ring only"; setting key still
`haloRingOnly`, or no pose): the stacked list lists all slots, swipe and tap
open a pinned card with "back". Glasses-only gestures (`haloImu`, default on):
without tracking the tracker asks the glasses for IMU samples (`imu` over the
relay) and src/tracker/imuGesture.ts reads nod down = send / keep, chin up =
dismiss / skip, by the first direction and size of pitch; a send waits
`SEND_GRACE_MS` behind "sending... tap to cancel", a dismiss `UNDO_MS` behind
"tap to undo", and nothing is passed on before that. `IMU_GESTURE` holds every
guess (units, axes, sign, thresholds); Jeff's notes say x = pitch, y = roll,
z = gravity, units unknown. imu.html (`npm run imu`) records labelled takes
and suggests the config (src/imu/analyze.ts); its takes save to recordings/
via `POST /imu/recording`. The film timeline is in docs/DEMO-SCRIPT.md.
Listing screenshots: Even Hub's docs give no size or count, only that they
match what the app renders on device (simulator export: 576×288 RGBA PNG).
**K** in the tracker, **S** in capture.html and `npm run stills` (ffmpeg, from a
recording) make them; TODO-JEFF.md lists the film beats to grab.

- **Hand gestures (2026-11-27; finger swipes dropped Nov 28):** only the
  thumbs-up is left. On the glasses (Nov 28) it works, but only with the whole
  hand in view, so at about face height; the finger swipes didn't: a sideways
  swipe read as a yes. So hands.ts reads only Thumb_Up, and a hand-made send
  waits behind "sending... tap to cancel" like any other. The rest of this
  note is the Nov 27 design, kept for its numbers:
  Jeff found the "no" head shake didn't work on the glasses. It already came
  from the webcam (the G2 IMU has no yaw), but it read the One Euro-filtered
  yaw and a shake fights with turning to pick icons, so with Jeff it was
  dropped for webcam hand gestures (src/tracker/hands.ts, MediaPipe Gesture
  Recognizer, model `public/mediapipe/gesture_recognizer.task` from
  setup-mediapipe, else Google's URL). Only while a card, the away list, a
  grab card or "sending..." is up (`wantHands`), not in sim or setup or while
  talking, at most every 60 ms. Thumbs-up (`Thumb_Up` ≥ 0.6, held 500 ms,
  must be lowered before the next) = yes via `halo.handGesture` → the same
  `decideLater` as the IMU, "sending... swipe to cancel"; pointing swipe
  sideways (≥ 0.18 of the width in 500 ms, cross ≤ 0.6) = no with "tap to
  undo", or cancels a pending send; up / down (≥ 0.15 of the height) =
  `halo.move` like a ring swipe. Hands with the wrist in the bottom 10% or
  small in the image are ignored (keyboard). Grab cards: thumb = nod, swipe =
  cancel. Setting `haloHands` (side panel "hand gestures (webcam)", default
  on). Wording, Jeff Nov 27: Halo "works with or without the ring"; never
  "no ring needed" (Even Realities sells it). Unknown until tried: the
  thresholds, the extra GPU load next to the face model, false triggers.
- **Names (2026-11-27, Jeff):** the web slot's label is **proxie** (id stays
  `web`, so saved positions, links and env vars keep working): JB Proxie is
  Jeff's chat agent on jeffxr.com, and the JB globe icon pairs with it. The
  demo's Maya is **Philippe**, Jeff's cofounder at AfterNow (texts reworded
  around the name, no pronouns); Sam stays. Card headers name the app an item
  came through (`via`): "chats · Philippe · Telegram"; a slot whose sender
  names it puts the sender first (`nameFirst`): "JB Proxie · jeffxr.com".
  Live Telegram items get `via: 'Telegram'` from server/telegram.ts. The chat
  slot is pitched as all messages: Telegram today, any app that can forward
  (Discord, WhatsApp, iMessage through a bridge) later. Labels are plural
  where a slot gathers many (**chats**, **repos**, events) and singular for
  one thing (spark, proxie); ids stay `chat` / `repo`.
- **Late Nov 27 (from Jeff on the glasses):**
  - **Double-tap closes a card** ("look away or double-tap to close"):
    routing `haloClose` → `halo.closeCard`; a Desk card stays shut (`shut`)
    until its icon leaves the box, a pinned one goes back to the list. See
    the inherited-rules note for the exit safeguard.
  - **Thumbs-up re-arms only when seen down** for `rearmMs` (600 ms), and
    `reset()` (model paused between cards) keeps a spent thumb spent: one
    thumbs-up had kept two events.
  - **Text in front of the corner icon** (display.ts `Z_TEXT = 2, Z_IMAGE = 1`;
    on the G2 the higher index draws in front). A cleared icon is a black
    square that hid "events >" between cards. Unknown: whether the text
    layer's background now hides the icon itself; if so, swap them back.
- **Phone controls (2026-11-27, Jeff: "the halo page is quite overwhelming";
  the laptop page should stay in the background):** glasses.html shows a Halo
  card: Desk / Roam, Arrange icons (Done arranging), Run setup, Reset icon
  positions, Focus mode, Hand gestures, Card icon, Stats row, and − / + for
  "open a card within" and "hold to open"; the old readouts sit under a
  collapsed **Advanced**. The tracker owns the settings: `syncControls` sends
  `{t:'controls'}` every 300 ms when something changed or a phone joined;
  the phone sends `setControl` / `controlAction`, checked by
  src/shared/controls.ts (`checkControl`: only those keys, numbers snapped
  to range and step; `isControlAction`) and applied through `setBool` /
  `setNum` / `runControl`, so the side panel follows. Smoke checks it with
  its fake phone (values arrive, a change lands snapped, `sim` is refused,
  Arrange both ways). Checked in headless Chrome at phone size; Jeff, the same
  evening: "phone app looks good". The tracker page became a dashboard on
  Nov 28 (see "Pick up here"); a collapsed Developer section is still only a
  plan (docs/NEXT-MENU-AND-POLISH.md).
- **Hand gesture readout (Nov 27):** Jeff's first try did nothing, with the
  box ticked. The side panel line now says what the model sees
  (`describeHands`: gesture + score, "too low (raise it)", "too small",
  "pointing"), or "runs while a card or the Roam list is open". Headless
  check: the model loads ("ready (GPU)") and runs on a fake camera.
- **Hand-off (2026-11-27, Jeff's idea for a walk-in shot; not tried on the
  glasses):** the switch between Roam (no face, or "stay in Roam") and Desk (the icons)
  was already automatic on face found / lost, but instant. Now each
  slot flies between its away-list row and its spatial spot (the icon if it
  is on the display, else its edge arrow from `indicator`) over `HANDOFF_MS`
  (800) in steps of `HANDOFF_STEP_MS` (130, about one sparse push each),
  eased (`easeInOut`); back into the stack when the face is lost. halo.ts
  `handoffFrame`, `drawnAt` (where each slot was last drawn, so a flip
  mid-flight turns round from there), `view`. Only between away and icons:
  not after splash, setup, arrange, a pinned card, or with a card open.
  Setting `haloHandoffMs` ("rows fly to icons (ms)", 0 = instant). **L** in
  halo toggles Roam / Desk, so the preview plays it without leaving the desk.
  Names (Jeff, Nov 27): **Desk** = spatial icons with the webcam tracking,
  **Roam** = the stacked list on the move; HUD header "roam · n waiting".
  Jeff, Nov 27: "really cool, very happy with that" (keep it as is).
  Unknown until the device: whether 6 steps read as motion at the real push
  rate.
- **Card icon (2026-11-27, not tried on the glasses):** Jeff asked for
  pixel-art icons instead of "· chat" labels floating in space. Checked
  against SDK 0.0.14: an image container's position is fixed when the page is
  built (moving it = `rebuildPageContainer` + a new bitmap over BLE), a page
  takes at most 4 image containers (Halo has 5 slots) and 20..288 × 20..144
  px each, and a rebuild in flight makes the host unreliable. So the floating
  icons stay text. Built instead (Jeff's follow-up): the open card shows its
  slot's pixel art (48 px, src/shared/icons.ts: 16 × 16 at 3 px a cell; the
  events slot is Conference Confetti's 10 × 10 logo at 5 px, outer cells
  4 px, `cellSpans`; Jeff asked for it Nov 27) in one fixed
  image container at the HUD's top right (`ICON_BOX`). The tracker sends
  `{t:'icon', slot}` (null clears) when the card changes; the glasses page
  adds the image container with one rebuild on the first one
  (`Display.showImage`, text put back, zOrder text 1 / image 2), then only
  sends PNG bytes (`iconPng`, 8-bit gray, stored deflate; the host converts
  to gray4). Two failures turn it off until the phone page reloads
  (`iconState` back to the tracker, shown in the side panel). A resync or
  foregroundEnter sends it again. Card rows 0 and 1 stop at
  `ICON_TEXT_RIGHT` (16 px clear of the icon, which sits 12 px in from the
  right, centred on rows 0 and 1); the card text wraps narrower on those
  rows (`wrapText` takes a width per line) and ends in '...' if it still
  runs past its rows (Jeff, Nov 27: the first line was cut, words lost). Setting `haloCornerIcon` (default on; untick = the old
  all-text page, no image container is ever made). Tracker preview, K
  stills and capture.html draw it too. Unknown until the device: whether the
  host takes a PNG (the simulator decodes encoded images; newer SDKs also
  take raw Gray8 / packed Gray4), whether the rebuild blinks, and whether
  the image sits in front of the text. Floating glyph icons (█ ▄ ╭ ╮ etc.
  have widths in pretext but aren't device-confirmed) would need a glyph test
  first.
- **Arrange from the glasses' menu (2026-11-28, Jeff; not tried on the
  device):** the G2 context menu (tap, then hold; the OS adds Display off,
  Brightness and Close) has one item of ours, **Arrange icons**
  (glasses/main.ts `MENU`, id 1). A pick (`menuItemClickEvent`) sends the
  phone page's `controlAction: 'arrange'`, so it toggles the one arrange mode
  (`toggleArrange`). Display.ts puts `menuObject` on the create and on every
  rebuild (showImage, resync), since a rebuild without it drops the items
  (conferences app, device-confirmed). The label stays "Arrange icons" while
  arranging (a new label needs a rebuild); a tap or a second pick finishes.
  A swipe while holding an icon cancels the move (`haloDragCancel`, the
  glasses' Esc). foregroundEnter, which also fires as the menu slides in, now
  starts a 2 s quiet window (`QUIET_MS`: pump() sends nothing, then the screen
  is pushed again), because Bluetooth traffic during the slide-in put it out
  of step between the eyes in conferences. Unknown until the device: whether
  the tap that opens the menu also reaches Halo as a tap (it would finish
  arranging or act on a card), and whether the menu opens from the ring.
  The rest of the menu plan is in docs/NEXT-MENU-AND-POLISH.md.
- **Preview room (2026-11-28, Jeff: "the window is too high in the page to simulate looking above it"):** in `?preview` the mouse used to map onto the physical screen, so it could not get above the screen's top edge and the top row (repos, spark, events) was out of reach. Now the page is a room map: the laptop sits low with headroom above the top row, the HUD window (2:1, at most 45% of the height) sits under it, and the mouse is where the open box points (`poseLookingAt`, so a saved aim or sight line doesn't shift it). Tested at 1366×657, 1440×789 and 1920×969 viewports (previewRoom.test.ts); smoke opens all five icons from the preview at 1366×657. Not looked at in a real browser yet (no Chrome in the cloud). The hosted copy at jeffxr.pages.dev/halo/app/ needs `npm run build:web` and a redeploy to get it.
- **Pairing (2026-11-26, on `main`; worked on the glasses the same day with
  `HALO_PAIRING=on`, code shown on HUD and phone, typed on the tracker):** the glasses
  show "Link your laptop · K7Q 4PM" (HUD and phone page) when they aren't in a
  session; the tracker's "Link your glasses" card takes the code. `auto`
  (default) keeps the old no-code setup for the laptop, LAN and Tailscale;
  `HALO_PAIRING=on` makes everyone pair. Tokens per relay in localStorage
  (`spatialg2.session:<relay>`). Followers (viewer, source, pointer) on the
  laptop join the laptop tracker's session. Tracker `?relay=` / saved relay /
  `VITE_HALO_RELAY` (build:web defaults to http://localhost:4173); `?preview`
  needs no relay or keys and saves no settings. Not tried in a browser here
  (no Chrome in the cloud box) or on the glasses.
- **Keys** go in `.env.local` (git-ignored by `*.local`): `ANTHROPIC_API_KEY`,
  `OPENAI_API_KEY`; optional `HALO_MODEL` (default `claude-opus-5-5`),
  `HALO_STT_MODEL` (default `whisper-1`), `HALO_STT_LANG`. Without them the
  endpoints answer 503 `{offline:true}` and the cards use the mocks' fallbacks.
- **Speech to text on the Spark** (2026-11-25): `HALO_STT_URL` (address in
  `.env.local` only, never in the repo) sends glasses audio (pcm16) to the
  conferences repo's faster-whisper proxy; optional `HALO_STT_TOKEN` goes along
  as a bearer header
  (`c:\git\conferences\server\voice`, large-v3 on the Spark's GPU; behind a
  Cloudflare Worker that adds its secret and falls back to Workers AI). Raw
  16 kHz s16le body, resampled first if `MIC_RATE` is 8 kHz; `{text}` back.
  OpenAI is only the fallback, and still the only path for the laptop mic's
  webm. It is a production service for the conference app: 60 req/min per IP,
  15 s max clip, and a Spark outage spends the shared Workers AI allowance.
  Checked from the laptop: empty POST → 400 and 1 s of silence → `{"text":""}`,
  both `X-Voice-Source: spark`. Not yet heard: a real clip from the glasses.
- **Jeff's to-do list** is [TODO-JEFF.md](TODO-JEFF.md). Keep it current when
  you add something only he can do (keys, accounts, device checks, filming).
- **Live slots:** a bot (Telegram, Discord) takes its slot from the scripts only
  when `HALO_LIVE_SLOTS` lists it; otherwise its items arrive between the
  scripted ones (so the film script keeps its Philippe and Confetti beats). A
  `/halo/ask` item always takes its slot.
- **Packaged app:** `npm run ehpk` (scripts/pack-ehpk.mjs, `vite build --mode
  ehpk` → dist-ehpk, app.json, `evenhub pack`). The glasses page takes the
  laptop address from `?server=`, localStorage or `HALO_SERVER` at build time.
  Untested on a phone; `/halo/stt` allows non-web origins for it.
- **Verified here:** `npm test` (201 tests incl. halo launch/setup/focus/
  revise/ring-only, links, gestures, routing, server, hub, Discord with a
  fake API, the hook mapping), typecheck, build,
  and on a real dev server: assist and stt 503 offline, `/notify?slot=repo`
  delivered, and the hook end to end (hook → `/halo/ask` → a stand-in tracker
  on the relay → `/halo/outcome` → `{"behavior":"allow"}` on stdout).
- Also verified on a dev server over a non-loopback address (as the Spark
  would see it): fetch the hook, `--install` into a settings file, `--test`
  (spoken deny), the installed Stop command run through `sh` (spoken next
  step → `decision: block`), `/halo/items` refused from the LAN.
- **First laptop + glasses run (2026-11-25):** the phone loaded glasses.html
  over Tailscale (`npm run glasses -- -i <tailscale-ip>`), Telegram received
  from the allowed chat, and three real Confetti picks reached the glasses;
  keep/skip landed in Discord as Halo Bot's reactions. Jeff: "working pretty
  well". Not yet: a Telegram reply sent from the glasses, hold-to-talk through
  the Spark, Confetti's `poll` taking Halo's reactions into the catalog.
- **Not run against the real thing:** a real Claude Code session using the
  hook. Both bots are tested against fake APIs. A dev server with a
  fake Telegram token marks the chat slot live and logs the network error.
- **Confetti reactions:** Halo's Discord bot reacts as itself. Confetti Bot
  (conferences/tools/prospects.py `poll`) counts every reactor except itself
  (`u != me`), so a separate Halo bot counts with no change there. Halo must
  **not** run on Confetti Bot's token: Confetti pre-adds ✅ and ❌ as itself,
  so the same user's reaction is a no-op and is filtered out anyway.
- **Smoke on the laptop (2026-11-25):** passes, halo checks included. Its seed
  sets `haloOnboarded` and it waits out `SPLASH_MS` after R, since splash and
  first-run setup both cover the icons.
- **Unverified on device:**
  - The mic PCM format. Assumed 16 kHz s16le mono. The tracker logs B/s on mic close: ~32000 confirms it, ~16000 means 8 kHz (set `MIC_RATE` in glasses/main.ts).
  - Whether hold sends LONG_PRESS then LONG_PRESS_RELEASE. If no release arrives, a tap ends the talk, and so does the 15 s limit.
  - `audioControl` is called from pump(), so it never overlaps a push.
  - Nod thresholds (the head shake was dropped Nov 27). Nod (2026-11-26): shape detector in nod.ts on
    the RAW pitch (the One Euro filter flattened small nods; Jeff had to
    exaggerate): dip ≥ 3°, ≥ 20°/s, back 60% within 700 ms, ≤ 25°, yaw still.
    Setup step "nod once" (`halo.wantsNod`, `nodMeasured`) measures his nod
    with NOD_MEASURE and stores `settings.nodTune` (tuneFromNod).
    The IMU detector does not use nod.ts yet: wait for a probe recording.
- **Opening a card (2026-11-25, after the first device run):** an icon opens
  within `HIT_DEG` of the **sight point**, held for `DWELL_MS` (800 ms); both
  are side-panel settings ("open a card within", "hold to open"). Since Nov 27
  the zone is a **square** (Jeff: the ±4° × ±2.4° box was too wide and
  flat; 5° before that felt too big): ±3° first, then a text row more each
  way, **±4.2°** (Jeff, same evening), setting `haloBoxDeg` (the old
  `haloOpenDeg` is dropped on load; Jeff's browser saved 3, so he types 4.2).
  The box's corners may go down to the hint row (row 8; a notice there wins
  the row); the sight point itself is clamped to row 7. Icons waiting show "● events (2)" (was "● events 2"). Cues: a box of four corners
  ┌ ┐ └ ┘ (`zoneMarks`; `ZONE_CORNERS = false` falls back to "[ ]") marks the
  zone while an icon is within 2.5× of it, and `• • · · ·` under the icon fills
  during the hold. Before this it was an invisible ±70 × ±40 px box and 250 ms,
  and Jeff couldn't tell where to put the icon.
- **Sight point (2026-11-25):** the G2's display sits above the line of sight,
  so the open zone is centred where the natural line of sight crosses the
  display (`sightPoint`, halo.ts), not on the display centre. Settings:
  `haloSight` (yaw/pitch relative to the head, from Halo setup's first tap) and
  `aimFrom` ('none' | 'aim' | 'calib' | 'halo'). With a measured aim (aim mode
  or calibration) the setup tap records the sight line and keeps the aim;
  without one it sets the aim as before. Reset aim clears both. Cards and
  hints stay on the display centre. Not yet tried on the glasses.
- **Arrange icons (2026-11-26, Jeff asked for it):** A (or the side panel) starts
  arrange mode: no cards open; the icon in the box is caught; hold grabs it and
  it follows the sight line (`hudRay` through `halo.sight`, then
  `hitScreenPlane`, so it stays on the screen plane); release, or a tap if no
  release arrives, drops it; a tap with nothing held finishes. Saved as
  `settings.haloIcons` (slot → [x, y] cm), applied over the default layout in
  `layout()`; "reset icon positions" clears them. Routing gives arrange mode
  priority for hold, click and swipes (swipes do nothing). Keys while
  arranging: R resets positions (outside arrange R still restarts the demo),
  Esc cancels a move (`dragCancel`, back to `from`) or finishes, A toggles.
  **Works on the glasses** (Nov 26): Jeff put icons on real objects around him
  and wants it in the film (DEMO-SCRIPT "Make it yours"; at home: the spark
  icon on the real DGX Spark). Ring hold events still unverified.
- **Icon layout (2026-11-25):** a rectangle like the app icon: chat / proxie at
  mid height beside the screen, repo / events straight above them, level with
  spark, all `panelGapCm` out (top row 0.9 × gap above the top edge). Jeff found
  them too far out at the 10 cm default on his 16" laptop: try 5 to 6 cm, and
  set the monitor width (default 30 cm; a 16:10 16" is about 34.5 cm).
- **Voice on the events card (2026-11-25):** hold works on every card now. On
  the queue card the transcript is matched locally (`queueWord`: keep / yes /
  add / save vs skip / no / pass / next; no Claude call) and waits behind
  "keeping... tap to cancel" or "skipped · tap to undo" (`decideLater`, shared
  with the IMU gestures). Anything else: "say keep or skip", nothing decided.
- **Confirmed on the glasses (2026-11-25, second run):** the hold bar works,
  and a spoken "keep" on an events card went glasses mic → `/halo/stt` → the
  Spark's Whisper → `queueWord` → Halo Bot's ✅ in Discord. So hold-to-talk
  works end to end through `HALO_STT_URL`. Still unread: the B/s number for
  `MIC_RATE`.
- **Glasses checklist for halo:**
  1. Icons visible when you turn to each; the brackets and hold bar readable,
     and the bar's steps not too jumpy at the real push rate.
  2. An arrow appears when an item arrives (N on the laptop).
  3. The card opens and stays open through a nod, and closes when you look back at the laptop.
  4. Swipe moves ◆ and tap acts.
  5. Nod and thumbs-up work.
  6. Hold to talk works: speak, release, and check the B/s number.
  7. IMU probe (`npm run imu`): which axis is pitch, the units, samples/s per
     pace; paste its suggested line into `IMU_GESTURE`.

## Status (2026-11-18)

All phases in docs/PLAN.md are **written** but only phases 1–2 have run on a
laptop, and **nothing has run on the glasses yet**. Session 1 (2026-10-12)
wrote the scaffold. Session 2 (2026-10-13) added multi-point calibration,
three demo scenes (`panels`, `map`, `doc`), the `/notify` endpoint, yaw/pitch
prediction and ring-vs-temple input routing. Session 2 left that work
uncommitted; it was committed on 2026-11-18. Session 3 (2026-11-18) reviewed
that code, ran it in a browser for the first time, and fixed what it found
(see "Fixed in the review" below).

**Verified:**
- `npm run typecheck`, `npm test` (80 tests) and `npm run build` pass. The
  tests cover coordinate conventions, projection, frame composition, relay +
  /notify, the calibration solver and its acceptance check, input routing,
  panels, map and doc. Panel/doc tests assert on the **composed** frame.
- `npm run smoke` (63 checks) passes, run several times in a row. It covers the
  real dev server and relay, then tracker.html in headless Chrome with the
  **sim head**, asserting on the frames a fake glasses client receives:
  - every mode renders
  - look-to-expand on all three panels, plus tap and swipe actions
  - map zoom and leaving map
  - calibration undo, resume and rejection
  - pose drop when the face is lost
  Against the pre-fix code, 12 of its checks fail.
- Real dev server (session 1): the relay forwards both ways alongside Vite's
  HMR socket, and the MediaPipe WASM and model are served from
  `public/mediapipe/`.
- In Chrome on this laptop (session 1): the Face Landmarker loads on the
  **GPU** (~10–25 ms/frame), the webcam opens at **1280×720 @ 30 fps**, a face
  was tracked (readout ~yaw +17°, z ≈ 47 cm), and a second tab on
  `glasses.html` received frames over the relay (~14 ms RTT on localhost).
- Nothing from sessions 2–3 has run on the glasses or with a real face; the
  smoke test uses the sim head and a stand-in glasses client.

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
   and tap.
   - To undo a tap, swipe up on the glasses (Backspace on the laptop). Leaving
     calibration keeps the taps; "start calibration" in Setup starts over.
   - The fit sets aim + FOV only if `judgeCalibration` accepts it: rms ≤ 40 px
     and FOV between 12° and 45°. Otherwise the glasses say "rejected", nothing
     changes, and you go again.
   - Setup shows rms / worst px. **Write the fitted FOV and rms down here**: the
     25° default is a guess, and the 40 px threshold comes from simulation
     (≈ ±1.5° pose jitter).
   - Constant rejections mean a sign flip (step 1) or the threshold is too
     tight for real jitter.
7. **World.** Calibration switches to **world** when it is accepted. Look at
   each monitor corner. Its dot should appear near the display centre.
8. **Input source.** Tap the ring, then each temple, and check the status shows
   `(ring)`, `(left)`, `(right)`.
   - The SDK only puts `eventSource` on sysEvents, and taps on a text container
     arrive as textEvents, so expect `(unknown)`.
   - Only a confirmed `ring` drives the laptop screen (doc scroll, map zoom).
     Anything else drives the glasses UI (routing.ts), so you can always swipe
     out of a mode.
   - If the ring also comes back `unknown`, scroll the doc and zoom the map from
     the keyboard instead.
9. **Scenes.** `panels`, `map`, `doc` (see Modes), with lead ms tuned.

**Fixed in the review (session 3)**, so don't re-debug these:
- **Calibration:**
  - A bad fit (taps without moving: 146 px, FOV 90°, roll −36°) used to
    overwrite aim and FOV. It is now rejected.
  - Taps used a stale pose after the face was lost. History is now cleared on
    loss, and poses older than 1 s are refused.
  - A stray swipe threw all taps away.
  - The instruction text showed a second ◆.
- **Glasses page:** frames could be pushed while `create()` was still in
  flight. `display` is now set only after it resolves. Not testable without
  the device.
- **Input:** an `unknown` touch source trapped you in map mode.
- **Panels and doc:**
  - Panel lines were eaten by the scroll bar.
  - Doc labels erased the position dot, and a neighbouring heading hid the ◆.
- **Map:** antimeridian lines crossed the whole map, and there were blank
  strips at zoom 1.
- **Text:**
  - A multi-line /notify shifted the whole HUD down a row.
  - Emoji were split in half where text wraps.
  - `—` was sent to the glasses.
- **Pose:** froze (still shown as "tracking") when the camera stalled or sim
  was switched off.
- **Smaller:**
  - Space did nothing while a settings checkbox had focus.
  - Hold didn't update the status checkbox.
  - Table cells in the doc showed raw backticks.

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
| `src/shared/icons.ts` | Halo card icons: pixel art per slot (16 × 16; events is the 10 × 10 Confetti logo), `cellSpans`, `ICON_BOX` (top right image container), `iconPng` (PNG encoder), `drawIcon` for the laptop previews |
| `src/shared/controls.ts` | Halo settings and actions the phone page may change (`CONTROL_BOOLS`, `CONTROL_NUMS`, `CONTROL_ACTIONS`), `checkControl`, `stepControl`, `HaloControls` |
| `src/shared/hud.ts` | 576×288 HUD: `composeFrame` (glyphs at px → text; `clip` cuts text at the edge), `layoutFrame` (inverse, for the preview), `wrapText` / `truncate`, confirmed glyphs |
| `src/shared/link.ts` | Relay client used by both pages (auto-reconnect) |
| `src/tracker/geometry.ts` | Monitor model (width cm + camera offset), ray/plane hit, `HudModel` pinhole projection and its inverse (`hudRay`, `hudFootprint`), `aimAt` |
| `src/tracker/frames.ts` | What each mode draws. Items for `panels` / `map` / `doc` are computed in main.ts and passed in as `layer` |
| `src/tracker/calib.ts` | Multi-point SPAAM: `CALIB_POINTS`; `PoseHistory` (pose from *before* the tap, never older than 1 s); Levenberg–Marquardt fit of aim yaw/pitch/roll + hfovDeg; `judgeCalibration` (accept/reject) |
| `src/tracker/routing.ts` | Pure input routing: touch kind + source + mode → action. Only `ring` drives the laptop screen |
| `src/tracker/space.ts` | World panels as billboards of fixed-size text rows, `FocusTracker` (look-to-expand: dwell 250 ms, release 700 ms), scroll bars, off-screen indicators, pins |
| `src/tracker/content.ts` | Panel contents: clock (+ time zones, focus timer), inbox (demo feed + /notify), notes (paged text) |
| `src/tracker/map.ts`, `cities.ts` | Map scene: Mercator map on the laptop; coastline and cities continue past the bezel in the HUD; city card under the head cursor |
| `src/tracker/doc.ts` | Doc scene (README + PLAN shown on the laptop): world-locked scroll bar, headings above/below the monitor, glossary notes |
| `src/tracker/face.ts` | MediaPipe wrapper (GPU, falls back to CPU) |
| `src/tracker/filter.ts` | One Euro filter; constant-velocity `Predictor` (lead ms) |
| `src/tracker/halo.ts` | Halo mode: slot layout, look-to-open focus (KEEP box so a nod doesn't close it), head-locked chat/queue cards, edge arrows, away list, talk state, Claude briefs via an injected `AssistFn` |
| `src/tracker/haloSources.ts` | `SLOTS`, the scripted demo `SCRIPT`, `followUp`, `MockFeed` |
| `src/tracker/previewRoom.ts` | `?preview` layout: a front-on room map (laptop low, headroom above the top row) over the HUD window; `previewLayout`, `roomBounds`, `roomView`. The mouse points at a spot on the screen plane and `poseLookingAt` (geometry.ts) puts the sight point there |
| `src/tracker/gesture.ts` | `HeadGestures`: nod (via nod.ts, raw pitch). No head shake since Nov 27 |
| `src/tracker/hands.ts`, `handTracker.ts` | Webcam hand gesture: `HandGestures` (thumbs-up held `holdMs`, re-armed after `rearmMs` down; finger swipes dropped Nov 28; `HAND_DEFAULTS`), MediaPipe Gesture Recognizer wrapper (lazy, laptop only) |
| `src/tracker/nod.ts` | `NodDetector`: a nod by its shape (quick dip and back, rolling rest, speed, depth); `tuneFromNod` sets thresholds from setup's "nod once"; axis-agnostic so the IMU can use it later |
| `src/tracker/imuGesture.ts` | `ImuGestures`: glasses-only nod down / chin up from the G2 IMU; `IMU_GESTURE` (every guess about the IMU), `IMU_PACE` |
| `imu.html`, `src/imu/` | IMU probe on the glasses (`npm run imu`): live x/y/z, labelled takes, `analyze.ts` suggests `IMU_GESTURE`; server/imuLog.ts saves takes to recordings/ |
| `server/halo.ts` | `/halo/assist` (Claude, loopback only) and `/halo/stt` (OpenAI speech to text; PCM wrapped as WAV) |
| `server/link.ts` | `Links`: `POST /halo/link` (loopback) points a slot at a backend and pushes `haloLink`; `POST /halo/activity` (LAN) pushes focus pings |
| `scripts/halo-activity.mjs` | `npm run activity [-- --app blender]`: OS idle time → `/halo/activity` |
| `docs/DEMO-SCRIPT.md` | Demo video beats and the staged timeline (`FILM_SCRIPT`, `FILM_FOCUS`) |
| `server/hub.ts` | `HaloHub` for live items; `/halo/ask` (blocking, LAN), `/halo/outcome` and `/halo/items` (loopback) |
| `server/grab.ts` | Look and grab: `/halo/grab/pick` (extension's image), `/plan` (sentence → card; Claude or `parseLocal`), `/do` (after the nod: Telegram sendPhoto to the owner chat, or `commitOnBranch` in `HALO_CONFERENCES_REPO`). Loopback, JSON and Origin-checked |
| `src/tracker/grab.ts` | `Grab`: the glasses side of look and grab (point → hear → plan → confirm → later → busy), head-locked card |
| `extension/` | Chrome MV3 extension, relay role `pointer` (hears only the tracker's `gaze`): draws the dot, outlines the image, posts the pick. Load unpacked (extension/README.md) |
| `server/discord.ts` | Discord REST polling source for the events slot (Confetti Bot's format); keep/skip → reactions, spoken reply → reply |
| `server/telegram.ts` | Telegram long-polling source for the chat slot; the reply he picks or speaks → sendMessage to that chat |
| `scripts/pack-ehpk.mjs`, `app.json` | `npm run ehpk`: the glasses client as an Even Hub package (needs the evenhub CLI) |
| `scripts/telegram-check.mjs` | `npm run telegram:check`: token check and chat ids, read-only (stop the dev server first) |
| `scripts/halo-hook.mjs` | Claude Code PermissionRequest / Stop hook that asks on the glasses; example config in docs/claude-code-hooks.example.json |
| `src/tracker/main.ts` | Tracker page: loop, sim head, overlay (head cursor, targets, footprint), map/doc stage, HUD preview, wall map, settings, input routing |
| `tracker.html`, `src/tracker/tracker.css` | The tracker page's layout: a dashboard (`body.dash`, every mode but map and doc) or a side panel; `fitCanvas` in main.ts draws the HUD and wall canvases at their shown size |
| `src/glasses/main.ts` | Thin client; forwards taps with their source (ring / left / right); the phone screen's Halo controls (`buildControls` / `renderControls`) |
| `src/g2/display.ts`, `src/g2/input.ts` | Copied from headgames (rules inside). Local changes: `push()` returns `'ok' \| 'same' \| 'busy' \| 'fail'`; `inputSource()` |
| `src/capture/` | `capture.html`: films the HUD over a camera (relay role `viewer`, waits for the glasses' `shown`, MediaRecorder). `tap.ts` lets other G2 apps feed it (role `source`). See docs/CAPTURE.md |
| `server/relay.ts` | Relay (roles tracker, glasses, viewer, source, pointer; caches the last frame per session for late viewers), plus `GET/POST /notify` → inbox panel, e.g. `curl -d "build passed" "localhost:4173/notify?from=CI"`. Sessions: `home` (laptop + LAN in `auto`), a paired token, or the lobby; server pushes go to trusted trackers only |
| `server/pairing.ts` | `Pairing`: 6-char codes (no 0/O/1/I), 10 min, once, per-address and global lockout; `addrKind` (laptop / private / public; proxy headers = public); `HALO_PAIRING` auto / on |
| `server/access.ts` | `fromLaptop` (loopback + allowed Origin: this server, `HALO_WEB_ORIGINS`, an extension) for the laptop-only endpoints; middleware: /halo, /notify, /imu refused through a tunnel, CORS + local-network preflight for the hosted page |
| `scripts/setup-mediapipe.mjs` | postinstall: copies the WASM files and downloads the model into `public/mediapipe/` (git-ignored) so it works offline |
| `scripts/test.mjs` | `npm test` wrapper (see Findings) |
| `scripts/smoke.mjs` | `npm run smoke`: own dev server, relay checks, then headless-Chrome checks with the sim head (screenshots to `%TEMP%/spatialg2-smoke`). Set `CHROME_PATH` if Chrome/Edge isn't found |

### Conventions (short version; full version in math.ts)

- **S (screen frame):** origin at the webcam, x = screen right, y = up,
  z = toward the user, in cm. The display is the plane z = 0 below the camera.
- **Angles:** yaw + = right, pitch + = up, roll + = right ear down (the same roll
  sign as the G2 IMU in headgames, for fusion later).
- **The HUD is a pinhole camera looking down −z** in the head frame, rotated by
  the `aim` offset and with an `hfovDeg` FOV.

### Modes

Keys 1–9, in this order: `test`, `readout`, `aim` (1-point), `calib`
(multi-point), `world` (corner dots + pins), `panels` (clock left, notes
right, inbox above the monitor), `map`, `doc`, `halo`. Settings persist in
localStorage (`spatialg2.settings`).

### Controls

Space on the laptop acts like a tap.

| | tracker keyboard | glasses |
| --- | --- | --- |
| tap | Space | tap. aim/calib: capture. panels: act on the focused panel, or drop a pin. map: centre on the gaze. Other modes: go to aim |
| modes | 1–8 | swipe up/down (temple or untagged; in calib, swipe up undoes instead while there are taps) |
| scroll | ↑/↓ (panel, doc, map pan); ←/→ and +/− on the map | ring swipe (only if tagged `ring`): doc scroll, map zoom. Any swipe scrolls a focused panel |
| undo last calib tap | Backspace | swipe up |
| status row (off by default since Nov 27) | S | hold (not in halo: there a stray hold does nothing) |
| monitor outline / HUD footprint | O / V | — |
| **sim head** (the mouse is the gaze, no camera; screen edges look past the bezel) | M | — |
| pin / clear pins | P / C | — |
| demo notification | N | — |
| halo: focus mode / busy ping / setup again | W / B / U | hold skips setup |
| halo: Roam / Desk (plays the hand-off) | L | — |
| HUD still, 576×288 PNG (listing screenshots) | K | — |
| hide the panel (filming; the whole page in most modes) / fullscreen | H / F | — |
| exit | — | double-tap |

## Running

```bash
npm install          # also runs scripts/setup-mediapipe.mjs (needs internet once)
npm run dev          # 0.0.0.0:4173, relay included
# laptop: open http://localhost:4173/tracker.html  (NOT the LAN IP: the webcam needs a secure context)
npm run glasses      # QR for the Even App → glasses.html
npm test / npm run typecheck / npm run build   # npm test -- <vitest args> passes them through
# demo video: http://localhost:4173/capture.html (camera + HUD, records); OBS: ?bg=transparent&ui=0. docs/CAPTURE.md
npm run smoke        # end-to-end without glasses (~30 s): own dev server + headless Chrome; run before each device session
```

- The QR may show the **Tailscale** IP (see `tailscale ip -4` on the laptop) instead
  of the Wi-Fi one. The Wi-Fi IP changes (192.168.68.79 on 2026-10-12, .83 on
  2026-11-18); Vite prints the current one. Pass `-- -i <lan-ip>` if the phone
  can't load the page (same issue as in headgames).
- `npm install <pkg>` does not re-run the root postinstall. Run
  `node scripts/setup-mediapipe.mjs` if `public/mediapipe/` is missing.
- The tracker keeps running when its tab is hidden (another tab, minimized,
  or a covering window such as Blender): `requestAnimationFrame` stops then,
  so main.ts `runHidden` reads camera frames from a `MediaStreamTrackProcessor`
  (Chrome) and runs `tick()` (track, gestures, layer, send) on each, without
  drawing. Smoke checks it with a second tab in front: 20 frames in 2 s,
  against 0 without it (2026-11-25). Confirmed by Jeff the same night with
  his webcam and the glasses, tab hidden. Keyboard shortcuts still need the tab.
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
- **composeFrame clearance.** Two items on one row need more than one space
  (5 px) between them. Otherwise the one drawn first is dropped **silently**.
  Glyphs are wide: ● ◆ ★ ─ are 20 px, · is 5 px. That is how the scroll bars
  ate panel lines and doc labels ate the position dot. Test layouts on the
  composed frame, not on the `HudItem[]`.
- **Later items win a row** in composeFrame. Push what must survive last
  (e.g. the current section's ◆ label).
- **world-atlas crosses the antimeridian.** land-110m has rings (Fiji,
  Chukotka, Wrangel, Antarctica) with +179° → −180° jumps.
  `map.ts unwrapRing` makes them continuous. Antarctica goes around the pole,
  so it is closed along the map's bottom edge.
- **Outside text goes through `hudSafe`.** /notify bodies (git log, JSON with
  `\n`) and headings with `—` would split rows or use glyphs nobody has
  checked on the device. composeFrame also flattens stray line breaks.
- **Headless-Chrome harness gotchas** (scripts/smoke.mjs):
  - Set the screen size with `Emulation.setDeviceMetricsOverride`, or the sim
    head's screen↔page mapping is off.
  - Clear recorded frames before a reload, or the "page is up" wait passes on
    old frames and the mouse events are lost.
  - Port 4190 is on fetch's blocked-port list ("bad port").

## Wording

The G2's touchpads are on the arms **behind the ears**: in anything people
read (the website, README, docs, HUD and phone text) say **touchpad** (or "ring
or touchpad"), never "temple" (Jeff, 2026-11-28). Code comments and the input
sources `left` / `right` may still say temple.

## Inherited rules (do not relearn them)

All of these are from `c:\git\headgames\CLAUDE.md`, and the copied g2/ files
enforce them: create the page **small**, then push frames with
`textContainerUpgrade`. Make **one bridge call at a time**. A **typeless event
means click**. **Double-tap must always exit**, checked before any readiness
gate. Halo's one exception (Nov 27, Jeff): while a card is open and the
laptop is connected, the first double-tap closes the card instead (the
tracker sends `{t:'card', open}`; glasses/main.ts drops its flag on use), so
the next double-tap always offers to exit. The font is proportional and kerned. Only the glyphs in `GLYPH`
(hud.ts) are device-confirmed. Full-screen text updates run at about 6 fps; a
sparse frame should be faster (measure it, see the test pattern).

## Next steps

**For Halo, start at "Pick up here" at the top of the Halo section.** The rest
of this list is the pre-hackathon plan.

See docs/PLAN.md for the phases. The code for all of them exists, so the next
job is the device checklist above, not more features. Run `npm run smoke`
first. After that:
- **Calibration on real data.** The solver tests build their taps with the
  same `projectToHud` the solver fits, so a wrong sign convention would not
  show up there. The real check is checklist step 6: world dots landing on
  the corners. Re-tune `MAX_RMS_PX` from real taps.
- **Film it.** For a laptop-only screen capture, use the sim head (M) and hide
  the side panel (H). The real demo is a shot through the lens of the panels
  and map scenes.
- **Vertical resolution.** If tracking is steadier than one 27 px row, add the
  confetti-engine two-container trick (second layer offset by 14 px).
- **Eye offset.** Not fitted, because it is nearly unobservable while sitting
  still. Revisit only if world points drift when you lean in or out.

## Repo

GitHub: https://github.com/JeffBreugelmans/halo (renamed from `spatialG2` on
2026-11-27, Jeff: a cleaner link for the submission; GitHub redirects the old
web and git URLs, as long as no new repo takes that name). The laptop folder
is still `c:\git\spatialG2`, and the code still calls itself spatialG2
(package.json, comments); only the URL changed. The folder was first created
as `spacialG2` (typo) and renamed to `spatialG2` at the end of the first
session.
