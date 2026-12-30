# Sample the desktop itself. A renderer screenshot misses the native surface before its first composite.
import ctypes as c
import json
import sys
import threading
import time


def function(lib, name, result, *args):
    f = getattr(lib, name)
    f.restype, f.argtypes = result, args
    return f


def x11(x, y, width):
    lib = c.CDLL('libX11.so.6')
    p, u = c.c_void_p, c.c_ulong
    display = function(lib, 'XOpenDisplay', p, c.c_char_p)(None)
    assert display
    root = function(lib, 'XDefaultRootWindow', u, p)(display)
    get = function(lib, 'XGetImage', p, p, u, c.c_int, c.c_int, c.c_uint, c.c_uint, u, c.c_int)
    pixel = function(lib, 'XGetPixel', u, p, c.c_int, c.c_int)
    free = function(lib, 'XDestroyImage', c.c_int, p)

    def line():
        image = get(display, root, x, y, width, 1, 0xffffffff, 2)
        assert image
        colors = [pixel(image, round((width - 1) * i / 8), 0) & 0xffffff for i in range(9)]
        free(image)
        return colors

    return line


def windows(x, y, width):
    gdi, user = c.windll.gdi32, c.windll.user32
    user.SetProcessDpiAwarenessContext(c.c_void_p(-4))
    user.GetDC.restype = gdi.CreateCompatibleDC.restype = gdi.CreateDIBSection.restype = c.c_void_p
    screen = c.c_void_p(user.GetDC(None))
    dc = c.c_void_p(gdi.CreateCompatibleDC(screen))
    head = (c.c_int * 10)(40, width, -1, 1 | 32 << 16)
    pixels = c.POINTER(c.c_uint32)()
    bitmap = c.c_void_p(gdi.CreateDIBSection(screen, head, 0, c.byref(pixels), None, 0))
    assert screen and dc and bitmap and gdi.SelectObject(dc, bitmap)

    def line():
        assert gdi.BitBlt(dc, 0, 0, width, 1, screen, x, y, 0x00cc0020)
        gdi.GdiFlush()
        return [pixels[round((width - 1) * i / 8)] & 0xffffff for i in range(9)]

    return line


def mac(x, y, width, scale):
    cg = c.CDLL('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics')
    cf = c.CDLL('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation')
    p, n = c.c_void_p, c.c_size_t

    class Rect(c.Structure):
        _fields_ = [(key, c.c_double) for key in ('x', 'y', 'width', 'height')]

    display = function(cg, 'CGMainDisplayID', c.c_uint32)()
    capture = function(cg, 'CGDisplayCreateImageForRect', p, c.c_uint32, Rect)
    size = function(cg, 'CGImageGetWidth', n, p)
    depth = function(cg, 'CGImageGetBitsPerPixel', n, p)
    provider = function(cg, 'CGImageGetDataProvider', p, p)
    copy = function(cg, 'CGDataProviderCopyData', p, p)
    data = function(cf, 'CFDataGetBytePtr', c.POINTER(c.c_uint32), p)
    release = function(cf, 'CFRelease', None, p)
    rect = Rect(x / scale, y / scale, width / scale, 1)

    def line():
        image = capture(display, rect)
        assert image and depth(image) == 32, 'The desktop did not return a 32 bit image'
        row = copy(provider(image))
        pixels, width = data(row), size(image)
        colors = [pixels[round((width - 1) * i / 8)] & 0xffffff for i in range(9)]
        release(row)
        release(image)
        return colors

    return line


if __name__ == '__main__':
    path, x, y, width, scale = sys.argv[1:]
    args = int(x), int(y), int(width)
    read = windows(*args) if sys.platform == 'win32' else mac(*args, float(scale)) if sys.platform == 'darwin' else x11(*args)
    stop = threading.Event()
    threading.Thread(target=lambda: (sys.stdin.readline(), stop.set()), daemon=True).start()
    before = read()
    print('ready', flush=True)
    start = previous = time.perf_counter()
    changes = []
    last, count, gap = before, 0, 0
    while not stop.is_set():
        colors = read()
        now = time.perf_counter()
        count += 1
        gap, previous = max(gap, now - previous), now
        if colors != last:
            changes.append([round(1000 * (now - start), 2), colors])
            last = colors
        time.sleep(0 if sys.platform == "win32" else .0007)
    with open(path, 'w', encoding='utf-8') as out:
        json.dump(dict(before=before, count=count, maxGapMs=round(gap * 1000, 2), changes=changes), out)
