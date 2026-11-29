# Halo · a taskbar in the room, on Even Realities G2

**Every agent in its right place.** Five things want a minute of you. Answer each with a glance and a nod, without leaving your work.

![Halo in the room, from the 3D explainer: Jeff at his laptop wearing G2 glasses. Icons float around the screen: chats beside it, proxie, repos and events above it, spark over the DGX Spark on the desk. He looks at spark and its card is open: "Run 3 done, eval up 4.1 points. Start run 4?"](docs/halo-room.jpg)

Halo hangs five small icons in the air around your laptop, seen through Even
Realities G2 glasses. When something needs you, an arrow points at its icon.
Turn your head to it and a card opens: Claude has already read the item, summed
it up in a line and drafted replies. Nod (or give the webcam a thumbs-up) to
send the first one, swipe for another or to "dismiss", or hold the touchpad and
say what you want. Look back at your work and the card folds away. It works
with or without the ring: the touchpad behind your ear does the same swipes
and taps, at the desk (Desk) and on the move (Roam).

![Through the G2 lens: Philippe's chats card opens, a reply is picked with a swipe and sent with a nod](docs/media/halo-readwrite-nod-to-send.gif)

*The real G2 display, filmed through the lens with a phone: Philippe asks
whether Thursday works, I pick a reply and nod. (The message comes from
Halo's demo timeline, so every take reads the same.)*

- **Demo video (3 min):** [Halo for Even Realities G2: every agent in its right place](https://www.youtube.com/watch?v=OalUe-uEZCw),
  filmed through the G2 lens.
- **Project page:** [jeffxr.pages.dev/halo](https://jeffxr.pages.dev/halo),
  with a 3D explainer, a room demo you drive with the mouse, and what the
  glasses show, frame by frame.
- **Try it now, nothing to install:** [the laptop page in preview mode](https://jeffxr.pages.dev/halo/app/tracker.html?mode=halo&preview=1),
  with sample cards and the mouse as your head.
- **What was built during the hackathon:** [before Nov 23 vs during](#built-before-nov-23-vs-during-the-hackathon).

Hackathon: Heads Up (Even Realities × DoraHacks), **Track 4: AI Assistants &
Work** (Claude, Claude Code).

## For judges: three ways to try it

1. **Nothing to install (1 minute):** watch [the demo video](https://www.youtube.com/watch?v=OalUe-uEZCw), then open
   [the hosted preview](https://jeffxr.pages.dev/halo/app/tracker.html?mode=halo&preview=1).
   The mouse is your head: move it onto an icon and hold it there to open the card.
2. **On your laptop, no glasses, no keys (about 5 minutes):** Node 20.19+ or
   22.12+ and Chrome or Edge.

   ```bash
   git clone https://github.com/JeffBreugelmans/halo.git && cd halo
   npm install                     # also fetches the webcam models into public/mediapipe/
   npm run dev                     # then open http://localhost:4173/tracker.html?preview
   ```

   Sample cards play on their own; **N** brings the next one, **R** restarts.
   Nothing calls a paid service without keys.
3. **Full, with your own G2 and accounts (about 20 minutes):**
   `cp .env.example .env.local` (git-ignored; every setting is listed and
   commented there) and fill in what you want:
   - `ANTHROPIC_API_KEY`: your own Anthropic Console key. Claude then writes
     the summaries and drafts.
   - `TELEGRAM_BOT_TOKEN` and `TELEGRAM_ALLOWED_CHAT_IDS`: your own bot from
     [@BotFather](https://t.me/BotFather); `npm run telegram:check` lists the
     chat ids ([Telegram chat](#telegram-chat)).
   - `OPENAI_API_KEY` (or your own Whisper service in `HALO_STT_URL`) for hold to talk.

   Restart `npm run dev`, open http://localhost:4173/tracker.html and press
   **9**. For the glasses: install the Even Hub CLI, run `npm run glasses` and
   scan the QR code with the Even App ([details](#try-it-in-2-minutes), level 3).

**Your keys stay on your machine.** They are read only by the local dev server
from `.env.local`. They never reach the phone or the glasses, and they are not
in the `.ehpk` (it holds the glasses page and the laptop's address only). The
repo holds no keys or tokens; [.env.example](.env.example) has names and
comments, no values. What existed before the hackathon is listed under
[Built before Nov 23 vs during](#built-before-nov-23-vs-during-the-hackathon).

> **Status, Nov 29:** Halo runs on the G2 glasses, and [the demo video](https://www.youtube.com/watch?v=OalUe-uEZCw)
> was filmed through their lens. Tried on them: live Telegram messages, real Conference
> Confetti picks from Discord, a spoken "keep" through Whisper on a DGX Spark,
> calibration, icons moved onto real objects with the ring (from the glasses'
> menu), pairing by code, the switch between Roam and Desk, the card icon,
> double-tap to close a card, a webcam thumbs-up, and Halo's settings on the
> phone. 336 tests and an end-to-end run in headless Chrome pass. See
> [What is verified](#what-is-verified).

## What Halo does

| Icon | Where | Live source | What you do |
| --- | --- | --- | --- |
| **chats** | left of the laptop | Telegram bot (`@halo_g2_bot`) today; the slot takes any messaging app that can forward to it (Discord, WhatsApp, iMessage through a bridge) | read Claude's one-line summary, send a drafted or spoken reply |
| **proxie** | right | scripted: JB Proxie, my chat agent on jeffxr.com, talking to a visitor | approve or rewrite JB Proxie's draft |
| **repos** | above, left | Claude Code on a remote DGX Spark, via a hook | Allow / Deny its tool use, or tell it what to do next |
| **spark** | above, middle | scripted (a training run), or any script via `/halo/ask` | start the next run, stop, ask for the report |
| **events** | above, right | Discord: Conference Confetti's event picks | keep or skip, one at a time |

Every slot works with a scripted demo timeline out of the box, so it runs
without accounts. A live source takes over its slot when configured, and its
answer goes back where the item came from: a Telegram reply, a Discord
reaction, a Claude Code permission decision.

### What you see

- **Launch:** the Halo icon, drawn in the glasses' own glyphs, for about two
  seconds, with one line of state: "5 slots ready · chats, repos live", or
  what is missing ("4 slots ready · repos not linked").
- **First run:** a two-step setup you can skip by holding the touchpad. Look
  at the middle of the laptop screen and tap (that sets the aim), then look
  at each icon in turn as the glasses point you to it. After that Halo opens
  straight to the room.
- **Linking an icon to a backend:** on the laptop page (Halo controls), pick an icon
  and a source (Telegram bot, Claude Code on the Spark, Discord channel, a
  webhook any app can POST to, or the demo script) and press link. The panel
  says what is missing (a token for `.env.local`) or gives the one command to
  run on the other machine; when the backend shows up, the icon on the HUD
  lights up with ★. Keys never go to the glasses or the phone. An icon with
  nothing linked shows as × in the room.
- **Focus mode:** while you are busy on the laptop, Halo holds routine
  items back and shows only a count of what is waiting, no arrows; they come
  out a few seconds after you pause. Claude Code permission asks and items marked
  urgent always break through. "Busy" comes from `npm run activity` (OS idle
  time, optionally only while Blender is in front), any app POSTing
  `/halo/activity`, or the B key.
- **Revise by voice:** on a card, hold and say "shorter", "warmer", "more
  formal", "more casual", "firmer" or "longer". Claude rewrites the selected
  draft (a simple local rewrite without a key) and puts it first; it still
  goes out only on your nod or tap.
- **Pick a reply by number:** a chat card numbers its first three replies.
  Hold and say "three", "number two", "the first one" or "#3" to move the ◆
  there, or "2, shorter" to pick and rewrite it. Picking never sends: a nod
  or tap does. Keep / skip cards are unchanged.
- **Roam and Desk:** at the desk (Desk) the webcam tracks your head and the
  icons sit around the screen. On the move (Roam: no webcam, tracking lost,
  or "stay in Roam" ticked) the room turns into a list of all five icons;
  sitting down flies each row to its icon, standing up flies them back
  ([through the lens](docs/media/halo-real-roam-to-desk.gif)). A swipe moves
  through the list (past empty slots) and a tap opens one; "back" returns to
  the list.
- **Close with a double-tap:** looking away closes a card; a double-tap
  closes it at once, and it stays shut until you look away. With no card
  open, a double-tap offers to exit as usual.
- **Settings on the phone:** the Even App page shows Desk / Roam, arrange
  icons, run setup, focus mode, the thumbs-up and the size of the open
  zone, so the laptop page can stay in the background while you work.
- **Arrange from the glasses:** the glasses' own menu (tap, then hold) has
  **Arrange icons**: look at an icon, hold, turn to where it should live
  (a real object works), let go. A swipe while holding cancels; **Save
  arrangement** (the same item while arranging) or a tap finishes. A on the
  laptop does the same.
- **Glasses-only yes and no:** on a card opened from that list, the glasses'
  own IMU reads a deliberate nod down as send (or keep) and a chin lift as
  dismiss (or skip). A send waits behind "sending... tap to cancel" for 1.5 s,
  a dismiss behind "tap to undo" for 3 s, and nothing reaches the source until
  that line runs out. The ring still does everything. The IMU has no heading,
  so a shake or a slow look sideways is not read; the thresholds in
  `IMU_GESTURE` are guesses until the IMU probe (`npm run imu`) settles them.

### Why the glasses need the laptop

The G2 has no camera and its IMU gives no heading, so the glasses can't know
where you are looking. Halo gets that from the laptop webcam: it tracks your
head (MediaPipe Face Landmarker), works out where the glasses point relative to
the monitor, and draws HUD text that stays put in the room. That is what makes
"look at the icon" possible on a display that otherwise moves with your head.

### Inputs

| Input | On the glasses | What it does |
| --- | --- | --- |
| Look | turn your head to an icon | opens its card; looking back closes it |
| Nod | head gesture, from the webcam | yes (send the selected answer, keep) |
| Thumbs-up | whole hand in view of the webcam, held half a second | yes, after "sending... tap to cancel" (1.5 s) |
| Nod down / chin up | head gesture, from the glasses' IMU, only without the webcam | yes after a cancellable "sending..." / no with "tap to undo" |
| Swipe | ring or touchpad | move between drafts and answers (in Roam, on the move, this is the way) |
| Tap | ring or touchpad | do the selected one |
| Hold | press and hold the touchpad, speak, release | talk to Claude about the item; a number ("three") selects that reply, a matching choice is picked, a style word ("shorter") rewrites the draft, otherwise your words are the reply. During setup, hold skips it |
| Double-tap | ring or touchpad | close the open card at once; with no card open, exit |

## Try it in 2 minutes

**Quickest:** [the hosted preview](https://jeffxr.pages.dev/halo/app/tracker.html?mode=halo&preview=1) runs the laptop page on the
project site, with no install, no keys and no glasses.

On your own laptop there are three levels. The first needs no keys, no
accounts and no glasses; each next level only adds settings to `.env.local`
(git-ignored; `cp .env.example .env.local` lists every one). Node 20.19+ or
22.12+, and Chrome or Edge.

**1. No keys.** Clone, install, run:

```bash
git clone https://github.com/JeffBreugelmans/halo.git
cd halo
npm install          # under a minute; also downloads the webcam models into public/mediapipe/
npm run dev
```

Open **http://localhost:4173/tracker.html** (localhost, because the webcam
needs a secure context). Press **9** for Halo. Allow the webcam and turn your
head, or press **M** to look with the mouse instead (no camera needed). The
first run asks you to look at the middle of the screen and press **Space**,
then at each icon; hold **T** skips it. **N** brings in the next scripted
item, **R** restarts the demo. Face an icon to open its card, ↑ / ↓ to pick a
draft, **Space** to send, **Y** / **X** for yes / no, or type in the Halo
box to "speak". The page shows the exact frame the glasses would get, big on
the left, next to the webcam with your head pose, a map of the icons around
the screen and the glasses' numbers; the settings are further down (in map
and doc mode it shrinks to a side panel, **H** hides it).
`http://localhost:4173/tracker.html?preview` is the simplest view: a map of
the room around the laptop with the glasses' view under it, and the mouse is
where you look (move up to reach the icons above the screen).

With no keys every card uses its scripted summary and drafts, "shorter" or
"warmer" rewrites a draft locally, and a hold to talk says "voice off · nod,
swipe or tap" while everything else keeps working. Nothing calls Claude or
any other paid service.

**2. One key: Claude.** Add `ANTHROPIC_API_KEY=` (a Console key) and restart
`npm run dev`. Claude now writes each card's one-line summary and drafts,
rewrites a draft by style, and answers what you type in the Halo box. The
model is `HALO_MODEL` (default `claude-opus-5-5`).

**3. Full.**
- **Voice:** `OPENAI_API_KEY=` turns on speech to text through OpenAI for the
  glasses mic and the laptop mic (hold **T**). Or point `HALO_STT_URL=` at your
  own Whisper service that takes raw 16 kHz s16le mono and answers
  `{ "text": … }` (in this build, faster-whisper on a DGX Spark); OpenAI is
  then the fallback, and `HALO_STT_TOKEN=` is sent to it as a bearer token if
  set.
- **Glasses:** install the [Even Hub CLI](https://hub.evenrealities.com)
  (`npm install -g @evenrealities/evenhub-cli`), run `npm run glasses` and
  scan the QR with the Even App. Enter the monitor width under Setup,
  optionally calibrate (mode 4), and press 9.
- **Live sources:** your own Telegram bot (chats icon), a Discord channel
  (events icon) and the Claude Code hook on any machine that can reach the
  laptop (repos icon). Each takes a few variables; see
  [Setup reference](#setup-reference).

## How it fits together

![Halo architecture: the laptop runs the tracker page and a small server that holds every key; the phone passes frames to the G2 over Bluetooth; Claude, speech to text, Telegram and Discord are called from the laptop; Claude Code on a DGX Spark asks through /halo/ask](docs/architecture.svg)

- **The laptop does the work.** The webcam gives head pose, the tracker page
  decides what you face and draws the HUD (also while the tab is hidden), and
  the server talks to Claude, speech to text (Whisper on the Spark, OpenAI as
  fallback), Telegram and Discord.
- **Keys never leave the laptop.** The phone page is a thin client with no keys;
  it pushes frames to the glasses and sends taps, voice and IMU back.
- **Anything can ask.** Claude Code on the DGX Spark (or a script, or CI) calls
  `/halo/ask` over the network and waits for your nod.

## How it works

```
laptop tab (tracker.html)                          phone (Even App WebView)        G2
webcam → head pose → which icon you face ──relay──▶ thin client: push the frame ──▶ HUD
         halo state, cards, nod, hands    ◀──────── taps, swipes, hold, mic PCM ◀── touchpad, mic
         │
laptop dev server: /halo/assist → Claude      (API keys stay here, never on the phone)
                   /halo/stt    → speech to text
                   /halo/ask    ← anything that waits for an answer (Claude Code hook on the Spark)
                   Telegram     ← long-polls the bot; your reply goes back to that chat
                   Discord      ← polls a channel; keep / skip go back as reactions
```

- **All the work is on the laptop.** The phone page only pushes text frames to
  the glasses and sends input back.
- **Claude** (`claude-opus-5-5`, low effort, structured JSON) reads each chat
  item as it arrives and returns a summary of at most 90 characters and up to
  three replies written in your voice. When you speak, it gets the item, the
  conversation so far and your words, and its first new draft does what you
  asked.
- **Designed for a glance:** one card at a time, three lines of text, one
  selected answer, an arrow only while something waits. No dashboard.

## Built before Nov 23 vs during the hackathon

- **Before (spatialG2, Oct 12 and Nov 18, 2026):** webcam head tracking, the
  laptop-to-phone relay, multi-point calibration, world-locked panels, the map
  and doc scenes. See [CLAUDE.md](CLAUDE.md) and [docs/PLAN.md](docs/PLAN.md).
  The G2 display and input helpers ([src/g2/](src/g2/)) come from my earlier
  headgames project. Conference Confetti and its Discord bot, and the
  faster-whisper speech service on the DGX Spark, are my own existing projects:
  Halo only reads and answers the bot's posts and sends audio to the service.
- **During the hackathon (from Nov 23):** everything under Halo (mode 9):
  - the five slots, look-to-open cards and edge arrows ([src/tracker/halo.ts](src/tracker/halo.ts));
  - the scripted timelines, including the demo video's ([src/tracker/haloSources.ts](src/tracker/haloSources.ts));
  - hand gestures from the webcam ([src/tracker/hands.ts](src/tracker/hands.ts), MediaPipe Gesture
    Recognizer on the laptop, only while a card or list is open): a thumbs-up held half a second
    is yes. Hands resting on the keyboard are ignored; "hand gestures (webcam)" on the laptop page
    turns it off. (Pointing-finger swipes were tried and dropped: a sideways swipe read as a yes);
  - the nod from the webcam pose ([src/tracker/gesture.ts](src/tracker/gesture.ts)); a nod is
    told by its shape (a quick dip and back up, [src/tracker/nod.ts](src/tracker/nod.ts)), so a small
    natural nod counts and a held look down at the keyboard does not. First-run setup asks for one
    nod and tunes the thresholds to it (U runs setup again);
  - Claude summaries, drafts and spoken instructions, and speech to text ([server/halo.ts](server/halo.ts));
  - hold-to-talk on the glasses microphone ([src/glasses/main.ts](src/glasses/main.ts));
  - live sources whose answers go back to where they came from ([server/hub.ts](server/hub.ts)):
    `/halo/ask`, the Claude Code hook ([scripts/halo-hook.mjs](scripts/halo-hook.mjs)),
    Telegram ([server/telegram.ts](server/telegram.ts)) and Discord ([server/discord.ts](server/discord.ts));
  - Desk and Roam: one list of everything waiting when the webcam can't see you, and each row
    flying out to its icon when you sit down;
  - arrange mode (icons onto real objects), focus mode, revise by voice, replies picked by number,
    double-tap to close a card, and the open card's pixel-art icon;
  - pairing by code ([server/pairing.ts](server/pairing.ts)) and Halo's settings on the phone
    ([src/shared/controls.ts](src/shared/controls.ts));
  - look and grab: point at an image on a web page, say where it goes, nod ([extension/](extension/));
  - the capture page for filming the HUD over a camera ([docs/CAPTURE.md](docs/CAPTURE.md));
  - the packaged app build (`npm run ehpk`).

## Privacy and safety

- **Keys stay on the laptop.** Claude, OpenAI, Telegram and Discord keys live
  in `.env.local` and are only read by the laptop's server. The phone and
  glasses never see them. `/halo/assist` (Claude) answers the laptop only.
- **Nothing goes out without you.** A reply, reaction or permission is sent
  only when you tap, nod or say it. Dismissing a card sends nothing.
- **Nothing hangs.** A Claude Code permission waits at most 300 s by default
  (590 s cap); after that, or if the laptop can't be reached, Claude Code shows
  its own prompt as usual. The hook can only answer a prompt you answered.
- **Look and grab** saves or sends one image only after a nod or tap on its
  card: to your own Telegram chat, or as a commit on a new local branch in
  the conferences clone (never pushed, never your current branch).
- **Who can reach you.** `TELEGRAM_ALLOWED_CHAT_IDS` and
  `DISCORD_FROM_USER_IDS` limit whose messages reach the glasses; Discord
  replies go out with mentions switched off.
- **A trusted network.** The phone and the Spark reach the dev server over the
  LAN or Tailscale. `/halo/ask`, `/halo/stt` and `/notify` accept LAN
  requests; `/halo/assist`, `/halo/outcome`, `/halo/items`, `/halo/link` and
  look and grab answer only the laptop, and only a page this server served,
  the hosted Halo page (`HALO_WEB_ORIGINS`) or the extension, so another
  website open on the laptop can't post an answer to Claude Code. Through a
  tunnel every `/halo`, `/notify` and `/imu` request is refused (403): over
  the internet only the relay answers, and only to glasses that paired.
- **Paired glasses see nothing of yours.** Telegram, Discord and Claude Code
  items go only to the laptop's own page, never to a session paired from
  elsewhere, and a paired visitor can't spend the keys (the cards fall back to
  their scripted text).

## How it would ship (a plan, not built)

This build runs on Jeff's laptop with his keys. A version anyone can install
would split it like this:

- **One website, one code.** The laptop half is a fixed web page (or the
  Chrome extension). The glasses app shows a 6-character code, you type it on
  the page, and a hosted relay joins the two, TV-style, so the phone and the
  laptop don't need to share a network. This part is built: see
  [Pairing](#pairing).
- **Your keys stay on your phone.** You enter your own Claude and speech keys
  in the glasses app; the phone calls Claude itself. The relay only forwards
  head angles, frames and taps between the two halves of one session and
  stores nothing.
- **The webcam stays on the laptop.** Face tracking runs in the page; only
  yaw, pitch and roll leave it.
- **Always-on sources need a choice.** A Telegram or Discord bot has to hold a
  token somewhere to keep listening. Version 1: they work while Halo is open
  on the phone, or you self-host the small server as here. The Claude Code
  hook is self-hosted by nature: it runs where Claude Code runs.

## What is verified

- **Fresh clone, no keys (Nov 26):** `npm install` from a clean clone (the
  model download included), tests, typecheck and build pass; on the dev
  server every page loads, Claude and speech answer 503 `offline` instead of
  failing, and `/notify` and the hook download work. The tracker page itself
  is covered by `npm run smoke` (headless Chrome with the simulated head).
- **On the glasses (Nov 25 to 28):** Halo with the open box and hold bar,
  Telegram messages from the allowed chat, three real Confetti picks kept and
  skipped as Halo Bot's reactions in Discord, a spoken "keep" through the
  speech service, the tracker running with its tab hidden, calibration and
  setup with the sight line, arrange mode with the ring and the glasses'
  menu, pairing by code, the Roam / Desk hand-off, the card icon in the
  corner, double-tap to close a card, a webcam thumbs-up, and the settings on
  the phone.
- **Runs:** `npm test` (336 tests: Halo state and cards, launch, setup,
  focus mode, revise, Roam, linking, gestures and hand gestures, the IMU
  detector and the probe's analysis, input routing, the phone controls, the
  server endpoints, the hub, Telegram and Discord against fake APIs, the
  hook, calibration, projection), typecheck and build. `npm run smoke` runs
  the real dev server and the tracker page in headless Chrome with a
  simulated head and a stand-in phone: every mode, opening and answering
  cards, the corner icon, double-tap, the phone controls, the hidden-tab
  pump. The Claude Code hook end to end on a real dev server, also from
  another machine's address; on Nov 27 it was installed on the DGX Spark.
- **Not yet:** on the glasses, the nod
  thresholds, what the IMU's x/y/z mean, the microphone's sample rate, ring
  vs touchpad input and a Telegram reply sent from a card; a real Claude Code
  session through the hook, the
  packaged `.ehpk` on a phone, and `npm run activity` on Windows or macOS
  (written and syntax-checked only).

## Setup reference

Slot ids, with their labels on the glasses: `chat` (chats), `web` (proxie),
`repo` (repos), `spark`, `events`. `HALO_LIVE_SLOTS` (comma
list) hands slots to their live sources; a slot not listed keeps its scripted
items and live items arrive between them.

### Controls on the laptop

| | glasses | laptop stand-in |
| --- | --- | --- |
| open a card | face an icon | same (or the sim head: M, then the mouse) |
| close it | look back at the laptop | same |
| pick a draft / keep or skip | swipe (ring or touchpad) | ↑ / ↓ |
| do it | tap | Space |
| yes | nod, or a thumbs-up at the webcam | Y |
| no (dismiss, skip) | swipe to dismiss or skip and tap, or say it | X |
| yes / no without tracking (cancel and undo lines) | nod down / chin up | Y / X in Roam |
| talk to Claude about the item | hold, speak, release | hold T (laptop mic), or type in the Halo box |
| next demo item / restart the demo | - | N / R |
| start a filming take (halo mode, demo-video script, from T0) | - | G, or `curl -X POST <laptop>:4173/halo/take` |
| save the HUD as a 576 × 288 PNG (listing screenshots) | - | K |
| focus mode on / off; "I'm busy" | - | W; B |
| run first-run setup again | - | U, or "run setup" in the panel |
| skip setup | hold | hold T |
| link an icon to a backend | - | laptop page, Halo controls: pick icon and source, link |
| Roam: no head tracking (stacked list) | swipe, tap | "stay in Roam" checkbox, or L |
| glasses IMU gestures without tracking | nod down / chin up | "glasses IMU gestures" checkbox (on by default) |
| close the card at once; exit when none is open | double-tap | - |

### Filming the demo (capture page)

Open **http://localhost:4173/capture.html** next to the tracker. It shows a
camera with the glasses' HUD laid over it (green, additive, timed to what the
glasses confirm) and records it to a video file. Pick the phone as the camera
(phone-as-webcam), use it as an OBS overlay (`?bg=transparent&ui=0`), or open it
on the phone over https. Other G2 apps can feed it with `src/capture/tap.ts`.
**S** saves stills of the moment: the HUD alone at 576 × 288, the scene cropped
to the same 2:1 shape, and the full frame. `npm run stills -- <video> [seconds…]`
does the same from a recording with ffmpeg. Details: [docs/CAPTURE.md](docs/CAPTURE.md).

### Demo scripts

The mock slots play one of two timelines, picked under Halo controls on the laptop page:

- **quick tour (35 s):** everything arrives early, and answers get follow-ups.
- **demo video script (4 min):** the staged timeline from
  [docs/DEMO-SCRIPT.md](docs/DEMO-SCRIPT.md), with a busy stretch from 88 s
  to 108 s for focus mode. Philippe's second message is scripted at 215 s instead
  of following your reply, and the repo slot is left to the live Claude Code
  session, linked on camera.

**G** starts a take: it switches to Halo, picks the demo-video script and
starts the clock. The keys only work while the tracker has focus, so to start
a take from somewhere else (the Spark, a phone), POST to `/halo/take`:

```bash
curl -X POST http://<laptop>:4173/halo/take     # {"trackers":1}; ?script=tour for the other one
```

### Ask and wait: `/halo/ask`

Anything that can make an HTTP request can put a question on the glasses and
wait for the answer. The request is held until you act on the card:

```bash
curl -s -d '{"slot":"spark","from":"DGX Spark","text":"Loss plateaued at 1.82. Keep training?","choices":["Keep going","Stop"]}' \
  localhost:4173/halo/ask
# → {"outcome":{"do":"send","text":"Stop"}}     or {"outcome":{"do":"skip"}} if you dismissed it
# → {"outcome":null,"why":"timeout"}            after waitSec (default 300, max 590)
# → {"outcome":null,"why":"no tracker open"}    at once, with status 503
```

With `choices`, the card offers exactly those answers. Holding to talk still
works: if your words pick a choice ("yes, keep going") the card selects it,
otherwise your own words become the answer. If the asker gives up, the card
goes away. `/notify?slot=` is the fire-and-forget version.

### Claude Code on the glasses (here: running on a DGX Spark)

[scripts/halo-hook.mjs](scripts/halo-hook.mjs) is a Claude Code hook with no
dependencies. It runs wherever Claude Code runs, including a remote machine
such as a DGX Spark, and talks to the laptop over the LAN or Tailscale.

- **Permission prompts** land in the repo slot as **Allow / Deny**. Saying
  something else ("no, run only the unit tests") denies and hands Claude your
  words.
- **When Claude stops,** its last message lands there with **Done**. Say what
  to do next and the same session carries on with it.
- **It never hangs.** If you dismiss the card, don't answer within
  `HALO_WAIT_SEC` (default 300 s, capped at 590 s, under the hook's 600 s
  timeout), the tracker is closed or the laptop can't be reached, the hook
  stays out of it and Claude Code shows its normal prompt in the terminal.

**On the laptop:**

```bash
npm run dev                         # with HALO_LIVE_SLOTS=repo in .env.local: no mock items in the repo slot
# open http://localhost:4173/tracker.html, press 9 for Halo
```

The Spark reaches the dev server at the laptop's LAN or Tailscale IP (for
example `http://100.x.y.z:4173`); Vite prints the current addresses.

**On the Spark** (Node 18+; replace the address with the laptop's):

```bash
export HALO_URL=http://<laptop-ip>:4173
mkdir -p ~/.claude && curl -fo ~/.claude/halo-hook.mjs "$HALO_URL/halo/hook.mjs"
node ~/.claude/halo-hook.mjs --test           # a fake permission prompt appears on the repo icon
node ~/.claude/halo-hook.mjs --install        # adds the hooks to ~/.claude/settings.json (keeps a .bak)
```

`--install` bakes `HALO_URL` into the hook command, replaces earlier halo
entries and leaves your other hooks alone. Add `--no-stop` for permission
prompts only, or pass a project's `.claude/settings.json` path to scope it to
one repo. Then start a new `claude` session in the default permission mode (a
mode that skips permission prompts gives the glasses nothing to answer).

**Testing without the glasses:** keep the tracker open, press **M** for the
sim head, move the mouse onto the repo icon above the screen and answer with
↑ / ↓ and Space (or type in the Halo box to "speak"). `--test stop` tries the
finished-message flow. Everything prints what Claude Code would receive.

Other environment: `HALO_SLOT` (default `repo`), `HALO_FROM` (card title),
`HALO_HOST_LABEL` (shown on the card, default the machine's hostname).
[docs/claude-code-hooks.example.json](docs/claude-code-hooks.example.json) is
the same config written by hand.

### Telegram chat

The chat slot can be a real Telegram bot (here `@halo_g2_bot`). Whatever
someone sends the bot becomes a chat card: Claude sums it up and drafts
replies, and the reply you pick, nod or speak is sent back to that chat as a
reply to their message. Dismissing sends nothing. It uses long polling, so it
works on a laptop with no public address.

1. Create the bot with [@BotFather](https://t.me/BotFather) (`/newbot`) and
   copy its token.
2. Add it to `.env.local` (git-ignored; never commit it):

   ```
   TELEGRAM_BOT_TOKEN=...
   # recommended: TELEGRAM_ALLOWED_CHAT_IDS=123456789,987654321
   # optional:    TELEGRAM_LOOKBACK_MIN=10   TELEGRAM_SLOT=chat
   ```

3. The person who will message you opens the bot, presses **Start** and sends
   it something. A bot only sees messages sent to it, never your own chats.
4. With the dev server stopped, `npm run telegram:check` says whether the token
   works and lists the chats that messaged the bot with their ids. Put the ids
   you want in `TELEGRAM_ALLOWED_CHAT_IDS`, so a stranger who finds the bot
   can't reach your glasses.
5. `npm run dev`. The log says `telegram: listening as @halo_g2_bot …`, or
   what is wrong. Messages from the last 10 minutes show up at once.

`HALO_LIVE_SLOTS=repo,chat` hands the chat slot to Telegram: no scripted chat
items, only real messages. Without `chat` in that list, Telegram messages
arrive between the scripted ones, so the demo-video timeline still plays its
Philippe messages on cue.

Only one program can read a bot at a time: a second dev server (or a webhook
set on the bot) makes Telegram answer 409, and the log says so.

### Discord event suggestions

The events slot can read a Discord channel instead of the mock list. Each new
message becomes a card; keep and skip add a ✅ or ❌ reaction to that message,
and a spoken reply posts a reply to it.

It reads Confetti Bot's posts in `#confetti-updates` as they are: one message
per event, `**Title** · dates · city`, a description, `Why: …`, `Agenda: …`
and a link. The card shows the title and the Why line, with dates and city
under it; the `[Conference Confetti] …` header is not a card. Other bots'
messages and embeds work too (title and first line, or the embed's title,
description and short fields).

A message is treated as answered, and stays off the glasses, when this bot has
reacted to it or when ✅ or ❌ has a count above the poster's own (Confetti Bot
pre-adds one of each, so a count of 2 means you answered in Discord).

**Who reacts.** Keep and skip are reactions by the Halo bot, not by your own
account: Discord has no way for a bot to react as a person. Confetti Bot says
only your reaction counts, so it has to accept the Halo bot's reactions too.
The dev server logs the Halo bot's user id when it starts; add that id to
the users Confetti Bot listens to.

1. In the [Discord Developer Portal](https://discord.com/developers/applications),
   create an application and add a bot to it.
2. Under **Bot**, copy the token and switch on **Message Content Intent**.
3. Invite the bot to your server (OAuth2 → URL Generator, scope `bot`) with
   **View Channel**, **Read Message History**, **Add Reactions** and
   **Send Messages**.
4. In Discord, turn on Developer Mode (Settings → Advanced), right-click the
   channel and **Copy Channel ID**.
5. Add to `.env.local` and restart `npm run dev`:

   ```
   DISCORD_BOT_TOKEN=...
   DISCORD_EVENTS_CHANNEL_ID=...
   # recommended: DISCORD_FROM_USER_IDS=<Confetti Bot's user id>  (only its posts become cards)
   # optional: DISCORD_KEEP_EMOJI=✅  DISCORD_SKIP_EMOJI=❌  DISCORD_LOOKBACK_HOURS=48
   #           DISCORD_POLL_SEC=5    DISCORD_SLOT=events
   ```

The dev server log says `discord: signed in as … (user id …)` when it works,
or what is wrong (token, channel, permissions). `HALO_LIVE_SLOTS=…,events`
hands the slot to Discord; otherwise its posts arrive between the scripted
picks. Without these variables the slot keeps its scripted picks.


### Look and grab (Chrome extension)

Point at an image on any web page with your head, hold the touchpad, say where
it goes, and nod. With no card open, a hold on the glasses opens the mic and
the tracker streams the gaze dot (the same point that opens cards) to a small
Chrome extension in `extension/`. The extension draws the dot on the tab in
front and outlines the nearest image (img, picture, svg, canvas or CSS
background, largest within 60 px). On release it posts that image to the dev
server, and the server reads the sentence:

- "Send this logo to halobot": the Halo Telegram bot posts it in your own
  chat (`TELEGRAM_OWNER_CHAT_ID`, or the single id in
  `TELEGRAM_ALLOWED_CHAT_IDS`), as a photo, or as a file for SVG.
- "Use this logo for UnitedXR": Claude reads the image paths in
  `HALO_CONFERENCES_REPO` (a local clone), picks the folder and a file name in
  the style already there, and the server commits it on a new local branch
  `halo/<name>` with git plumbing. Your checkout, its current branch and any
  uncommitted work are untouched, and nothing is pushed.

The glasses show "UnitedXR logo / to conferences · data/logos/unitedxr.png /
nod to save". Nod, thumbs-up or tap, then 1.5 s of "saving... tap to cancel";
X cancels. Without a Claude key a local parser handles "for <name>" and "to
halobot / telegram". If the repo or the owner chat isn't set, the card says
which variable to set.

Load the extension unpacked from `chrome://extensions` (steps in
[extension/README.md](extension/README.md)). The three endpoints
(`/halo/grab/pick`, `/plan`, `/do`) answer the laptop only, take JSON only and
check the Origin, so another web page open on the laptop can't post a pick or
confirm one.

### Packaged app (`.ehpk`)

The demo runs by QR sideload, but the glasses client can also be packaged as an
Even Hub app. It asks for the laptop's address on the phone screen (default
baked in at build time) and keeps it.

```bash
HALO_SERVER=http://<laptop as the phone reaches it>:4173 npm run ehpk    # → halo.ehpk
```

It needs the Even Hub CLI on the PATH. No key or token from `.env.local` goes
into the package: it holds only the glasses page and the laptop's address, and
the keys stay with the laptop's server. Packing is offline and needs no
account; uploading (`evenhub login`, `evenhub create`) is a separate step.
Untested on a phone.

### IMU probe (`npm run imu`)

The SDK (0.0.14) offers `bridge.imuControl(on, pace)`, with pace codes P100
to P1000, and then sends `imuData: { x, y, z }` samples. It documents neither
the units, the axes, nor whether a higher pace code is faster. `imu.html`
finds out on the glasses:

1. `npm run dev`, then `npm run imu` and scan the QR with the Even App.
2. The phone and the glasses show the raw x/y/z, the samples per second, the
   range, and whether the gesture detector fires.
3. Pick a label and tap (the phone, the ring or a touchpad): a 3 s countdown,
   then it records. Record each label two or three times: nod down, chin up,
   quick shake, slow look, tilt, look down at the keyboard, walking, still.
4. The phone shows a suggested `IMU_GESTURE` line (units, which axis is pitch
   and roll, which way is down, thresholds) and which takes go wrong with it.
   **Save to laptop** writes `recordings/imu-<time>.json` and `.csv`
   (git-ignored) on the dev server.
5. Paste the suggested line into `IMU_GESTURE` in src/tracker/imuGesture.ts.

### Pairing

Which laptop page drives which glasses. Two modes, `HALO_PAIRING` in
`.env.local`:

- **`auto` (default):** as before. The laptop itself, and glasses or tools on
  the LAN or Tailscale, are in one session with no code. Only someone coming
  through a tunnel has to pair.
- **`on`:** everyone pairs, the laptop included. Use it to film the pairing,
  or for a relay other people can reach.

To pair: open Halo on the glasses (`npm run glasses`). The HUD and the phone
page show **Link your laptop** and a code like `K7Q 4PM`. The tracker page
shows a **Link your glasses** card; type the code there. Codes use letters and
digits that don't read alike (no 0/O, 1/I), last 10 minutes, work once, and
renew on their own. Five wrong codes from one address lock it out for 10
minutes; 50 wrong codes from anyone pause all pairing.

After that the laptop page and the glasses share a session: frames, taps,
cards and nods go only between them, and the Chrome extension and the capture
page on that laptop join it. Both keep a random session token (localStorage),
so a reload or reconnect stays paired until **Unpair** (Setup on the tracker,
or the phone page). Unpair ends the session for both; the glasses show a new
code.

**The laptop page from somewhere else.** `npm run build:web` builds the
tracker page alone into `dist-web/` (relative paths, face model included), to
host under jeffxr.pages.dev/halo/app/ (the concept page at /halo links to it). It talks to `http://localhost:4173` by default;
`?relay=https://laptop.example.ts.net` or the **relay address** field on the
page picks another (saved), and `HALO_RELAY=` sets the default at build time.
An https page can reach `ws://localhost` and `http://localhost` (Chrome treats
localhost as secure; recent Chrome may ask once to allow access to devices on
the local network). Any other address needs https and wss, for example
`tailscale serve` or a tunnel. Add the page's origin to `HALO_WEB_ORIGINS`
(default jeffxr.com, www.jeffxr.com and jeffxr.pages.dev) so the server
accepts its calls.

**Preview.** If no relay answers, the page offers **Preview**
(`tracker.html?preview`): Halo with the scripted tour, the HUD drawn large on
the page, the webcam (or the mouse, if there is no camera) as your head. It
calls no paid service, needs no keys and changes no saved settings. It starts
with the mouse as your head and loads the face model only after **use my
webcam**. `?mode=halo` (any mode name) opens the page in that mode.

### Without glasses

Press **M** for the simulated head and open `glasses.html` in a second tab as a
stand-in phone. `npm test` and `npm run smoke` cover the logic and a headless
run of the page.

## License

Halo is released under the [PolyForm Noncommercial License 1.0.0](LICENSE).
It is free to use, change and share for personal and other non-commercial
purposes. Commercial use needs my permission: get in touch through
[jeffxr.com](https://www.jeffxr.com).

The dependencies keep their own licenses (MIT, ISC and Apache-2.0); the
MediaPipe models are downloaded at install time under Apache-2.0.
