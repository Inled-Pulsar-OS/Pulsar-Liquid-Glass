# Changelog

## API 2.0 (WidgetKit v2), 2026-12

New
* Manifest `apiVersion: 2` with a JSON Schema (`schema/widget.schema.json`), semver `version`, `minApi`, `category`,
  `refreshInterval`, multiple desktop `sizes` with a picker.
* `settings`: six types, persisted as JSON overrides, delivered in `host.settings` with change events, file-monitor reload
  and the "Edit Widget…" editor (desktop context menu and Notification Centre gallery "Edit…").
* Declarative permissions with a grammar and risk levels; consent in `consent.json`; mediated `host.http`, `host.exec`,
  `host.readFile`, `host.notify`, `host.openUrl`, `host.launchApp`. Explicitly not a sandbox.
* `host.storage`, `host.after/clear/requestRefresh/log`, `host.locale/languages/a11y`, `host.api/id/version/permissions`.
* Watchdog (50 ms callbacks, 250 ms create), timer cap, refresh throttling.
* `pulsar-widget` CLI (package `pulsar-widgetkit`): init, link, validate, pack, install, remove, list, info, search,
  update, enable, disable, reload, grant, revoke, settings, index, catalog, verify.
* `.pulsarwidget` archives, hardened install, `index.json` catalogues, sha256 and gpg/minisign signatures.
* Documentation rewritten; template and codexbar widget updated.

Changed
* The loader now also watches inside each package folder (live reload of `widget.js` and `locale/` did not work
  before for files inside a package).
* Dot-directories are skipped; manifests over 64 KiB are refused.

Compatibility
* v1 manifests (`spec: 1`) load unchanged with the v1 `host` surface. A dual manifest (`spec: 1` + `apiVersion: 2`) is
  supported.

Known gaps: `cc` host, enforcement of `dbus`/`gsettings`/`filesystem-write`, live verification of the shell UI (see
[testing.md](testing.md)), minisign untested on the development machine, default catalogue not published.

## Spec v1

First public version: hosts `desktop` and `nc`, manifest validation, locale strings, failure isolation, live reload.
