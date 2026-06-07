#!/usr/bin/env python3
"""Genera los iconos de la extension (16/48/128 px) sin dependencias externas.

Dibuja un cuadrado redondeado con degradado indigo y un motivo de "vecinos
similares" (un nodo central con un anillo y tres satelites). Renderiza a 384 px
y reduce por bloques enteros (3x, 8x, 24x) para obtener bordes suaves.

Helper de build, no se carga en el navegador. Solo usa la stdlib.
"""
import struct
import zlib
import math

MASTER = 384  # divisible por 128 (3), 48 (8) y 16 (24)


def lerp(a, b, t):
    return a + (b - a) * t


def mix(c1, c2, t):
    return tuple(int(round(lerp(c1[i], c2[i], t))) for i in range(3))


def rounded_rect_inside(x, y, w, h, r):
    """True si (x, y) cae dentro de un rect redondeado de radio r."""
    cx = min(max(x, r), w - r)
    cy = min(max(y, r), h - r)
    dx = x - cx
    dy = y - cy
    return dx * dx + dy * dy <= r * r


def render_master():
    s = MASTER
    top = (0x70, 0x6B, 0xF5)     # indigo claro
    bot = (0x4F, 0x46, 0xE5)     # indigo profundo
    ink = (0xFF, 0xFF, 0xFF)     # blanco del motivo
    radius = s * 0.22

    px = bytearray(s * s * 4)
    cx, cy = s / 2, s / 2
    ring_r = s * 0.30
    ring_w = s * 0.045
    core_r = s * 0.085
    sat_r = s * 0.052
    # tres satelites sobre el anillo (arriba-dcha, abajo-dcha, izquierda)
    sats = []
    for deg in (-35, 60, 175):
        a = math.radians(deg)
        sats.append((cx + ring_r * math.cos(a), cy + ring_r * math.sin(a)))

    for y in range(s):
        gt = y / (s - 1)
        bg = mix(top, bot, gt)
        for x in range(s):
            i = (y * s + x) * 4
            if not rounded_rect_inside(x + 0.5, y + 0.5, s, s, radius):
                px[i + 3] = 0  # transparente fuera del cuadrado
                continue
            r, g, b = bg
            a = 255
            d = math.hypot(x + 0.5 - cx, y + 0.5 - cy)
            # nodo central
            if d <= core_r:
                r, g, b = ink
            # anillo
            elif abs(d - ring_r) <= ring_w:
                r, g, b = ink
            else:
                # satelites
                for sx, sy in sats:
                    if math.hypot(x + 0.5 - sx, y + 0.5 - sy) <= sat_r:
                        r, g, b = ink
                        break
            px[i] = r
            px[i + 1] = g
            px[i + 2] = b
            px[i + 3] = a
    return px, s


def downsample(src, s, factor):
    """Reduce por bloques (promedio) con factor entero. Devuelve (px, size)."""
    out_size = s // factor
    out = bytearray(out_size * out_size * 4)
    n = factor * factor
    for oy in range(out_size):
        for ox in range(out_size):
            tr = tg = tb = ta = 0
            for dy in range(factor):
                for dx in range(factor):
                    sx = ox * factor + dx
                    sy = oy * factor + dy
                    si = (sy * s + sx) * 4
                    a = src[si + 3]
                    # premultiplica para que el alpha no oscurezca los bordes
                    tr += src[si] * a
                    tg += src[si + 1] * a
                    tb += src[si + 2] * a
                    ta += a
            oi = (oy * out_size + ox) * 4
            if ta == 0:
                out[oi:oi + 4] = b"\x00\x00\x00\x00"
            else:
                out[oi] = min(255, tr // ta)
                out[oi + 1] = min(255, tg // ta)
                out[oi + 2] = min(255, tb // ta)
                out[oi + 3] = ta // n
    return out, out_size


def write_png(path, px, size):
    def chunk(tag, data):
        c = tag + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)

    raw = bytearray()
    for y in range(size):
        raw.append(0)  # filtro None por scanline
        start = y * size * 4
        raw.extend(px[start:start + size * 4])
    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", ihdr)
    png += chunk(b"IDAT", zlib.compress(bytes(raw), 9))
    png += chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


def main():
    master, s = render_master()
    for target, factor in ((128, 3), (48, 8), (16, 24)):
        px, size = downsample(master, s, factor)
        write_png(f"icons/icon{target}.png", px, size)
        print(f"icons/icon{target}.png ({size}x{size})")


if __name__ == "__main__":
    main()
