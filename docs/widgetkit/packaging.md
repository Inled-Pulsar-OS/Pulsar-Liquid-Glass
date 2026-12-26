# Packaging a widget for Arch and Debian

A system package installs one folder into `/usr/share/pulsar-widgets/<id>/` and nothing else (no scripts, no
services). Widgets installed this way are **implicitly granted** their permissions (see
[permissions.md](permissions.md)), because the user trusts the package. The host watches the directory, so installing
or removing the package updates the gallery without logging out.

Name: `pulsar-widget-<name>`. Dependencies: `pulsaros-gnome` (the shell, Liquid Glass and the Notification Centre), plus
the tool you declared with `exec:` (an `optdepends` on Arch, `Recommends` on Debian). Architecture: `any` / `all`.

Source tree:

```
pulsar-widget-hello/
└── usr/share/pulsar-widgets/org.example.hello/{widget.json,widget.js,icon.svg,LICENSE,locale/}
```

## Arch: `PKGBUILD` template

```bash
# Maintainer: Your Name <you@example.org>
pkgname=pulsar-widget-hello
pkgver=1.0.0                     # keep equal to "version" in widget.json
pkgrel=1
pkgdesc="Hello widget for Pulsar WidgetKit: desktop and Notification Centre"
arch=(any)
url="https://example.org/hello"
license=(GPL3)
depends=(pulsaros-gnome)
# optdepends=('codexbar: the program this widget runs')
source=("$pkgname-$pkgver.tar.gz")
sha256sums=(SKIP)                # use the real hash for a release

package() {
    cd "$srcdir/$pkgname-$pkgver"
    _id=org.example.hello
    find "usr/share/pulsar-widgets/$_id" -type f -print0 | while IFS= read -r -d '' f; do
        install -Dm644 "$f" "$pkgdir/$f"
    done
    install -Dm644 "usr/share/pulsar-widgets/$_id/LICENSE" "$pkgdir/usr/share/licenses/$pkgname/LICENSE"
}
```

Alternative: download the `.pulsarwidget` as the `source` and unzip it into `$pkgdir/usr/share/pulsar-widgets/`; the
package then ships the exact bytes you hashed.

## Debian: `DEBIAN/control` template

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
mkdir -p staging && cp -r usr DEBIAN staging/
chmod -R go-w staging && find staging -type d -exec chmod 755 {} +
dpkg-deb --root-owner-group --build staging pulsar-widget-hello_1.0.0_all.deb
```

Add `usr/share/doc/pulsar-widget-hello/copyright` if your licence needs it.

## Checklist

* folder name == `id`; `pkgver` == manifest `version`;
* `pulsar-widget validate -W` clean on the installed folder;
* the licence file is in the package;
* the permissions are the narrowest that work, and the description says why.

Real examples: `pulsar-widget-codexbar` in the PKG repository. The CLI itself ships as the `pulsar-widgetkit` package.
