"""Generate the GPay Analyser app icons without external image libraries.

Produces PNGs for Tauri (32, 128, 256, 512) plus a Windows .ico. The mark is a
gradient rounded square with an ascending trend line, which reads well at small
sizes and contains no text (generated text renders poorly at 32px).

Run: python tools/make_icons.py
"""
from __future__ import annotations

import math
import struct
import zlib
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "desktop" / "src-tauri" / "icons"
OUT.mkdir(parents=True, exist_ok=True)

START = (99, 102, 241)   # indigo
END = (139, 92, 246)     # violet


def png_bytes(size: int) -> bytes:
    radius = size * 0.235
    raw = bytearray()

    def rounded_alpha(x: float, y: float) -> float:
        # Signed distance to a rounded square, antialiased over one pixel.
        cx = min(max(x, radius), size - radius)
        cy = min(max(y, radius), size - radius)
        dx, dy = x - cx, y - cy
        dist = math.hypot(dx, dy)
        coverage = radius - dist
        if x < radius and y < radius or x > size - radius and y < radius \
                or x < radius and y > size - radius or x > size - radius and y > size - radius:
            return max(0.0, min(1.0, coverage + 0.5))
        return 1.0

    # Trend line geometry (fractions of the icon size).
    points = [(0.24, 0.66), (0.42, 0.50), (0.55, 0.60), (0.76, 0.33)]
    stroke = size * 0.058

    def distance_to_segment(px, py, ax, ay, bx, by):
        vx, vy = bx - ax, by - ay
        wx, wy = px - ax, py - ay
        length_sq = vx * vx + vy * vy
        t = 0.0 if length_sq == 0 else max(0.0, min(1.0, (wx * vx + wy * vy) / length_sq))
        cx, cy = ax + t * vx, ay + t * vy
        return math.hypot(px - cx, py - cy)

    segments = [
        (points[i][0] * size, points[i][1] * size,
         points[i + 1][0] * size, points[i + 1][1] * size)
        for i in range(len(points) - 1)
    ]
    tip = (points[-1][0] * size, points[-1][1] * size)

    for y in range(size):
        raw.append(0)  # PNG filter: none
        for x in range(size):
            alpha = rounded_alpha(x + 0.5, y + 0.5)
            if alpha <= 0:
                raw.extend((0, 0, 0, 0))
                continue

            t = (x + y) / (2 * size)
            r = int(START[0] + (END[0] - START[0]) * t)
            g = int(START[1] + (END[1] - START[1]) * t)
            b = int(START[2] + (END[2] - START[2]) * t)

            # Subtle inner glow from the top-left.
            glow = max(0.0, 1.0 - math.hypot(x, y) / size) * 0.22
            r = min(255, int(r + (255 - r) * glow))
            g = min(255, int(g + (255 - g) * glow))
            b = min(255, int(b + (255 - b) * glow))

            glyph = 0.0
            for ax, ay, bx, by in segments:
                dist = distance_to_segment(x + 0.5, y + 0.5, ax, ay, bx, by)
                glyph = max(glyph, max(0.0, min(1.0, stroke / 2 - dist + 0.5)))
            # End dot.
            dot = max(0.0, min(1.0, stroke * 0.95 - math.hypot(x - tip[0], y - tip[1]) + 0.5))
            glyph = max(glyph, dot)

            if glyph > 0:
                r = int(r + (255 - r) * glyph)
                g = int(g + (255 - g) * glyph)
                b = int(b + (255 - b) * glyph)

            raw.extend((r, g, b, int(alpha * 255)))

    width = height = size
    signature = b"\x89PNG\r\n\x1a\n"
    ihdr = struct.pack("!IIBBBBB", width, height, 8, 6, 0, 0, 0)
    return (
        signature
        + _chunk(b"IHDR", ihdr)
        + _chunk(b"IDAT", zlib.compress(bytes(raw), 9))
        + _chunk(b"IEND", b"")
    )


def _chunk(tag: bytes, payload: bytes) -> bytes:
    return (
        struct.pack("!I", len(payload))
        + tag
        + payload
        + struct.pack("!I", zlib.crc32(tag + payload) & 0xFFFFFFFF)
    )


def ico_bytes(png: bytes, size: int) -> bytes:
    header = struct.pack("<HHH", 0, 1, 1)
    entry = struct.pack(
        "<BBBBHHII",
        0 if size >= 256 else size,
        0 if size >= 256 else size,
        0,
        0,
        1,
        32,
        len(png),
        6 + 16,
    )
    return header + entry + png


def main() -> None:
    for size, name in [(32, "32x32.png"), (128, "128x128.png"), (256, "256x256.png"), (512, "icon.png")]:
        (OUT / name).write_bytes(png_bytes(size))
        print(f"wrote {OUT / name}")

    icon_256 = png_bytes(256)
    (OUT / "128x128@2x.png").write_bytes(png_bytes(256))
    (OUT / "icon.ico").write_bytes(ico_bytes(icon_256, 256))
    print(f"wrote {OUT / 'icon.ico'}")


if __name__ == "__main__":
    main()
