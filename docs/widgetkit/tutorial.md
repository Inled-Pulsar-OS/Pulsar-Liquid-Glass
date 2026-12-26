# Tutorial: your first widget in 10 minutes

You need a Pulsar OS desktop and the `pulsar-widgetkit` package (it gives you the `pulsar-widget` command). You do not
need to know GNOME Shell internals.

## 1. Create it (1 minute)

```sh
pulsar-widget init org.example.hello --name "Hello" --author "Your Name <you@example.org>"
cd org.example.hello
```

`init` copies the template into a folder named after the id. The id is reverse DNS of a domain you control, lowercase
(`com.yourname.clock`). The folder name must always equal the id.

```
org.example.hello/
├── widget.json      the manifest: name, sizes, settings, permissions
├── widget.js        your code
├── icon.svg         shown in the gallery
├── LICENSE
└── locale/{en,es}.json
```

## 2. Check it (30 seconds)

```sh
pulsar-widget validate .
```

It prints errors (the widget will not load), warnings (it loads, but fix them) and what permissions it asks for. Add
`-W` to treat warnings as errors in your CI.

## 3. See it on the desktop (2 minutes)

```sh
pulsar-widget link .            # makes ~/.local/share/pulsar-widgets/org.example.hello point at your folder
pulsar-widget enable org.example.hello
```

The widget appears on the desktop. You can also place it from **Edit Widgets…** in the Notification Centre. Now edit
`widget.js` and save: the host reloads it by itself within about a second. `pulsar-widget reload org.example.hello`
forces it.

If nothing shows, read the log: `journalctl --user -b -o cat /usr/bin/gnome-shell | grep WidgetKit`.

## 4. Understand the code (3 minutes)

```js
export default {
    create(host) {
        const label = new St.Label({text: host.settings.get('greeting')});
        const stop = host.settings.onChange(() => label.set_text(host.settings.get('greeting')));
        return {
            actor: label,                       // what the host puts in the card
            refresh() { /* called at most every refreshInterval seconds */ },
            destroy() { stop(); },              // free what you created
        };
    },
};
```

`create(host)` runs once per place (desktop and Notification Centre are separate instances). It returns an object with an
`actor` and optional `refresh()` and `destroy()`. The `host` object is everything you get: settings, storage, size,
theme, timers, and (if you declare permissions) network, running programs, files. Full list in [host-api.md](host-api.md).

## 5. Add a setting (2 minutes)

Open `widget.json` and add to `settings`:

```json
{ "key": "showSeconds", "type": "bool", "default": false,
  "label": { "en": "Show seconds", "es": "Mostrar segundos" } }
```

Save. Right-click the widget and choose **Edit Widget…**: the switch is there, with no UI code from you. Read it with
`host.settings.get('showSeconds')`; changes arrive through `host.settings.onChange`. More in [settings.md](settings.md).

## 6. Ask for a permission only if you need it

Need the network or to run a program? Declare it in `permissions` (`"network:api.example.org"`, `"exec:uptime"`) and
use `host.http.get(...)` or `host.exec([...])`. Users are shown the list and must allow it, see
[permissions.md](permissions.md). Without a declaration those APIs do not exist, which is also how you catch mistakes.

## 7. Pack and share it (1 minute)

```sh
pulsar-widget pack .            # writes org.example.hello-1.0.0.pulsarwidget and prints its sha256
pulsar-widget install org.example.hello-1.0.0.pulsarwidget
```

Install shows the author, licence and permissions and asks for confirmation. To publish for others, continue in
[distribution.md](distribution.md). When you are done developing: `pulsar-widget unlink org.example.hello`.

## Checklist

* `pulsar-widget validate -W .` is clean.
* Works in light and dark mode, at every size you declared, with an empty or broken network.
* No timers that tick faster than they need to; `refreshInterval` as large as is acceptable ([host-api.md](host-api.md#performance)).
* Every visible string is in `locale/<lang>.json`; the widget makes sense for a screen reader ([host-api.md](host-api.md#accessibility)).

Stuck? [faq.md](faq.md).
