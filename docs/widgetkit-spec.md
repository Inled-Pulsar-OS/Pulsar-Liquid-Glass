# Pulsar WidgetKit: specification v1

Status: **v1, final for what is implemented.** Anything marked *roadmap* is not implemented and must not be relied on.

WidgetKit lets anyone package a widget for Pulsar OS and have it appear on the **desktop** and in the
**Notification Centre**, in the "Edit Widgets…" gallery next to the built-in ones. A widget is a folder with a manifest
and a JavaScript module that runs inside GNOME Shell (GJS). The host draws the card and the glass; the widget supplies
one Clutter actor.

Related: [tutorial](widgetkit-tutorial.md) · [packaging](widgetkit-packaging.md) · [FAQ](widgetkit-faq.md) ·
[template](../templates/hello-widget) · a real widget:
[`pulsar-widget-codexbar`](https://github.com/Inled-Pulsar-OS/PKG/tree/main/pulsar-widget-codexbar).

| Implemented in v1 | Roadmap (not implemented) |
|---|---|
| hosts `desktop` and `nc` | host `cc` (Control Centre) |
| manifest validation, locale strings, live reload, failure isolation | per-widget settings schema (`settings`; `host.settings` is always `null`) |
| install from `/usr/share/pulsar-widgets` and `~/.local/share/pulsar-widgets` | showing `permissions` at install; `pulsar-widget` CLI; `.pulsarwidget` zip install |
| desktop placement, drag, per-widget position | any kind of sandbox: **widgets are trusted code** |

## 1. Package layout

```
/usr/share/pulsar-widgets/<id>/         system packages (.pkg.tar.zst, .deb)
~/.local/share/pulsar-widgets/<id>/     per user; a user copy shadows the system one with the same id
├── widget.json        manifest (required)
├── widget.js          entry module (name configurable)
├── icon.svg           optional, shown in the gallery
└── locale/en.json …   optional strings (see 4)
```

The **folder name must equal `id`**. Only `widget.json` and the entry are required.

## 2. Manifest: `widget.json`

```json
{
  "spec": 1,
  "id": "org.example.hello",
  "name": { "en": "Hello", "es": "Hola" },
  "description": { "en": "A greeting and the time." },
  "version": "1.0.0",
  "author": "Your Name <you@example.org>",
  "license": "GPL-3.0-or-later",
  "entry": "widget.js",
  "hosts": {
    "desktop": { "size": [200, 140] },
    "nc": { "size": "half" }
  },
  "category": "clock",
  "permissions": []
}
```

| Field | Required | Rules (as enforced by the loader) |
|---|---|---|
| `spec` | yes | must be the number `1` |
| `id` | yes | reverse-DNS, `^[a-z0-9]+(\.[a-z0-9-]+)+$` (lowercase, at least one dot); must equal the folder name |
| `hosts` | yes | non-empty object. Known hosts: `desktop`, `nc`. Unknown keys (such as `cc`) are accepted and ignored |
| `hosts.desktop.size` | if `desktop` | `[width, height]`, each between 80 and 1200 logical pixels. The size is fixed: `resizable` is read but the desktop host does not resize widgets yet |
| `hosts.nc.size` | no | `"half"` (146×146, default), `"full"` (301×146) or `[w, h]` with each value 60–400 (a width above 200 makes it a *full* card) |
| `entry` | no | file name inside the package, default `widget.js`; no `/`, no `..`; must exist |
| `name`, `description` | no | string or `{ "<lang>": "text" }`. Resolved with the user's language (`es_ES`, then `es`), then `en`, then the first entry. `name` falls back to the id |
| `category` | no | `all` (default), `clock`, `calendar`, `weather`, `music`, `timer`; any other value shows under "All widgets" |
| `version`, `author`, `license` | no | informational; the gallery shows `version` |
| `permissions` | no | array of strings, **informational only**: declare honestly what you access (`exec:foo`, `network`, `gsettings:schema (read)`, `dbus:name`) |

A package that fails validation is skipped and the reason is logged:
`[WidgetKit] <path>: <reason>` (read it with `journalctl --user -b -o cat /usr/bin/gnome-shell | grep WidgetKit`).

A widget only offers the places it declares: without `hosts.nc` the Notification Centre gallery does not offer it
there.

## 3. Entry module

```js
export default {
    create(host) {
        const actor = new St.Label({text: 'hi'});
        return {
            actor,            // required: what is shown
            refresh() {},     // optional: called by the host every 5 seconds
            destroy() {},     // optional: free what you created
        };
    },
};
```

* The module is loaded with a dynamic `import()` of `file://…/widget.js?v=<mtime>`, so saving the file loads the new
  code. Modules your entry imports itself (`import './lib.js'`) are cached by the shell until the next login.
* You can import any GI library available to the shell: `gi://St`, `Clutter`, `GLib`, `Gio`, `Pango`, `Cairo`… Do **not**
  import shell resources (`resource:///org/gnome/shell/…`): they are not part of the contract and can change.
* `create()` runs once **per place**: the same widget on the desktop and in the Notification Centre has two
  independent instances.
* `create()` must return synchronously.

### The `host` object (all there is)

| Member | Meaning |
|---|---|
| `host.kind` | `'desktop'` or `'nc'` |
| `host.size` | `[width, height]` in logical pixels **available to your actor**. Desktop: exactly the manifest size. Notification Centre: the card minus its padding (a `half` card gives `[122, 126]`, a `full` one `[277, 126]`). Changes arrive through `onResize` |
| `host.theme` | `{foreground, background, dark, accent}`: CSS colour strings (`rgba(r, g, b, a)` or `#rrggbb`); `dark` is a boolean. `background` is informational: **do not paint it**, the host already draws the card. On the desktop the colours follow the glass and wallpaper; in the Notification Centre `foreground` is white (dark mode) or near-black and `accent` is a fixed orange |
| `host.onTheme(cb)` | `cb(theme)` when light/dark, wallpaper tint or accent change |
| `host.onResize(cb)` | `cb([w, h])` when the host changes the size |
| `host.dir` | absolute path of the package (to load your own files) |
| `host.strings` | the parsed `locale/<lang>.json` (flat object), or `{}` |
| `host.tr(key, fallback)` | `host.strings[key]`, else `fallback`, else `key` |
| `host.timer(seconds, fn)` | repeating timer (minimum 1 s) that is guarded and removed automatically when the widget is destroyed |
| `host.openPreferences()` | opens the Liquid Glass preferences (no per-widget page yet) |
| `host.settings` | always `null` in v1 (*roadmap*) |

### Sizes, glass and look

* The **host draws the card**: Liquid Glass (or solid fill when glass is off) on the desktop, the Notification Centre's
  card in the centre, plus rounding, shadow, dragging and the context menu. Your actor gets transparent space of
  exactly `host.size`. Do not draw a background, a shadow or your own blur: glass regions must not overlap.
* Lay out for `host.size` and re-layout on `onResize`. Typical sizes: desktop 160×160 … 300×200; centre cards are
  146×146 and 301×146 minus padding (see `host.size`).
* Use `host.theme.foreground` for text and `host.theme.accent` for highlights; never assume a dark or light backdrop.
* The host sets your actor to the full available size; give your root `x_expand`/`y_expand` and it will fill it.
* Keep the actor tree small and avoid per-frame work: the shell draws everything on its main loop.

### Failure isolation

* If `create()` throws, or returns no `actor`, the card shows the widget's name and ⚠ and the error is logged.
* Exceptions in `refresh()`, timers and the callbacks are caught. After **3 consecutive failures** the instance is
  destroyed and the card shows ⚠. Fix the code and save the file (or re-add the widget).
* This protects against exceptions, **not** against infinite loops, blocking calls or heavy synchronous work: those
  freeze the whole desktop. Use asynchronous APIs (`Gio.Subprocess` with `communicate_utf8_async`, `Soup`, async file
  reads) and give every external process a timeout.

## 4. Localisation

* `name` and `description` in the manifest: `{ "en": "…", "es": "…" }`.
* In-widget text: `locale/<lang>.json`, a flat object of keys to strings. The loader tries each language of the user's
  `LANGUAGE`/`LANG` list (`es_ES`, then `es`) and finally `en`; the first file that exists is used **entirely** (there is
  no merging, so give each file every key, and use the `fallback` argument of `host.tr`).
* Placeholders are your own convention (`%s` and `String.replace` in the template).

## 5. Installing, enabling, removing

* **Install**: put the folder in one of the two directories (or install a package, see [packaging](widgetkit-packaging.md)).
  A file monitor watches both; after about a second the widget appears in the gallery. No log-out is needed.
* **Place**: open the Notification Centre, press **Edit Widgets…**, and choose *Desktop* or *Notification Centre* for the
  widget in the gallery (the gallery lists the built-in widgets and every valid package). Moving a widget on the desktop is done by dragging it; the position is
  remembered per widget id.
* **Update/remove**: replace or delete the folder; a removed package's instances disappear and its ids are dropped from
  the layout.
* **Under the hood** (for scripts and tests), in the schema `org.gnome.shell.extensions.liquidglass-widgets`:

| Key | Type | Meaning |
|---|---|---|
| `plugin-widgets` | `as` | ids of the packages placed on the desktop |
| `plugin-widget-positions` | `s` | JSON `{ "<id>": [x, y] }` |
| `nc-layout` | `as` | ordered ids shown in the Notification Centre (shared with built-in widgets) |

```sh
gsettings set org.gnome.shell.extensions.liquidglass-widgets plugin-widgets "['org.example.hello']"
```

## 6. Hosts

| Host | Where | Card |
|---|---|---|
| `desktop` | the desktop, below windows | Liquid Glass (or solid), draggable, size from the manifest |
| `nc` | the Notification Centre, in the widget grid | the centre's own card; `half` = one cell, `full` = a wide card |
| `cc` | Control Centre | *roadmap* |

## 7. Debugging

* Log: `journalctl --user -f -o cat /usr/bin/gnome-shell` (on a systemd session; otherwise the terminal that launched the
  shell). Lines start with `[WidgetKit] <id> …`; the Notification Centre prefixes its own with `[nc]`. Use `console.log('…')` in your widget.
* Looking Glass: `Alt+F2`, `lg`, to inspect actors and see JavaScript errors.
* Validate the manifest without the shell: `gjs -m` with a two-line script importing `scanWidgets` from
  `macos/lib/widgetkit.js` prints what the loader sees (see the [FAQ](widgetkit-faq.md#how-do-i-check-my-manifest-without-restarting-anything)).
* After changing `widget.json` the loader rescans by itself; if the gallery still shows the old data, log out and in.

## 8. Security

Widgets run **inside gnome-shell with the user's privileges**. There is no sandbox in v1: a malicious or buggy widget
can read the user's files, run programs and freeze the desktop. Consequences:

* Install widgets only from sources you trust. Pulsar's repositories are signed; local packages are unsigned.
* Declare `permissions` honestly (shown to users in a future version).
* Never ship secrets in a widget, never read credentials you do not need, and execute external commands with an argument
  vector (never through a shell string).
* Process isolation of third-party widgets is on the roadmap.

## 9. Versioning

`"spec": 1` is this document. Backwards-compatible additions (new optional fields, new `host` members) do not change
the number; a breaking change becomes `"spec": 2`, and a loader ignores packages whose spec it does not support.

## 10. Roadmap

Control Centre host · `settings` schemas and a preferences page · multiple desktop sizes · permissions UI · `pulsar-widget`
CLI and `.pulsarwidget` bundles · out-of-process rendering for third-party widgets.
