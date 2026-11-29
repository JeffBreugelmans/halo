# Later: the glasses' context menu, and a less "dev" feel

A note for after the hackathon (Jeff, 2026-11-26): the G2's context menu sits
empty while Halo runs, and much of Halo's control surface still looks like a
developer tool (tracker side panel, phone page, status row). Built so far
(Nov 28): item 1 below as a single item, "Arrange icons" that reads "Save
arrangement" while arranging (one rebuild each way), the menu on every create
and rebuild, the quiet window on foregroundEnter, the status row off by
default, the phone page's Halo card with Advanced readouts, and the laptop
page laid out as a dashboard (below).

## 1. The context menu (Even Hub SDK)

The SDK we already use (`@evenrealities/even_hub_sdk` 0.0.14) supports it:

- `menuObject: { menuItems: [{ itemName, itemID }, ...] }` on
  `createStartUpPageContainer` or `rebuildPageContainer`.
- Up to **10 first-level items**, `itemName` at most **32 UTF-8 bytes**,
  `itemID` non-zero and unique. No submenus.
- Clicks arrive through `bridge.onEvenHubEvent` as
  `event.menuItemClickEvent.itemID`.
- Changing the items (e.g. "Arrange icons" → "Done arranging") means a
  `rebuildPageContainer` with a new `menuObject`; a rebuild without one restores
  the default menu.
- Long press and release stay ordinary events, so hold-to-talk is unaffected
  by the menu itself.

**Device-confirmed in the conferences app** (Conference Confetti ships this
menu: `c:\git\conferences\app\src\glasses.ts` `buildMenuObject`, and its
`.claude/skills/g2-display` notes; Jeff uses it for navigation):
- **The menu opens on a tap immediately followed by a hold**, not on a plain
  long press. So Halo's hold (talk, arrange grab, look-and-grab pointing) does
  not collide with it.
- **The OS wraps our items:** "Display off" above them, "Brightness >" and
  "Close" below. Never declare those; only our block's order is ours.
- **Flat, one-shot verbs.** No submenus, no checkmarks; the OS closes the menu
  on a pick. Modes swap their label instead ("Quiet mode" / "Browse mode"),
  which works because the menu is **re-passed on every
  `rebuildPageContainer`** (a rebuild without it drops our items).
- **No Bluetooth traffic while the menu slides in.** `FOREGROUND_ENTER`
  (sys=4) fires as it opens; conferences re-armed the IMU right then and the
  slide-in ran out of step between the two eyes. **Halo does the same thing
  today:** `src/glasses/main.ts` pushes a full frame on `foregroundEnter`, and
  the tracker may be asking for IMU samples. Fix this before (or with) the
  menu: on `foregroundEnter`, hold pushes and IMU changes for ~2 s, then
  resync. It may already matter now, when Jeff opens the empty menu.
- Needs firmware 2.2.9, Even App 2.2.9 and SDK 0.0.14 (what we have).
- Conferences puts the mode switch first (next to Display off), then the
  action on what's on screen, then the jumps, then a help item ("Voice
  commands"): a good order for Halo too.

### Proposed items (in this order)

| # | Item | Does | Today only via |
| --- | --- | --- | --- |
| 1 | Arrange icons / Done arranging | toggle arrange mode | A on the laptop |
| 2 | Reset icon positions | back to the default rectangle | R while arranging, side panel |
| 3 | Focus mode: on / off | hold non-urgent items while busy | W, side panel |
| 4 | Quiet for 30 min | nothing but urgent items, then back | (new) |
| 5 | Show everything waiting | the Roam list, without stepping away | stepping away |
| 6 | Roam / Desk | switch to Roam (stacked list, no head tracking) or back to Desk | side panel checkbox, L |
| 7 | Run setup | aim, sight line, nod, find icons | U, side panel |
| 8 | How to use | a card with the gestures (look and hold, nod, hold to talk, arrange) | (new) |
| 9 | Unpair laptop | only when paired | phone page, side panel |
| 10 | (spare) | e.g. "Restart demo" for filming, hidden outside film mode | R |

State-dependent labels (1, 3, 6, 9) are rebuilt when the state changes, which
is rare, so a rebuild's cost doesn't matter.

### Wiring

1. `src/glasses/main.ts`: build `menuObject` from a list the tracker sends
   (new relay message `{ t: 'menu', items: [{ id, name }] }`), pass it to the
   startup / rebuild call, and forward `menuItemClickEvent.itemID` to the
   tracker (`{ t: 'menuClick', id }`). Keep the one-bridge-call-at-a-time
   rule: queue the rebuild in the same pump as frame pushes.
2. `src/tracker/main.ts`: own the menu (labels follow Halo's state), map ids
   to the existing actions: `toggleArrange`, `resetIconPositions`,
   `setBool('haloFocus')`, `restartHalo` with setup, etc. Most already exist.
3. `src/shared/protocol.ts`: the two messages. Unit-test the id → action map.

### Check on the device first

- Tap-then-hold opens it (known from conferences); check it also works from
  the **ring**, and that a quick tap followed by a hold-to-talk never opens it
  by accident.
- Whether frame pushes (`textContainerUpgrade`) while the menu is **open**
  draw over it or are queued (the slide-in rule above covers the opening);
  pause pushes while it's up if needed.
- Whether a rebuild flickers the HUD; if so, rebuild only between cards.
- The launch source (`onLaunchSource`: `appMenu` vs `glassesMenu`) could pick
  a default view (e.g. opened from the glasses → straight into Halo).

## 2. Less "dev", more product

**Glasses HUD**
- Status row off by default in Halo (today `status: true` shows
  "halo -fps push 0ms" on the glasses); keep it behind S / a menu item.
- Say "apps" on screen instead of "slots"; one consistent hint style.

**Phone page (glasses.html in the Even App)**
- Today: relay, bridge, frames, fps, frame preview, log: all developer info.
- Instead: a status card ("Connected to your laptop · 3 waiting"), the five
  apps with what waits in each, the same actions as the context menu as
  buttons, pairing shown only when needed, and an **Advanced** disclosure
  holding today's readouts.

**Laptop page (tracker.html)**
- Done Nov 28: a dashboard like the demo video's laptop shots (HUD preview
  big, webcam, wall map, glasses' numbers; the rest further down). Still to
  do from the list below: the Developer section and the help overlay.
- A simple default view: connection and pairing, the five apps and their
  link state, buttons for Arrange / Setup / Focus / Quiet, and the HUD
  preview. Everything else (modes 1–8, calibration internals, sim head,
  numeric settings, log) moves under a collapsed **Developer** section, or
  `?dev`.
- Keyboard shortcuts stay, shown in a small help overlay (?) rather than in
  button labels.

**First run**
- Setup is already guided (aim, sight line, nod, find icons); end it with
  "Make it yours: arrange your icons?" so new users discover arrange mode.
