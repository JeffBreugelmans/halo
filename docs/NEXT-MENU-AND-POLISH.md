# Later: the glasses' context menu, and a less "dev" feel

A note for after the hackathon (Jeff, 2026-11-26): the G2's context menu sits
empty while Halo runs, and much of Halo's control surface still looks like a
developer tool (tracker side panel, phone page, status row). Nothing here is
built yet.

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

### Proposed items (in this order)

| # | Item | Does | Today only via |
| --- | --- | --- | --- |
| 1 | Arrange icons / Done arranging | toggle arrange mode | A on the laptop |
| 2 | Reset icon positions | back to the default rectangle | R while arranging, side panel |
| 3 | Focus mode: on / off | hold non-urgent items while busy | W, side panel |
| 4 | Quiet for 30 min | nothing but urgent items, then back | (new) |
| 5 | Show everything waiting | the away list, without stepping away | stepping away |
| 6 | Hands-free / Ring only | switch to ring-only (no head tracking) | side panel checkbox |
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

- **How the menu opens** on the G2 (which gesture; ring and temple), and that
  it can't fire by accident during hold-to-talk or arrange.
- Whether frame pushes (`textContainerUpgrade`) while the menu is open draw
  over it or are queued; pause pushes while it's up if needed.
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
