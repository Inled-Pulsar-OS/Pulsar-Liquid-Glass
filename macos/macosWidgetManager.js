import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {clearImageCache} from './lib/draw.js';
import {constructDetached} from './lib/desktopWidget.js';
import {TimerModel} from './lib/timerModel.js';
import {AnalogClock} from './widgets/clockAnalog.js';
import {DigitalClock} from './widgets/clockDigital.js';
import {GlassTextClock} from './widgets/clockGlassText.js';
import {CalendarWidget} from './widgets/calendar.js';
import {MusicWidget} from './widgets/music.js';
import {TimerWidget} from './widgets/timer.js';
import {WeatherWidget} from './widgets/weather.js';
import {NcCardWidget} from './widgets/ncCard.js';
import {scanWidgets, WidgetWatcher} from './lib/widgetkit.js';
import {PluginWidget} from './widgets/pluginWidget.js';
import {CityAnalogClock, CityDigitalClock, CityMultiClock} from './widgets/worldClock.js';

// Each entry: settings key that toggles the widget, and its class factory.
const WIDGETS = [
    {key: 'clock-analog-enabled', create: (ext, settings) => new AnalogClock(ext, settings, 'clock-analog')},
    {key: 'clock-analog-2-enabled', create: (ext, settings) => new AnalogClock(ext, settings, 'clock-analog-2')},
    {key: 'clock-analog-3-enabled', create: (ext, settings) => new AnalogClock(ext, settings, 'clock-analog-3')},
    {key: 'clock-digital-enabled', create: (ext, settings) => new DigitalClock(ext, settings)},
    {key: 'clock-glass-text-enabled', create: (ext, settings) => new GlassTextClock(ext, settings)},
    {key: 'city-1-enabled', create: (ext, settings) => new CityMultiClock(ext, settings, 'city-1')},
    {key: 'city-2-enabled', create: (ext, settings) => new CityMultiClock(ext, settings, 'city-2')},
    {key: 'city-3-enabled', create: (ext, settings) => new CityAnalogClock(ext, settings)},
    {key: 'city-digital-enabled', create: (ext, settings) => new CityDigitalClock(ext, settings)},
    {key: 'calendar-enabled', create: (ext, settings) => new CalendarWidget(ext, settings)},
    {key: 'weather-enabled', create: (ext, settings) => new WeatherWidget(ext, settings)},
    {key: 'timer-enabled', create: (ext, settings) => new TimerWidget(ext, settings)},
    {key: 'music-enabled', create: (ext, settings) => new MusicWidget(ext, settings)},
    // Notification Centre cards that have no desktop widget of their own.
    {key: 'nc-reminders-enabled', create: (ext, settings) => new NcCardWidget(ext, settings, 'nc-reminders', 'reminders')},
    {key: 'nc-system-enabled', create: (ext, settings) => new NcCardWidget(ext, settings, 'nc-system', 'system')},
    {key: 'nc-battery-enabled', create: (ext, settings) => new NcCardWidget(ext, settings, 'nc-battery', 'battery')},
];

export class MacosWidgetManager {
    constructor(extension, settings) {
        this._extension = extension;
        this._settings = settings;
        this._widgets = new Map();
        // WidgetKit packages (pulsar-widgetkit docs/spec-v2.md): found on disk, placed by 'plugin-widgets'.
        this._plugins = new Map();
        this._pluginWidgets = new Map();
        this._watcher = null;
    }

    /* Installed WidgetKit packages that can live on the desktop, by id. */
    pluginEntries() {
        return [...this._plugins.values()];
    }

    enable() {
        this._extension.timerModel = new TimerModel(this._settings);

        for (const {key} of WIDGETS)
            this._settings.connectObject(`changed::${key}`, () => this._sync(), this);
        Main.sessionMode.connectObject('updated', () => this._sync(), this);
        try {
            this._settings.connectObject('changed::plugin-widgets', () => this._syncPlugins(), this);
        } catch (e) {}
        this._scanPlugins();
        this._watcher = new WidgetWatcher(() => this._scanPlugins());
        this._sync();
    }

    _scanPlugins() {
        try {
            this._plugins = scanWidgets();
        } catch (e) {
            console.error('[LiquidGlass] WidgetKit scan failed:', e);
            this._plugins = new Map();
        }
        // A package that changed on disk is rebuilt from the new files.
        for (const id of [...this._pluginWidgets.keys()])
            this._destroyPlugin(id);
        this._syncPlugins();
    }

    _destroyPlugin(id) {
        const widget = this._pluginWidgets.get(id);
        this._pluginWidgets.delete(id);
        try {
            widget?.destroy();
        } catch (e) {
            console.error(`[LiquidGlass] Error destroying plugin widget ${id}:`, e);
        }
    }

    _syncPlugins() {
        let ids = [];
        try {
            ids = Main.sessionMode.isLocked ? [] : this._settings.get_strv('plugin-widgets');
        } catch (e) {
            // A schema from before WidgetKit: no packages, but the rest of the widgets still work.
        }
        const wanted = new Set(ids);
        for (const id of [...this._pluginWidgets.keys()]) {
            if (!wanted.has(id) || !this._plugins.has(id))
                this._destroyPlugin(id);
        }
        for (const id of wanted) {
            const entry = this._plugins.get(id);
            if (!entry?.desktopSize || this._pluginWidgets.has(id))
                continue;
            try {
                this._pluginWidgets.set(id, new PluginWidget(this._extension, this._settings, entry));
            } catch (e) {
                console.error(`[LiquidGlass] Failed to create plugin widget ${id}:`, e);
            }
        }
    }

    disable() {
        this._watcher?.destroy();
        this._watcher = null;
        for (const id of [...this._pluginWidgets.keys()])
            this._destroyPlugin(id);
        this._settings.disconnectObject(this);
        Main.sessionMode.disconnectObject(this);
        for (const widget of this._widgets.values()) {
            try {
                widget.destroy();
            } catch (e) {
                console.error('[LiquidGlass] Error destroying widget:', e);
            }
        }
        this._widgets.clear();
        if (this._extension.timerModel) {
            this._extension.timerModel.destroy();
            this._extension.timerModel = null;
        }
        clearImageCache();
    }

    /* A widget that is not on the desktop, for a host that lays it out itself
     * (see constructDetached). The caller owns it and destroys it. */
    createDetached(key) {
        const entry = WIDGETS.find(w => w.key === key);
        if (!entry)
            return null;
        return constructDetached(() => entry.create(this._extension, this._settings));
    }

    _sync() {
        const locked = Main.sessionMode.isLocked;
        this._syncPlugins();

        for (const {key, create} of WIDGETS) {
            const wanted = !locked && this._settings.get_boolean(key);
            const widget = this._widgets.get(key);

            if (wanted && !widget) {
                try {
                    this._widgets.set(key, create(this._extension, this._settings));
                } catch (e) {
                    console.error(`[LiquidGlass] Failed to create widget ${key}:`, e);
                }
            } else if (!wanted && widget) {
                try {
                    widget.destroy();
                } catch (e) {
                    console.error(`[LiquidGlass] Error destroying widget ${key}:`, e);
                }
                this._widgets.delete(key);
            }
        }
    }
}
