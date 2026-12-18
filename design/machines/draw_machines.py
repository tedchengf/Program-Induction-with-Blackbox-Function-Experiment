"""Machines 13-19, drawn to match the twelve originals (src/Machines, 1-A.png ... 12-R.png;
the site's copies are public/img/M1_a.png ...). Two blocks and the practice need more than
twelve machines.

Same canvas (1056 x 704), ring, shaft, number and colours as the originals; only the inside
of the ring differs. Writes M13_a.svg ... M19_r.svg here ("a" active, orange; "r" idle,
blue). The PNGs are these, rendered by a browser at the same size with a transparent
background, saved twice: src/Machines/13-A.png (the originals' names, 144 dpi) and
public/img/M13_a.png (what the site loads).

Run:  python3 design/machines/draw_machines.py
"""
import math
from pathlib import Path

HERE = Path(__file__).resolve().parent
CX, CY, R = 354, 352, 224
INK, NUM = "#16202f", "#5e5e5e"
COLOR = {"a": "#e17a2f", "r": "#73bff9"}


def at(r, deg):
    a = math.radians(deg)
    return CX + r * math.cos(a), CY - r * math.sin(a)


def line(p, q, w=3):
    return f'<line x1="{p[0]:.1f}" y1="{p[1]:.1f}" x2="{q[0]:.1f}" y2="{q[1]:.1f}" stroke="#000" stroke-width="{w}"/>'


def circle(p, r, w=4, fill="none", stroke=INK):
    return f'<circle cx="{p[0]:.1f}" cy="{p[1]:.1f}" r="{r}" fill="{fill}" stroke="{stroke}" stroke-width="{w}"/>'


def poly(pts, w=3, fill="none", stroke="#000"):
    return f'<polygon points="{" ".join(f"{x:.1f},{y:.1f}" for x, y in pts)}" fill="{fill}" stroke="{stroke}" stroke-width="{w}" stroke-linejoin="miter"/>'


def ngon(n, r, turn=0):
    return [at(r, turn + 360 * k / n) for k in range(n)]


def spear(r, deg, long=30, wide=12):
    """A four-pointed accent on a ray, at distance r from the centre."""
    (x, y), a = at(r, deg), math.radians(deg)
    ux, uy = math.cos(a), -math.sin(a)
    return [(x + long * ux, y + long * uy), (x - wide * uy, y + wide * ux), (x - long * ux, y - long * uy), (x + wide * uy, y - wide * ux)]


def wedge(r, deg, size=26):
    """A triangle on a ray, pointing outwards."""
    return [at(r + size, deg)] + [(at(r - size / 2, deg)[0] + s * size * math.sin(math.radians(deg)),
                                   at(r - size / 2, deg)[1] + s * size * math.cos(math.radians(deg))) for s in (1, -1)]


def arc(r, a1, a2, w=3, p=None):
    """An arc of radius r from angle a1 to a2 (counter-clockwise), around p (default: the centre)."""
    cx, cy = p or (CX, CY)
    x1, y1 = cx + r * math.cos(math.radians(a1)), cy - r * math.sin(math.radians(a1))
    x2, y2 = cx + r * math.cos(math.radians(a2)), cy - r * math.sin(math.radians(a2))
    big = 1 if (a2 - a1) % 360 > 180 else 0
    return f'<path d="M {x1:.1f} {y1:.1f} A {r} {r} 0 {big} 0 {x2:.1f} {y2:.1f}" fill="none" stroke="#000" stroke-width="{w}"/>'


def rect(x0, y0, x1, y1, w=3, fill="none", stroke="#000"):
    """A rectangle in coordinates relative to the centre (y up)."""
    return poly([(CX + x0, CY - y0), (CX + x1, CY - y0), (CX + x1, CY - y1), (CX + x0, CY - y1)], w, fill, stroke)


def cog(n, r_in, r_out, tooth):
    """A cog outline: n teeth of angular width `tooth`, one centred on the shaft (0 degrees)."""
    pts = []
    for k in range(n):
        t = 360 * k / n
        pts += [at(r_in, t - tooth / 2 - 4), at(r_out, t - tooth / 2), at(r_out, t + tooth / 2), at(r_in, t + tooth / 2 + 4)]
    return pts


