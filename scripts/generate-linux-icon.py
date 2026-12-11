#!/usr/bin/env python3
"""Generate the Linux/Electron icon without third-party Python packages."""

from pathlib import Path
import binascii
import struct
import zlib

SIZE = 512
ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "build" / "icon.png"


def chunk(kind: bytes, data: bytes) -> bytes:
    return (
        struct.pack(">I", len(data))
        + kind
        + data
        + struct.pack(">I", binascii.crc32(kind + data) & 0xFFFFFFFF)
    )


def rounded_rect(x: float, y: float) -> bool:
    left, top, right, bottom, radius = 16.0, 16.0, 496.0, 496.0, 112.0
    qx = abs(x - (left + right) / 2) - (right - left) / 2 + radius
    qy = abs(y - (top + bottom) / 2) - (bottom - top) / 2 + radius
    return (
        max(qx, 0.0) ** 2 + max(qy, 0.0) ** 2 <= radius**2
        and left <= x <= right
        and top <= y <= bottom
    )


def gradient(t: float) -> tuple[int, int, int]:
    t = max(0.0, min(1.0, t))
    start = (0x38, 0xBD, 0xF8)
    end = (0x63, 0x66, 0xF1)
    return tuple(round(a + (b - a) * t) for a, b in zip(start, end))


def pixel(x: float, y: float) -> tuple[int, int, int, int]:
    if not rounded_rect(x, y):
        return (0, 0, 0, 0)

    bars = ((144, 192, 368), (232, 280, 368), (320, 368, 288))
    for top, bottom, right in bars:
        if 144 <= x <= right and top <= y <= bottom:
            return (*gradient((x - 144) / (right - 144)), 255)

    if (x - 376) ** 2 + (y - 368) ** 2 <= 40**2:
        return (0x22, 0xD3, 0xEE, 255)

    return (0x0B, 0x0E, 0x1A, 255)


def main() -> None:
    rows = bytearray()
    for y in range(SIZE):
        rows.append(0)
        for x in range(SIZE):
            rows.extend(pixel(x + 0.5, y + 0.5))

    header = struct.pack(">IIBBBBB", SIZE, SIZE, 8, 6, 0, 0, 0)
    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(bytes(rows), 9))
        + chunk(b"IEND", b"")
    )
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_bytes(png)
    print(f"Generated {OUTPUT}")


if __name__ == "__main__":
    main()
