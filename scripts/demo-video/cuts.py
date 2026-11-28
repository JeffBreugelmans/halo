"""
The cuts that cut.py makes. Times are seconds in Jeff's footage files:
IMG_5818 (outdoors: Roam while walking, sitting down), IMG_5821 (indoors,
icons on printed props: arrange, events, Philippe, spark), pairing-pov-720w
(the pairing code on the HUD), laptop-1080p (the tracker page while the
glasses ran the film timeline).

Honesty: the glasses and the tracking are real; the item texts in these
takes come from the demo timeline (haloSources.ts), and the "warmer"
rewrite ran offline. Captions say what Halo does, not that these messages
reached anyone. The honest card says so on screen.
"""

EVEN_AI = [
    (0.6, 'Even AI answers what you ask it.'),
    (3.0, 'Halo brings you what your chats and agents need from you,'),
    (5.6, 'gives each one its own place around your desk,'),
    (8.0, 'and lets you answer with a look and a nod.'),
]

HONEST = dict(kind='card', dur=8.5, kicker='What you just saw',
              head='The G2 display is real, filmed through the lens with a phone.',
              lines=[(1.2, "The messages in these takes come from Halo's demo timeline, so every take reads the same."),
                     (3.4, 'Live today: Telegram chats, Confetti picks through Discord, speech to text with Whisper on my DGX Spark, pairing by code.'),
                     (5.6, 'Drawn and 3D shots carry a "simulated" label.')])

# The moment, start to finish, on the real glasses.
PHILIPPE_1 = dict(kind='glass', src='IMG_5821.mp4', t0=104.0, t1=114.0, y0=60,
                  kicker='One moment, start to finish', head='Philippe texts me on Telegram.',
                  lines=[(0.5, 'Chats sits beside my phone. Its icon says one is waiting.'),
                         (5.8, 'I look at it and the card opens: his question, three replies ready.'),
                         (8.0, 'A swipe picks "5 pm is better for me".')])
PHILIPPE_2 = dict(kind='glass', src='IMG_5821.mp4', t0=124.5, t1=135.0, y0=60,
                  kicker='One moment, start to finish', head='Hold to talk: "warmer".',
                  lines=[(0.5, 'I hold the touchpad and say how I want it to sound.'),
                         (4.5, 'The draft is rewritten. Nothing goes until I nod.'),
                         (8.0, 'Nod. Sent, and the card gets out of the way.')])

EVENTS = dict(kind='glass', src='IMG_5821.mp4', t0=90.5, t1=99.0, y0=20,
              kicker='Every source has a place', head='Events lives on the Confetti logo.',
              lines=[(0.5, 'Conference picks from my Confetti bot, one card each.'),
                     (3.5, 'Keep or skip with a nod or a swipe, without touching the laptop.')])
SPARK = dict(kind='glass', src='IMG_5821.mp4', t0=144.0, t1=153.0, y0=40,
             kicker='Every source has a place', head='My DGX Spark asks what to do next.',
             lines=[(0.5, 'A training run finished. Start run 4?'),
                    (4.0, 'I pick "wait, send me the eval report" and it goes back to the agent.')])
ARRANGE = dict(kind='glass', src='IMG_5821.mp4', t0=44.0, t1=50.8, y0=60,
               kicker='Make it yours', head='Put each icon on the real thing.',
               lines=[(0.5, 'Hold to grab an icon, look where it belongs, let go.'),
                      (3.8, 'Proxie goes on the photo of JB Proxie, my chat agent.')])
MENU = dict(kind='glass', src='IMG_5821.mp4', t0=85.5, t1=89.5, y0=40,
            kicker='Make it yours', head="Saved from the glasses' own menu.",
            lines=[(0.4, 'Tap, hold, "Save arrangement".')])

HOOK = dict(kind='glass', src='IMG_5818.mp4', t0=8.0, t1=19.5, y0=110, grade=True,
            kicker='Halo for Even Realities G2', head=None, lines=EVEN_AI, big=True)
ROAM = dict(kind='glass', src='IMG_5818.mp4', t0=26.0, t1=37.4, y0=110, grade=True,
            kicker='Roam', head='Away from the desk, everything waiting is one list.',
            lines=[(0.5, 'Philippe, my repos, the Spark, events: each with its count.'),
                   (4.8, 'A tap opens a card right here; chin up puts it away.'),
                   (8.4, 'Then I sit down at the laptop.')])
FLYIN = dict(kind='clip', clip='09a-roam-desk-3d', t0=4.2, t1=10.5)
# Cold open (Jeff, Nov 28: "a quick clip of the roam mode going into desk ... that is the hook"):
# the real take, Roam over the deck, he sits down, the rows fly out to their icons (38.5 to 39.3 s).
COLD = dict(kind='glass', src='IMG_5818.mp4', t0=34.8, t1=41.5, y0=110, grade=True,
            kicker='Halo for Even Realities G2', head=None, big=True,
            lines=[(3.6, 'When I sit down, everything goes back to where it lives.')])

