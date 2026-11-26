# spatialG2 · Halo

**A taskbar in the room around your laptop, on Even Realities G2 glasses.**

> Setting it up or filming? **[TODO-JEFF.md](TODO-JEFF.md)** lists what is left to do, in order.

Five small icons hang in the air beside and above the monitor, one for each
thing that may need you: a chat on your phone, the visitor chat on your
website, a cloud coding agent, a training run on a DGX Spark, and event
suggestions to keep or skip. You work on the laptop as usual. When something
needs you, an arrow on the glasses points at its icon. Turn your head to the
icon and its card opens: Claude has already read the item, summed it up in a
line and drafted replies. Swipe to pick one and tap to send it, nod for yes,
shake for no, or hold the touchpad and just say what you want. Look back at the
laptop and the card folds away.

The G2 has no camera and its IMU has no heading, so the glasses cannot know
where you are looking. spatialG2 gets that from the laptop's webcam: it tracks
your head (MediaPipe Face Landmarker), works out where the glasses point
relative to the monitor, and draws HUD text that stays put in the room.

Hackathon track: **AI Assistants & Work** (Claude).

## What existed before the hackathon (Nov 23) and what is new

- **Before:** the spatialG2 base, commits from 2026-10-12 and 2026-11-18:
  webcam head tracking, the laptop-to-phone relay, multi-point calibration,
  world-locked panels, the map and doc scenes. See [CLAUDE.md](CLAUDE.md) and
  [docs/PLAN.md](docs/PLAN.md).
- **New for the hackathon:** Halo mode (key 9).
  - The five slots with look-to-open cards and edge arrows ([src/tracker/halo.ts](src/tracker/halo.ts)).
  - The swappable item sources and the demo timeline ([src/tracker/haloSources.ts](src/tracker/haloSources.ts)).
  - Nod and shake detection from the webcam pose ([src/tracker/gesture.ts](src/tracker/gesture.ts)).
  - Claude summaries and reply drafts, and speech to text, on the laptop's own server ([server/halo.ts](server/halo.ts)).
  - Hold-to-talk with the glasses microphone ([src/glasses/main.ts](src/glasses/main.ts)).
  - Live sources whose answers go back where they came from ([server/hub.ts](server/hub.ts)):
    a blocking `/halo/ask` endpoint, a Claude Code hook ([scripts/halo-hook.mjs](scripts/halo-hook.mjs))
    a Telegram bot for the chat slot ([server/telegram.ts](server/telegram.ts))
    and a Discord bot for event suggestions ([server/discord.ts](server/discord.ts)).

## How it works

```
laptop tab (tracker.html)                         phone (Even App WebView)        G2
webcam → head pose → which icon you face ──relay──▶ thin client: push the frame ──▶ HUD
         halo state, cards, gestures      ◀──────── taps, swipes, hold, mic PCM ◀── touchpad, mic
         │
laptop dev server: /halo/assist → Claude      (API keys stay here, never on the phone)
                   /halo/stt    → speech to text
                   /halo/ask    ← live sources wait here for your answer (Claude Code hook, Spark job)
                   Telegram     ← long-polls the bot; your reply goes back to that chat
                   Discord      ← polls a channel; keep / skip / reply go back as reactions and replies
```

- **Claude** reads every chat item when it arrives and returns a summary of
  at most 90 characters plus up to three replies written as you. When you speak, it gets
  the item, the conversation so far and what you said, answers in one line,
  and its first new draft carries out your instruction. Model `claude-opus-5-5`
  at low effort (it is a glance), with structured JSON output.
- **Queue slots** (event suggestions) need no AI: one suggestion at a time,
  keep or skip.
- **Sources.** Out of the box all five slots are scripted mocks with a
  timeline, so the demo runs without accounts. Live sources sit beside them,
  and a slot with a live source stops getting mock items. See "Live sources".

## Running

