"""Draws the Map Builder's built-in prop stamps (original art for this project) as SVG, then PNG.

Usage (from the repo root): python3 scripts/make_stamps.py
Writes server/static/img/stamps/src/<id>.svg and server/static/img/stamps/<id>.png (needs rsvg-convert).
128 px per map square, top-down view, the same dark outline as the other stamps.
Only adds/overwrites the props listed here; the older hand-written stamps are left alone.
"""

import math
import random
import subprocess
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "server" / "static" / "img" / "stamps"
PX = 128
INK = "#2b2015"


def svg(w: int, h: int, body: str) -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w * PX}" height="{h * PX}" viewBox="0 0 {w * PX} {h * PX}">\n'
        "<!-- Map Builder stamp: original art for this project (scripts/make_stamps.py) -->\n"
        f"{body}</svg>\n"
    )


def blob(cx: float, cy: float, r: float, n: int, wobble: float, rnd: random.Random) -> str:
    """A rounded irregular closed shape as an SVG path."""
    pts = []
    for i in range(n):
        a = 2 * math.pi * i / n
        rr = r * (1 + (rnd.random() - 0.5) * wobble)
        pts.append((cx + math.cos(a) * rr, cy + math.sin(a) * rr))
    d = f"M{(pts[0][0] + pts[-1][0]) / 2:.1f},{(pts[0][1] + pts[-1][1]) / 2:.1f} "
    for i in range(n):
        p = pts[i]
        q = pts[(i + 1) % n]
        d += f"Q{p[0]:.1f},{p[1]:.1f} {(p[0] + q[0]) / 2:.1f},{(p[1] + q[1]) / 2:.1f} "
    return d + "Z"


def poly(points: list[tuple[float, float]]) -> str:
    return "M" + " L".join(f"{x:.1f},{y:.1f}" for x, y in points) + " Z"


# ---------------------------------------------------------------- nature


def canopy(w: int, colours: list[str], seed: int, leaves: int = 7) -> str:
    rnd = random.Random(seed)
    c = w * PX / 2
    r = c * 0.82
    body = f'<path d="{blob(c, c, r, 14, 0.18, rnd)}" fill="{colours[0]}" stroke="{INK}" stroke-width="5" stroke-linejoin="round"/>\n'
    for i in range(leaves):
        a = 2 * math.pi * i / leaves + rnd.random()
        d = r * (0.25 + rnd.random() * 0.35)
        rr = r * (0.3 + rnd.random() * 0.18)
        col = colours[1 + i % (len(colours) - 1)]
        body += f'<path d="{blob(c + math.cos(a) * d, c + math.sin(a) * d, rr, 10, 0.3, rnd)}" fill="{col}" opacity="0.95"/>\n'
    # light from the top left
    body += f'<path d="{blob(c - r * 0.3, c - r * 0.3, r * 0.35, 10, 0.3, rnd)}" fill="#ffffff" opacity="0.10"/>\n'
    return body


def pine(seed: int) -> str:
    rnd = random.Random(seed)
    c = PX
    body = ""
    for layer, (r, col) in enumerate([(0.86, "#1f4a2c"), (0.66, "#285c36"), (0.46, "#326c40"), (0.24, "#3d7c4a")]):
        n = 9
        pts = []
        for i in range(n * 2):
            a = math.pi * i / n + layer * 0.35
            rr = c * r * (1.0 if i % 2 == 0 else 0.72) * (1 + (rnd.random() - 0.5) * 0.08)
            pts.append((c + math.cos(a) * rr, c + math.sin(a) * rr))
        stroke = f' stroke="{INK}" stroke-width="5"' if layer == 0 else ' stroke="#173822" stroke-width="2"'
        body += f'<path d="{poly(pts)}" fill="{col}"{stroke} stroke-linejoin="round"/>\n'
    return body


