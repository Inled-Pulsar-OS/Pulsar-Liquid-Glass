// Pulsar WidgetKit core: the pure rules of the specification (pulsar-widgetkit docs/spec-v2.md).
//
// No imports on purpose. This file knows nothing about GNOME Shell, GLib or the disk, so it runs unchanged
// under the shell, `gjs -m` and `node`, and is covered by tests/widgetkit/ without a desktop session.
// The Python CLI (`pulsar-widget`) re-implements the same rules; both are checked against the same
// conformance fixtures (tests/widgetkit/conformance/*.json), so a change here needs the same change there.

export const API_MAJOR = 2;
export const API_MINOR = 0;
export const SUPPORTED_API = [1, 2];

// ---------------------------------------------------------------- limits (normative)

export const LIMITS = Object.freeze({
    idMax: 100,
    nameMax: 60,
    descriptionMax: 500,
    permissionsMax: 32,
    settingsMax: 32,
    optionsMax: 32,
    sizesMax: 6,
    refreshMax: 3600,
    textMax: 4096,
    storageBytes: 256 * 1024,
    httpBytes: 1024 * 1024,
});

export const HOSTS = ['desktop', 'nc', 'cc'];
export const IMPLEMENTED_HOSTS = ['desktop', 'nc'];
export const CATEGORIES = ['all', 'clock', 'calendar', 'weather', 'music', 'timer', 'system', 'productivity', 'ai', 'other'];
export const SETTING_TYPES = ['bool', 'int', 'number', 'choice', 'text', 'color'];

