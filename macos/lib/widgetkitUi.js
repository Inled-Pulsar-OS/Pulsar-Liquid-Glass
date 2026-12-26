// The "Edit Widget…" dialog of WidgetKit: a widget's settings, its desktop size, and its permissions with the
// user's consent. Opened from the desktop widget's context menu and from the widget gallery.
//
// Built with plain St and the shell's own ModalDialog, Slider and Switch, no custom drawing. All decisions
// (what a value may be, defaults, what a permission means) come from widgetkitCore.js; values are stored through
// SettingsStore, so a change here reaches every running instance of the widget at once (pulsar-widgetkit docs/settings.md).

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {ModalDialog} from 'resource:///org/gnome/shell/ui/modalDialog.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Slider} from 'resource:///org/gnome/shell/ui/slider.js';
import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

import * as Core from './widgetkitCore.js';
import {acquireSettings, releaseSettings, readConsent, writeConsent, readHostState, writeHostState} from './widgetkitSettings.js';

const APPLY_DELAY_MS = 200;
const PRESET_COLORS = ['#ff453a', '#ff9f0a', '#ffd60a', '#30d158', '#0a84ff', '#bf5af2', '#ff375f', '#ffffff'];

let _open = null;

function lang() {
    return GLib.get_language_names();
}

// gettext strings use %s; String.prototype.format is not part of JavaScript, so substitute by hand.
const fill = (template, value) => template.replace('%s', () => String(value));

const tr = value => Core.localized(value, lang(), '');

function describePermission(p) {
    if (!p.ok)
        return p.raw;
    switch (p.kind) {
    case 'network':
        return p.arg ? fill(_('Connect to %s'), p.arg) : _('Connect to any server on the internet');
    case 'exec':
        return fill(_('Run the program %s'), p.arg);
    case 'filesystem-read':
        return fill(_('Read files under %s'), p.arg);
    case 'filesystem-write':
        return fill(_('Write files under %s (declared, not enforced)'), p.arg);
    case 'dbus':
        return fill(_('Use D-Bus service %s (declared, not enforced)'), p.arg.replace(/^[a-z]+:/, ''));
    case 'gsettings':
        return fill(_('Read or change the settings %s (declared, not enforced)'), p.arg);
    case 'notifications':
        return _('Show notifications');
    case 'open-url':
        return _('Open web links in your browser');
    case 'launch-app':
        return fill(_('Start the application %s'), p.arg);
    default:
        return p.raw;
    }
}

// The modification time is what the host watches: touching widget.json makes it rebuild the widget.
function touch(entry) {
    try {
        Gio.File.new_for_path(GLib.build_filenamev([entry.dir, 'widget.json']))
            .set_attribute_uint64('time::modified', Math.floor(GLib.get_real_time() / 1e6), Gio.FileQueryInfoFlags.NONE, null);
    } catch (e) {
        console.warn(`[WidgetKit] ${entry.id}: cannot ask the host to reload: ${e.message}`);
    }
}

const small = text => {
    const label = new St.Label({text, style: 'font-size: 11px;', x_expand: true, opacity: 170});
    label.clutter_text.line_wrap = true;
    return label;
};

function line(label, description, control) {
    const row = new St.BoxLayout({style: 'spacing: 14px; padding: 6px 0;', x_expand: true});
    const left = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true, y_align: Clutter.ActorAlign.CENTER});
    const title = new St.Label({text: label, x_expand: true});
    title.clutter_text.ellipsize = Pango.EllipsizeMode.END;
    left.add_child(title);
    if (description) {
        left.add_child(small(description));
    }
    row.add_child(left);
    if (control) {
        control.y_align = Clutter.ActorAlign.CENTER;
        row.add_child(control);
    }
    return row;
}

function heading(text) {
    return new St.Label({text, style: 'font-weight: bold; padding-top: 14px; padding-bottom: 2px;'});
}