def dead_tree(seed: int) -> str:
    rnd = random.Random(seed)
    c = PX
    segments: list[tuple[float, float, float, float, float]] = []

    def branch(x: float, y: float, a: float, length: float, width: float, depth: int) -> None:
        if depth == 0 or length < 8:
            return
        x2 = x + math.cos(a) * length
        y2 = y + math.sin(a) * length
        segments.append((x, y, x2, y2, width))
        for da in (-0.5 - rnd.random() * 0.3, 0.45 + rnd.random() * 0.3):
            branch(x2, y2, a + da, length * (0.58 + rnd.random() * 0.12), width * 0.65, depth - 1)

    for i in range(6):
        branch(c, c, 2 * math.pi * i / 6 + rnd.random() * 0.5, 38 + rnd.random() * 10, 13, 4)
    line = '<line x1="{:.1f}" y1="{:.1f}" x2="{:.1f}" y2="{:.1f}" stroke="{}" stroke-width="{:.1f}" stroke-linecap="round"/>\n'
    # dark outline underneath, then the wood on top
    body = "".join(line.format(x1, y1, x2, y2, INK, w + 5) for x1, y1, x2, y2, w in segments)
    body += "".join(line.format(x1, y1, x2, y2, "#6b4a2a", w) for x1, y1, x2, y2, w in segments)
    body += f'<circle cx="{c}" cy="{c}" r="17" fill="#6b4a2a" stroke="{INK}" stroke-width="4"/>\n'
    body += f'<circle cx="{c}" cy="{c}" r="9" fill="none" stroke="#4a311b" stroke-width="2.5"/>\n'
    return body


def bush(seed: int) -> str:
    rnd = random.Random(seed + 1)
    body = canopy(1, ["#4a7d33", "#5f9a42", "#6aa84a"], seed, 4).replace("0.82", "0.7")
    for _ in range(6):
        body += f'<circle cx="{30 + rnd.random() * 68:.1f}" cy="{30 + rnd.random() * 68:.1f}" r="4" fill="#c2384a" stroke="#6a1d28" stroke-width="1.5"/>\n'
    return body


def stump() -> str:
    c = PX / 2
    return (
        f'<circle cx="{c}" cy="{c}" r="40" fill="#7a5532" stroke="{INK}" stroke-width="5"/>\n'
        f'<circle cx="{c}" cy="{c}" r="33" fill="#c9a06a"/>\n'
        f'<circle cx="{c}" cy="{c}" r="24" fill="none" stroke="#a87e4c" stroke-width="2.5"/>\n'
        f'<circle cx="{c}" cy="{c}" r="15" fill="none" stroke="#a87e4c" stroke-width="2.5"/>\n'
        f'<circle cx="{c}" cy="{c}" r="6" fill="#a87e4c"/>\n'
        f'<path d="M{c + 10},{c - 30} L{c + 3},{c - 8}" stroke="#7a5532" stroke-width="3"/>\n'
    )


def flowers(seed: int) -> str:
    rnd = random.Random(seed)
    body = ""
    for _ in range(9):
        x = 18 + rnd.random() * 92
        y = 18 + rnd.random() * 92
        col = rnd.choice(["#e8d44d", "#e46f9a", "#f2f2f2", "#9f7ae0", "#f08a3c"])
        body += f'<circle cx="{x:.1f}" cy="{y:.1f}" r="9" fill="#3f7a32" stroke="#2b5a24" stroke-width="2"/>\n'
        for k in range(5):
            a = 2 * math.pi * k / 5
            body += f'<circle cx="{x + math.cos(a) * 5:.1f}" cy="{y + math.sin(a) * 5:.1f}" r="3.6" fill="{col}"/>\n'
        body += f'<circle cx="{x:.1f}" cy="{y:.1f}" r="2.4" fill="#f5c542"/>\n'
    return body


# ---------------------------------------------------------------- stone


