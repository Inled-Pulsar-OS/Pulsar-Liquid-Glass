// WidgetKit state on disk: per-widget settings, private storage, host-level state and the consent record.
// (pulsar-widgetkit docs/settings.md, pulsar-widgetkit docs/host-api.md). GLib/Gio only: no GNOME Shell imports, so it runs
// under `gjs -m` and is covered by tests/widgetkit/ (set XDG_CONFIG_HOME / XDG_STATE_HOME to a temp dir).
//
//   settings   ~/.config/pulsar-widgets/<id>/settings.json   user choices for the keys the manifest declares
//   storage    ~/.local/state/pulsar-widgets/<id>/storage.json   the widget's own private data (host.storage)
//   host       ~/.config/pulsar-widgets/<id>/host.json        host choices (chosen desktop size)
//   consent    ~/.config/pulsar-widgets/consent.json          which permissions the user approved

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {LIMITS, coerceSetting, resolveSettings, canonicalPermissions} from './widgetkitCore.js';

const SAVE_DELAY_MS = 250;
const STORAGE_DELAY_S = 2;
const RELOAD_DELAY_MS = 150;

export function configRoot() {
    return GLib.build_filenamev([GLib.get_user_config_dir(), 'pulsar-widgets']);
}

export function stateRoot() {
    return GLib.build_filenamev([GLib.get_user_state_dir(), 'pulsar-widgets']);
}

export function readJson(path, fallback = null) {
    try {
        const [ok, bytes] = GLib.file_get_contents(path);
        if (!ok)
            return fallback;
        return JSON.parse(new TextDecoder().decode(bytes));
    } catch (e) {
        return fallback;
    }
}

// Atomic (temp file + rename inside GLib): a reader never sees half a file.
export function writeJson(path, data) {
    GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o755);
    GLib.file_set_contents(path, new TextEncoder().encode(`${JSON.stringify(data, null, 2)}\n`));
}

// ---------------------------------------------------------------- settings

function sameJson(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
}

export class SettingsStore {
    // defs: the validated settings schema of the manifest.
    constructor(id, defs, path = GLib.build_filenamev([configRoot(), id, 'settings.json'])) {
        this.id = id;
        this.defs = defs;
        this.signature = JSON.stringify(defs);
        this._path = path;
        this._listeners = new Set();
        this._saveTimer = 0;
        this._reloadTimer = 0;
        this._dead = false;
        this._overrides = {};
        this.refs = 0;
        this._load(false);
        GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o755);
        try {
            this._monitor = Gio.File.new_for_path(path).monitor_file(Gio.FileMonitorFlags.NONE, null);
            this._monitor.connect('changed', (_m, _f, _o, event) => {
                const e = Gio.FileMonitorEvent;
                if ([e.CHANGED, e.CHANGES_DONE_HINT, e.CREATED, e.DELETED, e.MOVED_IN, e.RENAMED].includes(event))
                    this._scheduleReload();
            });
        } catch (e) {
            this._monitor = null;  // no live updates from the CLI, everything else works
        }
    }

    get values() {
        return {...this._values};
    }

    get(key) {
        return this._values[key];
    }

    // {ok, error?}. A value the schema forbids is refused and nothing changes.
    set(key, value) {
        const def = this.defs.find(d => d.key === key);
        if (!def)
            return {ok: false, error: `unknown setting "${key}"`};
        const res = coerceSetting(def, value);
        if (!res.ok)
            return {ok: false, error: `${key}: ${res.error}`};
        if (sameJson(this._values[key], res.value) && key in this._overrides)
            return {ok: true};
        const before = {...this._values};
        this._overrides[key] = res.value;
        this._values[key] = res.value;
        this._scheduleSave();
        this._emit(before);
        return {ok: true};
    }

    // One key, or all of them.
    reset(key = null) {
        const before = {...this._values};
        if (key === null)
            this._overrides = {};
        else
            delete this._overrides[key];
        this._values = resolveSettings(this.defs, this._overrides).values;
        this._scheduleSave();
        this._emit(before);
    }

    // cb(key, value, allValues); returns the function that unsubscribes.
    onChange(cb) {
        this._listeners.add(cb);
        return () => this._listeners.delete(cb);
    }

    _emit(before) {
        for (const key of Object.keys(this._values)) {
            if (sameJson(before[key], this._values[key]))
                continue;
            for (const cb of [...this._listeners]) {
                try {
                    cb(key, this._values[key], {...this._values});
                } catch (e) {
                    console.error(`[WidgetKit] ${this.id} settings listener: ${e}`);
                }
            }
        }
    }

    _load(emit) {
        const before = this._values ? {...this._values} : null;
        const stored = readJson(this._path, {});
        const {values, dropped} = resolveSettings(this.defs, stored);
        if (dropped.length)
            console.warn(`[WidgetKit] ${this.id}: ignored invalid stored settings: ${dropped.join(', ')}`);
        // Only valid overrides are kept in memory (and written back on the next save).
        this._overrides = {};
        for (const [k, v] of Object.entries(stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {})) {
            const def = this.defs.find(d => d.key === k);
            const res = def ? coerceSetting(def, v) : {ok: false};
            if (res.ok)
                this._overrides[k] = res.value;
        }
        this._values = values;
        if (emit && before)
            this._emit(before);
    }

    _scheduleReload() {
        if (this._reloadTimer || this._dead)
            return;
        this._reloadTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, RELOAD_DELAY_MS, () => {
            this._reloadTimer = 0;
            if (!this._dead && !this._saveTimer)
                this._load(true);
            return GLib.SOURCE_REMOVE;
        });
    }

    _scheduleSave() {
        if (this._saveTimer)
            GLib.source_remove(this._saveTimer);
        this._saveTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SAVE_DELAY_MS, () => {
            this._saveTimer = 0;
            this.flush();
            return GLib.SOURCE_REMOVE;
        });
    }

    flush() {
        if (this._saveTimer) {
            GLib.source_remove(this._saveTimer);
            this._saveTimer = 0;
        }
        try {
            writeJson(this._path, this._overrides);
        } catch (e) {
            console.error(`[WidgetKit] ${this.id}: cannot save settings: ${e}`);
        }
    }

    destroy() {
        if (this._dead)
            return;
        if (this._saveTimer)
            this.flush();
        this._dead = true;
        if (this._reloadTimer)
            GLib.source_remove(this._reloadTimer);
        this._reloadTimer = 0;
        this._monitor?.cancel();
        this._listeners.clear();
    }
}

