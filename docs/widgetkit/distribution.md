# Distribution and publishing

Nothing here uploads anything for you. WidgetKit has no central store: a **catalogue** is a static `index.json` that
anyone can host (any web server, GitHub Pages, an S3 bucket). The default catalogue URL built into the CLI,
`https://hosted.inled.es/pulsar-widgets/index.json`, is **not published yet**; until it is, point the CLI at yours.

## The `.pulsarwidget` file

A zip with exactly one top-level folder named after the widget id:

```
org.example.hello-1.0.0.pulsarwidget
└── org.example.hello/widget.json, widget.js, icon.svg, locale/…
```

`pulsar-widget pack <folder>` builds it reproducibly (sorted entries, fixed 1980-01-01 timestamps, mode 0644, stored
without compression tricks) so the same source always gives the same SHA-256, and writes
`<file>.pulsarwidget.sha256` next to it. Optional: `--sign gpg --key <keyid>` (writes `.asc`) or
`--sign minisign --key <secret-key-file>` (writes `.minisig`).

### Install checks

`pulsar-widget install` refuses the archive if any of these fail (each has a test):

* archive over 10 MiB, more than 200 files, a file over 5 MiB, more than 20 MiB unpacked, compression ratio over 500 for
  files over 1 MiB (bombs);
* a path that is absolute, has `..`, backslashes, NUL, a drive letter, hidden components, more than 6 levels or 200
  characters, characters outside `[A-Za-z0-9._@+-]` per component, or case-insensitive duplicates (zip-slip);
* a second top-level entry, or a top-level folder different from the manifest `id`;
* symlinks, devices, FIFOs, executable bits, encrypted entries;
* file types outside the allow-list in [manifest.md](manifest.md#package-contents);
* an invalid manifest (the same validation as `pulsar-widget validate`), or a missing entry file;
* a SHA-256 that does not match when one is required.

It unpacks into a temporary folder and moves it into place only after everything passed, so a failed install leaves
nothing behind. Then it shows author, licence, version and permissions and asks to confirm (`-y` skips the question,
never the checks). It records consent for the permissions you approved.

## Catalogue format

[`schema/index.schema.json`](../../schema/index.schema.json). Example:

```json
{
  "indexVersion": 1,
  "name": "Example catalogue",
  "generated": "2026-12-26T10:00:00Z",
  "widgets": [
    {
      "id": "org.example.hello",
      "name": "Hello",
      "description": "A greeting and the time.",
      "author": "Your Name <you@example.org>",
      "license": "GPL-3.0-or-later",
      "versions": [
        { "version": "1.0.0", "apiVersion": 2, "minApi": "2.0",
          "url": "org.example.hello-1.0.0.pulsarwidget",
          "sha256": "<64 hex characters>", "size": 4121,
          "signature": "org.example.hello-1.0.0.pulsarwidget.asc",
          "hosts": ["desktop", "nc"], "permissions": [], "released": "2026-12-26", "yanked": false }
      ]
    }
  ]
}
```

* `url` and `signature` are `https://…` or relative to the index. Plain `http://` is accepted only for loopback (tests).
  Redirects are re-checked against the same rules.
* `sha256` is **mandatory**; the CLI refuses an entry without it, and compares it with the downloaded bytes before
  anything is unpacked.
* `yanked: true` hides a version from install and update (an existing install keeps working).
* The permissions in the index are only for display and search; the manifest inside the archive decides.
* Build it from a folder of `.pulsarwidget` files: `pulsar-widget index ./releases -o ./releases/index.json --name "My widgets"`
  (add `--base-url https://example.org/widgets/` for absolute URLs). It reads each manifest and computes the hash, size
  and permissions.

## Installing

```sh
pulsar-widget catalog add https://example.org/widgets/index.json     # stored in ~/.config/pulsar-widgets/config.json
pulsar-widget search weather
pulsar-widget install org.example.hello                              # newest compatible version
pulsar-widget install org.example.hello --version 1.0.0
pulsar-widget install https://example.org/x.pulsarwidget --sha256 <hash>   # a direct URL always needs the hash
pulsar-widget install ./x.pulsarwidget                               # a local file
pulsar-widget update --check        # exit status 2 when updates exist
pulsar-widget update --all
```

`PULSAR_WIDGET_CATALOG=url1,url2` overrides the list for one command. TLS certificates are always verified.
A version whose `minApi` is newer than the host, or whose `apiVersion` the host does not support, is not offered.

## Signatures (optional, but recommended)

Trust is explicit. List the keys you trust in `~/.config/pulsar-widgets/config.json`:

```json
{ "catalogs": ["https://example.org/widgets/index.json"],
  "trustedKeys": { "gpg": ["FINGERPRINT"], "minisign": ["RWQ…public key…"] },
  "requireSignature": false }
```

With `requireSignature: true` (or `--require-signature`) an unsigned or wrongly signed archive is refused. gpg is
verified through `gpg --status-fd` and must report a valid signature by a trusted fingerprint. minisign needs the
`minisign` tool; **the minisign path has not been tested on the development machine** (not installed), only gpg is.
`pulsar-widget verify <file> [--sha256 H] [--sig FILE]` checks an archive without installing it.

## Publishing checklist

1. `pulsar-widget validate -W <folder>` is clean; test on a real desktop ([testing.md](testing.md)).
2. Bump `version` (semantic versioning; a new permission deserves at least a minor bump and a note in the changelog).
3. `pulsar-widget pack`, keep the printed SHA-256.
4. Sign it, if you can.
5. Upload the `.pulsarwidget`, its `.sha256` and signature to your host, regenerate `index.json` with `pulsar-widget index`,
   upload it. Never overwrite an existing version file: publish a new version, or mark the old one `yanked`.
6. Test as a user: `pulsar-widget install <id>` from a clean account.

See [packaging.md](packaging.md) to ship the same widget as an Arch or Debian package.
