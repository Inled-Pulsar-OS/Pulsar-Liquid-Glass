// Pulsar WidgetKit loader (pulsar-widgetkit docs/spec-v2.md): finds and validates packages, builds the `host` object a
// widget's create(host) receives, and keeps whatever a widget does inside it.
//
//   /usr/share/pulsar-widgets/<id>/       (system packages)
//   ~/.local/share/pulsar-widgets/<id>/   (user; wins over the system one)
//
// The pure rules (manifest, settings, permissions) live in widgetkitCore.js; state on disk in widgetkitSettings.js;
// the permission-gated APIs in widgetkitApi.js; the settings editor in widgetkitUi.js. The actor, the glass,
// dragging and the menu belong to the host (../widgets/pluginWidget.js, the Notification Centre's pluginKit.js).
// Nothing here may throw into the shell: a broken package is skipped and logged.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Core from './widgetkitCore.js';
import {HostApi} from './widgetkitApi.js';
import {
    acquireSettings, releaseSettings, acquireStorage, releaseStorage, readConsent, writeConsent, readHostState, writeHostState,
} from './widgetkitSettings.js';

export const SPEC_VERSION = Core.API_MAJOR;   // kept for older importers
export {Core, readConsent, writeConsent, readHostState, writeHostState};

const SLOW_MS = 50;
const SLOW_CREATE_MS = 250;
const MAX_MANIFEST_BYTES = 64 * 1024;
const MAX_TIMERS = 8;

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
    if (bytes.length > MAX_MANIFEST_BYTES)
        throw new Error(`larger than ${MAX_MANIFEST_BYTES} bytes`);
    return JSON.parse(new TextDecoder().decode(bytes));
}

// Text that is a string or {lang: text}: the user's language, then English, then any.
export function localized(value, fallback = '') {
    return Core.localized(value, GLib.get_language_names(), fallback);
}

// Returns the validated entry or throws with the reason. `system` is true for /usr/share packages.
function validate(dir, manifest, system) {
    const res = Core.validateManifest(manifest, {dirName: GLib.path_get_basename(dir)});
    if (!res.ok) {
        const e = res.errors[0];
        throw new Error(e.path ? `${e.path}: ${e.message}` : e.message);
    }
    const n = res.normalized;
    if (!GLib.file_test(GLib.build_filenamev([dir, n.entry]), GLib.FileTest.IS_REGULAR))
        throw new Error(`entry ${n.entry} missing`);
    const settingsSchema = Object.freeze(n.settings);
    return {
        id: n.id,
        dir,
        entry: n.entry,
        manifest,
        apiVersion: n.apiVersion,
        version: n.version ?? '',
        system,
        warnings: res.warnings,
        name: localized(n.name, n.id),
        description: localized(n.description, ''),
        category: n.category,
        desktopSize: n.hosts.desktop?.size ?? null,
        desktopSizes: n.hosts.desktop?.sizes ?? [],
        desktopResizable: (n.hosts.desktop?.sizes?.length ?? 0) > 1,
        ncSize: n.hosts.nc?.size ?? null,
        ncKind: n.hosts.nc?.kind ?? null,
        permissions: n.permissions.map(p => p.raw),
        permissionsParsed: n.permissions,
        settingsSchema,
        refreshInterval: n.refreshInterval,
    };
}