PAIR = dict(kind='glass', src='pairing-pov-720w.mp4', t0=12.0, t1=25.0, y0=120,
            kicker='Connect, step by step', head='1. Pair: the glasses show a code.',
            lines=[(0.5, 'Open jeffxr.pages.dev/halo on the laptop.'),
                   (4.5, 'Type the code from the HUD. The laptop and the glasses are linked.'),
                   (9.0, 'No address to type into the phone, no keys on the glasses.')])
KEYS = dict(kind='clip', clip='07k-keys')
LINK = dict(kind='clip', clip='07b-link-panel')
HOOKCMD = dict(kind='clip', clip='07c-spark-install')
LINKED = dict(kind='clip', clip='07d-repo-linked')

LAPTOP_SEES = dict(kind='laptop', t0=27.0, t1=34.5,
                   kicker='Under the hood', head='The laptop does the seeing.',
                   lines=[(0.5, 'The webcam tracks my head: the heading the G2 cannot sense itself.'),
                          (3.8, 'The laptop draws every frame; the phone just forwards it.')])
ARCH = dict(kind='clip', clip='11b-architecture')
TITLE = dict(kind='clip', clip='02a-title')
END = dict(kind='clip', clip='12b-end')

# Laptop composite beats (Jeff, Nov 28: "give them more time").
DESK = dict(kind='laptop', t0=0.0, t1=12.0, speed=1.5, kicker='Desk', head='At the desk, the webcam takes over.',
            lines=[(0.4, 'It tracks my head, so every icon stays put around the screen.'),
                   (4.2, 'Left: what the glasses show. Right: my face and the icons around the screen.')])
SEEN = dict(kind='laptop', t0=25.5, t1=34.0, kicker='Behind the scenes', head='The same moment, on the laptop.',
            lines=[(0.5, 'The webcam gives the heading the G2 cannot sense itself.'),
                   (4.4, 'The preview shows exactly what the glasses draw.')])
REPOS = dict(kind='laptop', t0=40.0, t1=46.0, kicker='Every source has a place', head='My coding agent asks before it opens a PR.',
             lines=[(0.5, 'Tests pass. Open a PR, or finish the away list first?')])

# A: the story cut, with sound. "live" keeps Jeff's own voice from the footage (source seconds; it may
# run past the segment's end into the next one); "vo" is the narration, (seconds into the segment, line).
# A narrator line never overlaps a live line. "G two" / "D G X" are spelled out for text to speech.
A = [
    # His own words over the sit-down: "The power of Halo is when I sit down behind my laptop."
    # (Ends at 41.5 s, before a finger crosses the lens.)
    dict(COLD, live=[(35.3, 38.35)]),
    dict(TITLE, vo=[(0.3, "This is Halo, for Even Realities G two.")]),
    dict(HOOK, vo=[(0.6, "Even AI answers what you ask. Halo brings you what your chats and agents need from you, "
                         "and gives each one a place around your desk.")]),
    # Jeff narrates Roam himself, walking outside, up to "open them up"; the cold open already has the sit-down.
    dict(ROAM, t0=20.5, t1=33.3, live=[(20.55, 32.4)],
         lines=[(0.5, 'Philippe, my repos, the Spark, events: each with its count.'),
                (6.4, 'A tap opens a card right here; chin up puts it away.'),
                (10.0, 'Then I sit down at the laptop.')]),
    dict(FLYIN, vo=[(1.7, "At the laptop, each one flies to its own place.")]),
    dict(DESK, vo=[(0.4, "At the desk, the laptop's webcam tracks your head, so each icon stays put around the screen.")]),
    dict(PHILIPPE_1, live=[(105.2, 106.95)],
         vo=[(3.5, "Philippe has a question. Look, and the card opens with replies ready."), (7.8, "A swipe picks one.")]),
    # His spoken command to the glasses, live.
    dict(PHILIPPE_2, live=[(126.9, 128.1)],
         vo=[(0.3, "Hold to talk."), (4.6, "The draft is rewritten, and nothing sends until you nod.")]),
    dict(SEEN, vo=[(0.4, "Here's that moment on the laptop. The webcam gives the heading the G two can't sense, "
                         "and the preview shows exactly what the glasses draw.")]),
    dict(EVENTS, vo=[(0.5, "Conference picks from Confetti live on its logo. Keep or skip, hands free.")]),
    dict(SPARK, t1=154.1, live=[(152.55, 154.05)],
         vo=[(0.5, "When an agent on the D G X Spark finishes a run, it asks what's next.")]),
    dict(REPOS, vo=[(0.4, "Your coding agent asks before it opens a pull request.")]),
    dict(ARRANGE, vo=[(0.4, "Put each icon on the real thing: hold, look, let go.")]),
    dict(MENU, t0=84.3, live=[(84.35, 88.7)]),
    dict(PAIR, vo=[(0.5, "Setup takes a minute. Open the Halo page on the laptop, type the code the glasses show, "
                         "and you're paired. No keys on the glasses.")]),
    dict(KEYS, vo=[(0.5, "Add your keys on the laptop, then link each icon to a source, "
                         "like a Telegram bot, or Claude Code with one command.")]),
    LINK, HOOKCMD, LINKED,
    dict(ARCH, vo=[(0.4, "The laptop draws every frame. The phone just forwards it.")]),
    dict(HONEST, vo=[(0.5, "Everything on the display is real, filmed through the lens.")]),
    dict(END, vo=[(0.2, "Halo. Every assistant, in its place.")]),
]