def boulder(seed: int, w: int, base: str = "#8c8a84") -> str:
    rnd = random.Random(seed)
    c = w * PX / 2
    r = c * 0.8
    n = 9
    pts = [(c + math.cos(2 * math.pi * i / n) * r * (0.8 + rnd.random() * 0.25), c + math.sin(2 * math.pi * i / n) * r * (0.8 + rnd.random() * 0.25)) for i in range(n)]
    body = f'<path d="{poly(pts)}" fill="{base}" stroke="{INK}" stroke-width="5" stroke-linejoin="round"/>\n'
    # facets: lighter towards the top left, darker bottom right
    top = (c - r * 0.15, c - r * 0.2)
    for i in range(n):
        p = pts[i]
        q = pts[(i + 1) % n]
        mid_a = math.atan2((p[1] + q[1]) / 2 - c, (p[0] + q[0]) / 2 - c)
        light = -math.cos(mid_a + math.pi / 4)
        col = "#ffffff" if light > 0 else "#000000"
        body += f'<path d="{poly([top, p, q])}" fill="{col}" opacity="{abs(light) * 0.22:.2f}" stroke="#5f5d58" stroke-width="1.5"/>\n'
    return body


def small_rocks(seed: int) -> str:
    rnd = random.Random(seed)
    body = ""
    for _ in range(6):
        x = 22 + rnd.random() * 84
        y = 22 + rnd.random() * 84
        r = 8 + rnd.random() * 10
        body += f'<path d="{blob(x, y, r, 7, 0.35, rnd)}" fill="#8f8b82" stroke="{INK}" stroke-width="3"/>\n'
        body += f'<path d="{blob(x - r * 0.25, y - r * 0.25, r * 0.4, 6, 0.3, rnd)}" fill="#ffffff" opacity="0.18"/>\n'
    return body


def rubble(seed: int) -> str:
    rnd = random.Random(seed)
    body = ""
    for _ in range(14):
        x = 14 + rnd.random() * 100
        y = 14 + rnd.random() * 100
        s = 6 + rnd.random() * 12
        a = rnd.random() * math.pi
        pts = [(x + math.cos(a + k * 2.1 + rnd.random() * 0.4) * s, y + math.sin(a + k * 2.1 + rnd.random() * 0.4) * s) for k in range(3 + rnd.randint(0, 2))]
        body += f'<path d="{poly(pts)}" fill="{rnd.choice(["#9a958b", "#7f7a70", "#a8a296", "#8b6a4a"])}" stroke="{INK}" stroke-width="2.5" stroke-linejoin="round"/>\n'
    return body


def standing_stone() -> str:
    c = PX / 2
    return (
        f'<ellipse cx="{c + 4}" cy="{c + 6}" rx="34" ry="26" fill="#000" opacity="0.25"/>\n'
        f'<path d="M{c - 26},{c - 20} L{c + 18},{c - 30} L{c + 30},{c + 10} L{c + 4},{c + 30} L{c - 30},{c + 16} Z" fill="#7d7a73" stroke="{INK}" stroke-width="5" stroke-linejoin="round"/>\n'
        f'<path d="M{c - 26},{c - 20} L{c + 18},{c - 30} L{c + 2},{c - 2} Z" fill="#ffffff" opacity="0.18"/>\n'
        f'<path d="M{c - 8},{c - 6} q8,6 4,16 M{c + 8},{c - 14} q-4,10 6,16" stroke="#4f5a3a" stroke-width="3" fill="none"/>\n'
    )


# ---------------------------------------------------------------- village


def well() -> str:
    c = PX / 2
    return (
        f'<circle cx="{c}" cy="{c}" r="50" fill="#8f8a80" stroke="{INK}" stroke-width="5"/>\n'
        + "".join(
            f'<path d="M{c + math.cos(a) * 50:.1f},{c + math.sin(a) * 50:.1f} L{c + math.cos(a) * 36:.1f},{c + math.sin(a) * 36:.1f}" stroke="#5f5b54" stroke-width="2.5"/>\n'
            for a in [i * math.pi / 6 for i in range(12)]
        )
        + f'<circle cx="{c}" cy="{c}" r="34" fill="#23527a" stroke="#5f5b54" stroke-width="3"/>\n'
        f'<path d="M{c - 26},{c - 4} q10,-6 20,0 M{c + 2},{c + 12} q10,-6 20,0" stroke="#7fb3d6" stroke-width="2.5" fill="none"/>\n'
        f'<rect x="{c - 56}" y="{c - 7}" width="112" height="14" rx="4" fill="#7a5532" stroke="{INK}" stroke-width="4"/>\n'
        f'<circle cx="{c}" cy="{c}" r="9" fill="#6b4a2a" stroke="{INK}" stroke-width="3"/>\n'
    )


