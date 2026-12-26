# Manifest reference: `widget.json`

Machine-readable form: [`schema/widget.schema.json`](../../schema/widget.schema.json). Add
`"$schema": "https://inled.es/pulsar/widgetkit/widget.schema.json"` (or a relative path) for editor completion; the
loader ignores it. The normative rules are in [spec-v2.md](spec-v2.md); this page is the friendly version. v1 widgets: see
[migration.md](migration.md).

```json
{
  "apiVersion": 2,
  "id": "org.example.hello",
  "name": { "en": "Hello", "es": "Hola" },
  "description": { "en": "A greeting and the time." },
  "version": "1.0.0",
  "author": "Your Name <you@example.org>",
  "license": "GPL-3.0-or-later",
  "entry": "widget.js",
  "minApi": "2.0",
  "category": "clock",
  "hosts": { "desktop": { "size": [200, 140], "sizes": [[200, 140], [260, 180]] }, "nc": { "size": "half" } },
  "refreshInterval": 30,
  "permissions": [],
  "settings": []
}
```

| Field | Required | Rules |
|---|---|---|
| `apiVersion` | yes | the number `2`. Alone it makes a v2 manifest |
| `id` | yes | lowercase reverse DNS, `^[a-z][a-z0-9]*(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$`, at most 100 characters, equal to the folder name |
| `name` | yes | text or `{ "<lang>": text }`, at most 60 characters per language |
| `version` | yes | semantic version `MAJOR.MINOR.PATCH[-pre][+build]` |
| `hosts` | yes | object with at least one of `desktop`, `nc`. `cc` is accepted and ignored with a warning (roadmap). Any other key is an error |
| `description` | no | like `name`, at most 500 characters |
| `author`, `license` | no | strings. `license` should be an SPDX id; a missing one is a warning |
| `entry` | no | file in the package, default `widget.js`; no `/`, no `..` |
| `minApi` | no | `"MAJOR.MINOR"` of the API your code needs. A host that is older ignores the widget with a clear message |
| `category` | no | `all`, `clock`, `calendar`, `weather`, `music`, `timer`, `system`, `productivity`, `ai`, `other` |
| `refreshInterval` | no | seconds between `refresh()` calls, 0 to 3600, default 30 (0 = never; use `host.requestRefresh()`) |
| `permissions` | no | list of strings, see [permissions.md](permissions.md) |
| `settings` | no | list of setting definitions (at most 32), see [settings.md](settings.md) |

Unknown top-level fields are a **warning** in the loader (so a newer manifest still loads on an older host) and an
**error** in the schema and `pulsar-widget validate`, except `$schema` and names starting with `x-` (yours to use).

## `hosts`

```json
"desktop": { "size": [200, 140], "sizes": [[200, 140], [260, 180]] },
"nc":      { "size": "half" }
```

* `desktop.size`: `[width, height]` in logical pixels, each 80 to 1200. The default.
* `desktop.sizes`: up to 6 alternatives. The user picks one in **Edit Widget…**; the host sends `onResize`.
* `nc.size`: `"half"` (146 x 146), `"full"` (301 x 146) or `[w, h]` each 60 to 400.
* A widget is offered only where it declares a host.

## Localised strings

`name`, `description`, setting labels and option labels accept `"text"` or `{ "en": "…", "es": "…" }`. Resolution order:
the full locale (`es_ES`), the language (`es`), `en`, the first entry. In-widget text lives in `locale/<lang>.json` (a
flat object; the first existing file is used whole, so repeat every key) and is read with `host.tr(key, fallback)`.

## Package contents

Only these file types are accepted in a `.pulsarwidget`: `.js .mjs .json .svg .png .jpg .jpeg .webp .txt .md .css` and
files named `LICENSE`, `COPYING`, `NOTICE`, `AUTHORS`, `README`. No executables, symlinks or hidden files. Native code,
shell scripts and binaries are not allowed; a widget that needs a tool declares `exec:<tool>` and depends on its package.
