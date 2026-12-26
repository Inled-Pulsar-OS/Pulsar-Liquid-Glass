// Tests of the GLib/Gio side of WidgetKit: scanning, settings and storage files, the runtime and the permission-gated
// host API. Run through tests/widgetkit/run.sh (it points XDG_* at a temporary directory). No GNOME Shell.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Kit from '../../macos/lib/widgetkit.js';
import * as Store from '../../macos/lib/widgetkitSettings.js';
import {HostApi, realPath} from '../../macos/lib/widgetkitApi.js';
import * as Core from '../../macos/lib/widgetkitCore.js';

let passed = 0;
const failures = [];
const check = (cond, msg) => {
    if (cond) {
        passed++;
    } else {
        failures.push(msg);
        print(`  FAIL: ${msg}`);
    }
};
const eq = (a, b, msg) => check(JSON.stringify(a) === JSON.stringify(b), `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
const rejects = async (promise, re, msg) => {
    try {
        await promise;
        check(false, `${msg}: should have been rejected`);
    } catch (e) {
        check(re.test(String(e.message ?? e)), `${msg}: ${e.message}`);
    }
};
const sleep = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));
const write = (path, text) => {
    GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o755);
    GLib.file_set_contents(path, text);
};
const section = name => print(`-- ${name}`);

const dataHome = GLib.get_user_data_dir();
const pkgRoot = GLib.build_filenamev([dataHome, 'pulsar-widgets']);
const widgetJs = 'export default { create(host) { globalThis.__host = host; return { actor: { destroy() {} }, refresh() { globalThis.__refreshes = (globalThis.__refreshes ?? 0) + 1; } }; } };\n';

function makePackage(id, manifest, js = widgetJs) {
    const dir = GLib.build_filenamev([pkgRoot, id]);
    write(`${dir}/widget.json`, JSON.stringify(manifest));
    write(`${dir}/widget.js`, js);
    return dir;
}
const v2 = (id, extra = {}) => ({
    apiVersion: 2, id, name: {en: id}, version: '1.0.0', license: 'MIT',
    hosts: {desktop: {size: [200, 140]}, nc: {size: 'half'}}, ...extra,
});

// ------------------------------------------------------------------ scanning
section('scanWidgets');
makePackage('org.t.v1', {spec: 1, id: 'org.t.v1', hosts: {desktop: {size: [200, 140]}}, permissions: ['exec:foo']});
makePackage('org.t.v2', v2('org.t.v2', {settings: [{key: 'n', type: 'int', label: 'N', min: 1, max: 9, default: 3}], refreshInterval: 0}));
makePackage('org.t.bad', {apiVersion: 2, id: 'org.t.other', name: 'x', version: '1.0.0', hosts: {desktop: {size: [200, 140]}}});
makePackage('org.t.future', {apiVersion: 9, id: 'org.t.future', hosts: {}});
makePackage('.org.t.hidden', v2('org.t.hidden'));
write(`${pkgRoot}/org.t.noentry/widget.json`, JSON.stringify(v2('org.t.noentry')));
let found = Kit.scanWidgets();
eq([...found.keys()].filter(k => k.startsWith('org.t.')).sort(), ['org.t.v1', 'org.t.v2'], 'only valid, visible packages are found');
check(found.get('org.t.v1').apiVersion === 1 && found.get('org.t.v1').refreshInterval === 5, 'v1 entry keeps legacy defaults');
check(found.get('org.t.v2').settingsSchema.length === 1 && found.get('org.t.v2').refreshInterval === 0, 'v2 entry carries settings and refreshInterval');
check(found.get('org.t.v2').system === false, 'user packages are not system packages');

// ------------------------------------------------------------------ settings store
section('SettingsStore');
const entry = found.get('org.t.v2');
let store = Store.acquireSettings(entry);
eq(store.values, {n: 3}, 'defaults');
const events = [];
const off = store.onChange((k, v) => events.push([k, v]));
check(store.set('n', 7).ok, 'valid set accepted');
check(!store.set('n', 99).ok && !store.set('n', 'x').ok && !store.set('zzz', 1).ok, 'invalid or unknown sets refused');
eq(store.get('n'), 7, 'value after refused sets');
eq(events, [['n', 7]], 'one change event');
store.flush();
eq(Store.readJson(`${Store.configRoot()}/org.t.v2/settings.json`), {n: 7}, 'persisted overrides only');
store.reset('n');
eq(store.get('n'), 3, 'reset');
store.set('n', 4);
store.flush();
// external edit (what `pulsar-widget settings set` does) reaches listeners through the file monitor
events.length = 0;
write(`${Store.configRoot()}/org.t.v2/settings.json`, JSON.stringify({n: 8, bogus: 1}));
await sleep(700);
eq(store.get('n'), 8, 'external edit is picked up');
eq(events, [['n', 8]], 'external edit notifies');
write(`${Store.configRoot()}/org.t.v2/settings.json`, JSON.stringify({n: 'garbage'}));
await sleep(700);
eq(store.get('n'), 3, 'invalid stored values fall back to the default');
off();
Store.releaseSettings(store);

// ------------------------------------------------------------------ storage
section('StorageStore');
const st = new Store.StorageStore('org.t.v2');
st.set('a', {x: [1, 2]});
eq(st.get('a'), {x: [1, 2]}, 'round trip');
eq(st.get('nope', 5), 5, 'fallback');
let threw = false;
try {
    st.set('big', 'x'.repeat(300 * 1024));
} catch (e) {
    threw = true;
}
check(threw, 'size cap enforced');
threw = false;
try {
    st.set('__proto__', 1);
} catch (e) {
    threw = true;
}
check(threw, '__proto__ key refused');
st.flush();
eq(Store.readJson(`${Store.stateRoot()}/org.t.v2/storage.json`), {a: {x: [1, 2]}}, 'persisted');
st.destroy();

// ------------------------------------------------------------------ consent
section('consent');
const hostEntry = id => Kit.scanWidgets().get(id);
makePackage('org.t.perm', v2('org.t.perm', {permissions: ['exec:echo', 'network:127.0.0.1', 'filesystem-read:~/nothing', 'open-url']}));
let e = hostEntry('org.t.perm');
eq(Core.grantedPermissions(e.permissions, Store.readConsent(e.id), {system: false}).length, 0, 'no consent, nothing granted');
Store.writeConsent(e, e.permissions);
eq(Store.readConsent(e.id).permissions, Core.canonicalPermissions(e.permissions), 'consent recorded');

// ------------------------------------------------------------------ runtime
section('PluginRuntime');
const theme = {foreground: '#fff', background: 'transparent', dark: true, accent: '#f80'};
async function boot(id, extraOpts = {}) {
    const rt = new Kit.PluginRuntime(hostEntry(id), {kind: 'desktop', size: [200, 140], theme, ...extraOpts});
    const actor = await rt.load();
    return {rt, actor, host: globalThis.__host};
}
globalThis.__refreshes = 0;
let r = await boot('org.t.v1');
check(r.actor !== null && !r.rt.failed, 'v1 widget loads');
check(r.host.settings === null && r.host.api === undefined && r.host.http === undefined, 'v1 host surface is unchanged (settings null, no v2 members)');
eq(r.host.size, [200, 140], 'v1 size');
r.rt.setSize([100, 100]);
eq(r.host.size, [100, 100], 'size is live');
r.rt.destroy();

r = await boot('org.t.v2');
const h = r.host;
eq(h.api, {major: 2, minor: 0}, 'host.api');
eq(h.settings.values, {n: 3}, 'host.settings defaults');
let t2 = false;
try {
    h.settings.set('n', 100);
} catch (err) {
    t2 = true;
}
check(t2, 'host.settings.set throws on an invalid value');
h.settings.set('n', 5);
eq(h.settings.get('n'), 5, 'host.settings.set');
const seen = [];
h.settings.onChange((k, v) => seen.push([k, v]));
h.settings.set('n', 6);
eq(seen, [['n', 6]], 'host.settings.onChange');
h.storage.set('k', 1);
eq(h.storage.get('k'), 1, 'host.storage');
check(h.http === undefined && h.exec === undefined && h.readFile === undefined && h.notify === undefined, 'no permission, no host APIs');
check(Object.isFrozen(h), 'host is frozen');
const id1 = h.after(0.2, () => {
    globalThis.__fired = true;
});
await sleep(500);
check(globalThis.__fired === true, 'host.after fires');
const tid = h.timer(5, () => {});
h.clear(tid);
let many = 0;
try {
    for (let i = 0; i < 20; i++) {
        h.timer(60, () => {});
        many++;
    }
} catch (err) {
    check(/at most 8 timers/.test(err.message), 'timer cap message');
}
check(many === 8 || many === 7, `timer cap (created ${many})`);
check(id1 > 0, 'timer ids are numbers');
globalThis.__refreshes = 0;
r.rt.refresh();
r.rt.refresh();
eq(globalThis.__refreshes, 0, 'refreshInterval 0: the host tick never refreshes after the first');
r.rt.refresh(true);
check(globalThis.__refreshes <= 1, 'forced refresh is rate limited');
r.rt.destroy();
t2 = false;
try {
    r.rt._timer(5, () => {}, true);
} catch (err) {
    t2 = true;
}
check(!t2 && r.rt._timers.size === 0, 'a destroyed runtime ignores new timers');

// failure isolation
makePackage('org.t.throws', v2('org.t.throws'), 'export default { create() { throw new Error("boom"); } };\n');
let failed = false;
const bad = new Kit.PluginRuntime(hostEntry('org.t.throws'), {kind: 'nc', size: [10, 10], theme, onFailure: () => (failed = true)});
check((await bad.load()) === null && failed, 'a throwing create() is contained');
makePackage('org.t.refreshfail', v2('org.t.refreshfail', {refreshInterval: 1}), 'export default { create() { return { actor: { destroy() {} }, refresh() { throw new Error("x"); } }; } };\n');
failed = false;
const rf = new Kit.PluginRuntime(hostEntry('org.t.refreshfail'), {kind: 'nc', size: [10, 10], theme, onFailure: () => (failed = true)});
await rf.load();
for (let i = 0; i < 4; i++) {
    rf._lastRefresh = -1e9;
    rf.refresh();
}
check(failed && rf.instance === null, 'three failures in a row drop the instance');

// ------------------------------------------------------------------ permission-gated API
section('HostApi');
const tmpDir = GLib.build_filenamev([dataHome, 'api']);
write(`${tmpDir}/ok.txt`, 'hello');
write(`${tmpDir}/inner/deep.txt`, 'deep');
GLib.file_set_contents(`${tmpDir}/big.txt`, 'x'.repeat(2000));
const outside = GLib.build_filenamev([GLib.get_user_config_dir(), 'secret.txt']);
write(outside, 'secret');
Gio.File.new_for_path(`${tmpDir}/link`).make_symbolic_link(outside, null);
const home = GLib.get_home_dir();
const mk = (perms, services = {}) => {
    const granted = Core.grantedPermissions(perms, null, {system: true});
    const api = new HostApi({id: 'org.t.api'}, granted, services);
    return {api, m: api.members()};
};
eq(Object.keys(mk(['open-url']).m), ['openUrl'], 'members follow permissions');
eq(Object.keys(mk(['notifications']).m), [], 'notify needs a service from the host');
eq(Object.keys(mk(['notifications'], {notify() {}}).m), ['notify'], 'notify with a service');

// exec
let {api, m} = mk(['exec:echo']);
const out = await m.exec(['echo', 'hi there']);
check(out.status === 0 && out.stdout === 'hi there\n', 'exec runs an allowed program with an argument vector');
await rejects(m.exec(['sh', '-c', 'echo pwned']), /not in this widget's exec permissions/, 'exec of another program');
await rejects(m.exec('echo hi'), /array of strings/, 'exec needs an argv array');
await rejects(m.exec(['/usr/bin/echo', 'x']), /not in this widget's exec/, 'exec by absolute path when only the name is declared');
api.dispose();
({api, m} = mk(['exec:sleep']));
await rejects(m.exec(['sleep', '5'], {timeoutSeconds: 1}), /timed out/, 'exec timeout');
api.dispose();

// readFile
({api, m} = mk([`filesystem-read:${tmpDir}`]));
eq(await m.readFile(`${tmpDir}/ok.txt`), 'hello', 'readFile inside the allowed folder');
eq(await m.readFile(`${tmpDir}/inner/../ok.txt`), 'hello', 'readFile normalises ..');
await rejects(m.readFile('/etc/hostname'), /outside this widget/, 'readFile outside');
await rejects(m.readFile(`${tmpDir}/../api2/x`), /outside this widget/, 'readFile .. escape');
await rejects(m.readFile(`${tmpDir}/link`), /outside this widget/, 'readFile follows symlinks before checking');
await rejects(m.readFile(`${tmpDir}/big.txt`, {maxBytes: 100}), /larger than/, 'readFile size cap');
await rejects(m.readFile(`${tmpDir}/inner`), /not a regular file/, 'readFile of a directory');
await rejects(m.readFile('relative.txt'), /absolute/, 'readFile relative path');
eq(realPath(`${tmpDir}/link`), realPath(outside), 'realPath resolves symlinks');
api.dispose();

// network (loopback server: python's http.server, started and killed by the test)
({api, m} = mk(['network:127.0.0.1']));
const web = GLib.build_filenamev([dataHome, 'web']);
write(`${web}/data.json`, '{"a":1}');
const server = new Gio.Subprocess({
    argv: ['python3', '-m', 'http.server', '18741', '--bind', '127.0.0.1', '--directory', web],
    flags: Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE,
});
server.init(null);
await sleep(800);
try {
    const res = await m.http.get('http://127.0.0.1:18741/data.json');
    check(res.ok && res.status === 200 && res.json().a === 1, 'http.get over loopback');
    const nf = await m.http.get('http://127.0.0.1:18741/missing');
    check(nf.status === 404 && !nf.ok, 'http 404 is a result, not an exception');
    await rejects(m.http.get('http://127.0.0.1:18741/data.json', {maxBytes: 3}), /larger than/, 'http size cap');
    await rejects(m.http.get('https://example.org/'), /not in this widget's network permission/, 'http to a host that is not allowed');
    await rejects(m.http.get('http://example.org/'), /only https/, 'plain http to the internet refused');
    await rejects(m.http.get('ftp://127.0.0.1/'), /only https/, 'other schemes refused');
    await rejects(m.http.get('not a url'), /invalid URL/, 'bad URL');
} finally {
    server.force_exit();
}
api.dispose();

// open-url / launch-app checks that do not launch anything
({api, m} = mk(['open-url', 'launch-app:org.example.Nope']));
let bad2 = 0;
for (const u of ['javascript:alert(1)', 'file:///etc/passwd', 'https://', 'x'.repeat(3000)]) {
    try {
        m.openUrl(u);
    } catch (err) {
        bad2++;
    }
}
check(bad2 === 4, 'openUrl refuses non-web schemes and junk');
let launchRefused = false;
try {
    m.launchApp('org.example.Other');
} catch (err) {
    launchRefused = /not in this widget's launch-app/.test(err.message);
}
check(launchRefused, 'launchApp refuses an app that was not declared');
api.dispose();

// notify rate limit
let sent = 0;
({api, m} = mk(['notifications'], {notify: () => sent++}));
let limited = false;
for (let i = 0; i < 8; i++) {
    try {
        m.notify('t', 'b');
    } catch (err) {
        limited = true;
    }
}
check(sent === 6 && limited, 'notifications are capped at 6 per hour');

// a user widget with declared permissions but no consent gets no mediated API; with consent it does
section('runtime + consent');
makePackage('org.t.consent', v2('org.t.consent', {permissions: ['open-url']}));
r = await boot('org.t.consent');
check(r.host.openUrl === undefined && r.host.permissions.declared.length === 1 && r.host.permissions.granted.length === 0, 'user widget without consent: API off');
r.rt.destroy();
Store.writeConsent(hostEntry('org.t.consent'), ['open-url']);
r = await boot('org.t.consent');
check(typeof r.host.openUrl === 'function' && r.host.permissions.granted[0] === 'open-url', 'with consent the API is on');
r.rt.destroy();
Store.writeConsent(hostEntry('org.t.consent'), ['open-url', 'network']);
r = await boot('org.t.consent');
check(typeof r.host.openUrl === 'function', 'consent covering a superset still grants');
r.rt.destroy();

print(`\n${passed} checks passed, ${failures.length} failed`);
if (failures.length)
    imports.system.exit(1);
