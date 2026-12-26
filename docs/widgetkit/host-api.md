# Host API reference (API 2.0)

Your module exports `{ create(host) }`; `create` returns `{ actor, refresh?, destroy? }`. `host` is a frozen object.
Members marked *live* are getters that always return the current value. A v1 widget (`spec: 1`) only receives the
members marked *v1* (and `host.settings` is `null`), see [migration.md](migration.md).

```js
export default {
    create(host) {
        const root = new St.BoxLayout({x_expand: true, y_expand: true});
        return {actor: root, refresh() {}, destroy() {}};
    },
};
```

You may import any GI library the shell can: `gi://St`, `Clutter`, `GLib`, `Gio`, `Pango`, `Cairo`… Do not import shell
resources (`resource:///org/gnome/shell/…`); they are not part of the contract. `create` must return synchronously.

## Always available

| Member | Meaning |
|---|---|
| `host.api` | `{major, minor}` of the host API (2.0). Compare before using something newer than your `minApi` |
| `host.id`, `host.version` | your manifest values |
| `host.kind` (*live*, v1) | `'desktop'` or `'nc'` |
| `host.size` (*live*, v1) | `[w, h]` available to your actor |
| `host.theme` (*live*, v1) | `{foreground, background, dark, accent}`. Do not paint `background`; the host draws the card |
| `host.onTheme(cb)` (v1) | `cb(theme)` on light/dark, tint or accent changes |
| `host.onResize(cb)` (v1) | `cb([w, h])` when the size changes (for example the user picked another size) |
| `host.dir` (v1) | absolute path of the package |
| `host.strings`, `host.tr(key, fallback)` (v1) | locale strings, see [manifest.md](manifest.md#localised-strings) |
| `host.locale`, `host.languages` | primary language (`'es'`) and the ordered list the user prefers |
| `host.a11y` (*live*) | `{reducedMotion, textScale, highContrast}` read from the desktop settings |
| `host.settings` | per-widget settings, see below and [settings.md](settings.md) |
| `host.storage` | private key/value store, below |
| `host.permissions` | `{declared: [...], granted: [...]}`; use it to explain a missing feature |
| `host.timer(seconds, fn)` (v1) | repeating timer, at least 1 s. Returns an id |
| `host.after(seconds, fn)` | one-shot timer, at least 0.1 s. Returns an id |
| `host.clear(id)` | cancel a timer made by `timer` or `after` |
| `host.requestRefresh()` | ask for a `refresh()` now (forced, at most once per second) |
| `host.log(...args)` | writes `[WidgetKit] <id>: …` to the journal |
| `host.openPreferences()` (v1) | opens the Liquid Glass preferences |

All timers are removed when the widget is destroyed. A widget may hold at most 8.

## `host.settings`

`get(key)`, `set(key, value)` (throws if invalid), `reset(key?)`, `values` (object with everything), `schema` (the
definitions), `onChange((key, value, all) => …)` returning an unsubscribe function. If the manifest has no settings
it is still an object, with `get()` returning `undefined`.

## `host.storage`

For things the user did not choose (a cache, a counter, a last-seen id): `get(key, fallback)`, `set(key, value)`,
`remove(key)`, `keys()`, `clear()`. Values must be JSON. At most 256 KiB in total (writing more throws). Stored in
`~/.local/state/pulsar-widgets/<id>/storage.json`, written a moment after the last change. Never keep secrets here.

## Mediated APIs: exist only if declared AND allowed

If you did not declare the permission, or the user has not allowed it, the member is simply absent
(`host.http === undefined`). Every call rejects with a plain `Error` whose message says what was refused.

| Permission | Member | Behaviour |
|---|---|---|
| `network` / `network:<host>` | `host.http.get(url, opts?)`, `host.http.post(url, body, opts?)` | HTTPS only (plain http only to loopback). Host checked against your list, again after every redirect (max 3). Resolves to `{status, ok, text, json(), header(name)}`. Defaults: 15 s timeout, 1 MiB. At most 4 requests at once |
| `exec:<cmd>` | `host.exec(argv, opts?)` | `argv` is an array, never a shell string. `argv[0]` must match a declared command (name or absolute path). Resolves to `{status, stdout, stderr}`. Defaults: 10 s timeout (the process is killed), 1 MiB of output. At most 2 at once. `opts.stdin` is optional |
| `filesystem-read:<path>` | `host.readFile(path, opts?)` | Absolute path or `~/…`. Symlinks are resolved first, then the real path must lie under a declared path. Regular files only, up to 1 MiB. Resolves to text |
| `notifications` | `host.notify(title, body)` | At most 6 per hour |
| `open-url` | `host.openUrl(url)` | `http(s)` only, at most once every 2 s |
| `launch-app:<id>` | `host.launchApp(id)` | Only the declared desktop ids, at most once every 2 s |

`options` shared by http/exec/readFile: `timeout` (seconds, capped), `maxBytes` (capped at the defaults above).
`dbus`, `gsettings` and `filesystem-write` are declarations only: there is no mediated member, see
[permissions.md](permissions.md).

## Lifecycle

1. The host reads and validates `widget.json`. Invalid or too-new packages are skipped with a log line.
2. `create(host)` runs (budget 250 ms; slower is logged). Throwing, or returning no `actor`, shows a warning card.
3. `refresh()` is called when `refreshInterval` has passed. The host ticks every 5 s but never calls you earlier than
   your interval; `host.requestRefresh()` overrides that.
4. `host.settings.onChange`, `onTheme`, `onResize` fire as things change.
5. `destroy()` is called on removal, reload or shutdown. Free signals and timers you made outside `host`.

Exceptions in `refresh`, timers and callbacks are caught and logged; after 3 consecutive failures the instance is
destroyed and the card shows a warning. A callback slower than 50 ms is logged. This does not protect against
infinite loops or blocking calls, which freeze the whole desktop.

## Performance

Budget for the reference machine (MacBook Air 2014: two cores, shared memory, no GPU to spare):

* no continuous timers: use `refreshInterval` of 30 s or more, or events. Never animate in a loop;
* no work in `create()` beyond building actors: fetch in `refresh()`;
* asynchronous APIs only: `host.http`, `host.exec`, `Gio` `_async` calls. A call that blocks 100 ms drops frames;
* keep the actor tree small (tens of actors); update labels instead of rebuilding;
* keep `host.storage` and settings small; they are written to disk.

## Accessibility

* Respect `host.a11y.reducedMotion`: skip animations. React to `textScale` for font sizes and `highContrast` for
  colours. The values are read each time you ask, so re-read them in `refresh()`.
* Give actors an accessible name when they are informative (`actor.accessible_name = '…'`) and use real text, not
  text drawn on images.
* Contrast: use `host.theme.foreground`; never assume a dark or light backdrop. Do not rely on colour alone.
* The settings editor ("Edit Widget…") is built by the host from your `label`/`description`; write them as sentences.

## Localisation

All user-visible text goes through `host.tr` or `{lang: text}` objects. Formats of dates, numbers and units are yours
to localise with `host.locale`. Right-to-left languages: do not hard-code left/right; use `x_align` with
`START`/`END`. Missing keys fall back to the `fallback` argument, then the key itself.
