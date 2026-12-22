// Slowly tilts the glass edge light by up to the chosen maximum angle. The
// mode is chosen in the settings: over time, from the display brightness, or a
// fixed angle. The swing period and the maximum angle are settings too.
// The uniform is pushed to every live glass and repainted only when the value
// really changed, so a fixed tilt costs nothing after the first frame.
//
// Editing this file needs a session restart, not just disable/enable: the shell
// keeps the extension's module graph in memory.
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import { forEachGlass } from '../diagnostics/glass.js';

// The swing is slow (minutes to hours): 4 Hz is plenty and keeps the shell idle.
const INTERVAL_MS = 250;
// Swing period in minutes, from 1 minute to 24 hours.
const MIN_PERIOD_MIN = 1;
const MAX_PERIOD_MIN = 1440;
const DEFAULT_PERIOD_MIN = 10;
// Largest tilt angle in degrees.
const DEFAULT_MAX_TILT_DEG = 40.0;
const MAX_ALLOWED_TILT_DEG = 90.0;
// Every glass is repainted when the angle changes: only do it for a visible step.
const MIN_STEP_DEG = 0.25;
// How often the backlight and brightness files are read.
const BACKLIGHT_CHECK_MS = 1000;
const BRIGHTNESS_READ_MS = 250;

let _timerId = 0;
let _settings = null;
let _ids = [];
let _startUs = 0;
let _lastTilt = NaN;
let _backlightPath = null;
let _backlightCheckedAt = -Infinity;
let _brightness = null;
let _brightnessAt = -Infinity;

function _clamp(value, maxDeg = DEFAULT_MAX_TILT_DEG) {
    const limit = Math.min(Math.max(maxDeg, 0), MAX_ALLOWED_TILT_DEG);
    return Math.min(Math.max(value, -limit), limit);
}

function _findBacklight() {
    try {
        const dir = Gio.File.new_for_path('/sys/class/backlight');
        const children = dir.enumerate_children('standard::name',
            Gio.FileQueryInfoFlags.NONE, null);
        let info;
        while ((info = children.next_file(null)) !== null) {
            const path = `/sys/class/backlight/${info.get_name()}`;
            if (GLib.file_test(`${path}/brightness`, GLib.FileTest.EXISTS) &&
                GLib.file_test(`${path}/max_brightness`, GLib.FileTest.EXISTS))
                return path;
        }
    }
    catch (e) {
        // No backlight (for example a TV): screen light falls back to time.
    }
    return null;
}

function _readBrightness(nowMs) {
    if (nowMs - _backlightCheckedAt >= BACKLIGHT_CHECK_MS) {
        _backlightCheckedAt = nowMs;
        if (!_backlightPath)
            _backlightPath = _findBacklight();
    }
    if (!_backlightPath)
        return null;
    if (nowMs - _brightnessAt < BRIGHTNESS_READ_MS)
        return _brightness;
    _brightnessAt = nowMs;
    try {
        const [okCur, curBytes] = GLib.file_get_contents(`${_backlightPath}/brightness`);
        const [okMax, maxBytes] = GLib.file_get_contents(`${_backlightPath}/max_brightness`);
        if (!okCur || !okMax)
            return _brightness;
        const cur = parseInt(new TextDecoder().decode(curBytes).trim(), 10);
        const max = parseInt(new TextDecoder().decode(maxBytes).trim(), 10);
        if (max > 0 && cur >= 0)
            _brightness = Math.min(Math.max(cur / max, 0), 1);
    }
    catch (e) {
        // Keep the last good value.
    }
    return _brightness;
}

function _tiltForMode(mode, fixedDeg, nowMs, maxDeg, periodMs) {
    if (mode === 'fixed')
        return _clamp(fixedDeg, maxDeg);
    if (mode === 'light') {
        const brightness = _readBrightness(nowMs);
        if (brightness !== null)
            return _clamp((brightness * 2 - 1) * maxDeg, maxDeg);
        // No readable backlight: behave like the time mode.
    }
    const period = Math.max(periodMs, 1000);
    const phase = (nowMs % period) / period;
    return _clamp(Math.sin(phase * 2 * Math.PI) * maxDeg, maxDeg);
}

function _apply(tilt) {
    forEachGlass(glass => {
        if (typeof glass.setRimTilt === 'function')
            glass.setRimTilt(tilt);
    });
}

function _tick() {
    if (!_settings)
        return GLib.SOURCE_CONTINUE;
    let mode = 'time';
    let fixedDeg = 0;
    let maxDeg = DEFAULT_MAX_TILT_DEG;
    let periodMin = DEFAULT_PERIOD_MIN;
    try {
        mode = _settings.get_string('glass-rim-tilt-mode');
        fixedDeg = _settings.get_double('glass-rim-tilt-deg');
    }
    catch (e) {
        mode = 'time';
    }
    try {
        maxDeg = _settings.get_double('glass-rim-tilt-max-deg');
    }
    catch (e) {
        // Older schema: keep the default maximum angle.
    }
    try {
        periodMin = _settings.get_int('glass-rim-tilt-period-min');
    }
    catch (e) {
        // Older schema: keep the default period.
    }
    periodMin = Math.min(Math.max(periodMin, MIN_PERIOD_MIN), MAX_PERIOD_MIN);
    const nowMs = (GLib.get_monotonic_time() - _startUs) / 1000;
    const tilt = _tiltForMode(mode, fixedDeg, nowMs, maxDeg, periodMin * 60000);
    if (Number.isFinite(tilt) &&
        (Number.isNaN(_lastTilt) || Math.abs(tilt - _lastTilt) >= MIN_STEP_DEG)) {
        _lastTilt = tilt;
        _apply(tilt);
    }
    return GLib.SOURCE_CONTINUE;
}

export function startRimTilt(settings) {
    stopRimTilt();
    _settings = settings ?? null;
    _startUs = GLib.get_monotonic_time();
    _lastTilt = NaN;
    _backlightPath = null;
    _backlightCheckedAt = -Infinity;
    _brightness = null;
    _brightnessAt = -Infinity;
    if (_settings) {
        const refresh = () => { _lastTilt = NaN; };
        for (const key of ['glass-rim-tilt-mode', 'glass-rim-tilt-deg',
            'glass-rim-tilt-max-deg', 'glass-rim-tilt-period-min']) {
            try {
                _ids.push(_settings.connect(`changed::${key}`, refresh));
            }
            catch (e) {
                // A schema without the key leaves the default time mode.
            }
        }
    }
    _timerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, INTERVAL_MS, _tick);
    _tick();
}

export function stopRimTilt() {
    if (_timerId) {
        GLib.Source.remove(_timerId);
        _timerId = 0;
    }
    if (_settings) {
        for (const id of _ids)
            _settings.disconnect(id);
    }
    _ids = [];
    _settings = null;
    _lastTilt = NaN;
}
