// A WidgetKit package (docs/widgetkit-spec.md) on the desktop.
//
// The host side of the spec: this class provides the Liquid Glass backdrop,
// dragging and the `host` object; PluginRuntime (lib/widgetkit.js) runs the
// package and keeps whatever it does wrong inside this widget: an empty card
// with the widget's name, a log line, and the shell untouched.

import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {DesktopWidget} from '../lib/desktopWidget.js';
import {PluginRuntime} from '../lib/widgetkit.js';

const REFRESH_SECONDS = 5;
const POSITIONS_KEY = 'plugin-widget-positions';

export function cssColor(c, alpha = c.a) {
    return `rgba(${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)}, ${alpha})`;
}

export const PluginWidget = GObject.registerClass(
class PluginWidget extends DesktopWidget {
    _init(extension, settings, entry) {
        super._init(extension, settings, `plugin-${entry.id}`);
        this._entry = entry;
        this._runtime = null;
        this._failedLabel = null;
        this._dead = false;

        this.start();
        this._runtime = new PluginRuntime(entry, {
            kind: 'desktop',
            size: [this._width, this._height],
            theme: this._theme(),
            openPreferences: () => extension.openPreferences(),
            onFailure: () => this._showFailure(),
        });
        this._runtime.load().then(actor => {
            if (!actor || this._dead)
                return;
            this._actor = actor;
            this.body.add_child(actor);
            this.layoutContent(this._width, this._height);
        });
        this._tick = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, REFRESH_SECONDS, () => {
            this._runtime?.refresh();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _showFailure() {
        if (this._failedLabel)
            return;
        this._failedLabel = new St.Label({
            text: `${this._entry.name}\n⚠`,
            style: `color: ${cssColor(this.colors.foreground, 0.7)}; font-size: 13px; text-align: center;`,
        });
        this._failedLabel.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this.body.add_child(this._failedLabel);
        this.layoutContent(this._width, this._height);
    }

    _theme() {
        const c = this.colors;
        return {
            foreground: cssColor(c.foreground),
            background: cssColor(c.isSolid ? c.solidBackground : c.glassTint, c.isSolid ? 1 : 0),
            dark: c.isGlass ? !c.glassIsLight : !c.isLight,
            accent: cssColor(c.actionOrange),
        };
    }

    // --- DesktopWidget hooks ---

    sizeKeys() {
        return [];
    }

    readSize() {
        return this._entry.desktopSize ?? [160, 160];
    }

    readPosition() {
        try {
            const saved = JSON.parse(this._settings.get_string(POSITIONS_KEY))[this._entry.id];
            if (Array.isArray(saved) && saved.length === 2)
                return saved;
        } catch (e) {}
        return [-1, -1];
    }

    writePosition(x, y) {
        let all = {};
        try {
            all = JSON.parse(this._settings.get_string(POSITIONS_KEY));
        } catch (e) {}
        all[this._entry.id] = [x, y];
        this._settings.set_string(POSITIONS_KEY, JSON.stringify(all));
    }

    styleChanged(_colors) {
        this._runtime?.setTheme(this._theme());
    }

    layoutContent(width, height) {
        const actor = this._actor ?? this._failedLabel;
        if (!actor)
            return;
        actor.set_position(0, 0);
        actor.set_size(width, height);
        this._runtime?.setSize([width, height]);
    }

    _onDestroy() {
        this._dead = true;
        if (this._tick) {
            GLib.source_remove(this._tick);
            this._tick = 0;
        }
        this._runtime?.destroy();
        this._runtime = null;
        super._onDestroy();
    }
});
