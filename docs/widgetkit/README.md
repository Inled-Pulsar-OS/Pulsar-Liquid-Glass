# WidgetKit documentation has moved

The WidgetKit specification, guides, JSON Schemas, widget template, conformance fixtures and the `pulsar-widget` CLI now
live in their own repository, which is the source of truth: **https://github.com/Inled-Pulsar-OS/pulsar-widgetkit**
(in the PKG monorepo: `PKG/pulsar-widgetkit`, a submodule). Start at its `docs/README.md`; the normative text is
`docs/spec-v2.md`.

What stays here, because the desktop host needs it:

* the host implementation: `macos/lib/widgetkit*.js`, `macos/widgets/pluginWidget.js`, `macos/macosWidgetManager.js`;
* the host tests: `tests/widgetkit/` (`sh tests/widgetkit/run.sh`);
* **vendored copies** of `schema/`, `templates/hello-widget/org.example.hello` and `tests/widgetkit/conformance/`.
  Do not edit them here: change them in pulsar-widgetkit and run `scripts/sync-widgetkit.sh` (this repository), or
  `scripts/export-to-liquid-glass.sh` (there). `scripts/sync-widgetkit.sh --check` reports drift.
