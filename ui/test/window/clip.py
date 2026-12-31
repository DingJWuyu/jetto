"""clip.py <file> <format>...: holds a copied file on the clipboard of X11, like a file manager does, until it is stopped."""
import pathlib
import sys

import gi
gi.require_version('Gdk', '3.0')
gi.require_version('Gtk', '3.0')
from gi.repository import Gdk, Gtk

path = pathlib.Path(sys.argv[1])
own = Gtk.Invisible()
for name in sys.argv[2:]:
    Gtk.selection_add_target(own, Gdk.SELECTION_CLIPBOARD, Gdk.atom_intern(name, False), 0)


def give(_widget, data, _info, _time):
    text = path.as_uri() + '\r\n' if data.get_target().name() == 'text/uri-list' else str(path)
    data.set(data.get_target(), 8, text.encode())


own.connect('selection-get', give)
assert Gtk.selection_owner_set(own, Gdk.SELECTION_CLIPBOARD, Gdk.CURRENT_TIME)
print('ready', flush=True)
Gtk.main()
