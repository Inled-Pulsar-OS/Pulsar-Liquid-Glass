// The host APIs a widget can only reach through a declared and consented permission (pulsar-widgetkit docs/permissions.md):
//   network -> host.http      exec -> host.exec        filesystem-read -> host.readFile
//   notifications -> host.notify      open-url -> host.openUrl      launch-app -> host.launchApp
//
// Honest scope: this makes the *mediated* route narrow and auditable (host allow-list, timeouts, size caps, no shell,
// no redirects to other hosts). It is not a sandbox: a widget is JavaScript inside gnome-shell and may import Gio or
// Soup itself. The permissions are a declaration the user consented to, and `pulsar-widget validate` flags code that
// uses a capability it did not declare.
//
// No GNOME Shell imports: runs under `gjs -m` (tests/widgetkit/).

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {LIMITS, networkAllowed, execAllowed, fileReadAllowed} from './widgetkitCore.js';

const MAX_EXEC_CONCURRENT = 2;
const MAX_HTTP_CONCURRENT = 4;
const MAX_REDIRECTS = 3;
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

const bytesToText = bytes => new TextDecoder('utf-8').decode(bytes);

// POSIX realpath for the paths a widget may read: resolves every symlink so "allowed folder/link -> /etc" cannot leak.
export function realPath(path) {
    const queue = path.split('/').filter(p => p && p !== '.');
    let resolved = '';
    let hops = 0;
    while (queue.length) {
        const part = queue.shift();
        if (part === '..') {
            resolved = resolved.slice(0, resolved.lastIndexOf('/'));
            continue;
        }
        if (part === '.')
            continue;
        const candidate = `${resolved}/${part}`;
        let target = null;
        try {
            target = GLib.file_read_link(candidate);
        } catch (e) {
            // not a symlink (or does not exist): kept as is
        }
        if (target === null) {
            resolved = candidate;
            continue;
        }
        if (++hops > 40)
            throw new Error('too many symbolic links');
        if (target.startsWith('/'))
            resolved = '';
        queue.unshift(...target.split('/').filter(p => p && p !== '.'));
    }
    return resolved || '/';
}

function limitsOf(opts, defaults) {
    return {
        timeout: Math.min(Math.max(Number(opts?.timeoutSeconds ?? defaults.timeout), 1), 60),
        maxBytes: Math.min(Math.max(Number(opts?.maxBytes ?? defaults.maxBytes), 1), LIMITS.httpBytes * 4),
    };
}

export class HostApi {
    // granted: parsed permissions the user consented to (core.grantedPermissions).
    // services: {notify(title, body)} provided by the host that has the shell; absent members stay absent.
    constructor(entry, granted, services = {}) {
        this.entry = entry;
        this.granted = granted;
        this._services = services;
        this._cancellable = new Gio.Cancellable();
        this._children = new Set();   // in-flight operations, cancelled together on dispose()
        this._timeouts = new Set();
        this._soup = null;
        this._session = null;
        this._execRunning = 0;
        this._httpRunning = 0;
        this._last = {};
        this._notified = [];
    }

    // The members to merge into `host`: only those whose permission is granted.
    members() {
        const has = kind => this.granted.some(p => p.kind === kind);
        const out = {};
        if (has('network'))
            out.http = {get: (url, opts) => this._http('GET', url, opts), post: (url, body, opts) => this._http('POST', url, {...opts, body})};
        if (has('exec'))
            out.exec = (argv, opts) => this._exec(argv, opts);
        if (has('filesystem-read'))
            out.readFile = (path, opts) => this._readFile(path, opts);
        if (has('notifications') && this._services.notify)
            out.notify = (title, body) => this._notify(title, body);
        if (has('open-url'))
            out.openUrl = url => this._openUrl(url);
        if (has('launch-app'))
            out.launchApp = id => this._launchApp(id);
        return out;
    }

    dispose() {
        this._cancellable.cancel();
        for (const c of [...this._children])
            c.cancel();
        this._children.clear();
        for (const id of this._timeouts)
            GLib.source_remove(id);
        this._timeouts.clear();
        this._session?.abort();
        this._session = null;
    }

