"""
Frames of the real pairing card (tracker.html + tracker.css, no app code) with a code typed in,
for the pairing shot in the demo video. Writes PNGs and an ffmpeg concat list to --out.

  python3 scripts/demo-video/pair_page.py --out DIR [--code "778 GWS"] [--chrome PATH]

778 GWS is the code Jeff's glasses showed in the pairing take (pairing-pov, about 15 s in).
"""
import argparse, os
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent.parent
WHY = 'Open Halo on your glasses. The glasses and your phone show a 6-character code: type it here.'
JS = """window.s=(v,m,press)=>{const i=document.getElementById('pair-input');i.value=v;i.focus();
 document.getElementById('pair-msg').textContent=m;
 document.getElementById('btn-pair').style.background=press?'#2f6a46':'';
 document.getElementById('pair-overlay').hidden=false};
window.done=()=>{document.getElementById('pair-overlay').hidden=true;
 const p=document.getElementById('pair-status');p.textContent='paired with glasses';p.style.color='#4ade80'};"""


def states(code):
    """(seconds, js) per state; the texts are the tracker's own (main.ts renderPairing)."""
    out = [(0.7, "s('', '', false)")]
    for k in range(1, len(code) + 1):
        if code[k - 1] != ' ':
            out.append((0.17, f"s({code[:k]!r}, '', false)"))
    out += [(0.45, f"s({code!r}, '', false)"), (0.25, f"s({code!r}, '', true)"),
            (0.55, f"s({code!r}, 'checking…', false)"), (3.3, f"s({code!r}, 'paired', false)")]
    # (In the app the card then closes and the panel says "paired with glasses"; done() draws that,
    # but the card saying "paired" reads better at video size.)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True)
    ap.add_argument('--code', default='778 GWS')
    ap.add_argument('--chrome', default=os.environ.get('CHROME_PATH'))
    a = ap.parse_args()
    out = Path(a.out); out.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=a.chrome)
        pg = b.new_page(viewport={'width': 960, 'height': 760}, device_scale_factor=1.25)
        pg.route('**/*.ts', lambda r: r.abort())
        pg.goto((ROOT / 'tracker.html').as_uri())
        pg.add_style_tag(path=str(ROOT / 'src' / 'tracker' / 'tracker.css'))
        pg.evaluate('() => {' + JS + f'document.getElementById("pair-why").textContent = {WHY!r} }}')
        lst, f = [], None
        for n, (d, js) in enumerate(states(a.code)):
            pg.evaluate('() => ' + js); pg.wait_for_timeout(60)
            f = out / f'{n:02d}.png'; pg.screenshot(path=str(f))
            lst.append(f"file '{f.resolve()}'\nduration {d}\n")
        lst.append(f"file '{f.resolve()}'\n")
        (out / 'list.txt').write_text(''.join(lst))
        b.close()
    print(out / 'list.txt', round(sum(d for d, _ in states(a.code)), 2), 's')


if __name__ == '__main__':
    main()
