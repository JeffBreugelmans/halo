# Halo demo video script

A video of 2:58 at most. Jeff works on this very project in VS Code (Nov 27:
it replaces the Blender lamp, and shows Halo in use while it is built) while Halo lets
him make twelve decisions from five sources with glances, nods, one ring
swipe and three spoken lines, one of them to a live Claude Code agent on his
DGX Spark. Along the way it shows the launch screen, linking an icon to a
backend, focus mode and a reply rewritten by voice.

This is the repo copy of the script. The longer page (shot list for every
beat, camera setup, the Spark prompt, filming-day checklist) is the
[demo video script](https://claude.ai/artifact/J8EnkLtFvJPZ53MyqDTnza); where
the two differ on beats or timing, this file is current. Nothing here has been
filmed yet. Halo first ran on the glasses on Nov 25 (live Telegram, Discord
and voice).

## What changed in the build since this script (Nov 25)

The code is the reference; the beats below still work, with these
differences on camera:
- **Opening a card takes a held look**, not a glance: the icon has to sit
  inside a small box (four corners ┌ ┐ └ ┘, a square of about ±4°) for 0.8 s
  while a bar under it fills (• • · · ·). Every "glances at" beat holds the
  look for about a second; the cold open still fits in two.
- **The box sits where he naturally looks**, not at the display centre, once
  he has calibrated and run Halo setup (U) at the filming position.
- **Icon layout is a rectangle** like the app icon: chat and proxie at mid
  height beside the screen, repo straight above chat, events straight above
  proxie, spark top centre. The over-the-shoulder GFX labels follow that.
- **Speech goes to Whisper on his DGX Spark**, not OpenAI (OpenAI is only the
  fallback). That is one more live part for the how-it-works beat and the
  honest line.
- **Keep or skip by voice:** on an events card he can hold and say "keep" or
  "skip" instead of nodding. Optional in beat 3: one pick by voice would show
  voice on a second kind of card.
- **The tracker keeps running behind VS Code** (tab hidden or covered), so
  the take no longer needs the tracker window visible.
- **Discord keep/skip are Halo Bot's own reactions** (a separate bot), which
  Confetti counts without any change on its side.
- **No head shake** (Nov 27): the G2's IMU can't sense turning left and
  right, and a webcam head shake fights with turning to pick icons. "No" is
  now a **pointing-finger swipe sideways** in front of the webcam, and
  **thumbs-up** (held half a second) is a second "yes" next to the nod. In
  beat 3: nod "keep" on the first, thumbs-up "keep" on the second (it shows
  "keeping... swipe to cancel" for 1.5 s), finger swipe "skip" on FOSDEM.
  Keep the hand in the webcam's view, about chest height, not down at the
  keyboard. Finger swipes up and down move the ◆ like the ring: Halo works
  with or without the ring (in Desk the webcam stands in for its swipes;
  in Roam, on the move, the ring or touchpad is the input; hold to talk stays on the ring
  or touchpad). The rendered placeholder cut (v2, Nov 28) shows these; the first cut
  still had a head shake.
- **Late Nov 27, on camera:** the labels are **chats, repos, events, spark,
  proxie**, and Maya is now **Philippe** (Jeff's cofounder at AfterNow);
  chat cards read "chats · Philippe · Telegram", the visitor card "JB Proxie
  · jeffxr.com". An arrow stays on an icon while anything waits there, read
  or not. A **double-tap closes a card** at once ("look away or double-tap to
  close"). The stats row is off by default (S shows it). Between takes,
  **Halo's settings are on the phone** (Desk / Roam, arrange, run setup,
  focus mode, hand gestures, box size), so the laptop page can stay behind
  VS Code.
- **Icons can be moved** (Nov 26): arrange mode (A) grabs an icon with a hold
  and drops it where he looks, e.g. on a real object. New beat below: "Make
  it yours", and printed props for every icon (phone, Spark photo, GitHub,
  Confetti, JB Proxie) so each glance is at a real thing.

## Beats

| # | Time | Beat | What it proves |
| --- | --- | --- | --- |
| 1 | 0:00-0:10 | Cold open: glance at chat, nod, back to work | The whole loop in two seconds |
| 2 | 0:10-0:24 | Title, Halo launching on the glasses, the room with five icons | What the user sees first; five sources, not a dashboard |
| 3 | 0:24-0:38 | Event picks: keep, keep, skip | Nod and thumbs-up keep, a finger swipe skips, one item at a time |
| 4 | 0:38-0:50 | JB Proxie's visitor: ring swipe to a better reply, tap | Ring input, Claude's drafts |
| 5 | 0:50-1:12 | **Focus mode:** busy in VS Code, Sam's message waits, the Spark's disk alert breaks through; then Sam's reply made **warmer by voice** | Halo stays quiet while he works; voice edits a draft, nothing sends without a nod |
| 6 | 1:12-1:26 | Training run: hold and speak | Voice becomes a reply |
| 7 | 1:26-1:38 | **Link the repo icon to Claude Code on the Spark** | Setting up a slot: pick a backend, one command, the icon lights up |
| 8 | 1:38-2:04 | Live Claude Code agent on the Spark | A real remote agent waits for a nod, then takes spoken orders |
| 9 | 2:04-2:20 | Step away (Roam), sit down (Desk: rows fly to their icons), clear two | Roam list, nothing lost; the switch to Desk |
| 10 | 2:20-2:30 | The tests pass; tally | Focus kept |
| 11 | 2:30-2:48 | How it works | Webcam head pose, relay, Claude, Whisper on the Spark, hooks |
| 12 | 2:48-2:58 | Honest line, safety line, end card | What is live and what is scripted |

Beats 1, 3, 4, 6 and 8 to 12 are as on the long page, trimmed to fit.

Optional in beat 4 or 5 (Nov 26): the replies on a chat card are numbered 1
to 3. Instead of the ring swipe, hold and say "two" (the ◆ moves, nothing
sends), then nod; or "two, warmer" in beat 5 picks and rewrites in one go.
VO: "I don't read a reply out. I say its number."

## New beats, shot by shot

POV is the head camera with the HUD drawn over it (capture.html). A is over
the shoulder, C the hands, SCR a laptop screen recording, SPARK the Spark's
terminal. HUD text is what the build draws from the scripted fallbacks; with
a Claude key the summaries and rewrites are Claude's words and vary per take.

| Time | Camera | HUD | Jeff does | VO or on screen |
| --- | --- | --- | --- | --- |
| 0:14-0:17 | POV, facing the laptop | The Halo icon drawn in HUD glyphs (a ring of dots around a small laptop of lines), "Halo", and "4 slots ready · repo not linked" | Puts the glasses on, opens Halo | VO: "When Halo starts, it shows what's connected." |
| 0:17-0:24 | A wide, GFX labels | None | Modelling | VO: "Five other things want a minute of me. Halo parks each one in the air around my laptop." |
| 0:50-0:56 | A, then POV | "focus · 1 held" small at the bottom | Typing fast, eyes on VS Code | VO: "While I'm coding, Halo holds anything that can wait." |
| 0:56-1:00 | POV | "^ spark" arrow, then the card: spark · DGX Spark / Spark disk 96% full. Delete old checkpoints? / ◆ Delete runs 1 and 2 | Glances up, nods, back to work | VO: "Unless it can't wait." GFX: "urgent breaks through" |
| 1:00-1:03 | POV | "focus paused · 1 waiting", "< chats" | Stops, sits back | None |
| 1:03-1:07 | POV | chats · Sam · Telegram / Sam sent the booth renders, no rush. / ◆ Thanks, looking now | Turns left, holds the touchpad, says "warmer" | His live voice. GFX: "say how to change it" |
| 1:07-1:12 | POV | "warmer: rewritten, nod to send" / ◆ Thanks so much, looking now! | Nods | GFX: "nothing sends without a nod" |
| 1:26-1:30 | POV | "× repo" (dim) above the laptop | Glances at it | VO: "The repo icon isn't linked yet. Setting one up takes ten seconds." |
| 1:30-1:34 | SCR: the tracker's side panel, Halo section | None | Picks link: repo, Claude Code (Spark), clicks link; the panel shows "waiting · run this on the Spark" and the command | None |
| 1:34-1:36 | SPARK | None | Pastes the command, Enter | None |
| 1:36-1:38 | POV | "★ repo linked", toast "★ repo linked to claude-code" | Looks up at it | VO: "No keys on the glasses. The laptop holds them." |

The tally in beat 10 becomes "12 answered · 3 spoken · 0 windows switched".
The honest line adds "focus mode's busy stretch" to the scripted list (it is
a timed window in the film, not real input detection), and "speech to text on
my DGX Spark" to the live list.

## Make it yours: put an icon on a real thing (Nov 26, 6 to 8 s)

Jeff's favourite on the glasses: in arrange mode an icon can be grabbed and
dropped anywhere, so it can sit on the real object it stands for. On the road
the obvious one is **chat on the phone** lying beside the laptop (the chat
slot is the phone's chat). At home, the **spark icon on the real DGX Spark**
is even better; film that as a pickup for the LinkedIn cut.

Best placed right after beat 2, while the five icons are fresh: "and they go
where I want them". It needs 6 to 8 s from elsewhere: beat 9 (step away,
16 s) or the optional pairing shot are the easiest to trim. Jeff decides.

| Camera | HUD | Jeff does | VO or on screen |
| --- | --- | --- | --- |
| POV | The glasses' menu (Display off, **Arrange icons**, Brightness, Close), then "arrange icons", the box, "hold to move chats · tap when done" | Taps then holds the touchpad (or ring) to open the menu, picks **Arrange icons**, looks at the chat icon. Fallback: A on the laptop | VO: "And they go where I want them." |
| POV (+ A wide for the head turn) | "moving chats · let go to drop, swipe to cancel"; ● chats slides across the desk | Holds the touchpad, turns to the phone, lets go when ● chat sits on it | VO: "Chat lives on my phone." GFX: "look, hold, let go" |
| POV | ● chats (1) resting on the real phone; then its card | Taps (done), glances at the phone: the box catches it, the card opens | None |

From the glasses (Nov 28): **Arrange icons** in the glasses' context menu
starts the same arrange mode as A, so the whole beat happens on the glasses,
with or without the ring. A swipe while holding an icon puts it back; a tap,
or picking Arrange icons again, finishes. Not tried on the device yet: if the
menu doesn't show the item, or the tap that opens the menu also counts as a
tap in Halo, press A instead.

Set up before the take: move chat once in rehearsal so the drop spot is
known, then put chat back (Esc while holding, or drag it home) so the take
starts with chat in its default place. The POV shot needs the capture page
lined up with the glasses (capture.html), or the icon won't visibly land on
the phone.

### Props on the desk: every icon on the thing it stands for

Jeff printed images to put around the desk (Nov 26). With each icon dropped
on its prop, the over-the-shoulder camera shows what he is looking at when a
card opens, so the film needs far fewer GFX labels (beat 2's labels can go).

| Icon | Prop | Why |
| --- | --- | --- |
| chats | his **phone** on the desk (not the printed Telegram logo) | the chat slot is the phone's Telegram chat |
| spark | the **photo of his DGX Spark** (from the JB Proxie page) | looks like he is glancing at the Spark itself |
| repos | the **GitHub logo** | the Claude Code agent works on a GitHub repo |
| events | the **Conference Confetti logo** | the picks come from Confetti |
| proxie | the **JB Proxie photo, waving hello** | JB Proxie is the bot that answers visitors on jeffxr.com |

How to place them for the take:
- **Put the prints roughly in line with the laptop screen** (taped up beside
  and above it, or standing on the desk level with it). Icons live on the
  screen's plane, extended; a prop on that plane stays under its icon even
  when he shifts in the chair. A prop much nearer or further (the phone lying
  in front of the laptop) only lines up from the seat he placed it from.
- In rehearsal, press A and drop spark, repo, events and proxie on their
  prints; the positions are saved. Leave **chat** in its default place: the
  "Make it yours" beat drags it onto the phone on camera.
- Keep the prints spread out by at least a hand's width at arm's length
  (about 10°), or two icons fall in the same box.
- After the take, "reset icon positions" (or R while arranging) if the next
  take should start over.

## Pairing shot (Nov 26, 4 to 6 s, in beat 11)

Shows that sharing a network and a laptop isn't the plan for a real launch.
Film it on its own, before the main take, with `HALO_PAIRING=on` in
`.env.local` (restart `npm run dev`); set it back to `auto`, or leave it on
and stay paired, for the take itself.

| Camera | HUD | Jeff does | VO or on screen |
| --- | --- | --- | --- |
| POV | "Halo / Link your laptop / K7Q 4PM / Enter this code at jeffxr.pages.dev/halo" | Opens Halo on the glasses | VO: "To link a laptop, the glasses show a code." |
| SCR: the tracker page, "Link your glasses" card | None | Types the code, Enter; the card closes | VO: "I type it on the Halo page. The relay only passes things between the two." GFX: "codes last 10 minutes, work once" |
| POV | The Halo icons around the laptop | Looks around | None |

The code is random each time, so read it off the HUD on the day; the one in
the table is an example. The page address on the HUD says jeffxr.pages.dev/halo
even when the page is localhost, so only show the SCR shot on the hosted page
if it is up by then, or crop the address bar. In the honest line, pairing is
live; per-user keys on the phone are the plan, not built.

## Sit-down shot: Roam to Desk (Nov 27, 4 to 6 s, in beat 9 or opening beat 2)

Jeff's idea: he walks through the room in the G2, the HUD shows Roam
(every slot stacked, five rows), he sits at the desk, the webcam finds his
face, and each row flies to where its icon lives: chat slides left, spark
goes up, proxie goes right (as edge arrows "< chats", "^ spark", "proxie >" when
the icon is outside the display). It shows the hand-off from "glance from
anywhere" to "spatial at the desk" in one motion.

| Camera | HUD | Jeff does | VO or on screen |
| --- | --- | --- | --- |
| POV through the lens (phone) | Roam, "roam · 3 waiting" | Walks in from behind the camera | None |
| POV | rows fly out to their sides over 0.8 s, then the icons | Sits, faces the laptop | VO: "When I sit down, everything goes back to where it lives." |

- "Stay in Roam" must be **unticked**, or the webcam is ignored and Halo
  never switches to Desk. Stay out of the webcam's view while walking, or it switches early.
- Best in beat 9 (coming back), where it replaces the plain return; it adds
  no time. Rehearse with **L** on the laptop (Roam and Desk, plays the
  hand-off both ways); "rows fly to icons (ms)" sets the speed, 0 = instant.

## Possible closing shot: look and grab (optional, if it works on the day)

A 6 to 8 s beat after the tally, before the end card. POV over the laptop with
the UnitedXR site open in Chrome (tracker tab hidden, extension loaded).

| Camera | HUD | Jeff does | VO or on screen |
| --- | --- | --- | --- |
| SCR + POV split | "grab / Look at an image on the laptop," and a green dot on the page; the logo gets an outline | Holds the touchpad, looks at the logo, says "use this logo for UnitedXR" | His live voice |
| POV | "UnitedXR logo / to conferences · data/logos/... / nod to save" | Nods | GFX: "nothing saves without a nod" |
| SCR | "★ saved on branch halo/unitedxr"; a terminal shows `git log halo/unitedxr -1` | None | VO: "And anything I'm looking at can go where I say." |

Needs `HALO_CONFERENCES_REPO` set. The Telegram version ("send this to
halobot", then the photo arriving on the phone) works the same way and may
film better. Leave it out of the film if it isn't solid; it isn't in
`FILM_SCRIPT`.

## Staged timeline (raw take)

T0 is **G** on the laptop or `POST /halo/take`. A raw take runs about 4
minutes; the edit trims the coding gaps. This is `FILM_SCRIPT` and
`FILM_FOCUS` in src/tracker/haloSources.ts.

| At | Slot | From | Text | Jeff's answer |
| --- | --- | --- | --- | --- |
| 0 s | none | Halo | Launch screen for 2.6 s: icon, "4 slots ready · repo not linked" | None |
| 8 s | chats | Philippe | Are we still on for the demo dry run Thursday? I can do 3 or 5 pm. | Nod: Yes, 3 pm works |
| 40.0 s | events | Conference Confetti | Factory Innovation Week Tokyo 2027, Wearable Expo | Nod: keep |
| 40.6 s | events | Conference Confetti | AI EXPO KOREA 2027 | Nod: keep |
| 41.2 s | events | Conference Confetti | FOSDEM 2027 | Finger swipe sideways: skip |
| 75 s | proxie | JB Proxie · jeffxr.com | A visitor asks whether you take AR consulting for retail... | Ring swipe, tap |
| 88-108 s | none | none | **Busy stretch:** focus mode treats him as working in VS Code | Keeps coding |
| 92 s | chats | Sam | Sent you the renders for the booth, no rush, look when you have a minute. | Held until 108 s |
| 98 s | spark | DGX Spark | **Urgent:** Disk 96% full. Run 3 stops writing checkpoints in about 10 minutes. Delete the checkpoints from runs 1 and 2? | Nod: Delete runs 1 and 2 |
| 108 s | chats | Sam | Released: "focus paused · 1 waiting" | Hold, "warmer", nod |
| 124 s | spark | DGX Spark | Fine-tune run 3 finished. Eval 71.2%, up 4.1 points. Start run 4...? | Hold and speak, tap |
| about 135 s | repos | Halo | Jeff links repo to Claude Code in the side panel; the icon lights | None |
| about 150 s | repo (live) | Claude Code · spatialG2 | Allow Bash: npm test? | Nod: Allow |
| about 175 s | repo (live) | Claude Code · spatialG2 | The agent's own last message | Hold and speak |
| about 200 s | repo (live) | Claude Code · spatialG2 | Allow Bash: git add and git commit? | Waits while he is away, then nod |
| 215 s | chats | Philippe | Great, see you Thursday at 3. Should I bring the second pair of glasses? | Waits, then nod: Yes please |

Setup for this timeline (TODO-JEFF.md, "Film"):
- Nods on camera can be small and natural now (Nov 26): run
  setup once before filming (U) and nod normally at "Nod once"; the film
  script itself skips setup and keeps that tuning.
- Leave `repo` **out** of `HALO_LIVE_SLOTS`, so the repo icon starts as
  "not linked" and the link beat lights it. The Spark's asks still land in
  the repo slot.
- For the "waiting" state to show on camera, restart `npm run dev` before the
  take, so the server has not seen the hook yet. If it has (a rehearsal), the
  link turns connected the moment he clicks it, which also reads fine.
- **Keep live Discord picks out of the take.** With `DISCORD_BOT_TOKEN` set,
  every Confetti pick from the last 48 hours that has no ✅ / ❌ yet (and any
  new one) lands on the events icon between the staged three. React to the
  open picks first, or comment the token out of `.env.local` for filming
  (Vite restarts the server when the file changes). The same for Telegram:
  messages from the last 10 minutes reappear on a restart.
- Don't run `npm run activity` during a take: real input would hold items
  every time he touches VS Code and break the cues. The film uses the timed
  stretch instead.

## Where the video goes

The final cut (3 minutes or less) goes on **YouTube** first, and that one
copy is linked everywhere else: the **DoraHacks Build** ("+ Video", and
optionally embedded in the description) and the **Halo project website**
(jeffxr.pages.dev/halo). Test recordings from Nov 27 on are for checking the
takes, not the final version. The LinkedIn square cut (below) is a separate
native upload.

## Voiceover changes

Add, in order, to the long page's full read:
- After the title: "When Halo starts, it shows what's connected."
- Beat 5: "While I'm coding, Halo holds anything that can wait. Unless it
  can't wait." (Then his live "warmer".)
- Beat 7: "The repo icon isn't linked yet. Setting one up takes ten seconds.
  No keys on the glasses. The laptop holds them."
- Beat 10: "Twelve decisions, three of them spoken, and I never switched a
  window."
- Beat 11: name the Spark's Whisper in the how-it-works read, e.g. "...Claude
  writes the summaries and drafts, my DGX Spark turns my voice into text, and
  my phone pushes each frame to the glasses."

## LinkedIn short cut

For Jeff's LinkedIn post on **Tue Dec 1, 8 AM**: a native video, square
(1080 × 1080), 30 to 45 s, cut from Saturday's footage plus a few pickups.
LinkedIn autoplays muted in the feed, so every beat has to read without sound:
the captions carry the story and the VO is not used.

What it leaves out, on purpose: the launch screen, the event picks, the JB Proxie
visitor, linking the repo icon, the Roam list and "how it works". They are
good in the 3-minute video but slow in a feed. The cut keeps the five moments
a stranger understands in a second each.

### Order

| # | Time | Beat (from the long cut) | Shot, square | Caption on screen |
| --- | --- | --- | --- | --- |
| 1 | 0:00-0:04 | 1, cold open | POV: arrow, Philippe's card, nod, "sent". Then A from the side so the nod is visible | "I just answered a message with a nod." |
| 2 | 0:04-0:09 | 2, the room | A wide, square-safe, five icons labelled in GFX | "Halo parks my inboxes in the air around my laptop." / "Even Realities G2" |
| 3 | 0:09-0:17 | 5, focus mode | A: coding, "focus · 1 held"; POV: the Spark disk alert, nod | "While I work, it holds what can wait." then "Unless it can't." |
| 4 | 0:17-0:25 | 5, "warmer" | C: hand on the touchpad; POV: Sam's reply rewritten, nod | "I say “warmer”. Claude rewrites the reply." then "Nothing sends without a nod." |
| 5 | 0:25-0:36 | 8, Claude Code | SPARK terminal waiting; POV "Allow Bash: npm test?", nod; SPARK: tests run | "My coding agent on a DGX Spark asks first." then "I nod. It carries on." |
| 6 | 0:36-0:42 | 10 and 12, tally and end card | A: the tests pass, he takes the glasses off; end card | "12 decisions. 0 windows switched." / "Built for the Even Realities Heads Up hackathon" / "Some demo sources are scripted. Claude Code is live." |

About 42 s. If it runs long, cut beat 2 to 3 s before touching beat 5: the
Claude Code ask is the part a developer audience shares.

### Captions

- Burned into the video, white with a dark band, in the top fifth (LinkedIn's
  controls cover the bottom), at least 48 px high on the 1080 frame.
- Six to ten words each, on screen for at least 1.5 s, one at a time.
- The HUD is green text on the video; don't put captions over it.
- The honest line in beat 6 stays: the post goes out after judging starts,
  and people will ask which parts are real.

### Pickups on Saturday (for the square cut only)

- **POV with the HUD square-safe.** A centre square crop of a 1920 × 1080
  frame keeps the middle 1080 px. In capture.html, set the HUD's size to 50 %
  or less and centre it (that is 960 px wide), then reshoot beats 1, 4 and 5's
  POV once each. The long cut's POV, with the HUD larger, would lose its edges.
- **The nod from the side** (A, head and shoulders in profile). From the front
  a nod barely shows, and in a square crop it's the gesture people need to see.
- **Touchpad hold close-up** (C) while he says "warmer".
- **Spark terminal, big font** (SPARK): 24 pt or larger, dark theme, so the
  waiting hook and the test run read on a phone.
- **A wide that works square** (A): laptop centred, headroom for the three
  icons above it; check the framing with a square guide before rolling.
- **A first frame that already shows a card**, for the thumbnail. LinkedIn
  can take a custom thumbnail on upload; a 1080 × 1080 PNG of beat 1's card
  over the desk (press **S** in capture.html at the cold open) does it.

### Export

1080 × 1080, MP4 (H.264, yuv420p), 30 fps, no audio track needed. From a
16:9 capture.html recording, a centre square crop:

```bash
ffmpeg -i take.webm -vf "crop=ih:ih,scale=1080:1080" -r 30 -c:v libx264 -pix_fmt yuv420p -crf 18 -an square.mp4
```

Cut and caption in the editor afterwards (CapCut, Resolve or Premiere all
have square timelines).
