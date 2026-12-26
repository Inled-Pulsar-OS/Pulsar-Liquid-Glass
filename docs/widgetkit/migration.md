# Migrating from v1 to v2

v1 widgets (`"spec": 1`) keep loading unchanged. v2 is opt-in.

| | v1 | v2 |
|---|---|---|
| version key | `"spec": 1` | `"apiVersion": 2` |
| id | `^[a-z0-9]+(\.[a-z0-9-]+)+$` | stricter, at most 100 characters (see [manifest.md](manifest.md)) |
| `name`, `version` | optional | required (`version` is semver) |
| unknown `hosts` keys | ignored | `cc` warns, others are errors |
| `permissions` | informational | declared, shown, consent-gated, mediated APIs |
| `host.settings` | `null` | the settings object |
| `host.storage`, `after`, `a11y`, `http`, `exec`… | absent | present |
| `refresh()` rate | every 5 s | every `refreshInterval` (default 30 s) |
| sizes | one fixed size | `desktop.sizes` and a picker |

## Steps

1. Replace `"spec": 1` with `"apiVersion": 2`; add `version` (semver) and `name` if missing.
2. Run `pulsar-widget validate .` and fix what it reports (permission strings now have a grammar).
3. If your widget exec'd or read files directly, switch to `host.exec` / `host.readFile` and keep the permission, or
   leave the direct calls and accept the linter warning.
4. Set `refreshInterval` to what you need. If you relied on a 5 s tick, say so explicitly (and reconsider).
5. Move constants users may want to change into `settings`.

## Dual manifest (for packages that must work on old and new systems)

Put **both** keys: `"spec": 1, "apiVersion": 2`. Old hosts read it as v1 and ignore the rest; new hosts read it as v2.
Write the code so it runs in both (`host.settings?.get('x') ?? DEFAULT`, `host.storage?.…`). The codexbar widget does
this. A `spec` other than 1 without `apiVersion` is an error.

## Compatibility rules

* A host supports a list of API majors (now 1 and 2). A manifest whose `apiVersion` is not supported is skipped with a
  message. `minApi` ("2.0") lets a widget require a newer minor.
* Within a major, additions are backwards compatible (new optional fields, new `host` members); anything else bumps the
  major. Old majors stay supported as long as the changelog says so.
