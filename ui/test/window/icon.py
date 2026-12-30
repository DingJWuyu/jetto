# Pictures of the actual icon on an X11 window. The Dock takes a NativeImage, which the test build also writes as a PNG.
import ctypes as c
import subprocess
import sys
from pathlib import Path
from PIL import Image


def x11(pid):
    client = subprocess.check_output(['xdotool', 'search', '--onlyvisible', '--pid', pid, '--name', 'Jetto'], text=True).splitlines()[-1]
    lib = c.CDLL('libX11.so.6')
    lib.XOpenDisplay.restype = c.c_void_p
    d = c.c_void_p(lib.XOpenDisplay(None))
    atom = lib.XInternAtom(d, b'_NET_WM_ICON', True)
    kind, bits, n, left = c.c_ulong(), c.c_int(), c.c_ulong(), c.c_ulong()
    data = c.POINTER(c.c_ulong)()
    assert lib.XGetWindowProperty(d, int(client), atom, 0, 1 << 20, False, 6, c.byref(kind), c.byref(bits),
                                  c.byref(n), c.byref(left), c.byref(data)) == 0
    assert n.value and not left.value and bits.value == 32
    width, height = data[:2]
    assert (width, height) == (256, 256) and n.value >= 2 + width * height
    pixels = b''.join((p & 0xffffffff).to_bytes(4, 'little') for p in data[2:2 + width * height])
    return Image.frombytes('RGBA', (width, height), pixels, 'raw', 'BGRA')


def light_taskbar():
    if sys.platform != 'win32':
        return False
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r'Software\Microsoft\Windows\CurrentVersion\Themes\Personalize') as key:
            return bool(winreg.QueryValueEx(key, 'SystemUsesLightTheme')[0])
    except FileNotFoundError:
        return False


def check(path, both, light):
    sizes = (16, 20, 24, 32, 48, 64, 256)
    pic = Image.open(path).convert('RGBA')
    if sys.platform == 'darwin':
        assert pic.size == (320, 320) and pic.getpixel((0, 0))[3] == 0
        pic = pic.crop((32, 32, 288, 288))
    side = pic.width
    assert side in sizes and pic.height == side
    offset = (len(both) // 2 if light else 0) + sum(4 * s * s for s in sizes if s < side)
    want = both[offset:offset + 4 * side * side]
    got = pic.tobytes()
    # A translucent edge may lose a shade in the round trip to premultiplied colour.
    solid = [i for i in range(0, len(want), 4) if want[i + 3] == 255]
    assert solid and all(got[i:i + 4] == want[i:i + 4] for i in solid), f'The {side} pixel icon must have the chosen colours'


if __name__ == '__main__':
    pid, saved, *paths = sys.argv[1:]
    if sys.platform == 'linux':
        x11(pid).save(paths[0])
    both = Path(saved).read_bytes()
    for path in paths:
        check(path, both, light_taskbar())
