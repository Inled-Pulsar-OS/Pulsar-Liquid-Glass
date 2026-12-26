# Pulsar WidgetKit

WidgetKit is how you write a widget for Pulsar OS. A widget is a folder with a manifest (`widget.json`) and a
JavaScript module. It shows up on the desktop and in the Notification Centre, next to the built-in widgets, and users
install it with one command.

Status of this documentation: **API 2.0**. Every page says plainly what is implemented and what is roadmap.

## Start here

| You want to… | Read |
|---|---|
| Build and run your first widget (10 minutes, with the CLI) | [tutorial.md](tutorial.md) |
| Know every field of `widget.json` | [manifest.md](manifest.md) |
| Know what the `host` object gives your code | [host-api.md](host-api.md) |
| Let users configure the widget | [settings.md](settings.md) |
| Understand permissions, consent and what is NOT protected | [permissions.md](permissions.md) |
| Publish, install from a catalogue, build packages | [distribution.md](distribution.md) and [packaging.md](packaging.md) |
| Move a v1 widget to v2 | [migration.md](migration.md) |
| Check something in a precise, normative form | [spec-v2.md](spec-v2.md) |
| Verify the parts that need a real desktop | [testing.md](testing.md) |
| Quick answers | [faq.md](faq.md) |
| What changed | [changelog.md](changelog.md) |

## The pieces

```
widget folder  --pulsar-widget pack-->  org.example.hello-1.0.0.pulsarwidget  (+ .sha256, + optional signature)
      |                                            |
      | pulsar-widget link (development)           | pulsar-widget install <file | url | id>
      v                                            v
~/.local/share/pulsar-widgets/<id>/     <-- read by the host inside GNOME Shell (desktop + Notification Centre)
```

* The **host** (Liquid Glass for the desktop, the Notification Centre) draws the card and runs your module.
* The **CLI** `pulsar-widget` (package `pulsar-widgetkit`, plain Python 3, no dependencies) creates, validates, packs,
  installs and updates widgets.
* A **catalogue** is a static `index.json` anyone can host. There is no central store.
* Manifest schemas: [`schema/widget.schema.json`](../../schema/widget.schema.json) and
  [`schema/index.schema.json`](../../schema/index.schema.json).
* Template to copy: [`templates/hello-widget`](../../templates/hello-widget). Real widget:
  [`pulsar-widget-codexbar`](https://github.com/Inled-Pulsar-OS/PKG/tree/main/pulsar-widget-codexbar).

## What this is not

Widgets are **trusted code** running inside the desktop shell with the user's privileges. Permissions are declared,
shown and partly enforced on the host API, but there is **no sandbox**. Read [permissions.md](permissions.md) before you
install or publish anything.

## Credits

* Liquid Glass is a Pulsar OS port based on the open-source *Liquid Glass* GNOME Shell extension by Ryosuke Watanabe
  (MIT licence); see the `LICENSE` and `NOTICE` files of this repository for the full terms and the font credits.
* The WidgetKit design (manifest, host API, consent, CLI, catalogue) was written for Pulsar OS by Inled Group.
* JSON Schema is the draft 2020-12 standard; the CLI ships a tiny validator for the subset it needs
  (`jsonschema_lite.py`) so it needs no third-party package.
* Archive hardening follows the well-known zip-slip and decompression-bomb advice (OWASP, CWE-22, CWE-409).
* The widgets you install keep their own authors and licences; the CLI shows them before installing.

Writing a normal application instead? See `pulsar-uikit/docs` in the PKG repository.