const ID_V1 = /^[a-z0-9]+(\.[a-z0-9-]+)+$/;
const ID_V2 = /^[a-z][a-z0-9]*(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?(\+[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?$/;
const LANG_KEY = /^[a-z]{2,3}([_-][A-Za-z0-9]+)?$/;
const SETTING_KEY = /^[a-z][a-zA-Z0-9_]{0,39}$/;
const COLOR = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/;
const HOSTNAME = /^(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;
const EXEC_NAME = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$/;
const EXEC_PATH = /^\/[A-Za-z0-9._+\/-]{1,200}$/;
const DBUS_NAME = /^(session|system):[A-Za-z_][A-Za-z0-9_-]*(\.[A-Za-z_][A-Za-z0-9_-]*)+(\.\*)?$/;
const GSETTINGS_ID = /^[A-Za-z0-9_.-]{3,120}$/;
const APP_ID = /^[A-Za-z0-9._-]{1,100}$/;
const MIN_API = /^\d+\.\d+$/;
const TOP_LEVEL = new Set([
    '$schema', 'spec', 'apiVersion', 'minApi', 'id', 'name', 'description', 'version', 'author', 'license',
    'homepage', 'entry', 'hosts', 'category', 'permissions', 'settings', 'refreshInterval',
]);

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStr = v => typeof v === 'string';
const isInt = v => typeof v === 'number' && Number.isInteger(v);
const isNum = v => typeof v === 'number' && Number.isFinite(v);

class Report {
    constructor() {
        this.errors = [];
        this.warnings = [];
    }

    error(path, message) {
        this.errors.push({path, message});
    }

    warn(path, message) {
        this.warnings.push({path, message});
    }
}

// ---------------------------------------------------------------- text and versions

// A string, or {lang: text}. `languages` is the user's list, most preferred first (GLib.get_language_names()).
export function localized(value, languages = [], fallback = '') {
    if (typeof value === 'string')
        return value;
    if (!isObj(value))
        return fallback;
    for (const lang of languages) {
        const base = lang.replace(/[.@].*$/, '');
        const short = base.split('_')[0];
        if (value[base])
            return value[base];
        if (value[short])
            return value[short];
    }
    return value.en ?? Object.values(value)[0] ?? fallback;
}

// The first language of the user's list as a short code ('es_ES.UTF-8' -> 'es'); 'en' for C/POSIX.
export function primaryLanguage(languages = []) {
    for (const lang of languages) {
        const short = lang.replace(/[.@].*$/, '').split('_')[0];
        if (short && short !== 'C' && short !== 'POSIX')
            return short;
    }
    return 'en';
}

export function parseSemver(text) {
    const m = SEMVER.exec(String(text));
    if (!m)
        return null;
    return {major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] ? m[4].slice(1) : ''};
}

// -1, 0, 1 (semver precedence; build metadata ignored). Null if either is not a semver.
export function compareVersions(a, b) {
    const x = parseSemver(a);
    const y = parseSemver(b);
    if (!x || !y)
        return null;
    for (const k of ['major', 'minor', 'patch']) {
        if (x[k] !== y[k])
            return x[k] < y[k] ? -1 : 1;
    }
    if (x.pre === y.pre)
        return 0;
    if (!x.pre)
        return 1;
    if (!y.pre)
        return -1;
    const pa = x.pre.split('.');
    const pb = y.pre.split('.');
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        if (pa[i] === undefined)
            return -1;
        if (pb[i] === undefined)
            return 1;
        const na = /^\d+$/.test(pa[i]);
        const nb = /^\d+$/.test(pb[i]);
        if (na && nb) {
            if (+pa[i] !== +pb[i])
                return +pa[i] < +pb[i] ? -1 : 1;
        } else if (na !== nb) {
            return na ? -1 : 1;
        } else if (pa[i] !== pb[i]) {
            return pa[i] < pb[i] ? -1 : 1;
        }
    }
    return 0;
}

// ---------------------------------------------------------------- permissions

const RISK = {low: 0, medium: 1, high: 2};

// Parses one permission string. Always returns {raw, ok}; when ok: kind, arg, risk ('low'|'medium'|'high'),
// mediated (the host exposes an API for it) and, when not ok, error.
export function parsePermission(raw) {
    const bad = error => ({raw, ok: false, error});
    if (!isStr(raw) || raw.length === 0 || raw.length > 200 || /[\u0000-\u001f]/.test(raw))
        return bad('must be a non-empty string of at most 200 characters');
    const i = raw.indexOf(':');
    const kind = i < 0 ? raw : raw.slice(0, i);
    const arg = i < 0 ? null : raw.slice(i + 1);
    const ok = (risk, mediated) => ({raw, ok: true, kind, arg, risk, mediated});
    const noDots = p => !p.split('/').includes('..');
    switch (kind) {
    case 'network':
        if (arg === null)
            return ok('medium', true);
        if (arg.length > 253 || !HOSTNAME.test(arg))
            return bad('network:<hostname> needs a host name such as api.example.org or *.example.org');
        return ok('low', true);
    case 'exec':
        if (arg !== null && ((EXEC_NAME.test(arg)) || (EXEC_PATH.test(arg) && noDots(arg))))
            return ok('high', true);
        return bad('exec:<command> needs a command name or an absolute path');
    case 'filesystem-read':
    case 'filesystem-write': {
        if (arg === null || arg.length > 300 || !/^(~|\/)/.test(arg) || !noDots(arg) || arg.includes('//'))
            return bad(`${kind}:<path> needs an absolute path or one starting with ~, without ".." or "//"`);
        const broad = arg === '/' || arg === '~' || arg === '~/';
        const write = kind === 'filesystem-write';
        return ok(write || broad ? 'high' : 'medium', !write);
    }
    case 'dbus':
        if (arg !== null && DBUS_NAME.test(arg))
            return ok(arg.startsWith('system:') ? 'high' : 'medium', false);
        return bad('dbus:<session|system>:<bus.name> needs a bus and a well-known name');
    case 'gsettings':
        if (arg !== null && GSETTINGS_ID.test(arg))
            return ok('medium', false);
        return bad('gsettings:<schema.id> needs a schema id');
    case 'notifications':
    case 'open-url':
        return arg === null ? ok('low', true) : bad(`${kind} takes no argument`);
    case 'launch-app':
        if (arg !== null && APP_ID.test(arg))
            return ok('low', true);
        return bad('launch-app:<desktop-id> needs an application id such as org.gnome.Calculator');
    default:
        return bad(`unknown permission "${kind}"`);
    }
}

export function maxRisk(parsed) {
    let top = 'low';
    for (const p of parsed) {
        if (p.ok && RISK[p.risk] > RISK[top])
            top = p.risk;
    }
    return top;
}

// Canonical form used for consent records: sorted, de-duplicated raw strings.
export function canonicalPermissions(list) {
    return [...new Set((list ?? []).filter(isStr))].sort();
}

// A user package may use mediated APIs only for permissions the user consented to (consent.permissions holds
// the raw strings approved). System packages (installed by the package manager) count as consented.
export function grantedPermissions(declared, consent, {system = false} = {}) {
    const parsed = (declared ?? []).map(parsePermission).filter(p => p.ok);
    if (system)
        return parsed;
    const approved = new Set(consent?.permissions ?? []);
    return parsed.filter(p => approved.has(p.raw));
}

// Does the granted set allow reaching `host` over the network?
export function networkAllowed(granted, host) {
    host = String(host).toLowerCase();
    return granted.some(p => {
        if (p.kind !== 'network')
            return false;
        if (p.arg === null)
            return true;
        if (p.arg.startsWith('*.'))
            return host.endsWith(p.arg.slice(1));
        return host === p.arg;
    });
}

export function execAllowed(granted, argv0) {
    if (!isStr(argv0) || !argv0)
        return false;
    const base = argv0.slice(argv0.lastIndexOf('/') + 1);
    return granted.some(p => p.kind === 'exec' && (p.arg === argv0 || (!p.arg.startsWith('/') && !argv0.includes('/') && p.arg === base)));
}

// `path` must already be canonical (no "..", symlinks resolved by the caller); `home` expands "~".
export function fileReadAllowed(granted, path, home) {
    return granted.some(p => {
        if (p.kind !== 'filesystem-read')
            return false;
        let root = p.arg.startsWith('~') ? home + p.arg.slice(1) : p.arg;
        root = root.replace(/\/+$/, '');
        return root === '' || path === root || path.startsWith(`${root}/`);
    });
}

// ---------------------------------------------------------------- settings

function checkText(r, path, value, max, required = true) {
    if (typeof value === 'string') {
        if (!value.length || value.length > max)
            r.error(path, `must be 1 to ${max} characters`);
        return;
    }
    if (!isObj(value) || !Object.keys(value).length) {
        if (required)
            r.error(path, 'must be a string or an object {"<lang>": "text"}');
        return;
    }
    for (const [lang, text] of Object.entries(value)) {
        if (!LANG_KEY.test(lang))
            r.error(`${path}.${lang}`, 'language key must look like "en", "es" or "pt_BR"');
        else if (!isStr(text) || !text.length || text.length > max)
            r.error(`${path}.${lang}`, `must be 1 to ${max} characters`);
    }
    if (!('en' in value))
        r.warn(path, 'has no "en" entry; English is the last fallback');
}

const SETTING_KEYS = {
    bool: ['key', 'type', 'label', 'description', 'default'],
    int: ['key', 'type', 'label', 'description', 'default', 'min', 'max', 'step'],
    number: ['key', 'type', 'label', 'description', 'default', 'min', 'max', 'step'],
    choice: ['key', 'type', 'label', 'description', 'default', 'options'],
    text: ['key', 'type', 'label', 'description', 'default', 'maxLength', 'placeholder'],
    color: ['key', 'type', 'label', 'description', 'default'],
};

export function validateSettings(list, r, base = 'settings') {
    if (!Array.isArray(list)) {
        r.error(base, 'must be an array');
        return [];
    }
    if (list.length > LIMITS.settingsMax)
        r.error(base, `at most ${LIMITS.settingsMax} settings`);
    const seen = new Set();
    const out = [];
    list.forEach((def, i) => {
        const p = `${base}[${i}]`;
        if (!isObj(def)) {
            r.error(p, 'must be an object');
            return;
        }
        if (!SETTING_TYPES.includes(def.type)) {
            r.error(`${p}.type`, `must be one of ${SETTING_TYPES.join(', ')}`);
            return;
        }
        for (const k of Object.keys(def)) {
            if (!SETTING_KEYS[def.type].includes(k))
                r.error(`${p}.${k}`, `unknown property for a ${def.type} setting`);
        }
        if (!isStr(def.key) || !SETTING_KEY.test(def.key))
            r.error(`${p}.key`, 'must match ^[a-z][a-zA-Z0-9_]{0,39}$');
        else if (seen.has(def.key))
            r.error(`${p}.key`, `duplicate key "${def.key}"`);
        else
            seen.add(def.key);
        checkText(r, `${p}.label`, def.label, LIMITS.nameMax);
        if (def.description !== undefined)
            checkText(r, `${p}.description`, def.description, LIMITS.descriptionMax);
        if (!('default' in def)) {
            r.error(`${p}.default`, 'is required');
            return;
        }
        const norm = {...def};
        if (def.type === 'int' || def.type === 'number') {
            const kind = def.type === 'int' ? isInt : isNum;
            if (!kind(def.min) || !kind(def.max) || def.min >= def.max) {
                r.error(`${p}.min`, `${def.type} needs numeric min < max`);
                return;
            }
            if (def.step !== undefined && (!kind(def.step) || def.step <= 0))
                r.error(`${p}.step`, `must be a positive ${def.type === 'int' ? 'integer' : 'number'}`);
            norm.step = def.step ?? (def.type === 'int' ? 1 : (def.max - def.min) / 100);
        } else if (def.type === 'choice') {
            const options = def.options;
            if (!Array.isArray(options) || options.length < 2 || options.length > LIMITS.optionsMax) {
                r.error(`${p}.options`, `needs 2 to ${LIMITS.optionsMax} options`);
                return;
            }
            const values = new Set();
            options.forEach((o, j) => {
                const op = `${p}.options[${j}]`;
                if (!isObj(o) || !isStr(o.value) || !o.value.length || o.value.length > 64) {
                    r.error(op, 'must be {"value": "<1-64 chars>", "label": …}');
                    return;
                }
                for (const k of Object.keys(o)) {
                    if (k !== 'value' && k !== 'label')
                        r.error(`${op}.${k}`, 'unknown property');
                }
                if (values.has(o.value))
                    r.error(`${op}.value`, `duplicate value "${o.value}"`);
                values.add(o.value);
                checkText(r, `${op}.label`, o.label, LIMITS.nameMax);
            });
        } else if (def.type === 'text') {
            if (def.maxLength !== undefined && (!isInt(def.maxLength) || def.maxLength < 1 || def.maxLength > LIMITS.textMax))
                r.error(`${p}.maxLength`, `must be an integer from 1 to ${LIMITS.textMax}`);
            norm.maxLength = isInt(def.maxLength) ? def.maxLength : 256;
            if (def.placeholder !== undefined)
                checkText(r, `${p}.placeholder`, def.placeholder, LIMITS.nameMax);
        }
        const probe = coerceSetting(norm, def.default);
        if (!probe.ok)
            r.error(`${p}.default`, probe.error);
        else
            norm.default = probe.value;
        out.push(norm);
    });
    return out;
}

// Checks `value` against one (normalised) setting definition. {ok, value} | {ok: false, error}.
export function coerceSetting(def, value) {
    const fail = error => ({ok: false, error});
    switch (def.type) {
    case 'bool':
        return typeof value === 'boolean' ? {ok: true, value} : fail('must be true or false');
    case 'int':
        if (!isInt(value))
            return fail('must be an integer');
        return value >= def.min && value <= def.max ? {ok: true, value} : fail(`must be between ${def.min} and ${def.max}`);
    case 'number':
        if (!isNum(value))
            return fail('must be a number');
        return value >= def.min && value <= def.max ? {ok: true, value} : fail(`must be between ${def.min} and ${def.max}`);
    case 'choice':
        return isStr(value) && def.options?.some(o => o.value === value) ? {ok: true, value} : fail('must be one of the declared options');
    case 'text': {
        const max = def.maxLength ?? 256;
        return isStr(value) && value.length <= max ? {ok: true, value} : fail(`must be text of at most ${max} characters`);
    }
    case 'color':
        return isStr(value) && COLOR.test(value) ? {ok: true, value: value.toLowerCase()} : fail('must be #rrggbb or #rrggbbaa');
    default:
        return fail(`unknown type "${def.type}"`);
    }
}

export function defaultsOf(defs) {
    const out = {};
    for (const d of defs ?? [])
        out[d.key] = d.default;
    return out;
}

// Merges stored values over the defaults. Unknown keys and invalid values are dropped (reported in `dropped`),
// so a stale or hand-edited file can never feed a widget something its own schema forbids.
export function resolveSettings(defs, stored) {
    const values = defaultsOf(defs);
    const dropped = [];
    if (isObj(stored)) {
        for (const [key, raw] of Object.entries(stored)) {
            const def = (defs ?? []).find(d => d.key === key);
            const res = def ? coerceSetting(def, raw) : {ok: false};
            if (res.ok)
                values[key] = res.value;
            else
                dropped.push(key);
        }
    }
    return {values, dropped};
}

// ---------------------------------------------------------------- manifest

export function manifestApiVersion(m) {
    if (!isObj(m))
        return null;
    if (m.apiVersion !== undefined)
        return m.apiVersion;
    if (m.spec !== undefined)
        return m.spec;
    return null;
}

function checkSize(r, path, size, lo, hi) {
    if (!Array.isArray(size) || size.length !== 2 || !size.every(n => isNum(n) && n >= lo && n <= hi)) {
        r.error(path, `must be [width, height] with each value between ${lo} and ${hi}`);
        return false;
    }
    return true;
}

function ncSizeOf(s) {
    if (s === 'half' || s === undefined)
        return {size: [146, 146], kind: 'half'};
    if (s === 'full')
        return {size: [301, 146], kind: 'full'};
    if (Array.isArray(s) && s.length === 2 && s.every(n => isNum(n) && n >= 60 && n <= 400))
        return {size: s, kind: s[0] > 200 ? 'full' : 'half'};
    return null;
}

// Validates a parsed widget.json. `dirName` is the folder name (must equal the id).
// Returns {ok, errors, warnings, apiVersion, legacy, normalized}. Never throws.
export function validateManifest(m, {dirName = null} = {}) {
    const r = new Report();
    const result = apiVersion => ({
        ok: r.errors.length === 0, errors: r.errors, warnings: r.warnings,
        apiVersion, legacy: apiVersion === 1, normalized: r.errors.length ? null : normalized,
    });
    let normalized = null;
    if (!isObj(m)) {
        r.error('', 'widget.json must contain a JSON object');
        return result(null);
    }
    const api = manifestApiVersion(m);
    if (m.apiVersion !== undefined && !isInt(m.apiVersion)) {
        r.error('apiVersion', 'must be an integer');
        return result(null);
    }
    if (api === null) {
        r.error('apiVersion', 'missing (use "apiVersion": 2)');
        return result(null);
    }
    if (!SUPPORTED_API.includes(api) || (m.apiVersion === undefined && api !== 1)) {
        const key = m.apiVersion !== undefined ? 'apiVersion' : 'spec';
        r.error(key, `unsupported ${key} ${JSON.stringify(api)} (this host supports ${SUPPORTED_API.join(', ')}${key === 'spec' ? '; "spec" is the legacy key and only accepts 1, use "apiVersion"' : ''})`);
        return result(api);
    }
    if (m.apiVersion !== undefined && m.spec !== undefined && m.spec !== 1)
        r.error('spec', 'when present next to apiVersion it must be 1 (transitional alias)');
    if (m.apiVersion === 1 && m.spec === undefined)
        r.warn('apiVersion', 'apiVersion 1 is the legacy format; prefer 2');
    const v2 = api >= 2;

    const idRe = v2 ? ID_V2 : ID_V1;
    if (!isStr(m.id) || !idRe.test(m.id) || (v2 && m.id.length > LIMITS.idMax))
        r.error('id', `bad id ${JSON.stringify(m.id)} (reverse-DNS expected, lowercase${v2 ? ', at most 100 characters' : ''})`);
    else if (dirName !== null && dirName !== m.id)
        r.error('id', 'folder name must be the widget id');

    // entry
    const entry = m.entry ?? 'widget.js';
    if (!isStr(entry) || !entry.length || entry.includes('/') || entry.includes('\\') || entry.includes('..') || (v2 && !/\.m?js$/.test(entry)))
        r.error('entry', v2 ? 'must be a .js or .mjs file name inside the package' : 'must be a file name inside the package');

    // hosts
    const hosts = m.hosts;
    let desktop = null;
    let nc = null;
    if (!isObj(hosts) || !Object.keys(hosts).length) {
        r.error('hosts', 'missing or empty');
    } else {
        if (v2) {
            for (const k of Object.keys(hosts)) {
                if (!HOSTS.includes(k))
                    r.error(`hosts.${k}`, `unknown host (known: ${HOSTS.join(', ')})`);
            }
            if ('cc' in hosts) {
                r.warn('hosts.cc', 'the Control Centre host is not implemented yet; the entry is ignored');
                if (!isObj(hosts.cc))
                    r.error('hosts.cc', 'must be an object');
            }
        }
        if (hosts.desktop !== undefined) {
            const d = hosts.desktop;
            if (!isObj(d)) {
                r.error('hosts.desktop', 'must be an object');
            } else if (checkSize(r, 'hosts.desktop.size', d.size, 80, 1200)) {
                let sizes = [d.size];
                if (v2 && d.sizes !== undefined) {
                    if (!Array.isArray(d.sizes) || d.sizes.length < 1 || d.sizes.length > LIMITS.sizesMax) {
                        r.error('hosts.desktop.sizes', `must be 1 to ${LIMITS.sizesMax} sizes`);
                    } else {
                        const ok = d.sizes.map((s, j) => checkSize(r, `hosts.desktop.sizes[${j}]`, s, 80, 1200));
                        const keys = d.sizes.map(s => JSON.stringify(s));
                        if (new Set(keys).size !== keys.length)
                            r.error('hosts.desktop.sizes', 'duplicate sizes');
                        if (ok.every(Boolean)) {
                            if (!keys.includes(JSON.stringify(d.size)))
                                r.error('hosts.desktop.size', 'the default size must be one of "sizes"');
                            sizes = d.sizes;
                        }
                    }
                }
                if (v2) {
                    for (const k of Object.keys(d)) {
                        if (k !== 'size' && k !== 'sizes')
                            r.error(`hosts.desktop.${k}`, 'unknown property');
                    }
                }
                desktop = {size: d.size, sizes};
            }
        }
        if (hosts.nc !== undefined) {
            const n = hosts.nc;
            if (!isObj(n)) {
                r.error('hosts.nc', 'must be an object');
            } else {
                nc = ncSizeOf(n.size);
                if (!nc)
                    r.error('hosts.nc.size', 'must be "half", "full" or [w, h] with each value between 60 and 400');
                if (v2) {
                    for (const k of Object.keys(n)) {
                        if (k !== 'size')
                            r.error(`hosts.nc.${k}`, 'unknown property');
                    }
                }
            }
        }
        if (v2 && !desktop && !nc && !r.errors.some(e => e.path.startsWith('hosts')))
            r.warn('hosts', 'no implemented host (desktop or nc) is declared: the widget would be offered nowhere');
    }

    // fields that only v2 checks
    let permissions = [];
    let settings = [];
    let refreshInterval = 5;
    if (!v2) {
        permissions = (Array.isArray(m.permissions) ? m.permissions : []).map(raw => ({raw: String(raw), ok: false, legacy: true}));
    } else {
        if (m.name === undefined)
            r.error('name', 'is required');
        else
            checkText(r, 'name', m.name, LIMITS.nameMax);
        if (m.description !== undefined)
            checkText(r, 'description', m.description, LIMITS.descriptionMax);
        if (!isStr(m.version) || !SEMVER.test(m.version))
            r.error('version', m.version === undefined ? 'is required (semantic version, e.g. 1.0.0)' : 'must be a semantic version such as 1.2.3');
        if (m.author !== undefined && (!isStr(m.author) || !m.author.length || m.author.length > 200))
            r.error('author', 'must be a string of 1 to 200 characters');
        if (m.license === undefined)
            r.warn('license', 'missing; publish with an SPDX identifier such as GPL-3.0-or-later');
        else if (!isStr(m.license) || !m.license.length || m.license.length > 100)
            r.error('license', 'must be a string of 1 to 100 characters');
        if (m.homepage !== undefined && (!isStr(m.homepage) || !/^https:\/\/[^\s]{1,290}$/.test(m.homepage)))
            r.error('homepage', 'must be an https:// URL');
        if (m.minApi !== undefined) {
            if (!isStr(m.minApi) || !MIN_API.test(m.minApi)) {
                r.error('minApi', 'must look like "2.0"');
            } else {
                const [maj, min] = m.minApi.split('.').map(Number);
                if (maj !== api)
                    r.error('minApi', `major must equal apiVersion (${api})`);
                else if (min > API_MINOR)
                    r.error('minApi', `needs WidgetKit API ${m.minApi}; this host provides ${API_MAJOR}.${API_MINOR}`);
            }
        }
        if (m.category !== undefined && !CATEGORIES.includes(m.category))
            r.error('category', `must be one of ${CATEGORIES.join(', ')}`);
        if (m.refreshInterval !== undefined && (!isInt(m.refreshInterval) || m.refreshInterval < 0 || m.refreshInterval > LIMITS.refreshMax))
            r.error('refreshInterval', `must be an integer from 0 (never) to ${LIMITS.refreshMax} seconds`);
        refreshInterval = isInt(m.refreshInterval) ? m.refreshInterval : 30;
        if (m.permissions !== undefined) {
            if (!Array.isArray(m.permissions) || m.permissions.length > LIMITS.permissionsMax) {
                r.error('permissions', `must be an array of at most ${LIMITS.permissionsMax} strings`);
            } else {
                const seen = new Set();
                m.permissions.forEach((raw, i) => {
                    const p = parsePermission(raw);
                    if (!p.ok)
                        r.error(`permissions[${i}]`, p.error);
                    else if (seen.has(raw))
                        r.error(`permissions[${i}]`, `duplicate permission "${raw}"`);
                    else
                        permissions.push(p);
                    seen.add(raw);
                });
            }
        }
        if (m.settings !== undefined)
            settings = validateSettings(m.settings, r);
        for (const k of Object.keys(m)) {
            if (!TOP_LEVEL.has(k) && !k.startsWith('x-'))
                r.warn(k, 'unknown field (ignored by the host; the published schema rejects it)');
        }
    }
    if (!v2 && Array.isArray(m.permissions) === false && m.permissions !== undefined)
        r.warn('permissions', 'ignored (not an array)');

    normalized = {
        apiVersion: api,
        id: m.id,
        name: m.name,
        description: m.description,
        version: m.version,
        author: m.author,
        license: m.license,
        homepage: m.homepage,
        entry,
        category: m.category ?? 'all',
        hosts: {desktop, nc},
        permissions,
        settings,
        refreshInterval,
    };
    return result(api);
}

// Is a package of this manifest usable on a host that provides `hostApi`? (validateManifest already checks
// minApi; this is for catalogues, which only know the numbers.)
export function apiCompatible(apiVersion, minApi = null, hostApi = {major: API_MAJOR, minor: API_MINOR}) {
    if (!SUPPORTED_API.includes(apiVersion))
        return false;
    if (minApi === null)
        return true;
    const [maj, min] = String(minApi).split('.').map(Number);
    return maj === hostApi.major ? min <= hostApi.minor : maj < hostApi.major;
}