# Every machine is a mirror image top to bottom across the shaft (user, 2026-12-17), as nine of
# the twelve originals are: every angle used comes with its mirror (d and -d).
def inside(n, c):
    """What is inside the ring: (shapes under the shaft, the outline the element sits in, its right edge)."""
    if n == 13:  # an octagon in an eight-pointed star; beads, a thin ring, wedges top and bottom
        s = [poly(ngon(4, R, 22.5)), poly(ngon(4, R, 67.5)), circle((CX, CY), 132, 3)]
        s += [circle(at(132, d), 14, 3, c, "#000") for d in (45, 135, 225, 315)]
        s += [poly(wedge(190, d, 22), 3, c) for d in (90, 270)] + [poly(spear(132, 180, 24, 10), 3, c)]
        return s, poly(ngon(8, 104, 22.5), 6, "none", c), 96
    if n == 14:  # a circle, three spears on an inner ring (the user: "perfect"; left as drawn)
        s = [circle((CX, CY), 168)] + [line(at(168, d), at(R, d)) for d in range(30, 390, 60)]
        s += [poly(spear(166, d, 34, 14), 3.5, c) for d in (90, 210, 330)]
        return s, circle((CX, CY), 98, 6, "none", c), 98
    if n == 15:  # a six-tooth cog in a nut (a hexagon whose sides span the ring), spokes between
        s = [poly(ngon(6, R, 30)), circle((CX, CY), 160, 3)]
        s += [line(at(118, d), at(160, d)) for d in (30, 90, 150, 210, 270, 330)]
        s += [poly(wedge(196, d, 20), 3, c) for d in (90, 270)]
        s += [poly(spear(180, 180, 22, 11), 3, c)] + [circle(at(186, d), 10, 3, c, "#000") for d in (135, 225)]
        s += [circle(at(186, d), 7, 3, "none", "#000") for d in (45, 315)]
        return s, poly(cog(6, 96, 120, 26), 6, "none", c), 120 * math.cos(math.radians(13))
    if n == 16:  # a square in a boxed housing, rails that run out through the ring, bolts
        s = [rect(-114, 114, 114, -114)]  # the box around the square
        s += [line((CX + x, CY - 238), (CX + x, CY + 238)) for x in (-136, 136)]  # rails
        s += [rect(-158, 238, 158, 226, 3), rect(-158, -226, 158, -238, 3)]  # end plates
        s += [line((CX - 136, CY + y), (CX + 136, CY + y)) for y in (-196, -164, 164, 196)]  # rungs
        s += [rect(x - 7, y + 7, x + 7, y - 7, 2.5, c) for x in (-114, 114) for y in (-114, 114)]  # bolts
        s += [poly(spear(180, d, 14, 9), 3, c) for d in (90, 270)]
        s += [line((CX - 200, CY + y), (CX - 150, CY + y), 3) for y in (-24, 0, 24)]  # vents on the left
        s += [poly(wedge(206, 180, 16), 3, c)]
        return s, rect(-92, 92, 92, -92, 6, "none", c), 92
    if n == 17:  # a hexagon in a six-pointed web; a different solid on each pair of rays
        s = [poly(ngon(3, R, 0)), poly(ngon(3, R, 180)), circle((CX, CY), 186, 3)]
        s += [circle(at(186, d), 15, 3, c, "#000") for d in (30, 330)]
        s += [poly(spear(186, d, 26, 12), 3, c) for d in (90, 270)]
        s += [poly(wedge(186, d, 18), 3, c) for d in (150, 210)]
        x, y = at(186, 180)
        s += [rect(x - CX - 11, CY - y + 11, x - CX + 11, CY - y - 11, 3, c)]  # a square at the back
        return s, poly(ngon(6, 104, 0), 6, "none", c), 104
    if n == 19:  # a cross in an inner ring, a diamond behind it, arcs outside on the left
        w, a = 54, 112  # the arms' half width and length
        cross = [(w, a), (w, w), (a, w), (a, -w), (w, -w), (w, -a), (-w, -a), (-w, -w), (-a, -w), (-a, w), (-w, w), (-w, a)]
        s = [poly(ngon(4, R, 0)), circle((CX, CY), 176, 3)] + [line(at(176, d), at(R, d)) for d in (90, 270)]
        s += [poly(spear(176, d, 30, 12), 3.5, c) for d in (45, 135, 225, 315)]
        s += [arc(248, 140, 220, 3), arc(266, 152, 208, 3)] + [circle(at(248, d), 8, 3, c, "#000") for d in (140, 220)]
        s += [poly(wedge(266 - 14, 180, 16), 3, c)]
        s += [poly(wedge(200, d, 14), 3, c) for d in (90, 270)]
        return s, poly([(CX + x, CY - y) for x, y in cross], 6, "none", c), a
    s = [line(at(112, d), at(R, d)) for d in range(0, 360, 45)]  # 18: a wheel with eight spokes
    s += [circle((CX, CY), 190, 3)] + [poly(wedge(150, d, 26), 3, c) for d in (45, 135, 225, 315)]
    return s + [circle(at(190, d), 11, 3, c, "#000") for d in (90, 270)], circle((CX, CY), 104, 6, "none", c), 104


def svg(n, state):
    c = COLOR[state]
    under, frame, edge = inside(n, c)
    shaft = [line((CX + edge + 3, CY), (1054, CY), 6), line((840, 340), (840, 366), 4), line((852, 340), (852, 366), 4),
             poly([(748, 318), (759, 352), (748, 386), (737, 352)], 4, c)]
    half = 52 if n < 10 else 76
    number = [f'<text x="748" y="490" text-anchor="middle" font-family="Times New Roman, Times, serif" font-size="98" fill="{NUM}">{n}</text>'] \
        + [circle((748 + s * half, 465), 6, 0, NUM, "none") for s in (-1, 1)]
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="1056" height="704" viewBox="0 0 1056 704">'
            + "".join([circle((CX, CY), R, 5.5), *under, *shaft, frame, *number]) + "</svg>\n")


if __name__ == "__main__":
    for n in range(13, 20):
        for state in "ar":
            (HERE / f"M{n}_{state}.svg").write_text(svg(n, state))
    print("wrote 14 files in", HERE)
