// Tests of macos/lib/widgetkitCore.js. Run: node --test tests/widgetkit/   (no GNOME Shell needed)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';

import * as core from '../../macos/lib/widgetkitCore.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const conformance = JSON.parse(fs.readFileSync(`${here}conformance/manifests.json`, 'utf8'));

test('conformance fixtures: validity and exact error paths', () => {
    for (const c of conformance.cases) {
        const res = core.validateManifest(c.manifest, {dirName: c.dirName});
        const paths = [...new Set(res.errors.map(e => e.path))].sort();
        assert.equal(res.ok, c.valid, `${c.name}: ok (${JSON.stringify(res.errors)})`);
        assert.deepEqual(paths, c.errorPaths, `${c.name}: error paths`);
    }
});

test('normalized manifest of the full v2 example', () => {
    const c = conformance.cases.find(x => x.name === 'v2 full');
    const {normalized} = core.validateManifest(c.manifest, {dirName: c.dirName});
    assert.equal(normalized.apiVersion, 2);
    assert.deepEqual(normalized.hosts.desktop, {size: [200, 140], sizes: [[200, 140]]});
    assert.deepEqual(normalized.hosts.nc, {size: [146, 146], kind: 'half'});
    assert.equal(normalized.refreshInterval, 30);
    assert.equal(normalized.settings.find(s => s.key === 'tint').default, '#0a84ff');
});

test('v1 manifests keep the 5 s refresh and free-form permissions', () => {
    const res = core.validateManifest({spec: 1, id: 'a.b', hosts: {nc: {}}, permissions: ['exec:x', 'anything goes']}, {dirName: 'a.b'});
    assert.ok(res.ok && res.legacy);
    assert.equal(res.normalized.refreshInterval, 5);
    assert.equal(res.normalized.permissions.length, 2);
});

test('validateManifest never throws on junk', () => {
    for (const junk of [null, undefined, 3, 'x', [], {apiVersion: 2}, {apiVersion: 2, id: {}, hosts: 5, settings: [null, 3, []], permissions: [null]}])
        assert.doesNotThrow(() => core.validateManifest(junk));
});

test('permissions: parsing, risk and mediation', () => {
    const p = core.parsePermission;
    assert.equal(p('network').risk, 'medium');
    assert.equal(p('network:api.example.org').risk, 'low');
    assert.equal(p('exec:codexbar').risk, 'high');
    assert.equal(p('filesystem-read:~').risk, 'high');
    assert.equal(p('filesystem-read:~/.config/x').risk, 'medium');
    assert.equal(p('dbus:system:org.freedesktop.UPower').risk, 'high');
    assert.equal(p('dbus:session:org.mpris.MediaPlayer2.*').mediated, false);
    assert.equal(p('notifications').mediated, true);
    assert.equal(p('exec:../x').ok, false);
    assert.equal(p('').ok, false);
    assert.equal(core.maxRisk(['network', 'exec:a', 'open-url'].map(p)), 'high');
    assert.deepEqual(core.canonicalPermissions(['b', 'a', 'b']), ['a', 'b']);
});

test('permissions: consent and the mediated checks', () => {
    const declared = ['network:*.example.org', 'exec:codexbar', 'filesystem-read:~/.config/foo', 'notifications'];
    assert.equal(core.grantedPermissions(declared, null).length, 0);
    assert.equal(core.grantedPermissions(declared, {permissions: ['notifications']}).length, 1);
    const all = core.grantedPermissions(declared, null, {system: true});
    assert.equal(all.length, 4);
    assert.ok(core.networkAllowed(all, 'api.example.org'));
    assert.ok(!core.networkAllowed(all, 'example.org'));
    assert.ok(!core.networkAllowed(all, 'evilexample.org'));
    assert.ok(core.networkAllowed(core.grantedPermissions(['network'], null, {system: true}), 'anything.test'));
    assert.ok(core.execAllowed(all, 'codexbar'));
    assert.ok(core.execAllowed(all, '/usr/bin/codexbar') === false);
    assert.ok(!core.execAllowed(all, 'sh'));
    assert.ok(core.fileReadAllowed(all, '/home/u/.config/foo/a.json', '/home/u'));
    assert.ok(!core.fileReadAllowed(all, '/home/u/.config/foobar', '/home/u'));
    assert.ok(!core.fileReadAllowed(all, '/home/u/.ssh/id_rsa', '/home/u'));
});

