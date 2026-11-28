# Media for the submission page

Stills and short GIFs used in the DoraHacks description. Every visual is
taken from the rendered demo cut (simulated: the HUD drawn over a camera
plate or the 3D explainer), except the architecture diagram, which is
`docs/architecture.svg` rendered to PNG (dark theme; the light one is kept too).

| file | section | source | replace with real footage? |
| --- | --- | --- | --- |
| `halo-what-room.gif` | What is Halo? | 3D explainer, look at spark and its card opens | optional (over-the-shoulder shot) |
| `halo-useful-roam-to-desk.gif` | Useful on G2 | 3D explainer, Roam list while walking, rows fly to their icons on sitting down | optional |
| `halo-readwrite-nod-to-send.gif` | Read and write fast | simulated POV: arrow, box, chats card, nod, "sent to Philippe" | yes, through the lens |
| `halo-how-architecture.png` | How it works | docs/architecture.svg, dark theme | no |
| `halo-how-architecture-light.png` | spare | docs/architecture.svg, light theme | no |
| `halo-voice-warmer.gif` | Display and voice UX | simulated POV: hold, say "warmer", Claude rewrites, nod to send | yes, through the lens |
| `halo-safety-claude-code-asks.png` | Business and safety | simulated POV: Claude Code asks to run npm test | yes, through the lens |

To swap one, keep the file name: where a page embeds these files by URL, a
new file under the same name shows up there without editing the page.
GIFs: 720 px wide, 10 fps, about 5 to 6 s, under 2.5 MB each.
