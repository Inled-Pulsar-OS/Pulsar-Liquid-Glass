# Pulsar WidgetKit: specification v2 (normative)

The key words MUST, MUST NOT, SHOULD and MAY are used as in RFC 2119. Friendly versions of each part are in the other
pages of this folder; where they disagree, this page wins.

**Status.** API 2.0. Every section ends with its implementation status. "Implemented" means code exists and is covered
by tests that run without a desktop (see [testing.md](testing.md)); parts that only a live GNOME Shell can exercise are
marked *not verified live*.

## 1. Conformance and compatibility

1.1 A manifest declares its API with `apiVersion` (integer) or, for v1, `spec` equal to `1`. If both are present,
`apiVersion` decides for hosts that know it and `spec` for older ones (dual manifest). `spec` other than `1` without
`apiVersion` MUST be rejected.

1.2 A host declares the majors it supports (now `1` and `2`) and its own `major.minor` (now `2.0`). It MUST skip a
package whose `apiVersion` it does not support, or whose `minApi` is greater than its own, and MUST log why.

1.3 Within a major, a host MAY add optional manifest fields and `host` members. Removing or changing meaning requires a
new major. A host MUST warn and continue on unknown top-level manifest fields; validators SHOULD report them as errors
(except `$schema` and `x-*`).

*Implemented.* `widgetkitCore.js` (`apiCompatible`, `validateManifest`) and the Python port `core.py` run the same 108
conformance cases (`tests/widgetkit/conformance/manifests.json`).

## 2. Package

2.1 Locations: `/usr/share/pulsar-widgets/<id>/` (system) and `~/.local/share/pulsar-widgets/<id>/` (user). A user
package shadows a system package of the same id. Hosts MUST ignore directories whose name starts with `.` and manifests
over 64 KiB.

2.2 The directory name MUST equal `id`. `widget.json` MUST exist and the `entry` file (default `widget.js`) MUST exist
inside the package.

2.3 `id`: v2 pattern `^[a-z][a-z0-9]*(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$`, at most 100 characters.

2.4 Archive `.pulsarwidget`: see [distribution.md](distribution.md#install-checks); installers MUST enforce those limits
and MUST NOT write anything outside the destination.

*Implemented* (archive: Python CLI, 27 dedicated tests).

## 3. Manifest

The fields, types and limits are those of [manifest.md](manifest.md) and the JSON Schema
`schema/widget.schema.json`. Additionally:

3.1 `name` and `version` are REQUIRED in v2; `version` MUST be semver 2.0.0.
3.2 `hosts` MUST contain at least one of `desktop`, `nc`. `cc` MUST be accepted and ignored with a warning. Any other
key MUST be an error.
3.3 `desktop.sizes` has at most 6 entries; `size` is the default and SHOULD be one of them.
3.4 `refreshInterval` is an integer 0 to 3600, default 30 in v2 and 5 in v1.
3.5 The schema is deliberately stricter than the loader in two places (unknown fields; `x-` names allowed) and cannot
express cross-field rules (default within a range, `min < max`, name equals folder); the loader enforces those and the
conformance fixtures record which is which.

*Implemented.*

## 4. Hosts and sizes

| Host | Status |
|---|---|
| `desktop` | implemented; size from `size` or the user's pick among `sizes` (`~/.config/pulsar-widgets/<id>/host.json`) |
| `nc` | implemented; `half` 146x146, `full` 301x146, or `[w,h]` |
| `cc` | **not implemented.** Design: a compact tile with an optional detail view, `hosts.cc = {"style": "tile"}`, fed by the same `create(host)`. The Control Centre is a 4800-line module (`pannelli.js`) and a change there was judged too risky without a way to test it live |

*Desktop size switching and the picker: not verified live.*

## 5. Entry module and lifecycle

5.1 The entry exports `default { create(host) }`; `create` MUST return synchronously an object with an `actor` and MAY
include `refresh()` and `destroy()`.
5.2 A host calls `refresh()` no more often than `refreshInterval` seconds (except `host.requestRefresh()`, at most once
per second), calls `destroy()` exactly once, and MUST isolate exceptions: log, count, and after 3 consecutive failures
destroy the instance and show a warning card.
5.3 A host SHOULD log `create()` over 250 ms and callbacks over 50 ms.
5.4 Timers: at most 8 per instance; repeating at least 1 s; `after` at least 0.1 s; all released on destroy.

*Implemented; shell integration not verified live.*

## 6. Host API

Members, types and limits: [host-api.md](host-api.md). The `host` object MUST be frozen; `kind`, `size`, `theme` and
`a11y` MUST be live. A v1 package MUST receive only the v1 members and `settings === null`.

## 7. Settings

Types `bool`, `int`, `number`, `choice`, `text`, `color`; at most 32 per widget, 32 options per choice, 4096
characters per text. Values are stored as overrides in `~/.config/pulsar-widgets/<id>/settings.json`. `get` MUST return a
valid value for every key (the default if the stored one is invalid). External edits of the file MUST reach
`onChange`. Details: [settings.md](settings.md).

*Implemented and tested (store, defaults, validation, external edit). Editor UI: tested only with mocks; not verified live.*

## 8. Permissions

8.1 Grammar and risk levels: [permissions.md](permissions.md). Unknown or malformed permissions make the manifest
invalid.
8.2 Mediated members (`http`, `exec`, `readFile`, `notify`, `openUrl`, `launchApp`) MUST exist only when the
permission is declared and granted, and MUST enforce the declared scope and the limits of [host-api.md](host-api.md).
8.3 A grant exists when the package is a system package, or `consent.json` lists the exact permission string for the
id. Installing from a package manager is consent.
8.4 `dbus`, `gsettings` and `filesystem-write` are declarations only. Hosts and documentation MUST NOT claim they are
enforced.
8.5 **No sandbox.** Hosts and documentation MUST NOT describe WidgetKit as sandboxed or secure against malicious
widgets.

*Implemented and tested with gjs (allow-lists, symlink resolution, redirects, rate limits). Real notifications, URL
opening and app launching: not verified live.*

## 9. Errors and isolation

A package that fails validation is skipped and logged as `[WidgetKit] <path>: <reason>`. A failing instance never
affects others or the host. Callbacks run under a guard; the guard does not interrupt infinite loops or blocking calls.

## 10. Performance (non-functional, SHOULD)

Target hardware: MacBook Air 2014. No continuous timers; `refreshInterval` of at least 30 s unless data is live;
no work in `create()` beyond building actors; asynchronous I/O only; small actor trees. The host ticks every 5 s and
throttles per widget; storage writes are debounced; settings are written atomically.

## 11. Accessibility and localisation (SHOULD)

Honour `host.a11y`; name informative actors; no colour-only information; all strings in `locale/<lang>.json` or
`{lang: text}` objects; no hard-coded left/right. Locale resolution: full locale, language, `en`, first entry.

## 12. Distribution

`.pulsarwidget` archives, `index.json` catalogues, mandatory SHA-256, optional gpg/minisign signatures, consent at
install: [distribution.md](distribution.md). Default catalogue URL: not published.

## 13. Roadmap (not implemented)

Control Centre host; out-of-process rendering (the only route to a real sandbox); a graphical store; enforcement of
`dbus`/`gsettings`/`filesystem-write`; per-widget preference pages beyond the generated editor; catalogue signing of
the index itself.

## 14. Differences from v1

[migration.md](migration.md).
