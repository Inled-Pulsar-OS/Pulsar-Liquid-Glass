# Tutorial: your first Pulsar widget

You will build **Hello**, a widget that shows a greeting, the time and a counter, on the desktop and in the Notification
Centre, with Spanish translations. About 15 minutes. Reference: [the spec](widgetkit-spec.md).

Requirements: Pulsar OS (GNOME Shell with the Pulsar Liquid Glass extension), a text editor. No build step: a widget is
plain JavaScript.

## 1. Start from the template

```sh
cp -r templates/hello-widget/org.example.hello ~/.local/share/pulsar-widgets/
```

(From a clone of this repository. Create `~/.local/share/pulsar-widgets` first if it does not exist.) Open the
Notification Centre, press **Edit Widgets…**, pick **Hello** and choose **Desktop**. It appears on your desktop; drag it
where you want it.

Now rename it so it is yours. The folder name **is** the id, and it must match `id` in `widget.json`:

```sh
cd ~/.local/share/pulsar-widgets
mv org.example.hello com.mydomain.mywidget
sed -i 's/org.example.hello/com.mydomain.mywidget/' com.mydomain.mywidget/widget.json
```

Use a domain you control, all lowercase. The old instance disappears and the new one is available in the gallery
(re-add it).

## 2. The manifest

```json
{
  "spec": 1,
  "id": "com.mydomain.mywidget",
  "name": { "en": "Hello", "es": "Hola" },
  "description": { "en": "A greeting, the time and a counter." },
  "version": "1.0.0",
  "entry": "widget.js",
  "hosts": { "desktop": { "size": [200, 140] }, "nc": { "size": "half" } },
  "category": "clock"
}
```

* `hosts` says where the widget may live. Remove `nc` and it will only be offered on the desktop.
* `size` is in logical pixels. Desktop sizes are between 80 and 1200; the Notification Centre uses `"half"` (a square),
  `"full"` (a wide card) or `[w, h]`.
* Names and descriptions can be a string or a per-language object.

## 3. The widget

`widget.js` exports `create(host)`, which builds a Clutter actor and returns it:

```js
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

export default {
    create(host) {
        const clock = new St.Label({
            x_expand: true, y_expand: true,
            x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER,
        });
        const paint = () => {
            clock.style = `color: ${host.theme.foreground}; font-size: 28px; font-weight: 700;`;
        };
        const tick = () => { clock.text = GLib.DateTime.new_now_local().format('%H:%M'); };
        host.onTheme(paint);
        paint();
        tick();
        return {actor: clock, refresh: tick};
    },
};
```

Save the file: within about a second the widget reloads with your change.

Things to notice:

* You **do not draw a background**. The host paints the glass card and the rounded corners, and positions the widget.
  You only provide content.
* Colours come from `host.theme`. If you hard-code white text it will vanish over a light wallpaper.
* `refresh()` is called by the host every five seconds. For other intervals use `host.timer(seconds, fn)`; the host
  removes the timer when the widget goes away, so you do not leak it.

## 4. Adapting to the size

`host.size` is `[width, height]`, and `host.onResize(cb)` tells you when it changes. The same widget gets different
sizes in different places (the Notification Centre card is a bit smaller than its manifest size), so derive sizes from
`host.size` instead of using constants:

```js
const side = Math.min(host.size[0], host.size[1]);
clock.style = `font-size: ${Math.round(side / 4)}px;`;
```

`host.kind` is `'desktop'` or `'nc'` if you want to show something different in each.

## 5. Translating

Put strings in `locale/<lang>.json`:

`locale/es.json`:

```json
{ "greeting": "Hola" }
```

and read them with a fallback: `host.tr('greeting', 'Hello')`. The loader uses the user's language, then `en`; the file it
picks is used whole, so keep all keys in every file. Manifest `name`/`description` have their own per-language objects.

## 6. Doing real work: data, processes, files

Your code runs inside the desktop shell: **never block**. Use asynchronous APIs:

```js
import Gio from 'gi://Gio';

function runJson(argv, timeoutSeconds, done) {
    const proc = new Gio.Subprocess({argv, flags: Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE});
    proc.init(null);
    const cancel = new Gio.Cancellable();
    const timeout = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, timeoutSeconds, () => { cancel.cancel(); proc.force_exit(); return GLib.SOURCE_REMOVE; });
    proc.communicate_utf8_async(null, cancel, (p, res) => {
        GLib.source_remove(timeout);
        try {
            const [, out] = p.communicate_utf8_finish(res);
            done(JSON.parse(out));
        } catch (e) {
            done(null);
        }
    });
}
```

Rules: one process at a time per widget, a timeout on everything, throttle network or CLI calls (minutes, not seconds),
never run strings through a shell, and show a "loading" or error state instead of an empty card. In `destroy()` cancel
anything still running; if a callback can fire after destruction, check a `destroyed` flag first.
The real [CodexBar widget](https://github.com/Inled-Pulsar-OS/PKG/tree/main/pulsar-widget-codexbar/usr/share/pulsar-widgets/org.inled.codexbar)
(reading a CLI's JSON asynchronously, drawing bars with `St.DrawingArea`) is a good bigger example.

Declare what you touch in `permissions` (`"exec:mytool"`, `"network"`); today it is informational, but users will see it.

## 7. Icon and gallery

`icon.svg` is shown in the gallery. Use a simple, single-colour outline (the template's is blue `#0A84FF`, 128×128).
`category` (`clock`, `calendar`, `weather`, `music`, `timer`, or `all`) decides the gallery tab.

## 8. When something does not work

| Symptom | Check |
|---|---|
| Not in the gallery | folder name equals `id`; `spec` is `1`; `entry` exists; sizes in range. The reason is logged: `journalctl --user -b -o cat /usr/bin/gnome-shell \| grep WidgetKit` |
| Card with the name and ⚠ | `create()` threw or returned no `actor`; the error is in the same log. After three failures in a row an instance is dropped |
| Old code keeps running | files imported by your entry (`import './x.js'`) are cached until the next login; only the entry file reloads on save |
| Desktop frozen | something blocked: a synchronous `GLib.spawn_command_line_sync`, a network call, an endless loop |
| Text invisible | hard-coded colours; use `host.theme.foreground` |

Interactive debugging: `Alt+F2`, `lg`, to browse actors and read errors. More in the [FAQ](widgetkit-faq.md).

## 9. Ship it

Turn the folder into a package for Arch (`pacman`) and Debian (`.deb`): [packaging](widgetkit-packaging.md).
