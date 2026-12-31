# A system bus of its own with just enough of systemd-logind to announce a shutdown. It ends when its input does.
import os
import subprocess
import sys
import time

from gi.repository import Gio, GLib

address = 'unix:path=' + sys.argv[1]
daemon = subprocess.Popen(['dbus-daemon', '--session', '--nofork', '--nopidfile', '--print-address', '--address=' + address],
                          stdin=subprocess.DEVNULL, stdout=subprocess.PIPE)
assert daemon.stdout.readline(), 'the private system bus'
flags = Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION
bus = Gio.DBusConnection.new_for_address_sync(address, flags, None, None)
name, path = 'org.freedesktop.login1', '/org/freedesktop/login1'
info = Gio.DBusNodeInfo.new_for_xml(f'''
<node><interface name="{name}.Manager">
  <method name="Inhibit">
    <arg type="s" direction="in"/><arg type="s" direction="in"/><arg type="s" direction="in"/><arg type="s" direction="in"/>
    <arg type="h" direction="out"/>
  </method>
</interface></node>''')
loop = GLib.MainLoop()
asked = None


def inhibit(conn, sender, obj, iface, method, args, reply):
    what, _, _, mode = args.unpack()
    # The program holds one end until it lets the computer go on. Its last copy closing ends our pipe.
    ours, theirs = os.pipe()
    files = Gio.UnixFDList.new()
    files.append(theirs)
    os.close(theirs)
    reply.return_value_with_unix_fd_list(GLib.Variant('(h)', (0,)), files)
    print('held', what, mode, flush=True)

    def released(*_):
        os.close(ours)
        print('released', what, round((time.monotonic() - asked) * 1000) if asked else '', flush=True)
        return False

    GLib.io_add_watch(ours, GLib.PRIORITY_DEFAULT, GLib.IOCondition.HUP, released)


def command(*_):
    global asked
    if not sys.stdin.readline():
        loop.quit()
        return False
    asked = time.monotonic()
    bus.emit_signal(None, path, name + '.Manager', 'PrepareForShutdown', GLib.Variant('(b)', (True,)))
    return True


try:
    bus.register_object(path, info.interfaces[0], inhibit, None, None)
    dbus = 'org.freedesktop.DBus'
    owned = bus.call_sync(dbus, '/org/freedesktop/DBus', dbus, 'RequestName', GLib.Variant('(su)', (name, 4)), None, 0, 3000, None)
    assert owned.unpack() == (1,)
    GLib.io_add_watch(sys.stdin, GLib.PRIORITY_DEFAULT, GLib.IOCondition.IN | GLib.IOCondition.HUP, command)
    print('ready', flush=True)
    loop.run()
finally:
    daemon.kill()
    daemon.wait()
