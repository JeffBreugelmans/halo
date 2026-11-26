# spatialG2 · Halo

**A taskbar in the room around your laptop, on Even Realities G2 glasses.**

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
  - `/notify?slot=` for real sources.

## How it works

```
laptop tab (tracker.html)                         phone (Even App WebView)        G2
webcam → head pose → which icon you face ──relay──▶ thin client: push the frame ──▶ HUD
         halo state, cards, gestures      ◀──────── taps, swipes, hold, mic PCM ◀── touchpad, mic
         │
laptop dev server: /halo/assist → Claude      (API keys stay here, never on the phone)
                   /halo/stt    → speech to text
                   /notify?slot=repo          ← real sources (a Claude Code hook, a bot, CI)
```

- **Claude** reads every chat item when it arrives and returns a summary of
  at most 90 characters plus up to three replies written as you. When you speak, it gets
  the item, the conversation so far and what you said, answers in one line,
  and its first new draft carries out your instruction. Model `claude-opus-5-5`
  at low effort (it is a glance), with structured JSON output.
- **Queue slots** (event suggestions) need no AI: one suggestion at a time,
  keep or skip.
- **Sources.** For the demo, all five slots are scripted mocks with a timeline,
  so it runs without accounts. Any real source can post an item into a slot:

  ```bash
  curl -d "tests pass, open a PR?" "localhost:4173/notify?from=Claude%20Code&slot=repo"
  ```

  Slot ids: `chat`, `web`, `repo`, `spark`, `events`.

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
| exit | double-tap | - |

## Without glasses

Press **M** for the simulated head (the mouse is where you look) and open
`glasses.html` in a second tab as a stand-in phone. The HUD preview in the
side panel shows the exact frame the glasses would get. `npm test` and
`npm run smoke` cover the logic and a headless run of the page.

## Safety

- API keys never leave the laptop. `/halo/assist` answers only the laptop
  itself.
- Nothing is sent anywhere on its own. A reply goes out only when you tap,
  nod or pick it. In this build "sent" reaches the mock source, which reports
  back.
- The dev server is for a network you trust: `/notify` and `/halo/stt` accept
  requests from the LAN, so that the phone can reach them.
