# Packaging a widget

A widget package installs one folder into `/usr/share/pulsar-widgets/<id>/` and has no other files, scripts or services.
The loader watches that directory, so installing or removing the package updates the gallery without a log-out.

Package name convention: `pulsar-widget-<name>`. Runtime dependency: the Pulsar GNOME stack (`pulsaros-gnome`), which
brings the shell, the Liquid Glass extension and the Notification Centre. Architecture `any` / `all` (it is plain JS).

Starting layout of your source tree (any name):

```
pulsar-widget-hello/
└── usr/share/pulsar-widgets/org.example.hello/
    ├── widget.json
    ├── widget.js
    ├── icon.svg
    └── locale/{en,es}.json
```

## Arch Linux: `PKGBUILD`

```bash
# Maintainer: Your Name <you@example.org>
pkgname=pulsar-widget-hello
pkgver=1.0.0
pkgrel=1
pkgdesc="Hello widget for Pulsar WidgetKit: desktop and Notification Centre"
arch=(any)
url="https://example.org/hello"
license=(GPL3)
depends=(pulsaros-gnome)
source=("$pkgname-$pkgver.tar.gz")
sha256sums=(SKIP)

package() {
    cd "$srcdir/$pkgname-$pkgver"
    _id=org.example.hello
    _dest="$pkgdir/usr/share/pulsar-widgets/$_id"
    install -Dm644 "usr/share/pulsar-widgets/$_id/widget.json" "$_dest/widget.json"
    install -Dm644 "usr/share/pulsar-widgets/$_id/widget.js"   "$_dest/widget.js"
    install -Dm644 "usr/share/pulsar-widgets/$_id/icon.svg"    "$_dest/icon.svg"
    install -Dm644 "usr/share/pulsar-widgets/$_id/locale/en.json" "$_dest/locale/en.json"
    install -Dm644 "usr/share/pulsar-widgets/$_id/locale/es.json" "$_dest/locale/es.json"
}
```

Build: `makepkg -f` (add `-s` to install build dependencies), install: `sudo pacman -U pulsar-widget-hello-1.0.0-1-any.pkg.tar.zst`.
If your widget calls an external tool, list it in `optdepends` (the codexbar widget does).

## Debian: `.deb` from a staging directory

`DEBIAN/control` next to `usr/`:

```
Package: pulsar-widget-hello
Version: 1.0.0
Section: gnome
Priority: optional
Architecture: all
Maintainer: Your Name <you@example.org>
Depends: pulsaros-gnome
Description: Hello widget for Pulsar WidgetKit: desktop and Notification Centre
 A greeting, the time and a counter. Starting point for your own widget.
```

```sh
mkdir -p staging && cp -r usr staging/ && cp -r DEBIAN staging/
chmod -R go-w staging && find staging -type d -exec chmod 755 {} +        # dpkg-deb wants sane modes
dpkg-deb --root-owner-group --build staging pulsar-widget-hello_1.0.0_all.deb
sudo apt install ./pulsar-widget-hello_1.0.0_all.deb
```

## Checklist before publishing

* Folder name == `id` == the id you document; lowercase, reverse DNS of a domain you control.
* `widget.json` valid JSON, `spec` 1, sizes in range, `permissions` honest, `license` set and a licence file in the package
  (add `usr/share/licenses/<pkg>/LICENSE` on Arch, `usr/share/doc/<pkg>/copyright` on Debian) if your licence requires it.
* Tested by copying the folder into `~/.local/share/pulsar-widgets/` first.
* Works in light and dark mode, both hosts you declare, and with Spanish/English strings missing keys (fallbacks).
* No blocking calls; external commands have timeouts; no secrets; no files written outside the user's own directories.
* Bump `version` in `widget.json` together with the package version.

## Distribution

* Official Pulsar repositories: send the package source to the maintainers (`info@inled.es`) for review and signing.
* Your own repository: serve it as a normal pacman or apt repository and tell users how to add and trust your key.
* Single file: users can install the package with `pacman -U` / `apt install ./file.deb`. A `.pulsarwidget` bundle and a
  `pulsar-widget` command are on the [roadmap](widgetkit-spec.md#10-roadmap).