# B: the tracking recording is the spine; each glasses moment follows the laptop beat it matches.
B = [
    dict(HOOK, t1=17.5),
    TITLE,
    dict(PAIR, head='First, pair the glasses with the laptop.'),
    dict(kind='laptop', t0=0.0, t1=12.0, speed=2.0, kicker='Desk mode', head='Five icons around my laptop screen.',
         lines=[(0.3, 'The webcam finds my face and the icons lock to the room.'),
                (3.0, 'I drag them where I want them, live on the glasses.')]),
    dict(ARRANGE, t0=44.0, t1=50.5, lines=[(0.5, 'On the glasses: hold, look, let go. Proxie goes on my JB Proxie photo.')]),
    dict(kind='laptop', t0=25.5, t1=34.0, kicker='Chats', head='A message from Philippe.',
         lines=[(0.5, 'The chats icon shows one waiting. I look at it and the card opens.'),
                (4.5, 'Three replies ready. I pick one and nod.')]),
    PHILIPPE_1, PHILIPPE_2,
    dict(kind='laptop', t0=40.0, t1=46.0, kicker='Repos', head='My coding agent asks before it opens a PR.',
         lines=[(0.5, '"Finish the away list first." Sent back to the agent.')]),
    dict(kind='laptop', t0=49.0, t1=64.0, speed=1.6, kicker='Spark', head='Hold to talk, or say a number.',
         lines=[(0.5, '"Three" picks the third reply, no screen needed.')]),
    SPARK,
    dict(kind='laptop', t0=66.0, t1=82.0, speed=1.6, kicker='Events', head='Keep or skip, one card at a time.',
         lines=[(0.5, 'Kept: Factory Innovation Week Tokyo. Skipped the rest.')]),
    dict(EVENTS, t1=97.5),
    dict(kind='laptop', t0=85.0, t1=94.0, kicker='Proxie', head='A visitor on my site wants to talk.',
         lines=[(0.5, 'JB Proxie, my chat agent on jeffxr.com, passes it on.'),
                (4.0, '"Yes, and share my calendar link."')]),
    dict(kind='laptop', t0=130.5, t1=137.5, kicker='Roam', head='Step away, and the icons fold into a list.',
         lines=[(0.5, 'Nothing waiting anywhere. Back to work.')]),
    dict(ROAM, t0=26.0, t1=34.0, lines=[(0.5, 'Away from the desk, the same items travel with me.')]),
    KEYS, ARCH, HONEST, END,
]

# C: the punch cut, about 80 s.
C = [
    dict(HOOK, t0=9.0, t1=18.5, lines=[(0.4, EVEN_AI[0][1]), (2.4, EVEN_AI[1][1]), (4.6, EVEN_AI[2][1]), (6.6, EVEN_AI[3][1])]),
    dict(TITLE, t1=2.5),
    dict(ROAM, t0=29.0, t1=37.0, lines=[(0.4, 'Swipe to pick, tap to open, wherever I am.')]),
    dict(PHILIPPE_1, t0=105.0, t1=113.0, lines=[(0.4, 'I look at chats and the card opens, replies ready.'),
                                                (5.0, 'A swipe picks one.')]),
    dict(PHILIPPE_2, t0=125.0, t1=134.0, lines=[(0.4, 'The draft is rewritten.'),
                                                (5.5, 'Nod to send.')]),
    dict(EVENTS, t0=92.0, t1=98.0, lines=[(0.4, 'Conference picks: keep or skip.')]),
    dict(SPARK, t0=145.0, t1=151.0, lines=[(0.4, 'A run finished. I pick what happens next.')]),
    dict(ARRANGE, t0=44.5, t1=50.5, lines=[(0.4, 'Hold, look, let go.')]),
    dict(PAIR, t0=14.0, t1=22.0, head='Pair with a code. No keys on the glasses.',
         lines=[(0.4, 'Type the code from the HUD at jeffxr.pages.dev/halo.')]),
    dict(LAPTOP_SEES, t0=28.0, t1=33.5, lines=[(0.4, 'The webcam tracks my head: the heading the G2 cannot sense itself.')]),
    dict(HONEST, dur=6.5, lines=[(0.8, HONEST['lines'][0][1]), (2.8, HONEST['lines'][1][1])]),
    END,
]

VERSIONS = {'A': A, 'B': B, 'C': C}