def fence() -> str:
    body = f'<rect x="0" y="54" width="128" height="9" fill="#8a6239" stroke="{INK}" stroke-width="3"/>\n'
    body += f'<rect x="0" y="68" width="128" height="9" fill="#8a6239" stroke="{INK}" stroke-width="3"/>\n'
    for x in (14, 64, 114):
        body += f'<rect x="{x - 8}" y="46" width="16" height="38" rx="3" fill="#6b4a2a" stroke="{INK}" stroke-width="3.5"/>\n'
    return body


def cart() -> str:
    body = f'<rect x="24" y="22" width="190" height="84" rx="6" fill="#9a6d3d" stroke="{INK}" stroke-width="5"/>\n'
    for y in (44, 64, 84):
        body += f'<line x1="28" y1="{y}" x2="210" y2="{y}" stroke="#6e4a26" stroke-width="2.5"/>\n'
    for x in (70, 168):
        body += f'<rect x="{x - 18}" y="8" width="36" height="14" rx="4" fill="#3f2c1a" stroke="{INK}" stroke-width="3"/>\n'
        body += f'<rect x="{x - 18}" y="106" width="36" height="14" rx="4" fill="#3f2c1a" stroke="{INK}" stroke-width="3"/>\n'
    body += f'<path d="M214,52 L250,58 M214,76 L250,70" stroke="#6b4a2a" stroke-width="7" stroke-linecap="round"/>\n'
    body += f'<ellipse cx="120" cy="64" rx="34" ry="18" fill="#c9b07a" stroke="#8a744a" stroke-width="2.5"/>\n'
    return body


def market_stall() -> str:
    w = 2 * PX
    body = f'<rect x="20" y="70" width="{w - 40}" height="120" rx="4" fill="#8a6239" stroke="{INK}" stroke-width="5"/>\n'
    for i, col in enumerate(["#c94c3c", "#5aa04a", "#e3c14e", "#c97c3c"]):
        x = 36 + i * 50
        body += f'<circle cx="{x}" cy="110" r="14" fill="{col}" stroke="{INK}" stroke-width="2.5"/>\n'
        body += f'<rect x="{x - 16}" y="140" width="32" height="26" rx="3" fill="#b08a5a" stroke="{INK}" stroke-width="2.5"/>\n'
    # striped awning along the back
    stripes = ""
    for i in range(8):
        col = "#d9473b" if i % 2 == 0 else "#f3ead7"
        stripes += f'<rect x="{12 + i * 29}" y="10" width="29" height="58" fill="{col}"/>\n'
    body += stripes + f'<rect x="12" y="10" width="232" height="58" rx="4" fill="none" stroke="{INK}" stroke-width="5"/>\n'
    body += "".join(f'<path d="M{12 + i * 29},68 q14.5,12 29,0" fill="{"#d9473b" if i % 2 == 0 else "#f3ead7"}" stroke="{INK}" stroke-width="2.5"/>\n' for i in range(8))
    return body


def haystack(seed: int) -> str:
    rnd = random.Random(seed)
    c = PX / 2
    body = f'<path d="{blob(c, c, 48, 12, 0.12, rnd)}" fill="#d6b45a" stroke="{INK}" stroke-width="5"/>\n'
    for _ in range(40):
        a = rnd.random() * 2 * math.pi
        d = rnd.random() * 40
        x = c + math.cos(a) * d
        y = c + math.sin(a) * d
        b = rnd.random() * math.pi
        body += f'<line x1="{x:.1f}" y1="{y:.1f}" x2="{x + math.cos(b) * 10:.1f}" y2="{y + math.sin(b) * 10:.1f}" stroke="{rnd.choice(["#b8963e", "#ead27e"])}" stroke-width="2"/>\n'
    return body


def log_pile() -> str:
    body = ""
    for row, y in enumerate((34, 64, 94)):
        body += f'<rect x="20" y="{y - 14}" width="216" height="28" rx="14" fill="#7a5532" stroke="{INK}" stroke-width="4"/>\n'
        body += f'<circle cx="{34 if row != 1 else 222}" cy="{y}" r="12" fill="#c9a06a" stroke="{INK}" stroke-width="3"/>\n'
        body += f'<circle cx="{34 if row != 1 else 222}" cy="{y}" r="5" fill="none" stroke="#a87e4c" stroke-width="2"/>\n'
    return body


