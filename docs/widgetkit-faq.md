# WidgetKit FAQ

## Can a widget go in the Control Centre or the menu bar?
Not yet. v1 supports `desktop` and `nc`. A `cc` entry in `hosts` is ignored (and a manifest with only unknown hosts
produces a widget that is offered nowhere).

## Do widgets have their own settings page?
Not yet: `host.settings` is `null`. Keep configuration in a file under `GLib.get_user_config_dir()` of your own
subfolder, or read an existing GSettings schema (declare it in `permissions`). A schema mechanism is on the roadmap.

## Can I draw my own glass or blur?
No, and you should not. The host draws the card: Liquid Glass on the desktop, the centre's card in the Notification
Centre. Overlapping glass regions break the effect. Use transparent actors; for tinted areas inside the widget use a
translucent colour from `host.theme` (e.g. `rgba` with low alpha), or `St.DrawingArea` with Cairo.

## Why is my widget a different size in the Notification Centre?
Because the card has padding. `host.size` is what is left for you (`[122, 126]` for `half`, `[277, 126]` for `full`).
Always lay out from `host.size`.

## Does the user choose the size?
No. The manifest fixes it per host. Offer several widgets (small and large) if you need variants; multiple sizes per
widget are on the roadmap.

## Can the same widget be placed twice?
No: placement is by id (one on the desktop, one in the Notification Centre).

## How do I check my manifest without restarting anything?
The loader is plain GJS and needs no shell. Save as `check.js` and run
`XDG_DATA_HOME=/some/dir gjs -m check.js` (put your package under `/some/dir/pulsar-widgets/<id>`):

```js
import {scanWidgets} from 'file:///path/to/Pulsar-Liquid-Glass/macos/lib/widgetkit.js';
for (const [id, e] of scanWidgets())
    print(id, '|', e.name, '| desktop', JSON.stringify(e.desktopSize), '| nc', e.ncKind, JSON.stringify(e.ncSize));
```

Problems are printed as `[WidgetKit] <path>: <reason>`. (This validates the manifest and package; it does not run your
`create()`, which needs the shell.) The extension also ships the same file at
`/usr/share/gnome-shell/extensions/liquid-glass@thinkingcoding1231.gmail.com/macos/lib/widgetkit.js`.

## My widget updates, but the data are stale
`refresh()` is called every 5 s, so cache your results and refetch on your own schedule (the CodexBar widget fetches at
most every 2 minutes). Do not run a process on every refresh.

## Can I use `Soup`, `Gio.Subprocess`, `Cairo`, `Pango`?
Yes, all GI libraries the shell itself uses. Prefer async calls. Do not use `GLib.spawn_command_line_sync` or any
synchronous network call: it freezes the desktop.

## Can I use the shell's internal modules (`resource:///org/gnome/shell/ui/...`)?
Technically you can; do not. They are not an API and change between GNOME versions. Use only `gi://` imports.

## Can I ship native code or a daemon?
A widget can launch your own helper (declare `exec:<tool>`), but package it separately and make the widget degrade
gracefully when it is missing.

## Is there a sandbox?
No. See [security](widgetkit-spec.md#8-security). Treat widgets like any program you install.

## Which GNOME versions?
The loader targets the GNOME Shell version shipped with Pulsar OS (51 at the time of writing). The spec's contract is
the `host` API and the manifest, not the shell internals.

## Where is the code?
Loader `macos/lib/widgetkit.js`, desktop host `macos/widgets/pluginWidget.js` (this repository), Notification Centre host
`pluginKit.js` and `nc.js` in the `Pulsar-Notification-Center` repository.
