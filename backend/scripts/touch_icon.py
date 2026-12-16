"""Draw the logo (docs/design/brand/logo.svg) as the home-screen icon, on the app's background. Standard library only.

    cd backend; uv run python -m scripts.touch_icon

Run again if the logo changes, after updating SHAPES to match it.
"""

import math
import struct
import zlib
from itertools import pairwise
from pathlib import Path

OUT = Path(__file__).resolve().parents[2] / "frontend" / "public" / "apple-touch-icon.png"
PAD = 8  # margin around the 64 x 64 logo, in its own units
SAMPLES = 3  # per pixel and axis, for smooth edges
BG, THREAD, WINE, GOLD = (0x1A, 0x1C, 0x2C), (0xEF, 0x7D, 0x57), (0xB1, 0x3E, 0x53), (0xFF, 0xCD, 0x75)


def curve(a, c, b, steps=12):
    """A quadratic Bezier (SVG's Q) as a polyline."""
    return [
        tuple((1 - t) ** 2 * p + 2 * t * (1 - t) * q + t * t * r for p, q, r in zip(a, c, b))
        for t in (i / steps for i in range(steps + 1))
    ]


SHAPES = [  # (colour, radius or half stroke width, points), in the SVG's paint order
    (THREAD, 10, [(15, 49)]),
    (WINE, 0.9, curve((8, 45), (15, 40), (22, 46))),
    (WINE, 0.9, curve((7, 51), (15, 46), (24, 52))),
    (WINE, 0.9, curve((10, 56), (16, 52), (22, 57))),
    (THREAD, 2.5, [(22, 44), (32, 9), (51, 55)]),
    (THREAD, 2.5, curve((25, 38), (34, 30), (44, 39))),
    (GOLD, 3.2, [(32, 9)]),
]


def _distance(x, y, points):
    best = math.dist((x, y), points[0])
    for (ax, ay), (bx, by) in pairwise(points):
        dx, dy = bx - ax, by - ay
        t = max(0, min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)))
        best = min(best, math.hypot(x - ax - t * dx, y - ay - t * dy))
    return best


def _colour(x, y):
    return next((c for c, r, points in reversed(SHAPES) if _distance(x, y, points) <= r), BG)


def png(size: int = 180) -> bytes:
    unit = (64 + 2 * PAD) / (size * SAMPLES)
    raw = bytearray()
    for py in range(size):
        raw.append(0)  # PNG row filter: none
        for px in range(size):
            hits = [
                _colour((px * SAMPLES + i + 0.5) * unit - PAD, (py * SAMPLES + j + 0.5) * unit - PAD)
                for i in range(SAMPLES) for j in range(SAMPLES)
            ]
            raw += bytes(round(sum(channel) / len(hits)) for channel in zip(*hits))

    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))

    header = struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)  # 8-bit RGB
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b"")


if __name__ == "__main__":
    OUT.write_bytes(png())
    print(f"Wrote {OUT}")
