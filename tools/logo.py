"""Draws the logo: nine lines of one wave, each a little later, calmer and dimmer than the one before.

    .venv\\Scripts\\python tools\\logo.py
"""
from math import pi, sin
from pathlib import Path

UI = Path(__file__).resolve().parent.parent / "continuum" / "ui"


def line(k, wide, high):
    """k: 0 for the first and brightest line, 1 for the last."""
    points = []
    for i in range(97):
        u = i / 96
        y = (29.5 - 16.5 * k) * sin(pi * u) * sin(2 * pi * 1.18 * (u - .56 - .275 * k))
        points.append(f"{u * wide:.1f} {y * high:.1f}")
    return "M" + "L".join(points)


def lines(count, wide, high, stroke, dim):
    return "".join(f'<path d="{line(k / (count - 1), wide, high)}" stroke-width="{stroke}" opacity="{1 - dim * k / (count - 1):.2f}"/>' for k in range(count))


STYLE = 'fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round"'
(UI / "wave.svg").write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -32 292 58"><g {STYLE}>{lines(9, 288, 1, .8, .62)}</g></svg>\n', encoding="utf-8")
(UI / "icon.svg").write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="13"/>'
                             f'<g transform="translate(6 34)" {STYLE}>{lines(4, 52, .72, 2.4, .6)}</g></svg>\n', encoding="utf-8")
