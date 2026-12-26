# FAQ

**Where do I see errors?** `journalctl --user -b -o cat /usr/bin/gnome-shell | grep WidgetKit`. Lines start with
`[WidgetKit] <id>`. For your own messages use `host.log(...)`. `pulsar-widget validate` catches most problems before
you load anything.

**My widget does not appear.** Run `pulsar-widget list` (is it installed? is the id the folder name?) and `pulsar-widget
validate <folder>`. A package with an invalid manifest is skipped and logged. Then `pulsar-widget enable <id>`.

**It appears with a warning triangle.** `create()` threw, returned no `actor`, or `refresh()` failed three times. The
log has the exception. Save the file to reload.

**`host.http` (or `host.exec`) is undefined.** The permission is not declared, or not allowed yet. See
`host.permissions` and `pulsar-widget list`; allow with `pulsar-widget grant <id>` or in **Edit Widget…**.

**Can I use `fetch`, `Soup` or `GLib.spawn` directly?** It works (there is no sandbox) but the linter warns, users do not
see it in the permission list, and it will break if a sandbox ever arrives. Use the mediated APIs.

**How often is `refresh()` called?** At most every `refreshInterval` seconds (default 30). `host.requestRefresh()` forces one.

**Can the user resize my widget?** They choose among the `desktop.sizes` you declare. Free resizing is not supported.

**Can a widget have a Control Centre tile?** Not yet: `cc` is roadmap ([spec-v2.md](spec-v2.md#4-hosts-and-sizes)).

**How do I store a token?** Do not. Settings and storage are plain files. If you need a secret, read it from the
user's keyring with a tool declared under `exec`.

**Where are the user's settings?** `~/.config/pulsar-widgets/<id>/settings.json`; storage in
`~/.local/state/pulsar-widgets/<id>/storage.json`.

**Do I need to log out after installing?** No. Changes inside a package folder are picked up within about a second;
modules your entry imports itself (`import './lib.js'`) are cached by the shell until the next login.

**v1 widget, do I have to migrate?** No. See [migration.md](migration.md).

**Can I make a widget for another desktop?** No: the host runs inside GNOME Shell (GJS).

**The default catalogue gives an error.** It is not published yet. `pulsar-widget catalog add <your index.json url>`.
