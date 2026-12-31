# The system buttons are missing from a picture of the web page. Use the runner's own display.
import ctypes
import json
import subprocess
import sys
from PIL import Image, ImageGrab


def grab(path, x, y, width, height, scale):
    if sys.platform == 'darwin':
        region = ','.join(str(round(n / scale)) for n in (x, y, width, height))
        subprocess.run(['screencapture', '-x', '-R' + region, path], check=True)
        return Image.open(path).convert('RGB')
    if sys.platform == 'win32':
        ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
    picture = ImageGrab.grab((x, y, x + width, y + height), include_layered_windows=True).convert('RGB')
    picture.save(path)
    return picture


def lights(picture, scale):
    tests = [
        lambda r, g, b: r > 170 and r - g > 75 and r - b > 65,
        lambda r, g, b: r > 175 and g > 110 and r - g < 100 and g - b > 65,
        lambda r, g, b: g > 120 and g - r > 60 and g - b > 45,
    ]
    centers = []
    for test in tests:
        points = [(i, j) for i in range(round(76 * scale)) for j in range(picture.height)
                  if test(*picture.getpixel((i, j)))]
        if len(points) > 25 * scale ** 2:
            centers.append([round((min(axis) + max(axis) + 1) / (2 * scale), 2) for axis in zip(*points)])
    return centers


if __name__ == '__main__':
    path, x, y, width, height, scale, gap = sys.argv[1:]
    picture = grab(path, int(x), int(y), int(width), int(height), float(scale))
    if gap == "page":
        sys.exit(0)
    w, h = picture.size
    assert w and h and picture.convert('L').getextrema()[0] != picture.convert('L').getextrema()[1], 'Empty title bar'
    if sys.platform == 'darwin':
        print(json.dumps(lights(picture, w / int(width) * float(scale))))
    else:
        # Get the range of ink in each button and its background on this line.
        result = []
        for i in (2, 1, 0):
            at = round(w - (i + .5) * float(gap))
            pad = round(.25 * float(gap))
            symbols = picture.crop((at - pad, h // 4, at + pad, h - h // 4))
            lo, hi = symbols.convert('L').getextrema()
            result.append([lo, hi, picture.getpixel((at - pad, h // 2))])
        print(json.dumps(result))
