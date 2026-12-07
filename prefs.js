import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';
import {buildPreferences} from './preferences/pages.js';
import {MacosWidgetsPreferencesBuilder} from './macos/prefs.js';

export default class LiquidGlassPreferences extends ExtensionPreferences {
  fillPreferencesWindow(window) {
    buildPreferences(window, this.getSettings());
    try {
      const macosSettings = this.getSettings('org.gnome.shell.extensions.liquidglass-widgets');
      const macosBuilder = new MacosWidgetsPreferencesBuilder();
      macosBuilder.fill(window, macosSettings);
    } catch (e) {
      console.error('[LiquidGlass] Failed to load macOS widget preferences:', e);
    }
  }
}
