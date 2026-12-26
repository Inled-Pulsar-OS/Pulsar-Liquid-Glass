// Smoke test of macos/lib/widgetkitUi.js against stand-ins for the shell toolkit (tests/widgetkit/mock/).
// It proves the editor builds a control per setting type, that using a control reaches the SettingsStore with
// validation, that Reset/Done/Allow work, and that nothing throws. It cannot prove the real St/ModalDialog look or
// behave right: that is the live checklist in pulsar-widgetkit docs/testing.md.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const here = GLib.path_get_dirname(import.meta.url.replace('file://', ''));
const lib = `${here}/../../macos/lib`;
const mock = `${here}/mock`;

// Copy widgetkitUi.js with its shell/toolkit imports pointed at the stand-ins.
const map = {
    'gi://Clutter': 'Clutter.js', 'gi://Pango': 'Pango.js', 'gi://St': 'St.js',
    'resource:///org/gnome/shell/ui/main.js': 'main.js', 'resource:///org/gnome/shell/ui/modalDialog.js': 'modalDialog.js',
    'resource:///org/gnome/shell/ui/popupMenu.js': 'popupMenu.js', 'resource:///org/gnome/shell/ui/slider.js': 'slider.js',
    'resource:///org/gnome/shell/extensions/extension.js': 'extension.js',
};
let src = new TextDecoder().decode(GLib.file_get_contents(`${lib}/widgetkitUi.js`)[1]);
for (const [spec, file] of Object.entries(map))
    src = src.replaceAll(`'${spec}'`, `'file://${mock}/${file}'`);
src = src.replaceAll("from './widgetkitCore.js'", `from 'file://${lib}/widgetkitCore.js'`)
    .replaceAll("from './widgetkitSettings.js'", `from 'file://${lib}/widgetkitSettings.js'`);
const work = GLib.dir_make_tmp('wk-ui-XXXXXX');
GLib.file_set_contents(`${work}/ui.js`, src);
const UI = await import(`file://${work}/ui.js`);
const {dialogs} = await import(`file://${mock}/base.js`);
const Kit = await import(`file://${lib}/widgetkit.js`);
const Store = await import(`file://${lib}/widgetkitSettings.js`);

let passed = 0;
const failures = [];
const check = (c, m) => {
    if (c)
        passed++;
    else {
        failures.push(m);
        print(`  FAIL: ${m}`);
    }
};
const sleep = ms => new Promise(r => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => (r(), GLib.SOURCE_REMOVE)));

const root = `${GLib.get_user_data_dir()}/pulsar-widgets/org.t.ui`;
GLib.mkdir_with_parents(root, 0o755);
GLib.file_set_contents(`${root}/widget.js`, 'export default {create(){return {actor:{}}}};');
GLib.file_set_contents(`${root}/widget.json`, JSON.stringify({
    apiVersion: 2, id: 'org.t.ui', name: 'UI test', version: '1.2.3', license: 'MIT',
    hosts: {desktop: {size: [200, 140], sizes: [[200, 140], [300, 200]]}},
    permissions: ['network:example.org', 'open-url'],
    settings: [
        {key: 'on', type: 'bool', label: 'On', default: false},
        {key: 'n', type: 'int', label: 'N', min: 0, max: 100, step: 5, default: 50},
        {key: 'f', type: 'number', label: 'F', min: 0, max: 1, step: 0.25, default: 0.5},
        {key: 'c', type: 'choice', label: 'C', default: 'a', options: ['a', 'b', 'c', 'd', 'e'].map(v => ({value: v, label: v.toUpperCase()}))},
        {key: 't', type: 'text', label: 'T', default: 'x', maxLength: 5},
        {key: 'k', type: 'color', label: 'K', default: '#112233'},
    ],
}));
const entry = Kit.scanWidgets().get('org.t.ui');
check(entry, 'test package is found');

let closed = false;
let sized = null;
UI.openEditor(entry, {onClose: () => (closed = true), onSize: s => (sized = s)});
const dlg = dialogs.at(-1);
check(dlg?.opened, 'dialog opens');
const all = [...dlg.contentLayout.walk()];
const by = (cls, pred) => all.filter(a => a.constructor.name === cls && (!pred || pred(a)));
const store = Store.acquireSettings(entry);   // the same shared store the editor uses

check(by('Switch').length === 1 && by('Slider').length === 2 && by('Entry').length === 2, 'one control per setting type exists');
const sw = by('Switch')[0];
const swButton = all.find(a => a.constructor.name === 'Button' && a.child === sw);
swButton.emit('clicked');
check(store.get('on') === true, 'switch click sets the bool');

