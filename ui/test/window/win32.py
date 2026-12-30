# Ask Windows about the real window of this test, including the area outside Chromium's screenshots.
import ctypes as c
from ctypes import wintypes as w
import json
import sys

user = c.windll.user32
user.SetProcessDpiAwarenessContext(c.c_void_p(-4))


def window(pid):
    found = []

    @c.WINFUNCTYPE(w.BOOL, w.HWND, w.LPARAM)
    def each(hwnd, _):
        owner, rect = w.DWORD(), w.RECT()
        user.GetWindowThreadProcessId(w.HWND(hwnd), c.byref(owner))
        if owner.value == pid and user.IsWindowVisible(w.HWND(hwnd)):
            user.GetClientRect(w.HWND(hwnd), c.byref(rect))
            found.append((rect.right * rect.bottom, hwnd))
        return True

    user.EnumWindows(each, 0)
    return w.HWND(max(found)[1])


def area(hwnd):
    # GetWindowRect and window.screenX include the invisible borders for resizing.
    top, rect = w.POINT(), w.RECT()
    assert user.ClientToScreen(hwnd, c.byref(top)) and user.GetClientRect(hwnd, c.byref(rect))
    return [top.x, top.y, rect.right, rect.bottom]


def icons(hwnd, ico, image):
    from PIL import Image
    gdi = c.windll.gdi32
    user.LoadImageW.restype = user.SendMessageW.restype = c.c_void_p
    for size in (16, 20, 24, 32, 48, 64, 256):
        handle = user.LoadImageW(None, ico, 1, size, size, 0x10)
        assert handle and user.DestroyIcon(c.c_void_p(handle)), size

    class Info(c.Structure):
        _fields_ = [('icon', w.BOOL), ('x', w.DWORD), ('y', w.DWORD), ('mask', w.HBITMAP), ('color', w.HBITMAP)]

    class Bitmap(c.Structure):
        _fields_ = [('type', w.LONG), ('width', w.LONG), ('height', w.LONG), ('stride', w.LONG),
                    ('planes', w.WORD), ('depth', w.WORD), ('data', c.c_void_p)]

    sizes = []
    for kind in (0, 1):  # WM_GETICON, small and large
        icon = user.SendMessageW(hwnd, 0x7f, kind, 0)
        info, bitmap = Info(), Bitmap()
        assert icon and user.GetIconInfo(c.c_void_p(icon), c.byref(info))
        assert gdi.GetObjectW(w.HBITMAP(info.color), c.sizeof(bitmap), c.byref(bitmap))
        size = bitmap.width
        assert size == bitmap.height and size == user.GetSystemMetrics(49 if kind == 0 else 11)
        sizes.append(size)
        dc = user.GetDC(None)
        head = (c.c_int * 10)(40, size, -size, 1 | 32 << 16)
        buf = c.create_string_buffer(4 * size * size)
        assert gdi.GetDIBits(dc, w.HBITMAP(info.color), 0, size, buf, head, 0) == size
        Image.frombytes('RGBA', (size, size), buf.raw, 'raw', 'BGRA').save(image + ('-large.png' if kind else '-small.png'))
        user.ReleaseDC(None, dc)
        gdi.DeleteObject(w.HBITMAP(info.color))
        gdi.DeleteObject(w.HBITMAP(info.mask))
    return sizes


if __name__ == '__main__':
    command, pid, *args = sys.argv[1:]
    hwnd = window(int(pid))
    if command == 'icons':
        print(json.dumps(icons(hwnd, *args)))
    elif command == 'area':
        print(json.dumps(area(hwnd)))
    else:
        raise ValueError(command)
