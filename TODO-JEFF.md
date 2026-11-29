# What's left for Jeff

Things only you can do: keys, accounts, the glasses, filming and submitting.
In order. Deadline: **Sun Nov 29, 11:59 AM PT** (Heads Up, Track 4: AI
Assistants & Work); **Jeff's target: submit Saturday evening** (travelling,
laptop only). Tick boxes as you go; Claude keeps this list current.

## Saturday Nov 28: before the first take

The dev work is done (Fri night). Everything below the checklist is the
detail; this is the order.

The short list for the whole day (redeploys, real footage, edit, submit) is
[docs/SUBMISSION-CHECKLIST.md](docs/SUBMISSION-CHECKLIST.md).

1. **Laptop:** this laptop is on the latest `main` (nothing to pull). Decide
   pairing: `.env.local` still has `HALO_PAIRING=on`. For the main take set
   it to `auto` (no code) unless you film the pairing beat, then **fully**
   restart `npm run dev` (stop it, check nothing listens on 4173, start it;
   it must say :4173).
2. **Pages:** open `localhost:4173/tracker.html` and press 9; reload the phone
   page (or `npm run glasses` and scan). On the phone's Halo card: open a
   card within **4.2°**, stats row **off**, hand gestures **on**, card icon
   **on**.
3. **Set up at the filming position:** tracker page Setup → monitor width and
   panel gap; calibrate (mode 4) if the position changed; then **U** (aim,
   sight line, nod once, find each icon). Put the icons on the props: **A**,
   or Arrange on the phone (DEMO-SCRIPT, "Make it yours").
4. **Two-minute check on the glasses:** a card opens with its corner icon;
   "events >" no longer disappears at the top right between cards; a
   double-tap closes a card and Halo stays open; one thumbs-up answers one
   card. **New (Nov 28):** tap then hold opens the
   glasses' menu with **Arrange icons** between Display off and Brightness;
   picking it starts arranging (a swipe while holding an icon cancels the
   move), and the menu slides in evenly on both eyes. If something
   misbehaves, switch it off on the phone (card icon, hand gestures) instead
   of fixing it today; if the menu item misbehaves, use A.
   Also new: calibration keeps no roll (the icons still sit on their props,
   the room outline in the tracker page is level; if not, recalibrate at the
   filming position), and try a **ring** hold in arrange mode once (the
   website says "hold the touchpad or the ring"; a ring hold is untested).
5. **Sources for the take** (section 7): `HALO_LIVE_SLOTS` as planned (chats
   scripted or Telegram; events and repos left out), the Discord and
   Telegram backlog cleared, and Whisper checked: hold on a card and say
   "keep".
6. **Spark, beat 8:** with the tracker open, in the Spark's terminal run
   `cd ~/git/halo && claude` (the hooks are installed; section 5). Practice
   one permission prompt and one "finished" card from the glasses first.
7. **Capture:** `localhost:4173/capture.html` with the phone camera
   (docs/CAPTURE.md), one test recording to check framing and HUD timing.
8. **Takes:** tracker page → "demo video (4 min)"; **G** starts each take. The
   beats and the staged timeline are in docs/DEMO-SCRIPT.md.
9. **After:** stills (`npm run stills -- <video> <seconds>`), cut to under
   3 minutes, upload to YouTube. Then Claude adds the video to
   jeffxr.pages.dev/halo, and you add it to the BUIDL (section 8).

## 0. Pick up here (Fri Nov 27 or Sat Nov 28)

Wed Nov 25: Halo ran on the glasses with live Telegram, Discord and voice
("already working really well"). Thu Nov 26: calibration rerun, setup with the
sight line and nod step, **arrange mode** (icons on real objects, now a film
beat), **pairing by code** worked, and Halo went **live on
jeffxr.pages.dev/halo** with a no-install preview. "Works pretty well, still
takes a little practice."

**Before anything else:** `.env.local` still has `HALO_PAIRING=on` (every
connection needs a code). Set it back to `auto` and fully restart
`npm run dev`, or stay paired; decide before the film take.

Next: the open items below, rehearse "Make it yours" with the printed props
(DEMO-SCRIPT), then section 7 (film, Saturday) and section 8 (submit).

