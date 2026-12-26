# Permissions, consent and security

Read this before you install a widget from someone else or publish your own.

## The honest model

> **Widgets are trusted code.** They run inside GNOME Shell, in the same process as your desktop, with your privileges.
> A widget can `import 'gi://Gio'` and read any of your files, or `import 'gi://Soup'` and talk to any server, whether
> or not it declared anything. **WidgetKit is not a sandbox and must not be described as one.**

What permissions do give you:

1. **Declaration.** The manifest lists what the widget says it needs. Users, reviewers and tools can read it.
2. **Consent.** `pulsar-widget install` shows the list (with risk levels) and records your approval. **Edit Widget…**
   shows it too, with Allow and Revoke.
3. **Mediation.** The host APIs that reach outside (`host.http`, `host.exec`, `host.readFile`, `host.notify`,
   `host.openUrl`, `host.launchApp`) exist only when the permission is declared and approved, and are limited to what was
   declared (hosts, commands, paths) with rate and size limits. A well-behaved widget cannot do more than it declared.
4. **A linter.** `pulsar-widget validate` warns when the code imports `gi://Soup`, spawns processes or reads files
   directly, which bypasses the mediated APIs. This catches honest mistakes, not malice.

What they do not give you: protection from a malicious widget. Treat installing a widget like installing a program.

## Grammar

| Permission | Risk | Mediated by |
|---|---|---|
| `network` (any server) | medium | `host.http` |
| `network:<host>` or `network:*.<domain>` | low | `host.http` |
| `exec:<command>` or `exec:/abs/path` | high | `host.exec` |
| `filesystem-read:<path>` (`~/…` or absolute, no `..`) | medium (high for `/` or `~`) | `host.readFile` |
| `filesystem-write:<path>` | high | declaration only |
| `dbus:session:<name>` / `dbus:system:<name>` | medium / high | declaration only |
| `gsettings:<schema>` | medium | declaration only |
| `notifications` | low | `host.notify` |
| `open-url` | low | `host.openUrl` |
| `launch-app:<desktop-id>` | low | `host.launchApp` |

Unknown or malformed permissions make the manifest invalid. The risk of a widget is its highest permission.
"Declaration only" means the host cannot intercept it (the widget uses Gio directly); it is listed so users know what
the widget claims to do, nothing more. Prefer the narrowest form: `network:api.example.org`, not `network`.

## Where consent lives

`~/.config/pulsar-widgets/consent.json`: per widget id, the approved permission strings, the time and how (`cli`,
`editor`). A user package is granted only the declared permissions that appear there; an update that asks for a new
permission shows the difference and asks again (until you approve, the mediated APIs for the new one stay off).
Packages installed by the system package manager under `/usr/share/pulsar-widgets` are **implicitly granted**: you
trusted them when you installed the package (and pacman/apt verified its signature).

```sh
pulsar-widget list              # shows granted / NOT granted per widget
pulsar-widget grant org.example.hello
pulsar-widget revoke org.example.hello
```

## Threat model

| Threat | Handled? |
|---|---|
| Archive that writes outside the widget folder (zip-slip), symlinks, executables, device files, bombs | yes, at install ([distribution.md](distribution.md#install-checks)) |
| Download tampered with in transit or on the server | yes: TLS plus a mandatory SHA-256 pinned by the catalogue or by you |
| Catalogue entry swapped | partly: signatures (gpg/minisign) with keys you chose to trust; the hash alone trusts the catalogue |
| Update that quietly asks for more power | yes: new permissions are shown and need consent |
| Honest widget that overreaches by mistake | yes: mediated APIs are limited to the declaration |
| Widget code that is malicious | **no.** It runs as you. Only install authors you trust |
| Widget that freezes or slows the shell | partly: callbacks over 50 ms are logged, 3 failures disable it; an infinite loop still freezes the desktop |
| Reading secrets from `host.storage`/settings | not protected; they are plain files |

Roadmap (not implemented): running third-party widgets out of process, which is what a real sandbox needs.

## For widget authors

Declare the narrowest permissions; explain in your README why each is needed; never read credentials you do not need;
pass `exec` an argument vector; give every process a timeout; do not ship binaries.
