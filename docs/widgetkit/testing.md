# Testing

## Automated (no desktop, no gnome-shell)

```sh
sh tests/widgetkit/run.sh          # from the Pulsar-Liquid-Glass folder
```

It runs, with XDG directories redirected to a temporary folder:

1. `core.test.mjs` (node): the pure rules (`macos/lib/widgetkitCore.js`) and the 108 conformance fixtures;
2. `loader.gjs.test.js` (gjs): scanning, settings and storage stores, consent, the runtime for v1 and v2, failure
   isolation, `HostApi` (exec, readFile, symlinks, http against a loopback server, rate limits);
3. `ui.mock.test.js` (gjs): the editor logic against mocks of St/Clutter/ModalDialog (it checks logic, not looks);
4. the Python suite of `pulsar-widgetkit/tests` (`python3 -m unittest discover -s tests`): the Python port against the
   same fixtures, schemas, archive hardening (zip-slip, symlinks, executables, bombs, sizes, ids), end-to-end CLI with a
   local catalogue, tampering, gpg signatures.

None of these starts gnome-shell or opens a window.

## Not verified live (needs a real GNOME Shell session; do these by hand)

Do it in a session you can afford to lose; a crash restarts the shell.

1. `pulsar-widget init org.test.demo && pulsar-widget link org.test.demo && pulsar-widget enable org.test.demo`:
   the widget appears on the desktop within a second.
2. Right-click it: **Edit Widget…** opens; each control changes the widget live; Escape closes; **Reset to defaults**
   works; with two sizes declared, the size buttons resize the card.
3. Edit `widget.js`, save: the widget reloads by itself. Edit `settings.json` by hand: the value changes.
4. Declare `exec:uptime`, restart the widget: the API is off, the editor shows the permission as not allowed; press
   **Allow**: it works. **Revoke** turns it off again.
5. Notification Centre: **Edit Widgets…** then **Edit…** on the widget opens the same editor.
6. `host.notify`, `host.openUrl`, `host.launchApp` really notify, open the browser and start the app.
7. Install the `pulsar-widget-codexbar` package: it still works (v1 behaviour and its new `refreshMinutes` setting).
8. Look in the journal for `[WidgetKit]` errors during all of the above.