class Editor {
    constructor(entry, opts) {
        this.entry = entry;
        this.opts = opts;
        this.store = entry.settingsSchema.length ? acquireSettings(entry) : null;
        this._updaters = new Map();
        this._timers = new Set();
        this._muted = false;
        this._unsub = this.store?.onChange((key, value) => this._external(key, value));
        this._build();
    }

    _later(fn) {
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, APPLY_DELAY_MS, () => {
            this._timers.delete(id);
            fn();
            return GLib.SOURCE_REMOVE;
        });
        this._timers.add(id);
    }

    _external(key, value) {
        this._muted = true;
        try {
            this._updaters.get(key)?.(value);
        } finally {
            this._muted = false;
        }
    }

    _apply(def, value) {
        if (this._muted || !this.store)
            return;
        const r = this.store.set(def.key, value);
        if (!r.ok)
            console.warn(`[WidgetKit] ${this.entry.id}: ${r.error}`);
    }

    // --- controls, one per setting type; each registers an updater for outside changes

    _control(def) {
        const value = this.store.get(def.key);
        switch (def.type) {
        case 'bool':
            return this._bool(def, value);
        case 'int':
        case 'number':
            return this._slider(def, value);
        case 'choice':
            return this._choice(def, value);
        case 'text':
            return this._text(def, value);
        case 'color':
            return this._color(def, value);
        default:
            return null;
        }
    }

    _bool(def, value) {
        const sw = new PopupMenu.Switch(value);
        const button = new St.Button({child: sw, can_focus: true, accessible_name: tr(def.label), x_align: Clutter.ActorAlign.END});
        button.connect('clicked', () => {
            const next = !sw.state;
            sw.state = next;
            this._apply(def, next);
        });
        this._updaters.set(def.key, v => (sw.state = v));
        return button;
    }

    _slider(def, value) {
        const span = def.max - def.min;
        const decimals = def.type === 'int' ? 0 : Math.min(6, Math.max(0, Math.ceil(-Math.log10(def.step ?? span / 100))));
        const snap = frac => {
            let v = def.min + Math.round((frac * span) / def.step) * def.step;
            v = Math.min(def.max, Math.max(def.min, v));
            return def.type === 'int' ? Math.round(v) : Number(v.toFixed(decimals));
        };
        const label = new St.Label({text: String(value), style: 'min-width: 44px; text-align: right;', y_align: Clutter.ActorAlign.CENTER});
        const slider = new Slider((value - def.min) / span);
        slider.style = 'min-width: 170px;';
        slider.accessible_name = tr(def.label);
        slider.connect('notify::value', () => {
            const v = snap(slider.value);
            label.text = String(v);
            if (!this._muted)
                this._later(() => this._apply(def, v));
        });
        this._updaters.set(def.key, v => {
            slider.value = (v - def.min) / span;
            label.text = String(v);
        });
        const box = new St.BoxLayout({style: 'spacing: 10px;'});
        box.add_child(slider);
        box.add_child(label);
        return box;
    }

    _choice(def, value) {
        const column = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, style: 'spacing: 4px;', x_align: Clutter.ActorAlign.END});
        const buttons = [];
        let rowBox = null;
        def.options.forEach((o, i) => {
            if (i % 4 === 0) {
                rowBox = new St.BoxLayout({style: 'spacing: 4px;', x_align: Clutter.ActorAlign.END});
                column.add_child(rowBox);
            }
            const b = new St.Button({label: tr(o.label) || o.value, style_class: 'button', can_focus: true, toggle_mode: true, checked: o.value === value});
            b.connect('clicked', () => {
                for (const other of buttons)
                    other.button.checked = other.button === b;
                this._apply(def, o.value);
            });
            buttons.push({button: b, value: o.value});
            rowBox.add_child(b);
        });
        this._updaters.set(def.key, v => {
            for (const o of buttons)
                o.button.checked = o.value === v;
        });
        return column;
    }

    _text(def, value) {
        const entry = new St.Entry({text: value, hint_text: tr(def.placeholder), can_focus: true, style: 'min-width: 230px;', accessible_name: tr(def.label)});
        entry.clutter_text.max_length = def.maxLength ?? 256;
        entry.clutter_text.connect('text-changed', () => {
            if (!this._muted)
                this._later(() => this._apply(def, entry.text));
        });
        this._updaters.set(def.key, v => {
            if (entry.text !== v)
                entry.text = v;
        });
        return entry;
    }

    _color(def, value) {
        const swatch = new St.Widget({style: `background-color: ${value}; width: 22px; height: 22px; border-radius: 11px; border: 1px solid rgba(255,255,255,0.4);`, y_align: Clutter.ActorAlign.CENTER});
        const entry = new St.Entry({text: value, can_focus: true, style: 'width: 110px;', accessible_name: tr(def.label)});
        const presets = new St.BoxLayout({style: 'spacing: 4px;', x_align: Clutter.ActorAlign.END});
        const show = v => {
            swatch.style = `background-color: ${v}; width: 22px; height: 22px; border-radius: 11px; border: 1px solid rgba(255,255,255,0.4);`;
            if (entry.text.toLowerCase() !== v)
                entry.text = v;
        };
        entry.clutter_text.connect('text-changed', () => {
            const r = Core.coerceSetting(def, entry.text.trim());
            if (!r.ok || this._muted)
                return;
            swatch.style = `background-color: ${r.value}; width: 22px; height: 22px; border-radius: 11px; border: 1px solid rgba(255,255,255,0.4);`;
            this._later(() => this._apply(def, r.value));
        });
        for (const c of PRESET_COLORS) {
            const b = new St.Button({style: `background-color: ${c}; width: 18px; height: 18px; border-radius: 9px; border: 1px solid rgba(255,255,255,0.35);`, can_focus: true, accessible_name: c});
            b.connect('clicked', () => {
                show(c);
                this._apply(def, c);
            });
            presets.add_child(b);
        }
        this._updaters.set(def.key, show);
        const top = new St.BoxLayout({style: 'spacing: 8px;', x_align: Clutter.ActorAlign.END});
        top.add_child(swatch);
        top.add_child(entry);
        const col = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, style: 'spacing: 6px;', x_align: Clutter.ActorAlign.END});
        col.add_child(top);
        col.add_child(presets);
        return col;
    }

    // --- sections

    _sizeSection(box) {
        const e = this.entry;
        if ((e.desktopSizes?.length ?? 0) < 2)
            return;
        box.add_child(heading(_('Size on the desktop')));
        const saved = readHostState(e.id).desktopSize;
        const same = (a, b) => a?.[0] === b?.[0] && a?.[1] === b?.[1];
        const current = e.desktopSizes.find(s => same(s, saved)) ?? e.desktopSizes.find(s => same(s, e.desktopSize)) ?? e.desktopSizes[0];
        const row = new St.BoxLayout({style: 'spacing: 6px; padding: 6px 0;'});
        const buttons = [];
        for (const size of e.desktopSizes) {
            const b = new St.Button({label: `${size[0]} × ${size[1]}`, style_class: 'button', can_focus: true, toggle_mode: true, checked: same(size, current)});
            b.connect('clicked', () => {
                for (const o of buttons)
                    o.checked = o === b;
                try {
                    writeHostState(e.id, {desktopSize: size});
                    this.opts.onSize?.(size);
                } catch (err) {
                    console.warn(`[WidgetKit] ${e.id}: cannot save the size: ${err.message}`);
                }
            });
            buttons.push(b);
            row.add_child(b);
        }
        box.add_child(row);
    }

    _permissionSection(box) {
        const e = this.entry;
        if (!e.permissionsParsed?.length)
            return;
        box.add_child(heading(_('Permissions')));
        for (const p of e.permissionsParsed) {
            const risk = p.risk === 'high' ? '●●● ' : p.risk === 'medium' ? '●● ' : '● ';
            box.add_child(small(`${risk}${describePermission(p)}`));
        }
        if (e.apiVersion < 2) {
            box.add_child(small(_('This widget uses the older manifest format: its permissions are only informational.')));
            return;
        }
        const status = small('');
        const button = new St.Button({label: '', style_class: 'button', can_focus: true, x_align: Clutter.ActorAlign.START});
        const mediated = e.permissionsParsed.filter(p => p.mediated);
        const refresh = () => {
            if (e.system) {
                status.text = _('Installed by a system package, so these are allowed.');
                button.visible = false;
                return;
            }
            const granted = Core.grantedPermissions(e.permissions, readConsent(e.id), {system: false});
            const all = granted.length >= e.permissionsParsed.length;
            status.text = all ? _('You allowed these permissions.') :
                mediated.length ? _('Not allowed yet: the features that need them stay off.') : _('Nothing here needs your approval.');
            button.label = all ? _('Revoke') : _('Allow');
            button.visible = all || mediated.length > 0;
        };
        button.connect('clicked', () => {
            const granted = Core.grantedPermissions(e.permissions, readConsent(e.id), {system: false});
            writeConsent(e, granted.length >= e.permissionsParsed.length ? null : e.permissions);
            touch(e);
            refresh();
        });
        refresh();
        box.add_child(status);
        box.add_child(button);
        box.add_child(small(_('Widgets are not sandboxed: they run inside the desktop with your privileges. Only allow widgets you trust.')));
    }

    _build() {
        const e = this.entry;
        this.dialog = new ModalDialog({styleClass: 'prompt-dialog', destroyOnClose: true});
        const content = this.dialog.contentLayout;
        content.style = 'min-width: 440px; max-width: 580px; spacing: 4px;';

        const title = new St.Label({text: e.name, style: 'font-size: 16px; font-weight: bold;'});
        content.add_child(title);
        content.add_child(small([e.version ? `v${e.version}` : '', e.manifest.author ?? ''].filter(Boolean).join('  ·  ')));

        const box = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true, style: 'padding-right: 12px;'});
        if (this.store) {
            box.add_child(heading(_('Settings')));
            for (const def of e.settingsSchema) {
                const c = this._control(def);
                if (c)
                    box.add_child(line(tr(def.label), tr(def.description), c));
            }
        } else if (!(e.desktopSizes?.length > 1) && !e.permissionsParsed?.length) {
            box.add_child(small(_('This widget has nothing to configure.')));
        }
        this._sizeSection(box);
        this._permissionSection(box);

        const height = Math.round((Main.layoutManager.primaryMonitor?.height ?? 800) * 0.55);
        const scroll = new St.ScrollView({
            style: `max-height: ${height}px;`, x_expand: true,
            hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.AUTOMATIC, overlay_scrollbars: true,
        });
        scroll.set_child(box);
        content.add_child(scroll);

        const buttons = [];
        if (this.store) {
            buttons.push({
                label: _('Reset to defaults'),
                action: () => {
                    this.store.reset();
                    for (const def of e.settingsSchema)
                        this._external(def.key, this.store.get(def.key));
                },
            });
        }
        buttons.push({label: _('Done'), action: () => this.close(), default: true, key: Clutter.KEY_Escape});
        this.dialog.setButtons(buttons);
        this.dialog.connect('closed', () => this._dispose());
        this.dialog.open();
    }

    close() {
        this.dialog?.close();
    }

    _dispose() {
        if (this._disposed)
            return;
        this._disposed = true;
        this._unsub?.();
        for (const id of this._timers)
            GLib.source_remove(id);
        this._timers.clear();
        if (this.store) {
            this.store.flush();
            releaseSettings(this.store);
        }
        if (_open === this)
            _open = null;
        this.opts.onClose?.();
    }
}

// Opens the editor for a package entry (from scanWidgets). opts: {onSize(size), onClose()}.
export function openEditor(entry, opts = {}) {
    _open?.close();
    _open = new Editor(entry, opts);
}
