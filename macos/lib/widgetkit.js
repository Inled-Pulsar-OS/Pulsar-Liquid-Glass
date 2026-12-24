// Pulsar WidgetKit loader, v1 (docs/widgetkit-spec.md), desktop host only.
//
// A widget package is a folder with a widget.json manifest and an ES module:
//   /usr/share/pulsar-widgets/<id>/       (system packages)
//   ~/.local/share/pulsar-widgets/<id>/   (user; wins over the system one)
//
// This file only finds and validates packages and builds the `host` object a
// widget's create(host) receives; the actor, the glass, dragging and the menu
// belong to PluginWidget (../widgets/pluginWidget.js). Nothing here may throw
// into the shell: a broken package is skipped and logged.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

export const SPEC_VERSION = 1;
const ID_RE = /^[a-z0-9]+(\.[a-z0-9-]+)+$/;

export function widgetDirs() {
    return [
        GLib.build_filenamev([GLib.get_user_data_dir(), 'pulsar-widgets']),
        '/usr/share/pulsar-widgets',
    ];
}

function readJson(path) {
    const [ok, bytes] = GLib.file_get_contents(path);
    if (!ok)
        throw new Error('unreadable');
    return JSON.parse(new TextDecoder().decode(bytes));
}

// Text that is a string or {lang: text}: the user's language, then English, then any.
export function localized(value, fallback = '') {
    if (typeof value === 'string')
        return value;
    if (!value || typeof value !== 'object')
        return fallback;
    for (const lang of GLib.get_language_names()) {
        const short = lang.split(/[_.@]/)[0];
        if (value[lang])
            return value[lang];
        if (value[short])
            return value[short];
    }
    return value.en ?? Object.values(value)[0] ?? fallback;
}

// Returns the validated entry or throws with the reason.
function validate(dir, manifest) {
    if (manifest?.spec !== SPEC_VERSION)
        throw new Error(`unsupported spec ${manifest?.spec}`);
    if (typeof manifest.id !== 'string' || !ID_RE.test(manifest.id))
        throw new Error(`bad id "${manifest.id}" (reverse-DNS expected)`);
    if (GLib.path_get_basename(dir) !== manifest.id)
        throw new Error('folder name must be the widget id');
    const entry = manifest.entry ?? 'widget.js';
    if (typeof entry !== 'string' || entry.includes('/') || entry.includes('..'))
        throw new Error('entry must be a file name inside the package');
    if (!GLib.file_test(GLib.build_filenamev([dir, entry]), GLib.FileTest.IS_REGULAR))
        throw new Error(`entry ${entry} missing`);
    const hosts = manifest.hosts;
    if (!hosts || typeof hosts !== 'object' || !Object.keys(hosts).length)
        throw new Error('hosts missing');
    const desktop = hosts.desktop;
    let size = null;
    if (desktop) {
        size = Array.isArray(desktop.size) ? desktop.size : null;
        if (!size || size.length !== 2 || !size.every(n => Number.isFinite(n) && n >= 80 && n <= 1200))
            throw new Error('hosts.desktop.size must be [w, h] between 80 and 1200');
    }
    // Notification Centre: 'half' (a square card), 'full' (a wide one) or [w, h].
    const nc = hosts.nc;
    let ncSize = null;
    let ncKind = null;
    if (nc) {
        const s = nc.size;
        if (s === 'half' || s === undefined) {
            ncSize = [146, 146];
            ncKind = 'half';
        } else if (s === 'full') {
            ncSize = [301, 146];
            ncKind = 'full';
        } else if (Array.isArray(s) && s.length === 2 && s.every(n => Number.isFinite(n) && n >= 60 && n <= 400)) {
            ncSize = s;
            ncKind = s[0] > 200 ? 'full' : 'half';
        } else {
            throw new Error('hosts.nc.size must be "half", "full" or [w, h]');
        }
    }
    return {
        id: manifest.id,
        dir,
        entry,
        manifest,
        name: localized(manifest.name, manifest.id),
        description: localized(manifest.description, ''),
        category: manifest.category ?? 'all',
        desktopSize: size,
        desktopResizable: Boolean(desktop?.resizable),
        ncSize,
        ncKind,
        permissions: Array.isArray(manifest.permissions) ? manifest.permissions : [],
    };
}

// All usable packages on this system, by id (a user copy shadows the system one).
export function scanWidgets() {
    const found = new Map();
    for (const root of widgetDirs().reverse()) {  // system first, user overrides
        let enumerator;
        try {
            enumerator = Gio.File.new_for_path(root).enumerate_children(
                'standard::name,standard::type', Gio.FileQueryInfoFlags.NONE, null);
        } catch (e) {
            continue;  // no such directory: nothing installed there
        }
        for (let info = enumerator.next_file(null); info; info = enumerator.next_file(null)) {
            if (info.get_file_type() !== Gio.FileType.DIRECTORY)
                continue;
            const dir = GLib.build_filenamev([root, info.get_name()]);
            const manifestPath = GLib.build_filenamev([dir, 'widget.json']);
            if (!GLib.file_test(manifestPath, GLib.FileTest.IS_REGULAR))
                continue;
            try {
                const entry = validate(dir, readJson(manifestPath));
                found.set(entry.id, entry);
            } catch (e) {
                console.warn(`[WidgetKit] ${dir}: ${e.message ?? e}`);
            }
        }
        enumerator.close(null);
    }
    return found;
}