test('settings: coercion', () => {
    const int = {type: 'int', min: 1, max: 10};
    assert.deepEqual(core.coerceSetting(int, 5), {ok: true, value: 5});
    assert.equal(core.coerceSetting(int, 11).ok, false);
    assert.equal(core.coerceSetting(int, 2.5).ok, false);
    assert.equal(core.coerceSetting(int, '3').ok, false);
    assert.equal(core.coerceSetting({type: 'number', min: 0, max: 1}, NaN).ok, false);
    assert.equal(core.coerceSetting({type: 'bool'}, 1).ok, false);
    assert.equal(core.coerceSetting({type: 'color'}, '#ABCDEF').value, '#abcdef');
    assert.equal(core.coerceSetting({type: 'color'}, 'red').ok, false);
    assert.equal(core.coerceSetting({type: 'text', maxLength: 3}, 'abcd').ok, false);
    assert.equal(core.coerceSetting({type: 'choice', options: [{value: 'a'}, {value: 'b'}]}, 'c').ok, false);
});

test('settings: resolve drops unknown and invalid stored values', () => {
    const defs = core.validateManifest(conformance.cases[0].manifest, {dirName: conformance.cases[0].dirName}).normalized.settings;
    const {values, dropped} = core.resolveSettings(defs, {size: 33, scale: 7, nope: 1, units: 'f', __proto__: {x: 1}});
    assert.equal(values.size, 33);
    assert.equal(values.scale, 0.5);
    assert.equal(values.units, 'f');
    assert.deepEqual(dropped.sort(), ['nope', 'scale']);
    assert.deepEqual(core.resolveSettings(defs, 'garbage').dropped, []);
});

test('localized and primaryLanguage', () => {
    const v = {en: 'Hello', es: 'Hola', pt_BR: 'Olá'};
    assert.equal(core.localized(v, ['es_ES.UTF-8', 'es_ES', 'es', 'C']), 'Hola');
    assert.equal(core.localized(v, ['pt_BR.UTF-8']), 'Olá');
    assert.equal(core.localized(v, ['fr_FR']), 'Hello');
    assert.equal(core.localized({de: 'Hallo'}, ['fr']), 'Hallo');
    assert.equal(core.localized(undefined, [], 'x'), 'x');
    assert.equal(core.primaryLanguage(['C']), 'en');
    assert.equal(core.primaryLanguage(['de_AT.UTF-8']), 'de');
});

test('semver comparison', () => {
    const c = core.compareVersions;
    assert.equal(c('1.2.3', '1.2.3'), 0);
    assert.equal(c('1.2.3', '1.10.0'), -1);
    assert.equal(c('2.0.0', '1.99.99'), 1);
    assert.equal(c('1.0.0-alpha', '1.0.0'), -1);
    assert.equal(c('1.0.0-alpha.2', '1.0.0-alpha.10'), -1);
    assert.equal(c('1.0.0+a', '1.0.0+b'), 0);
    assert.equal(c('x', '1.0.0'), null);
});

test('api compatibility', () => {
    assert.ok(core.apiCompatible(2));
    assert.ok(core.apiCompatible(1));
    assert.ok(!core.apiCompatible(3));
    assert.ok(!core.apiCompatible(2, '2.1'));
    assert.ok(core.apiCompatible(2, '2.1', {major: 2, minor: 1}));
});