// One store per widget id, shared by every instance (desktop and Notification Centre) and the editor.
const stores = new Map();

export function acquireSettings(entry) {
    const defs = entry.settingsSchema ?? [];
    let store = stores.get(entry.id);
    if (store && store.signature !== JSON.stringify(defs)) {
        store.destroy();
        store = null;
    }
    if (!store) {
        store = new SettingsStore(entry.id, defs);
        stores.set(entry.id, store);
    }
    store.refs++;
    return store;
}

export function releaseSettings(store) {
    if (!store || --store.refs > 0)
        return;
    store.destroy();
    if (stores.get(store.id) === store)
        stores.delete(store.id);
}

// ---------------------------------------------------------------- storage (host.storage)

export class StorageStore {
    constructor(id, path = GLib.build_filenamev([stateRoot(), id, 'storage.json'])) {
        this.id = id;
        this._path = path;
        const data = readJson(path, {});
        this._data = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
        this._timer = 0;
        this._dirty = false;
    }

    get(key, fallback = undefined) {
        return Object.hasOwn(this._data, key) ? JSON.parse(JSON.stringify(this._data[key])) : fallback;
    }

    set(key, value) {
        if (typeof key !== 'string' || !key || key.length > 100 || key === '__proto__')
            throw new Error('storage key must be a string of 1 to 100 characters');
        const json = JSON.stringify(value);
        if (json === undefined)
            throw new Error('storage values must be JSON-serialisable');
        const next = {...this._data, [key]: JSON.parse(json)};
        if (new TextEncoder().encode(JSON.stringify(next)).length > LIMITS.storageBytes)
            throw new Error(`storage is limited to ${LIMITS.storageBytes / 1024} KiB per widget`);
        this._data = next;
        this._touch();
    }

    remove(key) {
        if (Object.hasOwn(this._data, key)) {
            delete this._data[key];
            this._touch();
        }
    }

    keys() {
        return Object.keys(this._data);
    }

    clear() {
        this._data = {};
        this._touch();
    }

    _touch() {
        this._dirty = true;
        if (this._timer)
            return;
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, STORAGE_DELAY_S, () => {
            this._timer = 0;
            this.flush();
            return GLib.SOURCE_REMOVE;
        });
    }

    flush() {
        if (this._timer) {
            GLib.source_remove(this._timer);
            this._timer = 0;
        }
        if (!this._dirty)
            return;
        this._dirty = false;
        try {
            writeJson(this._path, this._data);
        } catch (e) {
            console.error(`[WidgetKit] ${this.id}: cannot save storage: ${e}`);
        }
    }

    destroy() {
        this.flush();
    }
}

const storages = new Map();

export function acquireStorage(id) {
    let st = storages.get(id);
    if (!st) {
        st = new StorageStore(id);
        st.refs = 0;
        storages.set(id, st);
    }
    st.refs++;
    return st;
}

export function releaseStorage(st) {
    if (!st || --st.refs > 0)
        return;
    st.destroy();
    if (storages.get(st.id) === st)
        storages.delete(st.id);
}

// ---------------------------------------------------------------- host-level state (chosen desktop size)

export function readHostState(id) {
    const data = readJson(GLib.build_filenamev([configRoot(), id, 'host.json']), {});
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
}

export function writeHostState(id, patch) {
    writeJson(GLib.build_filenamev([configRoot(), id, 'host.json']), {...readHostState(id), ...patch});
}

// ---------------------------------------------------------------- consent

export function readConsent(id) {
    const all = readJson(GLib.build_filenamev([configRoot(), 'consent.json']), null);
    const rec = all?.widgets?.[id];
    return rec && Array.isArray(rec.permissions) ? rec : null;
}

export function writeConsent(entry, permissions, via = 'shell') {
    const path = GLib.build_filenamev([configRoot(), 'consent.json']);
    const all = readJson(path, null);
    const widgets = all && typeof all.widgets === 'object' && all.widgets ? all.widgets : {};
    if (permissions === null) {
        delete widgets[entry.id];
    } else {
        widgets[entry.id] = {
            permissions: canonicalPermissions(permissions), widgetVersion: entry.version ?? '',
            grantedAt: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), via,
        };
    }
    writeJson(path, {version: 1, widgets});
}