const sliders = by('Slider');
sliders[0].value = 0.73;                      // 73 % of 0..100 with step 5 -> 75
sliders[0].emit('notify::value');
sliders[1].value = 0.6;                       // 0.6 of 0..1 with step 0.25 -> 0.5
sliders[1].emit('notify::value');
await sleep(400);
check(store.get('n') === 75, `int slider snaps to the step (got ${store.get('n')})`);
check(store.get('f') === 0.5, `number slider snaps to the step (got ${store.get('f')})`);

const choiceButtons = by('Button', b => ['A', 'B', 'C', 'D', 'E'].includes(b.label));
check(choiceButtons.length === 5, 'five choice buttons');
choiceButtons[2].emit('clicked');
check(store.get('c') === 'c' && choiceButtons[2].checked && !choiceButtons[0].checked, 'choice click selects exactly one');

const entries = by('Entry');
const text = entries.find(e => e.text === 'x');
text.text = 'hello world';                   // longer than maxLength 5: the store must refuse it
text.clutter_text.emit('text-changed');
await sleep(400);
check(store.get('t') === 'x', 'an over-long text is refused by the store');
text.text = 'hey';
text.clutter_text.emit('text-changed');
await sleep(400);
check(store.get('t') === 'hey', 'valid text is stored');

const color = entries.find(e => e.text === '#112233');
color.text = 'nonsense';
color.clutter_text.emit('text-changed');
await sleep(400);
check(store.get('k') === '#112233', 'an invalid colour is ignored');
color.text = '#ABCDEF';
color.clutter_text.emit('text-changed');
await sleep(400);
check(store.get('k') === '#abcdef', 'a valid colour is stored lower-cased');
const preset = by('Button', b => b.accessible_name === '#ff453a')[0];
preset.emit('clicked');
check(store.get('k') === '#ff453a', 'preset colour');

// external change (CLI) is reflected in the controls
store.set('on', false);
check(sw.state === false, 'an outside change updates the switch');

// desktop size
const sizeButtons = by('Button', b => /×/.test(b.label ?? ''));
check(sizeButtons.length === 2 && sizeButtons[0].checked, 'two size buttons, the default checked');
sizeButtons[1].emit('clicked');
check(sized?.[0] === 300 && Store.readHostState('org.t.ui').desktopSize?.[0] === 300, 'size choice is saved and reported');

// permissions: not consented -> Allow; click -> consent recorded; again -> revoked
const allow = by('Button', b => b.label === 'Allow')[0];
check(allow, 'Allow button for unconsented permissions');
allow.emit('clicked');
check(Store.readConsent('org.t.ui')?.permissions.join() === 'network:example.org,open-url', 'Allow records consent');
check(allow.label === 'Revoke', 'button turns into Revoke');
allow.emit('clicked');
check(Store.readConsent('org.t.ui') === null, 'Revoke removes consent');

// reset + done
dlg.buttons.find(b => b.label === 'Reset to defaults').action();
check(store.get('n') === 50 && store.get('c') === 'a' && store.get('t') === 'x', 'Reset restores the defaults');
check(!closed, 'still open');
dlg.buttons.find(b => b.label === 'Done').action();
check(closed && !dlg.opened, 'Done closes and reports');
await sleep(300);
const saved = Store.readJson(`${Store.configRoot()}/org.t.ui/settings.json`);
check(saved && Object.keys(saved).length === 0, `defaults are persisted as no overrides (${JSON.stringify(saved)})`);

// opening twice closes the first
let first = false;
UI.openEditor(entry, {onClose: () => (first = true)});
UI.openEditor(entry, {});
check(first, 'a second editor replaces the first');
dialogs.at(-1).close();

// a widget with nothing to edit still opens
GLib.mkdir_with_parents(`${GLib.get_user_data_dir()}/pulsar-widgets/org.t.empty`, 0o755);
GLib.file_set_contents(`${GLib.get_user_data_dir()}/pulsar-widgets/org.t.empty/widget.js`, 'export default {};');
GLib.file_set_contents(`${GLib.get_user_data_dir()}/pulsar-widgets/org.t.empty/widget.json`, JSON.stringify({apiVersion: 2, id: 'org.t.empty', name: 'E', version: '1.0.0', license: 'MIT', hosts: {nc: {}}}));
UI.openEditor(Kit.scanWidgets().get('org.t.empty'), {});
check(dialogs.at(-1).opened, 'an empty editor opens');

print(`\n${passed} UI checks passed, ${failures.length} failed`);
if (failures.length)
    imports.system.exit(1);