def tent() -> str:
    w = 2 * PX
    c = w / 2
    return (
        f'<path d="M{c},16 L{w - 16},{w - 30} L16,{w - 30} Z" fill="#c7b089" stroke="{INK}" stroke-width="5" stroke-linejoin="round"/>\n'
        f'<path d="M{c},16 L{w - 16},{w - 30} L{c},{w - 30} Z" fill="#a8916a"/>\n'
        f'<path d="M{c},16 L{c},{w - 30}" stroke="{INK}" stroke-width="3"/>\n'
        f'<path d="M{c - 26},{w - 30} L{c},{w - 90} L{c + 26},{w - 30} Z" fill="#3a2e22" stroke="{INK}" stroke-width="3"/>\n'
        f'<circle cx="{c}" cy="16" r="7" fill="#6b4a2a" stroke="{INK}" stroke-width="3"/>\n'
    )


def signpost() -> str:
    c = PX / 2
    return (
        f'<path d="M{c - 40},{c - 26} L{c + 30},{c - 26} L{c + 44},{c - 14} L{c + 30},{c - 2} L{c - 40},{c - 2} Z" fill="#a8743f" stroke="{INK}" stroke-width="4" stroke-linejoin="round"/>\n'
        f'<path d="M{c + 40},{c + 8} L{c - 30},{c + 8} L{c - 44},{c + 20} L{c - 30},{c + 32} L{c + 40},{c + 32} Z" fill="#96652f" stroke="{INK}" stroke-width="4" stroke-linejoin="round"/>\n'
        f'<circle cx="{c}" cy="{c + 3}" r="9" fill="#5a3d22" stroke="{INK}" stroke-width="3"/>\n'
    )


def statue() -> str:
    c = PX / 2
    return (
        f'<rect x="{c - 46}" y="{c - 46}" width="92" height="92" rx="6" fill="#9b978e" stroke="{INK}" stroke-width="5"/>\n'
        f'<rect x="{c - 36}" y="{c - 36}" width="72" height="72" rx="4" fill="#b3afa6" stroke="#6f6b63" stroke-width="2"/>\n'
        f'<circle cx="{c}" cy="{c - 4}" r="20" fill="#d4d0c7" stroke="{INK}" stroke-width="4"/>\n'
        f'<path d="M{c - 26},{c + 14} q26,-16 52,0 l-6,12 q-20,-10 -40,0 Z" fill="#d4d0c7" stroke="{INK}" stroke-width="3.5"/>\n'
    )


def fountain() -> str:
    c = PX
    return (
        f'<circle cx="{c}" cy="{c}" r="110" fill="#9b978e" stroke="{INK}" stroke-width="5"/>\n'
        f'<circle cx="{c}" cy="{c}" r="94" fill="#3f7fae" stroke="#6f6b63" stroke-width="3"/>\n'
        + "".join(f'<path d="M{c - 60 + i * 30},{c + (i % 2) * 30 - 30} q12,-8 24,0" stroke="#a6d0ea" stroke-width="3" fill="none"/>\n' for i in range(5))
        + f'<circle cx="{c}" cy="{c}" r="34" fill="#9b978e" stroke="{INK}" stroke-width="4"/>\n'
        f'<circle cx="{c}" cy="{c}" r="22" fill="#5d9ac4" stroke="#6f6b63" stroke-width="2"/>\n'
        f'<circle cx="{c}" cy="{c}" r="8" fill="#e8f4fb"/>\n'
    )


def anvil() -> str:
    c = PX / 2
    return (
        f'<rect x="{c - 30}" y="{c - 30}" width="60" height="60" rx="6" fill="#6b4a2a" stroke="{INK}" stroke-width="4"/>\n'
        f'<path d="M{c - 44},{c - 14} L{c + 22},{c - 14} Q{c + 46},{c - 12} {c + 50},{c} Q{c + 46},{c + 12} {c + 22},{c + 14} L{c - 44},{c + 14} Z" fill="#5c6066" stroke="{INK}" stroke-width="4" stroke-linejoin="round"/>\n'
        f'<rect x="{c - 40}" y="{c - 10}" width="56" height="8" rx="2" fill="#8a8f96"/>\n'
    )


