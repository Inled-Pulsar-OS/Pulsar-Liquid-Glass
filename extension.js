import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {UIManager} from './dist/uiManager.js';
import {PanelMenuManager} from './dist/panelMenuManager.js';
import {BlurMyShellWatch} from './dist/blurMyShell.js';
import {DockWatcher} from './dist/dockWatcher.js';
import {NotificationManager} from './dist/notificationManager.js';
import {QuickSettingsManager} from './dist/quickSettingsManager.js';
import {NotificationCenterGlassManager} from './dist/notificationCenterGlass.js';
import {OsdManager} from './dist/osdManager.js';
import {ApplicationManager} from './dist/applicationManager.js';
import {DialogManager} from './dist/dialogManager.js';
import {LockScreenGlass} from './dist/lockScreenGlass.js';
import {WindowListService} from './dist/windowListService.js';
import {TopBarManager} from './dist/topBarManager.js';
import {DesktopLayer} from './dist/desktop/desktopLayer.js';
import {MacosWidgetManager} from './macos/macosWidgetManager.js';
import {Launcher} from './dist/launcher/launcher.js';
import {IconStyler} from './dist/iconStyle/iconStyler.js';
import {Logger} from './dist/logger.js';
import {adaptiveColorTweener} from './dist/animation/colors.js';
import {installGlassDiagnostics, removeGlassDiagnostics} from './dist/diagnostics/glass.js';
import {startCursorLight, stopCursorLight} from './dist/rendering/cursorLight.js';
import {startRimTilt, stopRimTilt} from './dist/rendering/rimTilt.js';
import {DumpShortcut} from './dist/diagnostics/dumpShortcut.js';
import {setUtilsLogger} from './dist/diagnostics/logging.js';

const QUICK_SETTINGS_DELAY_MS = 1500;

export default class LiquidGlassExtension extends Extension {
  enable() {
    this._settings = this.getSettings();
    this._logger = new Logger(this._settings);
    // Modules without settings of their own log through the same
    // `output-logs`-gated logger.
    setUtilsLogger(this._logger);
    installGlassDiagnostics();
    startCursorLight(this._settings);

    const path = this.dir.get_path();

    this._uiManager = new UIManager(path, this._settings, this._logger);
    // this._uiManager.setup();

    this._panelMenuManager = new PanelMenuManager(path, this._settings, this._logger);
    this._panelMenuManager.setup();

    this._topBarManager = new TopBarManager(path, this._settings, this._logger);
    this._topBarManager.setup();

    this._desktopLayer = new DesktopLayer(path, this._settings, this._logger, () => this.openPreferences());
    this._desktopLayer.setup();

    try {
      this._macosWidgetSettings = this.getSettings('org.gnome.shell.extensions.liquidglass-widgets');
      this._macosWidgetManager = new MacosWidgetManager(this, this._macosWidgetSettings);
      // The desktop widgets are not needed to draw the first frames: they are built once the shell has finished
      // starting and gone quiet, so the login burst is spread out (the widgets fade in, no flash).
      this._whenShellSettled(() => {
        this._macosWidgetManager?.enable();
        this._macosWidgetsEnabled = true;
      });
    } catch (e) {
      this._logger?.warn(`Failed to initialize macOS widgets: ${e}`);
    }

    this._iconStyler = new IconStyler(path, this._settings, this._logger);
    this._iconStyler.setup();

    this._launcher = new Launcher(path, this._settings, this._logger, this._iconStyler);
    this._launcher.setup();

    this._blurMyShellWatch = new BlurMyShellWatch(this._settings, this._logger);
    this._blurMyShellWatch.setup();

    this._notificationManager = new NotificationManager(path, this._settings, this._logger);
    this._notificationManager.setup();

    this._osdManager = new OsdManager(path, this._settings, this._logger);
    this._osdManager.setup();

    this._applicationManager = new ApplicationManager(path, this._settings, this._logger);
    this._applicationManager.setup();
    this._dialogManager = new DialogManager(path, this._settings, this._logger);
    this._dialogManager.setup();
    try {
      this._lockScreenGlass = new LockScreenGlass(path, this._settings, this._logger, this._macosWidgetSettings);
      this._lockScreenGlass.setup();
    } catch (e) {
      // Never let the lock screen glass take the rest of the extension down.
      this._logger?.error?.(`[LockScreenGlass] setup failed: ${e}`);
      this._lockScreenGlass = null;
    }

    // Lets the preferences window, which cannot use Meta or Shell, offer a
    // picker of the open windows.
    this._windowListService = new WindowListService(this._logger);
    this._windowListService.setup();

    // The shell adds some Quick Settings items asynchronously at startup, so
    // the menu is styled once they are in place.
    this._quickSettingsTimeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, QUICK_SETTINGS_DELAY_MS, () => {
      this._quickSettingsTimeoutId = 0;
      this._quickSettingsManager = new QuickSettingsManager(path, this._settings, this._logger);
      this._quickSettingsManager.setup();
      this._notificationCenterGlass = new NotificationCenterGlassManager(path, this._settings, this._logger);
      this._notificationCenterGlass.setup();
      return GLib.SOURCE_REMOVE;
    });

