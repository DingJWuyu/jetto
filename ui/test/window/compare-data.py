"""Build the two histories and read operating system counters for compare.mjs."""
import ctypes
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import sqlite3
import sys
import time

import psutil


def history(folder, count):
    # Start with a turn saved by the Tauri window. Only the fields of a finished chat are needed.
    fixture = Path(__file__).resolve().parents[3] / 'fixtures' / 'tauri'
    sample = next(row['task'] for row in map(json.loads, (fixture / 'list.jsonl').read_text(encoding='utf8').splitlines())
                  if row.get('task', {}).get('task', {}).get('state') == 'answered')
    folder.mkdir(mode=0o700)
    (folder / 'format.json').write_bytes((fixture / 'format.json').read_bytes())
    now = datetime.now(timezone.utc) - timedelta(minutes=1)

    def stamp(value):
        return value.isoformat(timespec='milliseconds').replace('+00:00', 'Z')

    def line(**fields):
        return json.dumps(dict(v=1, **fields), separators=(',', ':')) + '\n'

    projects = []
    for i in range(1 if count == 5 else 20):
        place = folder.parent / f'Project {i+1}'
        place.mkdir(exist_ok=True)
        projects.append(dict(id=f'P{i}', name=place.name, folder=str(place), base=None, works='folder',
                             tasks=0, used=stamp(now - timedelta(minutes=i))))

    rows = []
    for i in range(count):
        project = projects[i * len(projects) // count]
        project['tasks'] += 1
        # The same five recent chats head both lists. One old chat is long.
        start = now - (timedelta(minutes=i) if i < 5 else timedelta(hours=i))
        turns = 500 if i == 5 else 3 + i * 11 % 13
        task = dict(sample['task'], id=f'T{i}', title=f'Check order {i}', project=project['id'],
                    folder=project['folder'], chat=f'C{i}', seq=4 * turns, created=stamp(start),
                    since=stamp(start + timedelta(seconds=turns)), put=dict(sample['task']['put'], pinned=i < 5))
        rows.append(line(task=dict(task=task, extra=dict(copy=task['folder'], start='folder', turn=turns))))
        chat = folder / 'chats' / task['chat']
        chat.mkdir(parents=True)
        with (chat / 'events.jsonl').open('w', encoding='utf8', newline='\n') as out:
            seq = 0
            for turn in range(1, turns + 1):
                for kind, data in [
                    ('message.user', dict(id=f'U{i}x{turn}', text=f'Check order {i}, part {turn}.', files=[])),
                    ('turn.started', {}),
                    ('message.agent', dict(id=f'A{i}x{turn}', text=f'Order {i} is complete.' if turn == turns
                                           else f'I checked part {turn} of order {i}.')),
                    ('turn.done', dict(ms=100, lines=task['lines'])),
                ]:
                    seq += 1
                    out.write(line(seq=seq, at=stamp(start + timedelta(milliseconds=250 * seq)),
                                   task=task['id'], chat=task['chat'], turn=turn, helper=None, type=kind, data=data))
    (folder / 'list.jsonl').write_text(''.join(line(project=p) for p in projects) + ''.join(rows), encoding='utf8')


def indexed(folder, count):
    # The engine checks old chats in the background, even after the first screen is ready.
    with sqlite3.connect((folder / 'index.db').as_uri() + '?mode=ro', uri=True) as db:
        return db.execute('SELECT count(*) FROM chats WHERE seq > 0').fetchone()[0] == count


def shown():
    # Wait for the controller to launch the window, after the observer has started.
    print('ready', flush=True)
    pid = int(input())
    if sys.platform == 'darwin':
        os.execl('/usr/bin/osascript', 'osascript', '-l', 'JavaScript', '-e', '''
            ObjC.import('CoreGraphics')
            function run(args) {
                const pid = Number(args[0])
                for (;;) {
                    const all = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(1, 0)))
                    if (all.some(w => w.kCGWindowOwnerPID === pid && w.kCGWindowLayer === 0
                        && w.kCGWindowBounds.Width > 1 && w.kCGWindowBounds.Height > 1)) return String(Date.now())
                    delay(0.003)
                }
            }''', str(pid))
    elif sys.platform == 'win32':
        from ctypes import wintypes as w
        user = ctypes.windll.user32
        owner, box = w.DWORD(), w.RECT()
        found = False

        @ctypes.WINFUNCTYPE(w.BOOL, w.HWND, w.LPARAM)
        def check(handle, _):
            nonlocal found
            h = w.HWND(handle)
            user.GetWindowThreadProcessId(h, ctypes.byref(owner))
            found = (owner.value == pid and user.IsWindowVisible(h) and not user.IsIconic(h)
                     and user.GetWindowRect(h, ctypes.byref(box)) and box.right > box.left + 1 and box.bottom > box.top + 1)
            return not found

        while user.EnumWindows(check, 0):
            time.sleep(0.003)
        if not found:
            raise ctypes.WinError()
    elif os.environ.get('WAYLAND_DISPLAY'):
        import socket
        with socket.socket(socket.AF_UNIX) as stream:
            stream.connect(os.environ['NIRI_SOCKET'])
            stream.sendall(b'"EventStream"\n')
            for line in stream.makefile():
                event = json.loads(line)
                windows = event.get('WindowsChanged', {}).get('windows', [])
                opened = event.get('WindowOpenedOrChanged', {}).get('window')
                if any(w.get('pid') == pid for w in windows) or (opened and opened.get('pid') == pid):
                    break
            else:
                raise RuntimeError('The compositor stopped reporting windows')
    else:
        from Xlib import X, Xatom, display, error
        server = display.Display()
        root, owner = server.screen().root, server.intern_atom('_NET_WM_PID')

        def visible(window):
            try:
                prop = window.get_full_property(owner, Xatom.CARDINAL)
                if prop and prop.value[0] == pid and window.get_attributes().map_state == X.IsViewable:
                    box = window.get_geometry()
                    return box.width > 1 and box.height > 1
            except error.BadWindow:
                pass
            return False

        while not any(map(visible, root.query_tree().children)):
            time.sleep(0.003)
    print(time.time_ns() // 1_000_000)


def unfocus(pid):
    # The taskbar may already be active while WebView2 still has the keyboard.
    # Give it to a separate window that stays open throughout the sample.
    from ctypes import wintypes as w
    user = ctypes.windll.user32
    user.GetForegroundWindow.restype = user.CreateWindowExW.restype = w.HWND
    owner = w.DWORD()
    active = user.GetWindowThreadProcessId(w.HWND(user.GetForegroundWindow()), ctypes.byref(owner))
    # A small topmost tool window above the measured window's corner at (20, 40).
    other = w.HWND(user.CreateWindowExW(0x88, 'STATIC', 'Comparison', 0x90000000,
                                       0, 0, 12, 12, None, None, None, None))
    if not other:
        raise ctypes.WinError()
    caller = ctypes.windll.kernel32.GetCurrentThreadId()
    attached = owner.value == pid and user.AttachThreadInput(caller, active, True)
    try:
        user.SetForegroundWindow(other)
        user.SetFocus(other)
    finally:
        if attached:
            user.AttachThreadInput(caller, active, False)
    if user.GetForegroundWindow() != other.value:
        raise RuntimeError('Windows did not activate the comparison window')
    message = w.MSG()
    while user.GetMessageW(ctypes.byref(message), None, 0, 0) > 0:
        user.TranslateMessage(ctypes.byref(message))
        user.DispatchMessageW(ctypes.byref(message))


def programs(pid):
    root = psutil.Process(pid)
    found = [root, *root.children(recursive=True)]
    if sys.platform == 'darwin' and not root.exe().endswith('.app/Contents/MacOS/jetto'):
        # launchd starts WebKit. A command-line application and its helpers can share the
        # launcher's responsible PID. Exclude helpers that were there before this launch.
        owner = ctypes.CDLL(None).responsibility_get_pid_responsible_for_pid
        owners, start = (pid, owner(pid)), root.create_time()
        content = False
        for p in psutil.process_iter(['ppid']):
            if p.info['ppid'] != 1:
                continue
            by = owner(p.pid)
            if by <= 1 or by not in owners:
                continue
            try:
                # The short process name can end at "com.apple.WebKi".
                name = Path(p.exe()).name
                if p.create_time() >= start and name.startswith('com.apple.WebKit.'):
                    found.append(p)
                    content |= name.startswith('com.apple.WebKit.WebContent')
            except (psutil.NoSuchProcess, psutil.AccessDenied):
                pass
        if not content:
            raise RuntimeError('Missing WebKit WebContent process for the Tauri window')
    return found


def memory(p):
    if sys.platform == 'darwin':
        # rusage_info_v2 starts with a UUID and eight counters ending in ri_phys_footprint.
        info = (ctypes.c_uint64 * 32)()
        if ctypes.CDLL(None).proc_pid_rusage(p.pid, 2, ctypes.byref(info)):
            raise RuntimeError('proc_pid_rusage failed')
        return info[9]
    if sys.platform == 'linux':
        return p.memory_full_info().pss
    # Windows counts the resident pages that aren't shared with another process.
    return p.memory_full_info().uss


def sample(pid, ram):
    values = {}
    for p in programs(pid):
        try:
            t = p.cpu_times()
            values[p.pid] = dict(name=p.name(), cpu=t.user + t.system, bytes=memory(p) if ram else 0)
        except psutil.NoSuchProcess:
            pass
    if not any(p['name'].lower().startswith('jetto-engine') for p in values.values()):
        raise RuntimeError('The engine is missing from the process tree')
    if len(values) < 3:
        raise RuntimeError('The process tree has no renderer')
    return dict(at=time.monotonic(), processes=values)


if __name__ == '__main__':
    action, arg, n = sys.argv[1:]
    if action == 'shown':
        shown()
    elif action == 'make':
        history(Path(arg), int(n))
    elif action == 'indexed':
        print(json.dumps(indexed(Path(arg), int(n))))
    elif action == 'unfocus':
        unfocus(int(arg))
    else:
        print(json.dumps(sample(int(arg), n == 'memory')))
