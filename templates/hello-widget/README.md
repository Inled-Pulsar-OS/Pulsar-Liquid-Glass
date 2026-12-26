# hello-widget: a WidgetKit template

A working widget (apiVersion 2) for the desktop and the Notification Centre, with four settings, two desktop sizes,
private storage and Spanish strings. You normally do not copy it by hand: the `pulsar-widget` command does it.

```sh
pulsar-widget init com.mydomain.clock --name "My Clock"   # copies this template into ./com.mydomain.clock
pulsar-widget link ./com.mydomain.clock                   # shows it as installed while you edit
pulsar-widget validate ./com.mydomain.clock               # manifest, schema, files, permissions lint
```

Then place it from **Edit Widgets…** in the Notification Centre (or `pulsar-widget enable com.mydomain.clock`).
Saved changes are picked up by the shell within about a second.

By hand: copy `org.example.hello` into `~/.local/share/pulsar-widgets/`, rename the **folder** and `"id"` to the same new
id (the loader refuses a package whose folder differs from its id), and edit `widget.json`, `widget.js`, `icon.svg` and
`locale/*.json`.

Start with the [tutorial](../../docs/widgetkit/tutorial.md); the [manifest](../../docs/widgetkit/manifest.md) and
[host API](../../docs/widgetkit/host-api.md) references list everything this template touches. The template itself is
CC0: do what you like with it.