    this._dockWatcher = new DockWatcher(path, this._settings, this._logger, this._iconStyler);
    this._dockWatcher.setup();

    this._dumpShortcut = new DumpShortcut(this._settings);
    this._dumpShortcut.setup();

    startCursorLight(this._settings);
    startRimTilt(this._settings);
  }

  /** Runs `fn` once the shell has finished starting up and 2.5 s have passed (at once when it already has). */
  _whenShellSettled(fn) {
    const run = () => {
      this._settleTimeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, 2500, () => {
        this._settleTimeoutId = 0;
        fn();
        return GLib.SOURCE_REMOVE;
      });
    };
    if (!Main.layoutManager._startingUp) {
      fn();
      return;
    }
    this._settleStartupId = Main.layoutManager.connect('startup-complete', () => {
      Main.layoutManager.disconnect(this._settleStartupId);
      this._settleStartupId = 0;
      run();
    });
  }

  _cancelSettledWait() {
    if (this._settleStartupId) {
      Main.layoutManager.disconnect(this._settleStartupId);
      this._settleStartupId = 0;
    }
    if (this._settleTimeoutId) {
      GLib.Source.remove(this._settleTimeoutId);
      this._settleTimeoutId = 0;
    }
  }

  disable() {
    stopCursorLight();
    stopRimTilt();
    this._dumpShortcut.cleanup();
    this._dumpShortcut = null;

    // Shared state that no single manager owns.
    adaptiveColorTweener.stopAll();

    if (this._quickSettingsTimeoutId) {
      GLib.Source.remove(this._quickSettingsTimeoutId);
      this._quickSettingsTimeoutId = 0;
    }

    this._panelMenuManager.cleanup();
    this._panelMenuManager = null;

    this._topBarManager.cleanup();
    this._topBarManager = null;

    this._desktopLayer.cleanup();
    this._desktopLayer = null;

    this._cancelSettledWait();
    if (this._macosWidgetManager) {
      if (this._macosWidgetsEnabled)
        this._macosWidgetManager.disable();
      this._macosWidgetsEnabled = false;
      this._macosWidgetManager = null;
    }
    this._macosWidgetSettings = null;

    this._launcher.cleanup();
    this._launcher = null;

    this._blurMyShellWatch.cleanup();
    this._blurMyShellWatch = null;

    this._uiManager.cleanup();
    this._uiManager = null;

    this._quickSettingsManager?.cleanup();
      this._notificationCenterGlass?.cleanup();
      this._notificationCenterGlass = null;
    this._quickSettingsManager = null;

    // Before the icon styler, which the docks' icons are watched by.
    this._dockWatcher.cleanup();
    this._dockWatcher = null;

    this._iconStyler.cleanup();
    this._iconStyler = null;

    this._notificationManager.cleanup();
    this._notificationManager = null;

    this._osdManager.cleanup();
    this._osdManager = null;

    this._applicationManager.cleanup();
    this._applicationManager = null;
    if (this._lockScreenGlass) { this._lockScreenGlass.destroy(); this._lockScreenGlass = null; }
    if (this._dialogManager) { this._dialogManager.destroy(); this._dialogManager = null; }

    this._windowListService.cleanup();
    this._windowListService = null;

    removeGlassDiagnostics();
    setUtilsLogger(null);
    this._logger.cleanup();
    this._logger = null;
    this._settings = null;
  }
}