- [ ] `npm run dev` (it must say **:4173**: the glasses QR always points there; 4174 means an old server still runs, stop it first), open `localhost:4173/tracker.html`, `npm run glasses`
      (the CLI remembers the Tailscale IP; `npm run glasses -- -i <tailscale-ip> -e`
      opens the QR in a window), scan, press **9**.
- [ ] **Tracker page settings to set once** (they live in the browser):
      - Setup → **monitor width**: measure the lit width of the 16" screen
        (a 16:10 16" is about 34.5 cm; the default is 30).
      - Setup → **panel gap**: try 5 to 6 cm instead of 10 (icons were too
        far out). Tell Claude the number that feels right so it becomes the
        default for filming.
      - Halo → **open a card within**: since Nov 27 a **square**, now
        **4.2°** each way (a text row more than the first 3°). Your browser
        saved 3: type **4.2** into the field, it applies at once.
      - The bottom status row (mode, fps, push ms) is off by default now;
        your browser saved it on: press **S** once on the tracker.
- [ ] **Calibrate** (mode 4), both eyes open, the laptop's vertical line
      midway between the two ◆. (Rerun Nov 26; the numbers weren't recorded:
      send Claude the FOV / rms / worst from Setup next time.)
      Write the fitted FOV and rms into CLAUDE.md.
      Then world mode (5): do the corner dots land on the corners? If they're
      right at the centre but drift outward toward the corners, tell Claude
      (option B: corner targets in calibration).
- [x] **Then press U** (done Nov 26, with the "nod once" step) and, at "look at the middle of your
      screen", look the way you normally would and tap. With a calibration in
      place this now records your natural line of sight (and keeps the
      calibrated aim): the open box moves down to where you naturally look.
      (U used to overwrite the aim; since Nov 25 it keeps a calibrated one.)
- [ ] Re-tune the panel gap after that, then try the whole loop.
- [x] **Arrange the icons (Nov 26, works):** in Halo press **A** (or "arrange
      icons" in the tracker page). Catch an icon in the box, **hold** (touchpad or
      T on the laptop), turn your head to move it, **let go** to drop it.
      **Tap**, **A** or **Esc** finishes. While arranging: **R** resets all
      positions, **Esc** while holding cancels that move. Jeff placed icons on
      real objects around him; it's a beat in the film now (DEMO-SCRIPT, "Make
      it yours": chat onto the phone).
- [ ] **Late Nov 27, reload both pages:** (1) the corner icon still shows on
      an open card now that the text layer is in front of it, and "events >"
      no longer vanishes behind a blank square between cards (if the icon
      is gone, tell Claude: one constant swaps it back); (2) double-tap on an
      open card closes it and the app stays; a second double-tap offers to
      exit; (3) a thumbs-up kept up through the next event card doesn't
      answer that one too (lower it for about half a second first).
- [ ] **Halo controls on the phone (new Nov 27 evening; reload the phone
      page):** the phone screen now has Desk / Roam, Arrange icons, Run setup,
      Reset icon positions, Focus mode, Hand gestures, Card icon, Stats row and
      − / + for the box size and hold time; the old readouts are under
      **Advanced**. Check each one changes the laptop (its tracker page follows),
      and that it works with the laptop page in a background tab.
- [ ] **Hand gestures at the webcam (new Nov 27, try first; pull, then
      `node scripts/setup-mediapipe.mjs` once to fetch the 8 MB hand model,
      or it loads from Google's URL):** the head shake is gone (the glasses
      can't sense it, and it fought with turning to pick icons). On an open
      card, with your hand in front of the webcam at about chest height:
      - **thumbs-up**, held half a second with the whole hand in view (about
        face height): yes. The card says "sending to ... tap to cancel" for
        1.5 s. The finger swipes were dropped on Nov 28 (a sideways swipe
        read as a yes); dismiss and skip are a swipe and a tap, or said.
      Check: the tracker page's "hand gestures (webcam)" says `ready (GPU)`;
      each gesture shows in the status log as "(webcam)"; hands typing on the
      keyboard or just passing through the frame do nothing; the face
      tracking stays smooth while the hand model runs. Tell Claude what
      misfires or needs exaggerating (thresholds are in `HAND_DEFAULTS`,
      src/tracker/hands.ts). Untick "hand gestures (webcam)" to turn it off.
- [ ] **Card icon (new Nov 27, try first; reload the phone page):** open a
      card. Its slot's pixel-art icon (speech bubble, globe with "JB", GitHub-style cat,
      spark, Confetti logo) should appear in the **top right corner**, and go
      away when the card closes. It is a real image on the glasses (an image
      container, added the first time a card opens: expect one blink then).
      Check: it shows at all (tracker page Halo line "card icon in the corner"
      says `glasses: ok (chat)` or the error), it is readable, the card text
      doesn't run under it, and frames still flow after it. If it misbehaves,
      **untick "card icon in the corner"** and reload the phone page: the
      glasses go back to text only. The floating icons stay text (see the
      note in CLAUDE.md, "Card icon").
- [ ] **Roam to Desk: rows fly to the icons when you sit down (new Nov 27,
      for the walk-in shot; reload the tracker page):** in Halo, with
      **"stay in Roam" unticked** (ticked, the webcam is ignored and Halo
      never switches to Desk), stand out of the webcam's view: the HUD shows
      Roam, "roam · n waiting" and five rows. Sit
      down facing the laptop: when the webcam finds your face, each row
      flies in about 0.8 s to its icon, or to the edge toward it as an arrow
      ("< chats" slides left, "^ spark" goes up, "proxie >" goes right). Stand
      up again and they fly back into the stack. Check: you can follow the
      motion (6 steps; tell Claude if it looks jumpy or too slow), no row
      blinks out mid-flight, and nothing opens by accident right after it
      lands. Rehearse on the laptop first: **L** toggles Roam and Desk, so the
      hand-off plays both ways without getting up. Too much? Halo → "rows fly
      to icons (ms)": **0** gives the old instant switch; 1200 is slower.
      Filming: walk where the webcam can't see your face, or it switches
      early.
- [ ] Ring: does a hold on the ring grab too? (The ring's hold events are
      untested; the touchpad works.)
- [ ] **Look and grab (optional):** load
      `extension/` unpacked in Chrome (extension/README.md), set
      `HALO_CONFERENCES_REPO` (a local clone of conferences) and, if you allow
      more than one Telegram chat, `TELEGRAM_OWNER_CHAT_ID` in `.env.local`.
      With no card open: hold, look at a logo on a page, say "send this to
      halobot", release, nod. Check the dot sits where you look (window on the
      primary screen, page zoom 100%).
