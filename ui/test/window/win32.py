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


if __name__ == '__main__':
    command, pid, *args = sys.argv[1:]
    hwnd = window(int(pid))
    if command == 'area':
        print(json.dumps(area(hwnd)))
    else:
        raise ValueError(command)
