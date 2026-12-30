# Pictures of the actual icon on an X11 window. The Dock takes a NativeImage, which the test build also writes as a PNG.
import ctypes as c
import subprocess
import sys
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


if __name__ == '__main__':
    pid, path = sys.argv[1:]
    x11(pid).save(path)
