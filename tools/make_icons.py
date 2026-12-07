#!/usr/bin/env python3
"""Generate IXL Inject PNG icons using only the Python standard library."""
import os
import struct
import zlib

OUT_DIR = os.path.join(os.path.dirname(__file__), "..", "extension", "icons")
SIZES = [16, 32, 48, 64, 128, 256]

BLUE = (37, 99, 235, 255)      # #2563eb
WHITE = (255, 255, 255, 255)


def rounded_rect_mask(x, y, w, h, radius):
    """1 inside a rounded rectangle, 0 outside."""
    if radius <= x < w - radius or radius <= y < h - radius:
        return 1
    cx = radius if x < radius else w - radius - 1
    cy = radius if y < radius else h - radius - 1
    return 1 if (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2 else 0


def render(size):
    radius = max(2, round(size * 0.22))
    px = [[(0, 0, 0, 0) for _ in range(size)] for _ in range(size)]

    # white "i": dot (circle at upper third) + bar (rounded, lower part)
    dot_cx = size / 2
    dot_cy = size * 0.30
    dot_r = size * 0.115
    bar_w = size * 0.16
    bar_h = size * 0.34
    bar_top = size * 0.47
    bar_radius = bar_w / 2

    for y in range(size):
        for x in range(size):
            if not rounded_rect_mask(x, y, size, size, radius):
                continue
            color = BLUE
            # dot
            if (x + 0.5 - dot_cx) ** 2 + (y + 0.5 - dot_cy) ** 2 <= dot_r ** 2:
                color = WHITE
            # bar
            elif (bar_top <= y < bar_top + bar_h
                  and abs(x + 0.5 - size / 2) <= bar_w / 2):
                # round the bar ends
                near_top = y < bar_top + bar_radius
                near_bottom = y > bar_top + bar_h - bar_radius
                if not (near_top or near_bottom):
                    color = WHITE
                else:
                    edge_y = (bar_top + bar_radius if near_top
                              else bar_top + bar_h - bar_radius)
                    if (x + 0.5 - size / 2) ** 2 + (y + 0.5 - edge_y) ** 2 <= bar_radius ** 2:
                        color = WHITE
            px[y][x] = color
    return px


def write_png(path, pixels):
    size = len(pixels)
    raw = bytearray()
    for row in pixels:
        raw.append(0)  # filter type 0 (None)
        for (r, g, b, a) in row:
            raw.extend((r, g, b, a))

    def chunk(tag, data):
        out = struct.pack(">I", len(data)) + tag + data
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return out + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    png = (b"\x89PNG\r\n\x1a\n"
           + chunk(b"IHDR", ihdr)
           + chunk(b"IDAT", zlib.compress(bytes(raw), 9))
           + chunk(b"IEND", b""))
    with open(path, "wb") as f:
        f.write(png)


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    for size in SIZES:
        path = os.path.join(OUT_DIR, f"icon-{size}.png")
        write_png(path, render(size))
        print(f"wrote {path} ({size}x{size})")


if __name__ == "__main__":
    main()
