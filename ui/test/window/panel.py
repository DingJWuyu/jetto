# A panel for one private session bus. Inspect the icon and choose a command as a real host would.
import base64
import json
import sys

from gi.repository import Gio, GLib

bus = Gio.bus_get_sync(Gio.BusType.SESSION)
watcher = 'org.kde.StatusNotifierWatcher'
item = 'org.kde.StatusNotifierItem'
menu = 'com.canonical.dbusmenu'


def call(name, path, interface, method, kind, *args):
    values = GLib.Variant(kind, args)
    return bus.call_sync(name, path, interface, method, values, None, Gio.DBusCallFlags.NONE, 3000).unpack()


def watch():
    info = Gio.DBusNodeInfo.new_for_xml(f'''
    <node><interface name="{watcher}">
      <method name="RegisterStatusNotifierItem"><arg type="s" direction="in"/></method>
      <property name="IsStatusNotifierHostRegistered" type="b" access="read"/>
      <property name="RegisteredStatusNotifierItems" type="as" access="read"/>
      <property name="ProtocolVersion" type="i" access="read"/>
    </interface></node>''')
    items = []

    def register(conn, sender, path, iface, method, args, reply):
        value = args.unpack()[0]
        name, obj = (sender, value) if value.startswith('/') else (value, '/StatusNotifierItem')
        items.append(name + obj)
        reply.return_value(None)
        print(json.dumps([name, obj]), flush=True)

    def get(conn, sender, path, iface, key):
        return {'IsStatusNotifierHostRegistered': GLib.Variant('b', True),
                'RegisteredStatusNotifierItems': GLib.Variant('as', items),
                'ProtocolVersion': GLib.Variant('i', 0)}[key]

    owner = None

    def count(conn, sender, path, iface, signal, args):
        nonlocal owner
        who, what = args.unpack()
        if who == 'application://dev.jetto.desktop' and what['count-visible'] == (what['count'] > 0):
            owner = sender if what['count-visible'] else None
            print('count', what['count'], flush=True)

    # Dash to Dock drops the count as soon as its sender leaves the bus.
    def changed(conn, sender, path, iface, signal, args):
        nonlocal owner
        name, old, new = args.unpack()
        if name == owner and not new:
            owner = None
            print('count', 0, flush=True)

    bus.signal_subscribe(None, 'com.canonical.Unity.LauncherEntry', 'Update', '/dev/jetto/desktop',
                         None, Gio.DBusSignalFlags.NONE, count)
    bus.register_object('/StatusNotifierWatcher', info.interfaces[0], register, get)
    dbus = 'org.freedesktop.DBus'
    bus.signal_subscribe(dbus, dbus, 'NameOwnerChanged', '/org/freedesktop/DBus',
                         None, Gio.DBusSignalFlags.NONE, changed)
    assert call(dbus, '/org/freedesktop/DBus', dbus, 'RequestName', '(su)', watcher, 4) == (1,)
    print('ready', flush=True)
    GLib.MainLoop().run()


def inspect(name, path, action):
    props, = call(name, path, 'org.freedesktop.DBus.Properties', 'GetAll', '(s)', item)
    icon = any(w > 0 and h > 0 and len(pixels) == w * h * 4 for w, h, pixels in props.get('IconPixmap', []))
    assert icon or props.get('IconName'), 'No image in the registered icon'
    _, (_, _, rows) = call(name, props['Menu'], menu, 'GetLayout', '(iias)', 0, -1, [])
    labels = [row.get('label', '') for _, row, _ in rows]
    if action == '--details':
        pixels = [[w, h, base64.b64encode(bytes(p)).decode()] for w, h, p in props.get('IconPixmap', [])]
        tip = props.get('ToolTip', ['', [], '', ''])
        print(json.dumps(dict(labels=labels, images=pixels, tip=tip[2:], title=props.get('Title', ''))))
        return
    print(json.dumps(labels))
    if action:
        index = labels.index(action)
        call(name, props['Menu'], menu, 'Event', '(isvu)', rows[index][0], 'clicked', GLib.Variant('s', ''), 0)


if len(sys.argv) == 1:
    watch()
else:
    inspect(*sys.argv[1:])