- [x] **Pairing works on the glasses (Nov 26):** with `HALO_PAIRING=on` the
      HUD and phone showed the code, and typing it on the tracker paired them.
      `.env.local` still has `HALO_PAIRING=on`: for everyday use and the main
      take, set it back to `auto` (full restart of `npm run dev`) or stay
      paired. Still worth a look: a reload of either side stays paired.
      Original notes: nothing changes by default (`HALO_PAIRING=auto`): the laptop and the
      phone over LAN or Tailscale join without a code, so first check the
      usual loop still works. Then set `HALO_PAIRING=on`, restart
      `npm run dev` and reload the phone page: the HUD and the phone page
      should show **Link your laptop** and a code; type it into the card on
      the tracker page. Check: the HUD looks right (the code row is readable),
      a reload of either side stays paired (does the Even App keep
      localStorage?), **Unpair** on the phone page shows a new code, and the
      extension's dot still appears while paired. Then try
      `tracker.html?preview` once with the dev server stopped.
- [x] **Hosted page (Nov 26):** live at jeffxr.pages.dev/halo/app/ (resume
      repo `main`, deployed with wrangler; preview checked from the internet).
- [ ] Hosted page with the laptop's relay: open
      jeffxr.pages.dev/halo/app/tracker.html?mode=halo with `npm run dev`
      running. Chrome may ask to allow local network access; say yes. Does it
      connect, and do cards get Claude's drafts?
- [ ] Still-open device checks: Telegram reply from the glasses arrives in
      Telegram (step 3); the mic **B/s** number after a hold (tracker page, about
      32000 = right); a real Claude Code session from the Spark (step 5).

