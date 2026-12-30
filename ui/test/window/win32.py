# Ask Windows about the real window of this test, including the area outside Chromium's screenshots.
import ctypes as c
from ctypes import wintypes as w
import json
import os
import sys
import time

user = c.windll.user32
user.SetProcessDpiAwarenessContext(c.c_void_p(-4))


def taskbar(choice=None):
    import winreg
    if os.environ.get('RUNNER_ENVIRONMENT') != 'github-hosted' or os.environ.get('RUNNER_OS') != 'Windows':
        raise RuntimeError('Changing the taskbar needs a disposable Windows desktop')
    key = r'Software\Microsoft\Windows\CurrentVersion\Themes\Personalize'
    name = 'SystemUsesLightTheme'
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, key, 0, winreg.KEY_READ | winreg.KEY_SET_VALUE) as handle:
        if choice is None:
            try:
                return winreg.QueryValueEx(handle, name)[0]
            except FileNotFoundError:
                return None
        if choice == 'null':
            winreg.DeleteValue(handle, name)
        else:
            winreg.SetValueEx(handle, name, 0, winreg.REG_DWORD, int(choice))
    # WM_SETTINGCHANGE goes to the hidden system observers too.
    user.SendMessageTimeoutW(w.HWND(0xffff), 0x1a, 0, c.c_wchar_p('ImmersiveColorSet'), 2, 1500, None)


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


def hand(steps):
    for what, x, y, *_ in steps:
        assert user.SetCursorPos(round(x), round(y))
        if what in ('down', 'up'):
            user.mouse_event(2 if what == 'down' else 4, 0, 0, 0, 0)
        time.sleep(.04)


def chord(key, shift):
    keys = [0x11] + ([0x10] if shift else []) + [0xbb if key == '=' else ord(key.upper())]
    for vk in keys:
        user.keybd_event(vk, 0, 0, 0)
    for vk in reversed(keys):
        user.keybd_event(vk, 0, 2, 0)


if __name__ == '__main__':
    command, pid, handle, *args = sys.argv[1:]
    hwnd = w.HWND(int(handle))
    owner = w.DWORD()
    assert user.GetWindowThreadProcessId(hwnd, c.byref(owner)) and owner.value == int(pid), 'the window belongs to this launch'
    assert user.IsWindowVisible(hwnd), 'Windows shows the test window'
    if command == 'mouse':
        hand(json.loads(args[0]))
        print('true')
    elif command == 'key':
        chord(args[0], int(args[1]))
        print('true')
    elif command == 'side':
        for flag in (0x80, 0x100):  # X button down and up
            user.mouse_event(flag, 0, 0, int(args[0]), 0)
        print('true')
    elif command == 'hit':
        x, y = map(int, args)
        print(user.SendMessageW(hwnd, 0x84, 0, (y << 16) | (x & 65535)))
    elif command == 'icons':
        print(json.dumps(icons(hwnd, *args)))
    elif command == 'taskbar':
        print(json.dumps(taskbar(*args)))
    elif command == 'area':
        print(json.dumps(area(hwnd)))
    elif command in ('placement', 'border'):
        # Tauri reads GetWindowRect for the corner and the client rectangle for the size.
        rect = w.RECT()
        assert user.GetWindowRect(hwnd, c.byref(rect))
        x, y, width, height = area(hwnd)
        if command == 'placement':
            print(json.dumps([rect.left, rect.top, width, height]))
        else:
            print(json.dumps([x - rect.left, y - rect.top, rect.right - x - width, rect.bottom - y - height]))
    else:
        raise ValueError(command)
