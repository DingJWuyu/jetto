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


def tray(pid, action):
    # The notification area can put a new icon in its overflow. Ask the shell for this icon,
    # then send its click to the same private host window as Explorer does in Electron 45.
    class Identifier(c.Structure):
        _fields_ = [('size', w.DWORD), ('window', w.HWND), ('id', w.UINT), ('guid', c.c_byte * 16)]

    owner = w.DWORD()
    user.FindWindowExW.restype = w.HWND
    host = None
    while owner.value != pid:
        host = user.FindWindowExW(None, w.HWND(host), 'Electron_NotifyIconHostWindow', None)
        assert host and user.GetWindowThreadProcessId(w.HWND(host), c.byref(owner)), 'the tray host of this window'
    icon = Identifier(c.sizeof(Identifier), host, 3)
    rect = w.RECT()
    result = c.windll.shell32.Shell_NotifyIconGetRect(c.byref(icon), c.byref(rect))
    assert result >= 0 and rect.right > rect.left and rect.bottom > rect.top, f'Windows found the tray icon ({result})'
    user.AllowSetForegroundWindow(pid)
    user.SetCursorPos(400, 400)
    assert user.PostMessageW(w.HWND(host), 0x8001, icon.id, 0x201 if action == 'open' else 0x204)
    return [rect.left, rect.top, rect.right, rect.bottom]


def menu(keys):
    for key in keys:
        code = {'Home': 0x24, 'End': 0x23, 'Up': 0x26, 'Down': 0x28, 'Enter': 0x0d, 'Escape': 0x1b}[key]
        user.keybd_event(code, 0, 0, 0)
        user.keybd_event(code, 0, 2, 0)
        time.sleep(.06)


def escape_dialog(hwnd):
    user.FindWindowExW.restype = user.GetWindow.restype = user.GetDlgItem.restype = w.HWND
    # A shell popup can become active while the file chooser is open. Find it by owner.
    child, state = w.HWND(), 'no owned dialog'
    while True:
        child = w.HWND(user.FindWindowExW(None, child, '#32770', None))
        if not child.value:
            return state
        if user.GetWindow(child, 4) != hwnd.value:
            continue
        if not user.IsWindowVisible(child) or user.IsWindowEnabled(hwnd):
            state = 'dialog hidden or owner still enabled'
            continue
        cancel = w.HWND(user.GetDlgItem(child, 2))
        if not cancel.value or not user.IsWindowVisible(cancel) or not user.IsWindowEnabled(cancel):
            state = 'Cancel not ready'
            continue
        if not user.SendMessageTimeoutW(child, 0, 0, 0, 3, 250, None):
            state = 'dialog not answering'
            continue
        # Put Escape in the queue of this dialog alone. The dialog manager handles the key.
        assert user.PostMessageW(child, 0x100, 0x1b, 0x00010001)
        user.PostMessageW(child, 0x101, 0x1b, 0xc0010001)
        return 'sent'


def program(name, file):
    # Its process and whether Windows shows a window of it. Otherwise what the others of this name have open.
    import psutil
    others = []
    for p in psutil.process_iter(['pid', 'name', 'cmdline']):
        if (p.info['name'] or '').lower() == name:
            words = ' '.join(p.info['cmdline'] or [])
            if file.lower() in words.lower():
                return {'pid': p.info['pid'], 'shown': windows(p.info['pid'])}
            others.append(words)
    return {'others': others}


def windows(pid, kind=None):
    found = []

    @c.WINFUNCTYPE(w.BOOL, w.HWND, w.LPARAM)
    def look(hwnd, _):
        owner, name = w.DWORD(), c.create_unicode_buffer(32)
        user.GetWindowThreadProcessId(w.HWND(hwnd), c.byref(owner))
        user.GetClassNameW(w.HWND(hwnd), name, 32)
        if owner.value == pid and kind in (None, name.value) and user.IsWindowVisible(w.HWND(hwnd)):
            found.append(hwnd)
        return True

    assert user.EnumWindows(look, 0)
    return bool(found)


if __name__ == '__main__':
    command, pid, handle, *args = sys.argv[1:]
    hwnd = w.HWND(int(handle))
    owner = w.DWORD()
    assert user.GetWindowThreadProcessId(hwnd, c.byref(owner)) and owner.value == int(pid), 'the window belongs to this launch'
    if command not in ('tray', 'menu', 'dialog', 'session'):
        assert user.IsWindowVisible(hwnd), 'Windows shows the test window'
    if command == 'tray':
        print(json.dumps(tray(int(pid), *args)))
    elif command == 'menu':
        menu(args)
        print('true')
    elif command == 'escape-dialog':
        print(json.dumps(escape_dialog(hwnd)))
    elif command == 'dialog':
        # Electron gives a question a thread and a window of its own.
        print(json.dumps(windows(int(pid), '#32770')))
    elif command == 'program':
        print(json.dumps(program(*args)))
    elif command == 'session':
        # WM_QUERYENDSESSION, WM_ENDSESSION. Address only this test window.
        assert user.SendMessageW(hwnd, 0x11, 0, 0x80000000), 'Jetto allowed Windows to sign out'
        assert user.PostMessageW(hwnd, 0x16, 1, 0x80000000)
        print('true')
    elif command == 'mouse':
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
