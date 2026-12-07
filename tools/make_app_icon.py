#!/usr/bin/env python3
"""Generate app icons for both platforms with the stdlib only.

Design: full-bleed #2563eb blue square with a white "i". iOS/macOS apply the
corner mask themselves, so every PNG is opaque RGB (App Store rejects icons
with an alpha channel).

Outputs:
  app/Assets.xcassets/AppIcon.appiconset/icon-1024.png
      iOS single-size 1024 icon. actool derives every required size
      (including 120pt iPhone and 152pt iPad) and emits CFBundleIconName.
  app/AppIcon.icns
      macOS classic icon set, built via iconutil from a temporary .iconset.
      Xcode 27's actool treats legacy mac appiconsets as 3D icon stacks and
      emits "unassigned child" warnings, so macOS keeps the .icns path with
      CFBundleIconFile instead of an asset catalog.
"""
import os
import shutil
import struct
import subprocess
import tempfile
import zlib

SIZE = 1024
BLUE = (37, 99, 235)   # #2563eb
WHITE = (255, 255, 255)

APP_DIR = os.path.join(os.path.dirname(__file__), "..", "app")
IOS_PNG = os.path.join(
    APP_DIR, "Assets.xcassets", "AppIcon.appiconset", "icon-1024.png"
)
MAC_ICNS = os.path.join(APP_DIR, "AppIcon.icns")

# (point size, scale) -> physical pixels for a classic macOS .iconset
MAC_SLOTS = [
    ("16", "16x16", 16), ("32", "16x16@2x", 32),
    ("32", "32x32", 32), ("64", "32x32@2x", 64),
    ("128", "128x128", 128), ("256", "128x128@2x", 256),
    ("256", "256x256", 256), ("512", "256x256@2x", 512),
    ("512", "512x512", 512), ("1024", "512x512@2x", 1024),
]


def render(size):
    """Opaque RGB rows: blue background with a white 'i' (dot + rounded bar)."""
    dot_cx = size / 2
    dot_cy = size * 0.30
    dot_r = size * 0.115
    bar_w = size * 0.16
    bar_h = size * 0.34
    bar_top = size * 0.47
    bar_radius = bar_w / 2

    rows = []
    for y in range(size):
        row = bytearray()
        for x in range(size):
            color = BLUE
            if (x + 0.5 - dot_cx) ** 2 + (y + 0.5 - dot_cy) ** 2 <= dot_r ** 2:
                color = WHITE
            elif bar_top <= y < bar_top + bar_h and abs(x + 0.5 - size / 2) <= bar_w / 2:
                near_top = y < bar_top + bar_radius
                near_bottom = y > bar_top + bar_h - bar_radius
                if not (near_top or near_bottom):
                    color = WHITE
                else:
                    edge_y = bar_top + bar_radius if near_top else bar_top + bar_h - bar_radius
                    if (x + 0.5 - size / 2) ** 2 + (y + 0.5 - edge_y) ** 2 <= bar_radius ** 2:
                        color = WHITE
            row.extend(color)
        rows.append(bytes(row))
    return rows


def write_png(path, rows, size):
    def chunk(tag, data):
        out = struct.pack(">I", len(data)) + tag + data
        return out + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)  # RGB, no alpha
    raw = bytearray()
    for row in rows:
        raw.append(0)
        raw.extend(row)
    png = (b"\x89PNG\r\n\x1a\n"
           + chunk(b"IHDR", ihdr)
           + chunk(b"IDAT", zlib.compress(bytes(raw), 9))
           + chunk(b"IEND", b""))
    with open(path, "wb") as f:
        f.write(png)


def downscale(master, size):
    """Nearest-neighbour sample of the 1024 master rows to `size` x `size`."""
    out = []
    for y in range(size):
        sy = int((y + 0.5) * SIZE / size)
        row = bytearray()
        for x in range(size):
            sx = int((x + 0.5) * SIZE / size)
            row.extend(master[sy][sx * 3:sx * 3 + 3])
        out.append(bytes(row))
    return out


def main():
    master = render(SIZE)

    os.makedirs(os.path.dirname(IOS_PNG), exist_ok=True)
    write_png(IOS_PNG, master, SIZE)
    print(f"wrote {IOS_PNG} ({SIZE}x{SIZE}, RGB)")

    with tempfile.TemporaryDirectory(prefix="ixl-iconset-") as tmp:
        iconset = os.path.join(tmp, "AppIcon.iconset")
        os.makedirs(iconset)
        for _point, label, px in MAC_SLOTS:
            path = os.path.join(iconset, f"icon_{label}.png")
            write_png(path, master if px == SIZE else downscale(master, px), px)
        subprocess.run(["iconutil", "-c", "icns", "-o",
                        os.path.abspath(MAC_ICNS), iconset], check=True)
    print(f"wrote {MAC_ICNS}")


if __name__ == "__main__":
    main()