def sacks(seed: int) -> str:
    rnd = random.Random(seed)
    body = ""
    for x, y in ((44, 48), (84, 54), (62, 86)):
        body += f'<path d="{blob(x, y, 24, 9, 0.18, rnd)}" fill="#c4a574" stroke="{INK}" stroke-width="4"/>\n'
        body += f'<path d="M{x - 6},{y - 16} q6,6 12,0" stroke="#8a6c40" stroke-width="3" fill="none"/>\n'
    return body


def rowboat() -> str:
    return (
        f'<path d="M14,64 Q60,12 200,22 Q246,40 246,64 Q246,88 200,106 Q60,116 14,64 Z" fill="#8a5a2e" stroke="{INK}" stroke-width="5" stroke-linejoin="round"/>\n'
        f'<path d="M30,64 Q70,28 196,34 Q230,48 230,64 Q230,80 196,94 Q70,100 30,64 Z" fill="#b5834c"/>\n'
        + "".join(f'<rect x="{x}" y="34" width="12" height="60" rx="2" fill="#7a5532" stroke="{INK}" stroke-width="2.5"/>\n' for x in (90, 150))
        + f'<line x1="120" y1="20" x2="120" y2="-4" stroke="#6b4a2a" stroke-width="5"/>\n'
    )


def lamp_post() -> str:
    c = PX / 2
    return (
        f'<circle cx="{c}" cy="{c}" r="40" fill="#f5d77a" opacity="0.25"/>\n'
        f'<rect x="{c - 14}" y="{c - 14}" width="28" height="28" rx="4" fill="#3a3a3e" stroke="{INK}" stroke-width="4"/>\n'
        f'<rect x="{c - 8}" y="{c - 8}" width="16" height="16" rx="2" fill="#ffe08a"/>\n'
    )


PROPS = {
    # id: (w, h, svg body)
    "tree-pine": (2, 2, lambda: pine(11)),
    "tree-autumn": (2, 2, lambda: canopy(2, ["#a8562a", "#c9732e", "#d9a03a", "#b4462a"], 12)),
    "tree-dead": (2, 2, lambda: dead_tree(13)),
    "tree-small": (1, 1, lambda: canopy(1, ["#3f6f2e", "#4f8a38", "#5a9640"], 14, 5)),
    "bush": (1, 1, lambda: bush(15)),
    "stump": (1, 1, stump),
    "flowers": (1, 1, lambda: flowers(16)),
    "boulder": (2, 2, lambda: boulder(21, 2)),
    "rocks-small": (1, 1, lambda: small_rocks(22)),
    "rubble": (1, 1, lambda: rubble(23)),
    "standing-stone": (1, 1, standing_stone),
    "well": (1, 1, well),
    "fence": (1, 1, fence),
    "cart": (2, 1, cart),
    "market-stall": (2, 2, market_stall),
    "haystack": (1, 1, lambda: haystack(31)),
    "log-pile": (2, 1, log_pile),
    "tent": (2, 2, tent),
    "signpost": (1, 1, signpost),
    "statue": (1, 1, statue),
    "fountain": (2, 2, fountain),
    "anvil": (1, 1, anvil),
    "sacks": (1, 1, lambda: sacks(32)),
    "rowboat": (2, 1, rowboat),
    "lamp-post": (1, 1, lamp_post),
}


def main() -> None:
    (OUT / "src").mkdir(parents=True, exist_ok=True)
    for name, (w, h, draw) in PROPS.items():
        text = svg(w, h, draw())
        src = OUT / "src" / f"{name}.svg"
        src.write_text(text, encoding="utf-8")
        subprocess.run(["rsvg-convert", "-w", str(w * PX), "-h", str(h * PX), "-o", str(OUT / f"{name}.png"), str(src)], check=True)
        print("wrote", name)


if __name__ == "__main__":
    main()