// Optional per-widget strings: <dir>/locale/<lang>.json, flat {"key": "text"}.
export function loadStrings(dir) {
    for (const lang of [...GLib.get_language_names(), 'en']) {
        for (const name of [lang, lang.split(/[_.@]/)[0]]) {
            const path = GLib.build_filenamev([dir, 'locale', `${name}.json`]);
            if (!GLib.file_test(path, GLib.FileTest.IS_REGULAR))
                continue;
            try {
                return readJson(path);
            } catch (e) {
                console.warn(`[WidgetKit] ${path}: ${e.message ?? e}`);
            }
        }
    }
    return {};
}

// Watches both package directories and calls onChange (debounced) when a
// package appears, changes or goes away, so no log out is needed.
export class WidgetWatcher {
    constructor(onChange) {
        this._onChange = onChange;
        this._monitors = [];
        this._timeout = 0;
        for (const root of widgetDirs()) {
            try {
                const m = Gio.File.new_for_path(root).monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null);
                m.connect('changed', () => this._schedule());
                this._monitors.push(m);
            } catch (e) {
                // Directory does not exist yet; found on the next login.
            }
        }
    }

    _schedule() {
        if (this._timeout)
            GLib.source_remove(this._timeout);
        this._timeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 800, () => {
            this._timeout = 0;
            try {
                this._onChange();
            } catch (e) {
                console.error(`[WidgetKit] reload failed: ${e}`);
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    destroy() {
        if (this._timeout)
            GLib.source_remove(this._timeout);
        this._timeout = 0;
        for (const m of this._monitors)
            m.cancel();
        this._monitors = [];
    }
}

// Loads the package's module and runs create(host). Returns the instance
// ({actor, refresh?, destroy?}); throws if the package is broken.
export async function instantiate(entry, host) {
    const path = GLib.build_filenamev([entry.dir, entry.entry]);
    // The module cache is keyed by URL: the mtime makes an updated package load fresh code.
    const mtime = Gio.File.new_for_path(path).query_info('time::modified', Gio.FileQueryInfoFlags.NONE, null)
        .get_modification_date_time().to_unix();
    const url = `file://${path}?v=${mtime}`;
    const module = await import(url);
    const widget = module.default;
    if (!widget || typeof widget.create !== 'function')
        throw new Error('module must export default {create(host)}');
    const instance = widget.create(host);
    if (!instance?.actor)
        throw new Error('create() must return {actor}');
    return instance;
}

// Runs one instance of a package for one host ('desktop' or 'nc') and keeps
// everything the package does inside it. The host (PluginWidget, the
// Notification Centre) draws the background; the package only gives an actor.
const REFRESH_FAILURES = 3;

export class PluginRuntime {
    // opts: {kind, size: [w, h], theme, openPreferences, onFailure}
    constructor(entry, opts) {
        this.entry = entry;
        this.kind = opts.kind;
        this.size = opts.size;
        this.theme = opts.theme;
        this._openPreferences = opts.openPreferences ?? (() => {});
        this._onFailure = opts.onFailure ?? (() => {});
        this.instance = null;
        this.failed = false;
        this._failures = 0;
        this._timers = [];
        this._themeCallbacks = [];
        this._resizeCallbacks = [];
        this._dead = false;
    }

    // Resolves to the package's actor, or null (and onFailure) if it could not start.
    async load() {
        try {
            const strings = loadStrings(this.entry.dir);
            const host = {
                kind: this.kind,
                size: this.size,
                theme: this.theme,
                dir: this.entry.dir,
                strings,
                tr: (key, fallback) => strings[key] ?? fallback ?? key,
                settings: null,
                onTheme: cb => this._themeCallbacks.push(cb),
                onResize: cb => this._resizeCallbacks.push(cb),
                openPreferences: () => this._openPreferences(),
                timer: (seconds, fn) => {
                    const id = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, Math.max(1, seconds), () => {
                        this.guard('timer', fn);
                        return GLib.SOURCE_CONTINUE;
                    });
                    this._timers.push(id);
                    return id;
                },
            };
            const instance = await instantiate(this.entry, host);
            if (this._dead) {
                try {
                    instance.destroy?.();
                    instance.actor.destroy();
                } catch (e) {}
                return null;
            }
            this.instance = instance;
            this.guard('refresh', () => instance.refresh?.());
            return instance.actor;
        } catch (e) {
            console.error(`[WidgetKit] ${this.entry.id}: ${e}`);
            this._fail();
            return null;
        }
    }

    // Runs package code; after a few failures in a row the widget is given up.
    guard(what, fn) {
        if (this._dead || !this.instance)
            return;
        try {
            fn();
            this._failures = 0;
        } catch (e) {
            console.error(`[WidgetKit] ${this.entry.id} ${what}: ${e}`);
            if (++this._failures >= REFRESH_FAILURES) {
                this._teardown();
                this._fail();
            }
        }
    }

    refresh() {
        this.guard('refresh', () => this.instance?.refresh?.());
    }

    setTheme(theme) {
        this.theme = theme;
        for (const cb of this._themeCallbacks)
            this.guard('onTheme', () => cb(theme));
    }

    setSize(size) {
        this.size = size;
        for (const cb of this._resizeCallbacks)
            this.guard('onResize', () => cb(size));
    }

    _fail() {
        if (this.failed)
            return;
        this.failed = true;
        try {
            this._onFailure();
        } catch (e) {}
    }

    _teardown() {
        const inst = this.instance;
        this.instance = null;
        if (!inst)
            return;
        try {
            inst.destroy?.();
        } catch (e) {
            console.error(`[WidgetKit] ${this.entry.id} destroy: ${e}`);
        }
        try {
            inst.actor.destroy();
        } catch (e) {}
    }

    destroy() {
        this._dead = true;
        for (const id of this._timers) {
            try {
                GLib.source_remove(id);
            } catch (e) {}
        }
        this._timers = [];
        this._teardown();
    }
}
