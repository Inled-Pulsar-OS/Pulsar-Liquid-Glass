# hello-widget: a WidgetKit template

A working widget for the desktop and the Notification Centre. Copy the `org.example.hello` folder and:

1. Choose your id (reverse DNS of a domain you control, lowercase), rename the **folder** and change `"id"` in
   `widget.json` to the same value. The loader refuses a package whose folder name differs from its id.
2. Edit `widget.json` (name, description, sizes, category), `widget.js`, `icon.svg`, and `locale/*.json`.
3. Try it as a user, no root needed:

```sh
mkdir -p ~/.local/share/pulsar-widgets
cp -r org.example.hello ~/.local/share/pulsar-widgets/
```

4. Add it: open the Notification Centre, press **Edit Widgets…**, find "Hello" and choose
   Desktop or Notification Centre. Edits to the files are picked up automatically (about a second after saving).
   Errors appear in `journalctl --user -f -o cat /usr/bin/gnome-shell` with the prefix `[WidgetKit]`.

Everything is documented in [`docs/widgetkit-tutorial.md`](../../docs/widgetkit-tutorial.md) and
[`docs/widgetkit-spec.md`](../../docs/widgetkit-spec.md). To ship it as a package, see
[`docs/widgetkit-packaging.md`](../../docs/widgetkit-packaging.md).
