# Pulsar Liquid Glass

The **Liquid Glass** GNOME Shell extension as shipped in **Pulsar OS**: the
translucent, refractive "liquid glass" effect (blur, tint, specular highlights,
edge lighting) applied to the top bar and its menus, Quick Settings,
notifications, OSDs, the dock and selected application windows.

## Provenance and licence

This is a redistribution of
[ryohsuke1231/liquid-glass](https://github.com/ryohsuke1231/liquid-glass) by
Ryosuke Watanabe, **licensed under the MIT License** — see [`LICENSE`](LICENSE).
The original project is the work of its author; Pulsar OS builds on it and
thanks them for releasing it.

The UUID is deliberately left unchanged (`liquid-glass@thinkingcoding1231.gmail.com`)
so that this build stays compatible with the upstream extension and with
users' existing settings.

## The Pulsar desktop suite

- **Liquid Glass** — this repository: the glass shared by every panel.
- **[Pulsar CC 27](https://github.com/Agnell02010/Pulsar-CC-27-Gnome)** — the macOS-style Control Center.
- **[Pulsar Notification Center](https://github.com/Agnell02010/Pulsar-Notification-Center)** — the notifications and widgets drawer.

On a machine that still has the Control Centre shipped with the ISO
(`macos-control-centre@pulsar.local`), disable it: it carries an older
Notification Center of its own and would open a second, outdated drawer.

## What Pulsar OS changes

The only Pulsar-specific code is the **dock glass profile**: the dock is a wide,
short surface, so applying the shared glass profile to it makes the edge lens
collapse into a thin rim. The dock therefore gets its own profile, read from the
`dock-glass-*` keys of the schema:

| Purpose | Key | Uniform in the shader |
| --- | --- | --- |
| Enable the effect on the dock | `enable-dock-glass` | — |
| Edge profile exponent (dock override) | `dock-glass-shape-n` | `profile_shape_n` |
| Peak refraction height (dock override) | `dock-glass-max-z` | `max_z` |
| Displacement scale (dock override) | `dock-glass-displacement` | `displacement_scale` |
| IOR (dock override) | `dock-glass-ior` | — |
| Corner radius, tint, expand | `dock-corner-radius`, `dock-tint-color`, `dock-glass-expand` | — |

A value of `0` means "inherit the shared profile". The implementation lives in
`src/dockManager.ts` (`_applyDockGlassProfile`, `_bindDockGlassProfile`,
`_applyMagnifyOverflow`) and compiles to `dist/dockManager.js`.

> **Note on `src/` vs `dist/`:** `src/` is the upstream TypeScript source and
> `dist/` is the JavaScript that GNOME Shell actually loads. The Pulsar OS
> build ships extra modules and runtime fixes that live in `dist/` only:
> `dist/animation/jiggle.js`, `dist/rendering/cursorLight.js`, the jiggle
> integration in the menu/quick-settings code, the current `applicationManager`
> and `uiManager` changes, and the stage-copy/blur-pool fixes in
> `dist/rendering/` and `dist/diagnostics/glass.js`.
>
> A plain `npm run build` recompiles `dist/` from `src/` and would drop those
> Pulsar changes, so treat the committed `dist/` as the shipped source unless
> you port them to TypeScript first. `npm run pack` does **not** clean `dist/`
> first, which is why the extra files survive a pack. `dist/dialogManager.js`
> and `dist/notificationCenterGlass.js` are also hand-written with no
> TypeScript source. If you replace `dist/` by hand, restore those files from
> git before rebuilding.

## Installation

```sh
git clone https://github.com/Agnell02010/Pulsar-Liquid-Glass.git
cd Pulsar-Liquid-Glass
./install.sh
```

`install.sh` copies the extension into
`~/.local/share/gnome-shell/extensions/liquid-glass@thinkingcoding1231.gmail.com`,
compiles the GSettings schema and enables it. It reads the UUID from
`metadata.json`, so it is safe to re-run and does not depend on the folder's
name.

Manual install, if you prefer:

```sh
mkdir -p ~/.local/share/gnome-shell/extensions/liquid-glass@thinkingcoding1231.gmail.com
cp -r . ~/.local/share/gnome-shell/extensions/liquid-glass@thinkingcoding1231.gmail.com/
gnome-extensions enable liquid-glass@thinkingcoding1231.gmail.com
```

On Wayland, log out and back in after installing or replacing the extension.

## Rebuilding from source

```sh
npm install
npm run build      # tsc -> dist/
npm run pack       # builds and produces the extension bundle
```

> Do not run `rm -rf dist` yourself: `dist/dialogManager.js` and
> `dist/notificationCenterGlass.js` have no TypeScript source and would be
> lost, leaving `extension.js` with an import that no longer resolves. See the
> note above.

## Settings

The schema ships the **exact Pulsar OS settings as its defaults**, copied from
the live Pulsar OS machine: glass optics and levels (ior, displacement, max-z,
rim, sheen, specular, shadows, ambient occlusion), blur downscale (1 = full
resolution), blur/tint/saturation/corner radius for dock, menus, panel menu,
quick settings, notifications, OSD, applications, desktop menu and desktop
widgets, adaptive text settings, menu springs, jiggle and cursor light,
launcher, and desktop clock. A fresh clone therefore looks exactly like the
Pulsar OS screenshots with no manual tuning.

`preset.dconf` is the same configuration as a `dconf dump` of
`/org/gnome/shell/extensions/liquid-glass/`. `install.sh` loads it
automatically on a machine that has no Liquid Glass settings yet, and keeps
existing settings on a tuned machine. To force the Pulsar OS preset on an
existing machine (after backing it up):

```sh
dconf dump /org/gnome/shell/extensions/liquid-glass/ > liquid-glass-backup.ini
./install.sh --reset-settings
```

To restore your backup:
`dconf load /org/gnome/shell/extensions/liquid-glass/ < liquid-glass-backup.ini`.
