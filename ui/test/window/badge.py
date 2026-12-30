# Read the pixels given to the shell. A red circle in the right place must contain the right digit.
import sys
from pathlib import Path

from PIL import Image

digits = {
    1: ['.#.', '##.', '.#.', '.#.', '###'],
    2: ['###', '..#', '###', '#..', '###'],
}
sizes = (16, 20, 24, 32, 48, 64, 256)


def check(path, count, both=None, light=False):
    image = Image.open(path).convert('RGBA')
    size = image.width
    assert image.height == size and size in sizes
    if both:
        offset = (len(both) // 2 if light else 0) + sum(4 * s * s for s in sizes if s < size)
        plain = Image.frombytes('RGBA', image.size, both[offset:offset + 4 * size * size])
    else:
        assert size == 32
        plain = Image.new('RGBA', image.size)
    d = size * 5 // 8 if both else size
    centre = size - size * 5 // 16 if both else size // 2
    scale = max(1, d * 6 // 50)
    left, top = centre - 3 * scale // 2, centre - 5 * scale // 2
    for y in range(size):
        for x in range(size):
            want = plain.getpixel((x, y))
            if count and (2*x + 1 - 2*centre)**2 + (2*y + 1 - 2*centre)**2 <= 4 * (d*d // 4):
                want = (196, 43, 28, 255)
            row, col = (y - top) // scale, (x - left) // scale
            if count and 0 <= row < 5 and 0 <= col < 3 and digits[count][row][col] == '#':
                want = (255, 255, 255, 255)
            got = image.getpixel((x, y))
            # Chromium stores premultiplied colours. Only fully opaque pixels make the round trip exactly.
            assert got[3] == want[3] and (want[3] < 255 or got == want), (size, x, y, want, got)
    return image


if __name__ == '__main__':
    path, n, saved, light, *extra = sys.argv[1:]
    tray = check(path, int(n), Path(saved).read_bytes(), light == 'true')
    if extra and sys.platform == 'win32':
        check(extra[0], int(n))
    if extra and sys.platform == 'linux':
        panel = Image.frombytes('RGBA', tray.size, Path(extra[0]).read_bytes(), 'raw', 'ARGB')
        for y in range(tray.height):
            for x in range(tray.width):
                want = tray.getpixel((x, y))
                if want[3] == 255:
                    assert panel.getpixel((x, y)) == want, (x, y, want, panel.getpixel((x, y)))
