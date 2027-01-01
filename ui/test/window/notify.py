# A notification service on a private test bus. Its caller controls the buttons and the advertised capabilities.
import json
import sys

from gi.repository import Gio, GLib

name = 'org.freedesktop.Notifications'
path = '/org/freedesktop/Notifications'
dbus = 'org.freedesktop.DBus'
bus = Gio.bus_get_sync(Gio.BusType.SESSION)
held = []
info = Gio.DBusNodeInfo.new_for_xml(f'''
<node><interface name="{name}">
  <method name="GetCapabilities"><arg type="as" direction="out"/></method>
  <method name="Notify">
    <arg type="s"/><arg type="u"/><arg type="s"/><arg type="s"/><arg type="s"/>
    <arg type="as"/><arg type="a{{sv}}"/><arg type="i"/><arg type="u" direction="out"/>
  </method>
  <method name="CloseNotification"><arg type="u"/></method>
</interface></node>''')


def call(conn, sender, obj, interface, method, args, reply):
    if method == 'GetCapabilities':
        reply.return_value(GLib.Variant('(as)', (sys.argv[1:],)))
        return
    if method == 'Notify':
        if args[3] == 'Refuse':
            reply.return_dbus_error('org.freedesktop.DBus.Error.Failed', 'Refused this notification')
            return
        if args[3] == 'Slow':
            held.append(reply)
        else:
            reply.return_value(GLib.Variant('(u)', (7,)))
            # The test can stop this service as soon as it reads the request below.
            conn.flush_sync(None)
    else:
        reply.return_value(None)
    print(json.dumps(args.unpack()), flush=True)


def press(stream, condition):
    action = stream.readline().strip()
    if not action:
        loop.quit()
        return False
    if held:
        # The late reply and the click on the first question go over the same connection in that order.
        reply = held.pop()
        alive = bus.call_sync(dbus, '/org/freedesktop/DBus', dbus, 'NameHasOwner',
                              GLib.Variant('(s)', (reply.get_sender(),)), None, Gio.DBusCallFlags.NONE, 3000)
        print(json.dumps(alive.unpack()[0]), flush=True)
        reply.return_value(GLib.Variant('(u)', (8,)))
    if action == 'closed':
        bus.emit_signal(None, path, name, 'NotificationClosed', GLib.Variant('(uu)', (7, 2)))
    else:
        bus.emit_signal(None, path, name, 'ActionInvoked', GLib.Variant('(us)', (7, action)))
    return True


loop = GLib.MainLoop()
bus.register_object(path, info.interfaces[0], call)
result = bus.call_sync(dbus, '/org/freedesktop/DBus', dbus, 'RequestName',
                       GLib.Variant('(su)', (name, 4)), None, Gio.DBusCallFlags.NONE, 3000)
assert result.unpack() == (1,)
GLib.io_add_watch(sys.stdin, GLib.IO_IN, press)
print('"ready"', flush=True)
loop.run()