## 1. Get the code on the laptop

- [x] `git checkout main && git pull`. Since Nov 26 everything is on main
      (all claude/* branches merged and deleted).
- [x] `npm install` (also fetches the MediaPipe model once).
- [x] `npm test` (201) and `npm run smoke` pass on the laptop (2026-11-25).
      Smoke's Halo checks needed the seed to skip first-run setup and a wait
      for the launch splash.

## 2. Keys in `.env.local`

The file is git-ignored; never commit it. One `NAME=value` per line, then
restart `npm run dev`.

- [x] `ANTHROPIC_API_KEY=` (summaries and drafts; a Console key, not the
      Claude subscription)
- [x] `HALO_STT_URL=` (the Spark's Whisper address; speech to
      text for hold-to-talk, on the Spark's Whisper; confirmed with a spoken
      "keep" on Nov 25). `OPENAI_API_KEY=` is optional: a fallback if the
      Spark fails, and needed only for the laptop-mic stand-in ($5 credit).
- [x] `TELEGRAM_BOT_TOKEN=` (the token for `@halo_g2_bot` from BotFather)
- [x] `DISCORD_BOT_TOKEN=` (Halo Bot's own token) and `DISCORD_EVENTS_CHANNEL_ID=` (step 4)
- [ ] `HALO_LIVE_SLOTS=repo,chat` for everyday use (the Spark agent and
      Telegram own those slots; the scripts fill the rest). For filming, see 7.
- [ ] Optional: try `HALO_MODEL=` set to a Haiku model and keep whichever
      makes drafts appear fast enough on camera (default `claude-opus-5-5`).

## 3. Telegram (chat slot)

- [x] Jeff started `@halo_g2_bot` and sent "Hi!" (Nov 25). If someone else
      plays "Philippe", they press **Start** and send a message, then run
      `npm run telegram:check` (dev server stopped) and paste the line it
      prints, which lists both ids.
- [x] `TELEGRAM_ALLOWED_CHAT_IDS=` (Jeff's chat) is in `.env.local`.
- [x] Messages arrive in the chat slot (Nov 25).
- [ ] Answer one on the glasses and check the reply arrives in Telegram.

## 4. Discord (events slot, Confetti picks)

- [x] Developer Portal: new application → bot → copy the token, switch on
      **Message Content Intent**.
- [x] Invite it to the server with View Channel, Read Message History, Add
      Reactions and Send Messages (permissions integer 68672), and add it to
      the private `#confetti-updates` under the channel's Permissions.
- [x] `.env.local`: `DISCORD_EVENTS_CHANNEL_ID=<channel>` and
      `DISCORD_FROM_USER_IDS=<Confetti Bot's user id>`.
- [x] **The token must be a new Halo bot, not Confetti Bot's.** Confetti Bot
      (`tools/prospects.py`) counts every ✅ / ❌ except its own, and it has
      already added both itself, so reacting with its token changes nothing.
      A separate bot's reaction counts with no change to Confetti. On start the
      dev server logs `discord: signed in as …`: it must not say Confetti Bot.
      (Nov 25: it did; `DISCORD_FROM_USER_IDS=<its user id>`, Confetti
      Bot's id, is already in `.env.local`.)
- [x] Halo Bot (its own app) is in `#confetti-updates` (a private channel:
      added under the channel's Permissions). Nov 25: three picks reached the
      glasses; keep/skip landed as Halo Bot's ✅ / ❌ (FOSDEM kept, Tokyo kept,
      Korea skipped).
- [ ] Check a keep from the glasses lands in the Confetti catalog after
      Confetti's next `poll`, and a skip is skipped for good.

## 5. Claude Code on the Spark (repo slot)

- [x] On the Spark (done by Claude over `ssh spark`, Nov 27 night): a fresh
      clone at `~/git/halo`, the hook fetched to `~/.claude/halo-hook.mjs`
      from the laptop over Tailscale, and `--install` run. Your settings were
      kept; the hooks were merged into `~/.claude/settings.json`, and the old
      file is `settings.json.bak`.
- [x] `--test` reached the laptop (it answered "no tracker open", since the
      tracker page wasn't connected then). Answer one test card yourself with
      the tracker open: on the Spark, `cd ~/git/halo && node ~/.claude/halo-hook.mjs --test`.
- [ ] To film beat 8: tracker open on the laptop, then on the Spark
      `cd ~/git/halo && claude` (a new session; the card says "Claude Code ·
      halo"). The hooks are global on the Spark: while the tracker is open,
      every permission prompt and "finished" message there goes to the
      glasses first (up to 5 min, then the terminal). To remove them after the
      hackathon, take the "hooks" block out of `~/.claude/settings.json`.
- [ ] One real session end to end: a permission ask and a "finished" card,
      answered from the glasses. Only a stand-in has been tested so far.

## 6. First run on the glasses

- [ ] The device checklist in [CLAUDE.md](CLAUDE.md) ("NOT verified yet"):
      sign conventions, distance, head cursor, glasses test pattern, latency,
      calibration (write the fitted FOV and rms into CLAUDE.md), world dots.
- [x] Nov 25: Halo on the glasses over Tailscale; the box and hold bar open
      cards ("muscle memory" after a few tries); voice "keep" on an event pick;
      keep/skip by tap; the tracker keeps running with its tab hidden.
- [ ] The rest of the Halo glasses checklist in CLAUDE.md: arrows, cards that
      stay open through a nod, the nod, and the thumbs-up (section 0).
- [ ] Nod: press U in halo mode to run setup again; at
      "Nod once" give your normal small nod. The status log shows what it
      measured and the new thresholds. Then check on a card: small nods send,
      looking down at the keyboard and staying there does not, typing with
      your head moving does not.
- [ ] Mic sample rate: after a hold-to-talk, the tracker logs B/s when the
      mic closes. About 32000 is right; about 16000 means 8 kHz, so set
      `MIC_RATE` in `src/glasses/main.ts`.
- [ ] Capture page: open `capture.html` (docs/CAPTURE.md on the capture
      branch) and check its HUD matches the tracker's HUD preview.
- [ ] Launch and first-run setup: open Halo (9). The icon and status line show
      for about 2 s, then setup: look at the screen centre and tap, then look
      at each icon as it asks. Check the aim it sets puts the icons where
      world mode does. **U** runs setup again; hold skips it.
- [ ] Link: in the tracker page's Halo section, link `repo` to Claude Code. Run
      the command it shows on the Spark; the repo icon should flash ★.
- [ ] Focus mode: `npm run activity` (or `npm run activity -- --app blender`)
      on the laptop, type in Blender, and press N for an item. It should wait
      ("focus · 1 held") and arrive a few seconds after you stop. Only run on
      Linux so far: check the Windows reader prints "busy" / "paused"
      (`npm run activity -- --once` shows what it reads).
- [ ] Revise by voice: on a chat card, hold and say "shorter", then nod.
- [ ] Roam: tick "stay in Roam" in the tracker page (or press L, or cover the webcam).
      Swipe the ring through the list, tap to open, swipe to "back".
- [ ] **IMU probe, before trusting glasses-only gestures:** `npm run dev`,
      `npm run imu`, scan the QR. Note the samples per second at P100 and
      P1000 (which is faster?). Record each label 2 or 3 times (nod down,
      chin up, quick shake, slow look, tilt, look down, walking, still),
      press **save to laptop**, and paste the suggested line into
      `IMU_GESTURE` (src/tracker/imuGesture.ts). If x/y/z never move with
      pitch, glasses-only gestures can't work: untick "glasses IMU gestures"
      and the ring does it all. Send me the recordings/ file if anything
      looks odd.
- [ ] Glasses-only gestures: tick "stay in Roam", pin a chat card, nod down:
      "sending... tap to cancel", and it goes after 1.5 s. Chin up:
      "dismissed · tap to undo", tap brings it back. A slow look left or
      right and a head tilt should do nothing.

## 7. Film

- [ ] Review [docs/DEMO-SCRIPT.md](docs/DEMO-SCRIPT.md): it adds the launch
      screen, focus mode (Sam held, the Spark's disk alert breaks through),
      a reply made "warmer" by voice, and linking the repo icon on camera.
      The longer [demo video script](https://claude.ai/artifact/J8EnkLtFvJPZ53MyqDTnza)
      page still has the old timing for those parts; fix any placeholder
      conference dates left in it. The built-in film
      timeline uses the three real Confetti picks: Tokyo Wearable Expo (keep),
      AI EXPO KOREA (keep), FOSDEM (skip).
- [ ] Chat slot for filming, pick one:
      - `HALO_LIVE_SLOTS=repo` (no `chat`): the scripted Philippe messages play on
        cue at 8 s and 215 s. Telegram messages still arrive if someone texts
        the bot, so ask people not to during takes.
      - Keep `HALO_LIVE_SLOTS=repo,chat`: no scripted chat; someone texts
        `@halo_g2_bot` at about 8 s and 215 s with Philippe's lines from the script.
- [ ] Events slot for filming: leave `events` out of `HALO_LIVE_SLOTS` so the
      three staged Confetti picks play at 40 s (keep Tokyo, keep Korea, skip
      FOSDEM).
- [ ] Repo slot for filming: leave `repo` out of `HALO_LIVE_SLOTS` too, so the
      icon starts as "× repo" and the link beat lights it. Restart
      `npm run dev` before a take to show "waiting, run this on the Spark";
      have the command ready to paste in the Spark terminal (SPARK camera).
- [ ] Focus mode for filming: leave "focus mode" ticked (the default) and
      **don't** run `npm run activity`; the film has a timed busy stretch from
      88 s to 108 s, and real input would hold items whenever you model.
- [ ] Before each take, clear the live backlog: Discord shows every pick from
      the last 48 hours without a ✅ / ❌ (react to them first, or comment
      `DISCORD_BOT_TOKEN` out of `.env.local`; Vite restarts on the change),
      and Telegram messages from the last 10 minutes come back on a restart.
- [ ] Pickups for the new beats: POV of the launch screen (open Halo with
      glasses on), the tracker page as you link repo (SCR), and a close-up of
      the touchpad hold while you say "warmer".
- [ ] Pick "demo video (4 min)" under Halo in the tracker page; press **G**
      (or `curl -X POST $HALO_URL/halo/take` from the Spark) to start each take.
- [ ] Test recordings first (from Fri Nov 27): try takes to check framing,
      timing and the HUD capture. They don't have to be the final cut.
- [x] Shoot (Sat Nov 28: "everything worked well").
- [x] Edit to 3 minutes or less, and upload (Nov 29:
      https://www.youtube.com/watch?v=OalUe-uEZCw).
- [x] **Where the final video goes (all three):**
      1. **YouTube** (public or unlisted): the one copy everything links to.
      2. **DoraHacks Build:** the "+ Video" link, and optionally embedded in
         the description.
      3. **The Halo project website** (jeffxr.pages.dev/halo, the resume repo's
         `site/src/raw/halo.html`): the same YouTube video. Embedded and
         deployed Nov 29 (#video), and linked from the README.
- [ ] LinkedIn post (Tue Dec 1, 8 AM): while filming Saturday, grab the
      square-cut pickups in [docs/DEMO-SCRIPT.md](docs/DEMO-SCRIPT.md),
      "LinkedIn short cut" (POV with the HUD at 50 % and centred, the nod
      from the side, the touchpad hold, the Spark terminal in a big font), then
      cut the 6 beats to about 42 s, 1080 x 1080, with burned-in captions.

### Screenshots for the Even Hub listing

Even Hub's docs give no size, count or format for listing screenshots. The one
rule is that they "match what the app actually renders on device", taken with
the simulator's screenshot button, which saves the glasses display as a
576 × 288 PNG, pure green on transparent (hub.evenrealities.com/docs/ship/app-submission
and /docs/test/simulator). A desk shot is not what the app renders, so keep
the scene stills for DoraHacks, the README and slides, and send HUD-only
stills to the store.

- [ ] **Store (HUD only, 576 × 288):** pick one way.
      - Simulator: run the tracker with the sim head (**M**), open
        `glasses.html` in the Even Hub simulator instead of the phone, and press
        its screenshot button at each beat below. This is the documented way.
      - No simulator: press **K** in the tracker at each beat. It saves the
        current frame drawn the same way (green, no glow, transparent). The font
        is a stand-in for the G2's, so check spacing against the simulator once.
- [ ] **Context (desk, laptop, icons):** while filming through the lens with
      `capture.html`, press **S** (or "still") at a beat. It saves three PNGs:
      the HUD alone at 576 × 288, the scene cropped to the same 2:1 shape
      around the HUD, and the full frame.
- [ ] **From the finished video:** `npm run stills -- <video>` pulls the full
      frame and a 2:1 crop at each beat (needs ffmpeg). Pass your own times
      after watching the take, e.g. `npm run stills -- take3.mp4 14 47 82`.
- [ ] Beats in the demo video script (seconds from **G**). Each is a few
      seconds after the item arrives, so the card is open:
      `1` launch screen and slot status, `13` Philippe's chat card with drafts,
      `45` Confetti picks (keep / skip), `80` JB Proxie question and draft,
      `95` focus mode holding Sam, `101` the urgent Spark alert, `114` Sam's
      reply after "warmer", `129` Spark fine-tune card, `141` repo icon
      lighting up, `155` Claude Code permission card, `220` Philippe's follow-up. A good set for the store is 5: chat card, events
      card, Spark card, Claude Code card, and an edge arrow pointing at an
      unseen item.

## 8. Submit (DoraHacks, before Sun Nov 29, 11:59 AM PT)

Submitted Nov 29 (the BUIDL, with the YouTube video). The boxes below are
the checklist as it was; tick any you want on record.

- [x] Make the repo public (done Nov 27, late: github.com/JeffBreugelmans/halo,
      everything on main). DoraHacks link updated to the new address (Jeff, Nov 27).
- [ ] The README says what existed before Nov 23 (it does: "What existed
      before the hackathon"). Check it still matches.
- [ ] Short description, and pick Track 4 (AI Assistants & Work).
- [ ] Demo video: the YouTube link under "+ Video" on the Build (and
      optionally embedded in the description). Same video on
      jeffxr.pages.dev/halo (section 7, "Where the final video goes").
- [ ] Optional: up to 5 Even Hub API feature requests (no yaw from the IMU,
      documented IMU units, axes and pace codes, a
      way to know the touch source on text events, and others from the
      device run).
- [ ] Optional: an `.ehpk` package. Install the Even Hub CLI
      (`npm install -g @evenrealities/evenhub-cli`), then
      `HALO_SERVER=http://<laptop's Tailscale IP>:4173 npm run ehpk` → `halo.ehpk`.
      Check `package_id` (`com.jeffxr.halo`) in `app.json`. Install it on the
      phone once and check it connects (the phone screen asks for the laptop
      address). Packing needs no account; uploading to Even Hub does
      (`evenhub login`), so that one is your call.
- [ ] The Even Hub icon is your pick, in `assets/halo-icon.png` (24 × 24,
      passes the CLI's icon checks). Upload with
      `evenhub create halo.ehpk --name Halo --tagline "A taskbar around your laptop" --icon assets/halo-icon.png`,
      or for an app that already exists, `evenhub update --icon assets/halo-icon.png`.
      `assets/halo-icon-preview.png` is the large green version for slides.

## Outside this repo

- [x] Halo on jeffxr.pages.dev (Nov 26): the resume repo (now at
      `c:\git\resume`, `main`) has `/halo` (concept page with the pair /
      preview bar) and `/halo/app/` (the hosted laptop page, `npm run
      build:web` from spatialG2 `main`). Deployed with
      `npx wrangler pages deploy site/dist --project-name jeffxr --branch main`
      from `c:\git\resume`; checked live: /halo, the preview at
      /halo/app/tracker.html?mode=halo&preview=1, /spatial. jeffxr.com itself
      still points at Squarespace.
- [ ] After spatialG2 changes that matter for the hosted page: rebuild
      (`npm run build:web`), copy `dist-web/*` to `c:\git\resume\site\static\halo\app\`,
      `python site/build.py`, commit, deploy again.