Needs Node 20+, the [EvenHub CLI](https://hub.evenrealities.com) and paired G2
glasses. The laptop part also runs without glasses (see "Without glasses").

```bash
npm install
# optional, for Claude and speech: put the keys in .env.local (git-ignored)
#   ANTHROPIC_API_KEY=...
#   OPENAI_API_KEY=...      (speech to text)
npm run dev        # serves 0.0.0.0:4173 with the relay and the halo endpoints
npm run glasses    # QR → scan with the Even App
```

Without keys everything still works: cards show the mock items' own summaries
and drafts, and typed text stands in for speech.

1. Open **http://localhost:4173/tracker.html** on the laptop. Use localhost,
   because the webcam needs a secure context.
2. Press **F** for fullscreen and enter your monitor's width in cm under Setup.
3. Optionally calibrate (mode 4), then press **9** for Halo.

### Filming the demo

Open **http://localhost:4173/capture.html** next to the tracker. It shows a
camera with the glasses' HUD laid over it (green, additive, timed to what the
glasses confirm) and records it to a video file. Pick the phone as the camera
(phone-as-webcam), use it as an OBS overlay (`?bg=transparent&ui=0`), or open it
on the phone over https. Other G2 apps can feed it with `src/capture/tap.ts`.
Details: [docs/CAPTURE.md](docs/CAPTURE.md).

### Controls in Halo

| | glasses | laptop stand-in |
| --- | --- | --- |
| open a card | face an icon | same (or the sim head: M, then the mouse) |
| close it | look back at the laptop | same |
| pick a draft / keep or skip | swipe (ring or temple) | ↑ / ↓ |
| do it | tap | Space |
| yes / no | nod / shake | Y / X |
| talk to Claude about the item | hold, speak, release | hold T (laptop mic), or type in the Halo box |
| next demo item / restart the demo | - | N / R |
| start a filming take (halo mode, demo-video script, from T0) | - | G, or `curl -X POST <laptop>:4173/halo/take` |
| exit | double-tap | - |

## Live sources

Slot ids: `chat`, `web`, `repo`, `spark`, `events`.

### Demo scripts

The mock slots play one of two timelines, picked under Halo in the side panel:

- **quick tour (35 s):** everything arrives early, and answers get follow-ups.
- **demo video (4 min):** the staged timeline from the demo video script.
  Maya's second message is scripted at 215 s instead of following your reply,
  and the repo slot is left to the live Claude Code session.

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
example `http://100.64.0.10:4173`); Vite prints the current addresses.

**On the Spark** (Node 18+; replace the address with the laptop's):

```bash
export HALO_URL=http://100.64.0.10:4173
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

With the token set, the chat slot plays no scripted items (the demo-video
timeline keeps everything else). `HALO_LIVE_SLOTS=repo,chat` does the same and
also keeps the chat slot free while the token is missing. Without either, the
scripted Maya messages play as before.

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
or what is wrong (token, channel, permissions). Without these variables the slot keeps
its mock suggestions.

## Without glasses

Press **M** for the simulated head (the mouse is where you look) and open
`glasses.html` in a second tab as a stand-in phone. The HUD preview in the
side panel shows the exact frame the glasses would get. `npm test` and
`npm run smoke` cover the logic and a headless run of the page.

## Safety

- API keys never leave the laptop. `/halo/assist` answers only the laptop
  itself.
- Nothing is sent anywhere on its own. A reply, a reaction or a permission
  goes out only when you tap, nod or pick it. Mock items report back to the
  mock source; live items go back to their source.
- The Claude Code hook can only answer a prompt you answered on the glasses.
  Anything else leaves Claude Code's own prompt in place.
- Discord replies are posted with mentions switched off.
- Telegram: set `TELEGRAM_ALLOWED_CHAT_IDS`, or anyone who finds the bot can
  put a card on your glasses (the log names every new chat).
- The dev server is for a network you trust: `/notify`, `/halo/ask` and
  `/halo/stt` accept requests from the LAN, so that the phone and the Spark
  can reach them. `/halo/assist`, `/halo/outcome` and `/halo/items` answer
  the laptop only.