    _timeout(seconds, fn) {
        const id = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, Math.max(1, Math.ceil(seconds)), () => {
            this._timeouts.delete(id);
            fn();
            return GLib.SOURCE_REMOVE;
        });
        this._timeouts.add(id);
        return id;
    }

    _clear(id) {
        if (this._timeouts.delete(id))
            GLib.source_remove(id);
    }

    _spaced(name, seconds) {
        const now = GLib.get_monotonic_time() / 1e6;
        if (now - (this._last[name] ?? -1e9) < seconds)
            throw new Error(`${name} called too often (at most once every ${seconds} s)`);
        this._last[name] = now;
    }

    // ---- network

    async _loadSoup() {
        if (!this._soup) {
            this._soup = (await import('gi://Soup?version=3.0')).default;
            this._session = new this._soup.Session({timeout: 20, idle_timeout: 20, user_agent: `PulsarWidgetKit/2 (${this.entry.id})`});
        }
        return this._soup;
    }

    async _http(method, url, opts = {}) {
        let uri;
        try {
            uri = GLib.Uri.parse(String(url), GLib.UriFlags.NONE);
        } catch (e) {
            throw new Error(`host.http: invalid URL`);
        }
        const {timeout, maxBytes} = limitsOf(opts, {timeout: 15, maxBytes: LIMITS.httpBytes});
        if (this._httpRunning >= MAX_HTTP_CONCURRENT)
            throw new Error('host.http: too many requests in flight');
        this._httpRunning++;
        try {
            const Soup = await this._loadSoup();
            let current = uri;
            for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
                const scheme = current.get_scheme();
                const host = (current.get_host() ?? '').toLowerCase();
                const loopback = LOOPBACK.has(host) || LOOPBACK.has(`[${host}]`);
                if (scheme !== 'https' && !(scheme === 'http' && loopback))
                    throw new Error(`host.http: only https:// is allowed (got ${scheme}://)`);
                if (!networkAllowed(this.granted, host))
                    throw new Error(`host.http: ${host} is not in this widget's network permission`);
                const msg = Soup.Message.new_from_uri(hop === 0 ? method : 'GET', current);
                msg.set_flags(Soup.MessageFlags.NO_REDIRECT);
                for (const [k, v] of Object.entries(opts.headers ?? {}))
                    msg.get_request_headers().append(String(k), String(v));
                if (hop === 0 && method === 'POST' && opts.body !== undefined) {
                    const body = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
                    const type = typeof opts.body === 'string' ? 'text/plain; charset=utf-8' : 'application/json';
                    msg.set_request_body_from_bytes(type, GLib.Bytes.new(new TextEncoder().encode(body)));
                }
                const res = await this._send(msg, timeout, maxBytes);
                const status = msg.get_status();
                const location = msg.get_response_headers().get_one('Location');
                if (status >= 300 && status < 400 && location) {
                    current = GLib.Uri.parse_relative(current, location, GLib.UriFlags.NONE);
                    continue;
                }
                const text = bytesToText(res);
                return {
                    status, ok: status >= 200 && status < 300, text,
                    json: () => JSON.parse(text),
                    header: name => msg.get_response_headers().get_one(name),
                };
            }
            throw new Error('host.http: too many redirects');
        } finally {
            this._httpRunning--;
        }
    }

    _send(msg, timeout, maxBytes) {
        return new Promise((resolve, reject) => {
            const cancel = new Gio.Cancellable();
            this._children.add(cancel);
            let timedOut = false;
            const timer = this._timeout(timeout, () => {
                timedOut = true;
                cancel.cancel();
            });
            const finish = (fn, v) => {
                this._clear(timer);
                this._children.delete(cancel);
                fn(v);
            };
            this._session.send_async(msg, GLib.PRIORITY_DEFAULT, cancel, (session, res) => {
                let stream;
                try {
                    stream = session.send_finish(res);
                } catch (e) {
                    finish(reject, new Error(timedOut ? 'host.http: timeout' : `host.http: ${e.message}`));
                    return;
                }
                const chunks = [];
                let total = 0;
                const pump = () => stream.read_bytes_async(65536, GLib.PRIORITY_DEFAULT, cancel, (s, r) => {
                    let bytes;
                    try {
                        bytes = s.read_bytes_finish(r);
                    } catch (e) {
                        finish(reject, new Error(timedOut ? 'host.http: timeout' : `host.http: ${e.message}`));
                        return;
                    }
                    const n = bytes.get_size();
                    if (n === 0) {
                        const all = new Uint8Array(total);
                        let off = 0;
                        for (const c of chunks) {
                            all.set(c, off);
                            off += c.length;
                        }
                        try {
                            stream.close(null);
                        } catch (e) {}
                        finish(resolve, all);
                        return;
                    }
                    total += n;
                    if (total > maxBytes) {
                        cancel.cancel();
                        finish(reject, new Error(`host.http: response larger than ${maxBytes} bytes`));
                        return;
                    }
                    chunks.push(bytes.toArray());
                    pump();
                });
                pump();
            });
        });
    }

    // ---- exec

    _exec(argv, opts = {}) {
        if (!Array.isArray(argv) || !argv.length || !argv.every(a => typeof a === 'string'))
            return Promise.reject(new Error('host.exec: argv must be an array of strings'));
        if (!execAllowed(this.granted, argv[0]))
            return Promise.reject(new Error(`host.exec: ${argv[0]} is not in this widget's exec permissions`));
        if (this._execRunning >= MAX_EXEC_CONCURRENT)
            return Promise.reject(new Error('host.exec: too many programs running at once'));
        const {timeout, maxBytes} = limitsOf(opts, {timeout: 10, maxBytes: LIMITS.httpBytes});
        return new Promise((resolve, reject) => {
            let proc;
            try {
                proc = new Gio.Subprocess({
                    argv,
                    flags: Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE |
                        (opts.stdin === undefined ? 0 : Gio.SubprocessFlags.STDIN_PIPE),
                });
                proc.init(null);
            } catch (e) {
                reject(new Error(`host.exec: ${e.message}`));
                return;
            }
            this._execRunning++;
            const cancel = new Gio.Cancellable();
            const child = {cancel: () => {
                cancel.cancel();
                try {
                    proc.force_exit();
                } catch (e) {}
            }};
            this._children.add(child);
            let timedOut = false;
            const timer = this._timeout(timeout, () => {
                timedOut = true;
                cancel.cancel();
                proc.force_exit();
            });
            proc.communicate_utf8_async(opts.stdin === undefined ? null : String(opts.stdin), cancel, (p, res) => {
                this._execRunning--;
                this._clear(timer);
                this._children.delete(child);
                try {
                    const [, stdout, stderr] = p.communicate_utf8_finish(res);
                    if ((stdout?.length ?? 0) + (stderr?.length ?? 0) > maxBytes) {
                        reject(new Error(`host.exec: output larger than ${maxBytes} bytes`));
                        return;
                    }
                    resolve({status: p.get_if_exited() ? p.get_exit_status() : -1, stdout: stdout ?? '', stderr: stderr ?? ''});
                } catch (e) {
                    reject(new Error(timedOut ? `host.exec: ${argv[0]} timed out after ${timeout} s` : `host.exec: ${e.message}`));
                }
            });
        });
    }

    // ---- files

    async _readFile(path, opts = {}) {
        if (typeof path !== 'string' || !path.startsWith('/') && !path.startsWith('~'))
            throw new Error('host.readFile: path must be absolute or start with ~');
        const home = GLib.get_home_dir();
        const abs = path.startsWith('~') ? home + path.slice(1) : path;
        const real = realPath(GLib.canonicalize_filename(abs, '/'));
        const realHome = realPath(home);
        // Allowed roots are checked on the resolved path, against both spellings of the home directory.
        const ok = fileReadAllowed(this.granted, real, realHome) || fileReadAllowed(this.granted, real, home);
        if (!ok)
            throw new Error(`host.readFile: ${path} is outside this widget's filesystem-read permissions`);
        const {maxBytes} = limitsOf(opts, {timeout: 5, maxBytes: LIMITS.httpBytes});
        const file = Gio.File.new_for_path(real);
        const info = await new Promise((resolve, reject) => file.query_info_async(
            'standard::type,standard::size', Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT, this._cancellable,
            (f, res) => {
                try {
                    resolve(f.query_info_finish(res));
                } catch (e) {
                    reject(new Error(`host.readFile: ${e.message}`));
                }
            }));
        if (info.get_file_type() !== Gio.FileType.REGULAR)
            throw new Error('host.readFile: not a regular file');
        if (info.get_size() > maxBytes)
            throw new Error(`host.readFile: file larger than ${maxBytes} bytes`);
        const bytes = await new Promise((resolve, reject) => file.load_contents_async(this._cancellable, (f, res) => {
            try {
                resolve(f.load_contents_finish(res)[1]);
            } catch (e) {
                reject(new Error(`host.readFile: ${e.message}`));
            }
        }));
        return bytesToText(bytes);
    }

    // ---- desktop integration

    _notify(title, body = '') {
        const now = GLib.get_monotonic_time() / 1e6;
        this._notified = this._notified.filter(t => now - t < 3600);
        if (this._notified.length >= 6)
            throw new Error('host.notify: at most 6 notifications per hour');
        this._notified.push(now);
        this._services.notify(String(title).slice(0, 100), String(body).slice(0, 300));
    }

    _openUrl(url) {
        if (typeof url !== 'string' || url.length > 2000 || !/^(https?:\/\/|mailto:)[^\s]+$/i.test(url))
            throw new Error('host.openUrl: only http, https and mailto links are allowed');
        this._spaced('openUrl', 2);
        Gio.AppInfo.launch_default_for_uri_async(url, null, null, (_o, res) => {
            try {
                Gio.AppInfo.launch_default_for_uri_finish(res);
            } catch (e) {
                console.warn(`[WidgetKit] ${this.entry.id} openUrl: ${e.message}`);
            }
        });
    }

    _launchApp(id) {
        const wanted = String(id).replace(/\.desktop$/, '');
        if (!this.granted.some(p => p.kind === 'launch-app' && p.arg.replace(/\.desktop$/, '') === wanted))
            throw new Error(`host.launchApp: ${id} is not in this widget's launch-app permissions`);
        this._spaced('launchApp', 2);
        const app = Gio.DesktopAppInfo.new(`${wanted}.desktop`);
        if (!app)
            throw new Error(`host.launchApp: no application ${wanted}`);
        app.launch([], null);
    }
}
