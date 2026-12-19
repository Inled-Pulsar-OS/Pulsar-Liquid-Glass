// Liquid Glass for the Pulsar OS lock screen (pulsaros-global-menu@inled.es / pulsarLockScreen.js).
//
// The lock screen is a plain St.Widget in Main.uiGroup, one container per monitor with the wallpaper as its
// CSS background. While this extension is enabled, the password entry and the power buttons get a BackdropGlass
// lens inserted right under the content layer of their monitor container (above the wallpaper), and their own
// CSS background is made transparent so the glass shows. Disabling the extension (or the
// `enable-lockscreen-glass` key) restores the plain look: that is what "when Liquid Glass is active" means.
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import St from 'gi://St';
import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import { GlassTextClock } from '../macos/widgets/clockGlassText.js';
import { startSyncLoop, stopStageLoop } from './animation/frameLoops.js';
import { BackdropGlass } from './rendering/backdropGlass.js';
import { hexToColorArray } from './animation/colors.js';
import { placeScreenGlass, GLASS_SHADOW_MAX_RADIUS } from './actors/glassBounds.js';
import { resolveMonitorGeometry, getTransformedRect, getAllocatedSize } from './actors/geometry.js';
const SHADER_PADDING = 20;
// The desktop's "Clock Glass Text" widget (macos/widgets/clockGlassText.js: SF digits that are glass, date line
// above), the very same class, shown on the lock screen: sized by its own settings, placed by the lock screen
// and not draggable. Its glass draws the wallpaper itself, so it does not matter where in the tree it sits.
const LockGlassTextClock = GObject.registerClass(class LockGlassTextClock extends GlassTextClock {
    _loadGeometry() {
        const [w, h] = this.readSize().map(v => Math.max(80, Math.round(v)));
        this._width = w;
        this._height = h;
        this.set_size(w, h);
        this.body.set_size(w, h);
        this.layoutContent(w, h);
    }
    place(localX, localY, stageX, stageY) {
        this.set_position(localX, localY);
        this.glass.setGeometry(stageX, stageY, this._width, this._height);
    }
    vfunc_button_press_event() {
        return Clutter.EVENT_PROPAGATE;
    }
});
const TARGET_CLASSES = [
    ['pulsaros-lockscreen-entry', 'entry'],
    ['pulsaros-lockscreen-user-row', 'row'],
    ['pulsaros-lockscreen-clock-box', 'clock'],
];
export class LockScreenGlass {
    extensionPath;
    _settings;
    _logger;
    _states;
    _signals;
    _enabled;
    _scanTimers;
    constructor(extensionPath, settings, logger, widgetSettings = null) {
        this.extensionPath = extensionPath;
        this._widgetSettings = widgetSettings;
        this._settings = settings;
        this._logger = logger;
        this._states = new Map();
        this._signals = [];
        this._scanTimers = new Set();
        this._enabled = false;
    }
    setup() {
        if (!this._settings)
            return;
        this._enabled = true;
        this._signals.push({
            obj: Main.uiGroup,
            id: Main.uiGroup.connect('child-added', (_g, child) => this._onUiChild(child)),
        });
        for (const child of Main.uiGroup.get_children())
            this._onUiChild(child);
    }
    _wanted() {
        try {
            const schema = this._settings.settings_schema;
            if (schema?.has_key?.('enable-lockscreen-glass'))
                return this._settings.get_boolean('enable-lockscreen-glass');
        }
        catch (e) { }
        return true;
    }
    _isLockScreen(actor) {
        return actor?.get_name?.() === 'pulsaros-lockscreen';
    }
    _onUiChild(child) {
        if (!this._enabled || !this._isLockScreen(child) || child._pulsarLockGlassHooked)
            return;
        child._pulsarLockGlassHooked = true;
        // The lock screen builds its monitor containers when it is shown, so rescan on every show.
        const id = child.connect('notify::visible', () => this._scheduleScan(child));
        const destroyId = child.connect('destroy', () => this._forgetLock(child));
        this._signals.push({ obj: child, id }, { obj: child, id: destroyId });
        this._scheduleScan(child);
    }
    _forgetLock(lock) {
        for (const target of [...this._states.keys()]) {
            if (lock.contains?.(target))
                this._detach(target);
        }
    }
    _scheduleScan(lock) {
        // The content is built some time after the widget becomes visible (how long depends on the machine), so
        // keep rescanning once a second while the lock screen is shown. A rescan only touches new targets.
        if (lock._pulsarGlassScanId) {
            GLib.source_remove(lock._pulsarGlassScanId);
            this._scanTimers.delete(lock._pulsarGlassScanId);
            lock._pulsarGlassScanId = 0;
        }
        if (!lock.visible)
            return;
        const run = () => {
            if (this._enabled && lock.get_parent() && lock.visible)
                this._scan(lock);
        };
        for (const delay of [60, 250, 700]) {
            const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delay, () => {
                this._scanTimers.delete(id);
                run();
                return GLib.SOURCE_REMOVE;
            });
            this._scanTimers.add(id);
        }
        const loopId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
            if (!this._enabled || !lock.get_parent() || !lock.visible) {
                this._scanTimers.delete(loopId);
                lock._pulsarGlassScanId = 0;
                return GLib.SOURCE_REMOVE;
            }
            run();
            return GLib.SOURCE_CONTINUE;
        });
        lock._pulsarGlassScanId = loopId;
        this._scanTimers.add(loopId);
    }
    _scan(lock) {
        if (!this._wanted())
            return;
        const visit = (actor, container) => {
            for (const child of actor.get_children?.() ?? []) {
                const cls = this._targetKind(child);
                if (cls && container && !this._states.has(child))
                    this._attach(child, container, cls);
                visit(child, container);
            }
        };
        for (const container of lock.get_children())
            visit(container, container);
    }
    _targetKind(actor) {
        if (!(actor instanceof St.Widget) || !actor.has_style_class_name)
            return null;
        for (const [name, kind] of TARGET_CLASSES) {
            // The entry swaps between state classes (-authenticating, -failed...): match by prefix.
            const classes = (actor.style_class || '').split(/\s+/);
            if (kind === 'entry' ? classes.some(c => c === name || c.startsWith(name + '-')) : actor.has_style_class_name(name))
                return kind;
        }
        return null;
    }
    _setting(getter, key, fallback) {
        try {
            const schema = this._settings.settings_schema;
            if (schema?.has_key?.(key))
                return this._settings[getter](key) || fallback;
        }
        catch (e) { }
        return fallback;
    }
    _attachClock(box, container) {
        const widgetSettings = this._widgetSettings;
        if (!widgetSettings || !widgetSettings.get_boolean('clock-glass-text-enabled'))
            return;   // the user does not use this widget: keep the lock screen's own labels
        const clock = new LockGlassTextClock({ openPreferences: () => { } }, widgetSettings);
        Main.layoutManager._backgroundGroup.remove_child(clock);
        clock.reactive = false;
        const bottom = container._videoActor;
        if (bottom && bottom.get_parent() === container)
            container.insert_child_above(clock, bottom);
        else
            container.insert_child_at_index(clock, 0);
        const origOpacity = box.opacity;
        box.opacity = 0;   // keeps its layout slot; the glass clock draws instead
        const slots = { signal: 0, first: 0 };
        const step = () => {
            if (!box.get_stage?.() || !clock.get_parent())
                return;
            const mapped = box.visible && box.mapped;
            clock.visible = mapped;
            if (!mapped)
                return;
            const monitor = resolveMonitorGeometry([box, container]) || Main.layoutManager.primaryMonitor;
            // Where the desktop puts it by default: horizontally centered, a little above the middle; kept below
            // the Face ID icons at the top.
            let lx = Math.round((monitor.width - clock._width) / 2);
            let ly = Math.round(Math.max(monitor.height * 0.34 - clock._height / 2, 110));
            // A secondary monitor has no entry or Face ID row, and the lock screen's own clock is centered in it:
            // the glass clock takes the place of that clock instead of the primary monitor's default.
            if (monitor !== Main.layoutManager.primaryMonitor) {
                const [bx, by] = box.get_transformed_position();
                const [bw, bh] = box.get_transformed_size();
                if (bw > 0 && bh > 0) {
                    lx = Math.round(bx + bw / 2 - monitor.x - clock._width / 2);
                    ly = Math.round(by + bh / 2 - monitor.y - clock._height / 2);
                }
            }
            clock.place(lx, ly, monitor.x + lx, monitor.y + ly);
            clock.opacity = container.get_paint_opacity();
        };
        startSyncLoop({ get: () => slots.signal, set: v => { slots.signal = v; } }, { get: () => slots.first, set: v => { slots.first = v; } }, {
            alive: () => !!clock.get_parent(),
            honourFreeze: false,
            errorTag: 'LockScreenClock',
            step,
        });
        console.log('[LockScreenGlass] glass text clock attached');
        const destroyId = box.connect('destroy', () => this._detach(box, true));
        this._states.set(box, { clock, slots, origOpacity, conns: [], destroyId });
    }

    _attach(target, container, kind) {
        if (kind === 'clock')
            return this._attachClock(target, container);
        const glass = new BackdropGlass({
            extensionPath: this.extensionPath,
            settings: this._settings,
            logger: this._logger,
            owner: 'lockscreen',
        });
        glass.set_pivot_point(0.0, 0.0);
        glass._pulsarLockGlass = true;
        glass.set_no_layout?.(true);
        // Just above the wallpaper video layer, below the whole content layer.
        const bottom = container._videoActor;
        if (bottom && bottom.get_parent() === container)
            container.insert_child_above(glass, bottom);
        else
            container.insert_child_at_index(glass, 0);
        const origStyle = target.get_style?.() || '';
        target.add_style_class_name('liquid-glass-transparent');
        target.set_style(`${origStyle ? origStyle + '; ' : ''}background-color: transparent !important; background-image: none !important;`);
        // Own look, independent of the user's menu glass settings (a menu tinted dark with a 1px blur would make
        // this lens all but invisible): a bright frosted lens.
        glass.setPadding(SHADER_PADDING);
        glass.setTintColor(1.0, 1.0, 1.0);
        glass.setTintStrength(kind === 'entry' ? 0.20 : 0.16);
        glass.setIsDock(false);
        glass.setBlurRadius(14);
        glass.setBrightness(1.12);
        glass.setContrast(0.95);
        glass.setSaturation(1.0);
        let last = '';
        const sync = () => {
            if (!target.get_stage?.() || !glass.get_parent())
                return;
            if (!target.visible || !target.mapped || target.get_paint_opacity() === 0) {
                glass.hide();
                return;
            }
            try {
                const monitor = resolveMonitorGeometry([target, container]) || Main.layoutManager.primaryMonitor;
                const monitorX = monitor?.x ?? 0;
                const monitorY = monitor?.y ?? 0;
                const screenW = Math.max(1, monitor?.width ?? 1);
                const screenH = Math.max(1, monitor?.height ?? 1);
                const [tx, ty, tw, th] = getTransformedRect(target);
                const [aw, ah] = getAllocatedSize(target);
                const w = tw > 0 ? tw : aw;
                const h = th > 0 ? th : ah;
                if (w <= 1 || h <= 1)
                    return;
                const bgW = Math.round(w + SHADER_PADDING * 2);
                const bgH = Math.round(h + SHADER_PADDING * 2);
                const localBgX = Math.round(tx - SHADER_PADDING) - monitorX;
                const localBgY = Math.round(ty - SHADER_PADDING) - monitorY;
                const key = `${monitorX},${monitorY},${screenW},${screenH},${localBgX},${localBgY},${bgW},${bgH}`;
                if (key !== last) {
                    last = key;
                    // The glass lives in the monitor container, which sits at the monitor origin.
                    placeScreenGlass(glass, 0, 0, screenW, screenH, { x: localBgX, y: localBgY, w: bgW, h: bgH });
                    glass.setShadowMaxRadius(GLASS_SHADOW_MAX_RADIUS);
                    glass.setResolution(screenW, screenH);
                    glass.setGlassGeometry(localBgX, localBgY, bgW, bgH);
                    let radius = Math.min(w, h) / 2;
                    try {
                        const r = target.get_theme_node?.()?.get_border_radius?.(St.Corner.TOPLEFT);
                        if (r > 0)
                            radius = Math.min(r, Math.min(w, h) / 2);
                    }
                    catch (e) { }
                    glass.setCornerRadius(radius);
                    glass.syncSources();
                }
                if (!glass.visible)
                    glass.show();
                glass.opacity = target.get_paint_opacity();
            }
            catch (e) {
                this._logger?.error?.(`[LockScreenGlass] sync error: ${e}`);
            }
        };
        glass.setLiveGeometryHook(sync);
        console.log(`[LockScreenGlass] glass attached to ${kind}`);
        const conns = ['notify::allocation', 'notify::visible', 'notify::opacity', 'notify::mapped']
            .map(sig => target.connect(sig, sync));
        const destroyId = target.connect('destroy', () => this._detach(target, true));
        // Ancestors fading in or out (lock screen wake/blank) change this actor's paint opacity without any
        // signal on it, so follow the stage's frames too: the glass can never stay hidden.
        const slots = { signal: 0, first: 0 };
        startSyncLoop({ get: () => slots.signal, set: v => { slots.signal = v; } }, { get: () => slots.first, set: v => { slots.first = v; } }, {
            alive: () => !!glass.get_parent() && !!target.get_stage?.(),
            honourFreeze: false,
            errorTag: 'LockScreenGlass',
            step: sync,
        });
        this._states.set(target, { glass, conns, destroyId, origStyle, slots });
        sync();
    }
    _detach(target, destroyed = false) {
        const state = this._states.get(target);
        if (!state)
            return;
        this._states.delete(target);
        if (state.clock) {
            stopStageLoop({ get: () => state.slots.signal, set: v => { state.slots.signal = v; } }, { get: () => state.slots.first, set: v => { state.slots.first = v; } });
            if (!destroyed) {
                try { target.disconnect(state.destroyId); } catch (e) { }
                try { target.opacity = state.origOpacity; } catch (e) { }
            }
            try { state.clock.destroy(); } catch (e) { }
            return;
        }
        if (!destroyed) {
            for (const id of [...state.conns, state.destroyId]) {
                try {
                    target.disconnect(id);
                }
                catch (e) { }
            }
            try {
                target.remove_style_class_name('liquid-glass-transparent');
            }
            catch (e) { }
            try {
                target.set_style(state.origStyle || null);
            }
            catch (e) { }
        }
        if (state.slots)
            stopStageLoop({ get: () => state.slots.signal, set: v => { state.slots.signal = v; } }, { get: () => state.slots.first, set: v => { state.slots.first = v; } });
        try {
            state.glass.destroy();
        }
        catch (e) { }
    }
    destroy() {
        this._enabled = false;
        for (const id of this._scanTimers) {
            try {
                GLib.source_remove(id);
            }
            catch (e) { }
        }
        this._scanTimers.clear();
        for (const s of this._signals) {
            try {
                s.obj.disconnect(s.id);
            }
            catch (e) { }
        }
        this._signals = [];
        for (const target of [...this._states.keys()])
            this._detach(target);
    }
}