// All usable packages on this system, by id (a user copy shadows the system one).
export function scanWidgets() {
    const found = new Map();
    const [userRoot, systemRoot] = widgetDirs();
    for (const root of [systemRoot, userRoot]) {  // system first, user overrides
        const system = root === systemRoot;
        let enumerator;
        try {
            enumerator = Gio.File.new_for_path(root).enumerate_children(
                'standard::name,standard::type', Gio.FileQueryInfoFlags.NONE, null);
        } catch (e) {
            continue;  // no such directory: nothing installed there
        }
        for (let info = enumerator.next_file(null); info; info = enumerator.next_file(null)) {
            if (info.get_file_type() !== Gio.FileType.DIRECTORY || info.get_name().startsWith('.'))
                continue;
            const dir = GLib.build_filenamev([root, info.get_name()]);
            const manifestPath = GLib.build_filenamev([dir, 'widget.json']);
            if (!GLib.file_test(manifestPath, GLib.FileTest.IS_REGULAR))
                continue;
            try {
                const entry = validate(dir, readJson(manifestPath), system);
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
        for (const name of [lang, lang.replace(/[.@].*$/, ''), lang.split(/[_.@]/)[0]]) {
            const path = GLib.build_filenamev([dir, 'locale', `${name}.json`]);
            if (!GLib.file_test(path, GLib.FileTest.IS_REGULAR))
                continue;
            try {
                const strings = readJson(path);
                if (strings && typeof strings === 'object' && !Array.isArray(strings))
                    return strings;
            } catch (e) {
                console.warn(`[WidgetKit] ${path}: ${e.message ?? e}`);
            }
        }
    }
    return {};
}

// Watches both package directories and every package folder in them, and calls onChange (debounced) when a
// package appears, changes or goes away, so no log out is needed. (Watching a directory does not report changes
// inside its subdirectories, so each package folder, and its locale folder, gets a monitor of its own.)
export class WidgetWatcher {
    constructor(onChange) {
        this._onChange = onChange;
        this._monitors = [];
        this._packageMonitors = [];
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
        this._watchPackages();
    }

    _watchPackages() {
        for (const m of this._packageMonitors)
            m.cancel();
        this._packageMonitors = [];
        for (const root of widgetDirs()) {
            let enumerator;
            try {
                enumerator = Gio.File.new_for_path(root).enumerate_children(
                    'standard::name,standard::type', Gio.FileQueryInfoFlags.NONE, null);
            } catch (e) {
                continue;
            }
            for (let info = enumerator.next_file(null); info; info = enumerator.next_file(null)) {
                if (info.get_file_type() !== Gio.FileType.DIRECTORY || info.get_name().startsWith('.'))
                    continue;
                const dir = GLib.build_filenamev([root, info.get_name()]);
                for (const d of [dir, GLib.build_filenamev([dir, 'locale'])]) {
                    try {
                        const m = Gio.File.new_for_path(d).monitor_directory(Gio.FileMonitorFlags.NONE, null);
                        m.connect('changed', () => this._schedule());
                        this._packageMonitors.push(m);
                    } catch (e) {
                        // no locale folder, or a vanished package
                    }
                }
            }
            enumerator.close(null);
        }
    }

    _schedule() {
        if (this._timeout)
            GLib.source_remove(this._timeout);
        this._timeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 800, () => {
            this._timeout = 0;
            try {
                this._watchPackages();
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
        for (const m of [...this._monitors, ...this._packageMonitors])
            m.cancel();
        this._monitors = [];
        this._packageMonitors = [];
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

// Opens the editor (settings, size, permissions) for a package. The UI module is loaded on demand so the
// loader itself stays free of shell imports. opts: {onSize(size), onClose()}.
export async function openEditor(entry, opts = {}) {
    try {
        const ui = await import('./widgetkitUi.js');
        ui.openEditor(entry, opts);
    } catch (e) {
        console.error(`[WidgetKit] ${entry.id}: cannot open the editor: ${e}`);
    }
}

let _interface = null;
let _a11y = null;
function settingsFor(schemaId) {
    try {
        return Gio.SettingsSchemaSource.get_default()?.lookup(schemaId, true) ? new Gio.Settings({schema_id: schemaId}) : null;
    } catch (e) {
        return null;
    }
}

function accessibility() {
    _interface ??= settingsFor('org.gnome.desktop.interface');
    _a11y ??= settingsFor('org.gnome.desktop.a11y.interface');
    return Object.freeze({
        reducedMotion: _interface ? !_interface.get_boolean('enable-animations') : false,
        textScale: _interface ? _interface.get_double('text-scaling-factor') : 1,
        highContrast: _a11y ? _a11y.get_boolean('high-contrast') : false,
    });
}

// Runs one instance of a package for one host ('desktop' or 'nc') and keeps
// everything the package does inside it. The host (PluginWidget, the
// Notification Centre) draws the background; the package only gives an actor.
const REFRESH_FAILURES = 3;

export class PluginRuntime {
    // opts: {kind, size: [w, h], theme, openPreferences, onFailure, notify(title, body)}
    constructor(entry, opts) {
        this.entry = entry;
        this.kind = opts.kind;
        this.size = opts.size;
        this.theme = opts.theme;
        this._openPreferences = opts.openPreferences ?? (() => {});
        this._onFailure = opts.onFailure ?? (() => {});
        this._notify = opts.notify ?? null;
        this.instance = null;
        this.failed = false;
        this._failures = 0;
        this._timers = new Set();
        this._themeCallbacks = [];
        this._resizeCallbacks = [];
        this._unsubscribe = [];
        this._settings = null;
        this._storage = null;
        this._api = null;
        this._lastRefresh = -1e9;
        this._slow = 0;
        this._dead = false;
    }

    _now() {
        return GLib.get_monotonic_time() / 1e6;
    }

    _timer(seconds, fn, repeat) {
        if (this._dead)
            return 0;
        if (this._timers.size >= MAX_TIMERS)
            throw new Error(`a widget may have at most ${MAX_TIMERS} timers`);
        if (!Number.isFinite(seconds) || seconds < (repeat ? 1 : 0.1))
            throw new Error(repeat ? 'timer interval must be at least 1 second' : 'delay must be at least 0.1 seconds');
        const ms = Math.round(seconds * 1000);
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            this.guard(repeat ? 'timer' : 'after', fn);
            if (!repeat)
                this._timers.delete(id);
            return repeat && !this._dead ? GLib.SOURCE_CONTINUE : GLib.SOURCE_REMOVE;
        });
        this._timers.add(id);
        return id;
    }

    _buildHost(strings) {
        const entry = this.entry;
        const v2 = entry.apiVersion >= 2;
        const runtime = this;
        const base = {
            get kind() {
                return runtime.kind;
            },
            get size() {
                return runtime.size;
            },
            get theme() {
                return runtime.theme;
            },
            dir: entry.dir,
            strings,
            tr: (key, fallback) => strings[key] ?? fallback ?? key,
            settings: null,
            onTheme: cb => runtime._themeCallbacks.push(cb),
            onResize: cb => runtime._resizeCallbacks.push(cb),
            openPreferences: () => runtime._openPreferences(),
            timer: (seconds, fn) => runtime._timer(Math.max(1, seconds), fn, true),
        };
        if (!v2)
            return Object.freeze(base);

        const settingsDefs = entry.settingsSchema;
        let settings;
        if (settingsDefs.length) {
            this._settings = acquireSettings(entry);
            const store = this._settings;
            settings = Object.freeze({
                schema: settingsDefs,
                get values() {
                    return store.values;
                },
                get: key => store.get(key),
                set: (key, value) => {
                    const r = store.set(key, value);
                    if (!r.ok)
                        throw new Error(r.error);
                },
                reset: key => store.reset(key ?? null),
                onChange: cb => {
                    const off = store.onChange((key, value, all) => this.guard('onSettings', () => cb(key, value, all)));
                    this._unsubscribe.push(off);
                    return off;
                },
            });
        } else {
            settings = Object.freeze({
                schema: [], values: {}, get: () => undefined, reset() {}, onChange: () => () => {},
                set: key => {
                    throw new Error(`unknown setting "${key}": the manifest declares none`);
                },
            });
        }
        this._storage = acquireStorage(entry.id);
        const storage = this._storage;

        const consent = readConsent(entry.id);
        const granted = Core.grantedPermissions(entry.permissions, consent, {system: entry.system});
        const declaredMediated = entry.permissionsParsed.filter(p => p.mediated);
        if (declaredMediated.length > granted.filter(p => p.mediated).length) {
            console.warn(`[WidgetKit] ${entry.id}: permissions not granted yet (${declaredMediated.map(p => p.raw).join(', ')}); ` +
                `its host APIs are off. Run \`pulsar-widget grant ${entry.id}\` or allow them in Edit Widget…`);
        }
        this._api = new HostApi(entry, granted, {notify: this._notify});
        const languages = GLib.get_language_names();
        // Not `{...base}`: spreading would freeze the live getters (size, theme) at their current values.
        Object.assign(base, {
            api: Object.freeze({major: Core.API_MAJOR, minor: Core.API_MINOR}),
            id: entry.id,
            version: entry.version,
            locale: Core.primaryLanguage(languages),
            languages: Object.freeze([...languages]),
            settings,
            storage: Object.freeze({
                get: (key, fallback) => storage.get(key, fallback),
                set: (key, value) => storage.set(key, value),
                remove: key => storage.remove(key),
                keys: () => storage.keys(),
                clear: () => storage.clear(),
            }),
            permissions: Object.freeze({
                declared: Object.freeze([...entry.permissions]),
                granted: Object.freeze(granted.map(p => p.raw)),
            }),
            after: (seconds, fn) => runtime._timer(seconds, fn, false),
            clear: id => {
                if (runtime._timers.delete(id))
                    GLib.source_remove(id);
            },
            requestRefresh: () => runtime.refresh(true),
            log: (...args) => console.log(`[WidgetKit] ${entry.id}:`, ...args),
            ...this._api.members(),
        });
        Object.defineProperty(base, 'a11y', {get: () => accessibility(), enumerable: true});
        return Object.freeze(base);
    }

    // Resolves to the package's actor, or null (and onFailure) if it could not start.
    async load() {
        try {
            const strings = loadStrings(this.entry.dir);
            const host = this._buildHost(strings);
            const t0 = GLib.get_monotonic_time();
            const instance = await instantiate(this.entry, host);
            const ms = (GLib.get_monotonic_time() - t0) / 1000;
            if (ms > SLOW_CREATE_MS)
                console.warn(`[WidgetKit] ${this.entry.id}: create() took ${Math.round(ms)} ms (budget ${SLOW_CREATE_MS} ms)`);
            if (this._dead) {
                try {
                    instance.destroy?.();
                    instance.actor.destroy();
                } catch (e) {}
                return null;
            }
            this.instance = instance;
            this.refresh(true);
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
        const t0 = GLib.get_monotonic_time();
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
        const ms = (GLib.get_monotonic_time() - t0) / 1000;
        if (ms > SLOW_MS && ++this._slow <= 3)
            console.warn(`[WidgetKit] ${this.entry.id} ${what} took ${Math.round(ms)} ms on the shell's main loop (budget ${SLOW_MS} ms)`);
    }

    // Hosts call this every few seconds; the widget's refreshInterval decides when it really runs
    // (0 = only the first time). `force` skips the wait (requestRefresh, first run), at most once a second.
    refresh(force = false) {
        if (this._dead || !this.instance && !force)
            return;
        const now = this._now();
        const every = this.entry.refreshInterval;
        if (force) {
            if (now - this._lastRefresh < 1 && this._lastRefresh > 0)
                return;
        } else if (every === 0 || now - this._lastRefresh < every - 0.6) {
            return;
        }
        this._lastRefresh = now;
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
        this._timers.clear();
        for (const off of this._unsubscribe)
            off();
        this._unsubscribe = [];
        this._teardown();
        this._api?.dispose();
        this._api = null;
        releaseSettings(this._settings);
        releaseStorage(this._storage);
        this._settings = null;
        this._storage = null;
    }
}
