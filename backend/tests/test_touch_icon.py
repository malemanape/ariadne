import struct
import zlib

from scripts import touch_icon


def test_draws_the_logo_on_the_app_background():
    size = 40  # 2 logo units per pixel
    data = touch_icon.png(size)
    assert data.startswith(b"\x89PNG\r\n\x1a\n") and struct.unpack(">II", data[16:24]) == (size, size)
    at = data.index(b"IDAT")
    raw = zlib.decompress(data[at + 4 : at + 4 + struct.unpack(">I", data[at - 4 : at])[0]])

    def pixel(x, y):  # logo units -> that pixel's colour
        px, py = int((x + touch_icon.PAD) / 2), int((y + touch_icon.PAD) / 2)
        i = py * (size * 3 + 1) + 1 + px * 3
        return tuple(raw[i : i + 3])

    assert pixel(60, 2) == touch_icon.BG
    assert pixel(32, 8) == touch_icon.GOLD  # the knot
    assert pixel(15, 57) == touch_icon.THREAD  # the yarn ball, below its strands
