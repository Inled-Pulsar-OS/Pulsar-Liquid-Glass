import Adw from 'gi://Adw';
import {PreferenceControls} from './controls.js';
import {WindowRules} from './windows.js';
import {IconStyleRules} from './icons.js';
import {sharedKeys, TEXT_KEYS, MENU_KEYS, POPUP_KEYS, MOTION, GROW_KEYS, QUALITY, TOP_BAR, QUICK_SETTINGS_GLASS,
  QUICK_SETTINGS_GLASS_HINT, booleanChoices} from './model.js';
import {buildAdvancedPreferences} from './advanced.js';
import {addBlurMyShellWarning} from './blur-my-shell.js';
import {buildDesktopPage} from './desktop.js';
import {addBackup} from './backup.js';
import {gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';
import {N_} from './i18n.js';

function collectGroups(page, build) {
  const added = [];
  const add = page.add;
  page.add = group => { added.push(group); add.call(page, group); };
  try { build(); } finally { delete page.add; }
  return added;
}

function moveToEnd(page, groups) {
  for (const group of groups) {
    page.remove(group);
    page.add(group);
  }
}

export function buildPreferences(window, settings) {
  window.set_default_size(720, 720);
  window.search_enabled = true;
  const controls = new PreferenceControls(settings, window);
  const page = (title, icon_name) => {
    const result = new Adw.PreferencesPage({title, icon_name});
    window.add(result);
    return result;
  };

  const appearance = page(_('Appearance'), 'preferences-desktop-appearance-symbolic');
  const effects = page(_('Effects'), 'preferences-other-symbolic');
  const desktop = page(_('Desktop'), 'user-desktop-symbolic');
  const advanced = page(_('Rendering'), 'applications-engineering-symbolic');
  addBlurMyShellWarning(appearance, controls);
  const view = controls.group(appearance, _('Settings'));
  controls.choice(view, _('Settings view'), [
    {title: N_('Simple'), patch: {'preferences-advanced': false}},
    {title: N_('Advanced'), patch: {'preferences-advanced': true}},
  ], '', false);
  addBackup(appearance, controls, window);
  const glass = controls.group(appearance, _('Glass'), _('One look for all effects. Existing differences stay until you change a control.'));
  controls.number(glass, _('Blur'), sharedKeys('blur-radius'), 0, 30, 1, '', {slider: true});
  controls.number(glass, _('Corners'), [...sharedKeys('corner-radius'), 'quick-settings-toggle-corner-radius'], 0, 200, 1, '', {slider: true});
  controls.color(glass, _('Tint'), sharedKeys('tint-color'));
  controls.number(glass, _('Tint strength'), sharedKeys('tint-strength'), 0, 1, 0.05, '', {slider: true});
  controls.choice(glass, _('Edge tilt'), [
    {title: N_('Time'), patch: {'glass-rim-tilt-mode': 'time'}},
    {title: N_('Screen light'), patch: {'glass-rim-tilt-mode': 'light'}},
    {title: N_('Fixed'), patch: {'glass-rim-tilt-mode': 'fixed'}},
  ], _('Tilts the edge light so it is not always horizontal'));
  controls.number(glass, _('Edge tilt limit (°)'), ['glass-rim-tilt-max-deg'], 0, 90, 1,
    _('Largest angle; changes apply live'), {slider: true});
  controls.number(glass, _('Edge tilt swing (minutes)'), ['glass-rim-tilt-period-min'], 1, 1440, 1,
    _('One full swing in Time mode, from 1 minute to 24 hours'), {slider: true});
  controls.number(glass, _('Edge tilt angle'), ['glass-rim-tilt-deg'], -90, 90, 1,
    _('Used when Edge tilt is Fixed; changes apply live'), {slider: true});

  const behavior = controls.group(appearance, _('Behavior'));
  controls.choice(behavior, _('Animations'), MOTION);
  controls.choice(behavior, _('Menus grow from their button'), booleanChoices(GROW_KEYS),
    _('Calendar and other top bar menus, while animations are on'));
  controls.choice(behavior, _('Adaptive color'), booleanChoices(TEXT_KEYS),
    _('Text and icons turn light or dark to stay readable on the glass'));
  controls.choice(behavior, _('Match menu heights'), booleanChoices([
    'menu-match-quick-settings-height', 'panel-menu-match-quick-settings-height',
  ]));

  const surfaces = controls.group(effects, _('Show glass on'));
  controls.choice(surfaces, _('Top bar'), TOP_BAR, _('The bar itself; menus are below'), false);
  controls.toggle(surfaces, _('Dock'), 'enable-dock-glass');
  controls.choice(surfaces, _('Menus'), booleanChoices(MENU_KEYS), _('Calendar, quick settings, other top bar menus and desktop'));
  controls.choice(surfaces, _('Apply quick settings glass to'), QUICK_SETTINGS_GLASS, _(QUICK_SETTINGS_GLASS_HINT), false);
  controls.choice(surfaces, _('Popups'), booleanChoices(POPUP_KEYS), _('Notifications and volume / brightness indicators'));

  const rendering = controls.group(advanced, _('Rendering'));
  controls.choice(rendering, _('Quality'), QUALITY);
  controls.number(rendering, _('Refraction'), ['glass-displacement-scale'], 0, 200, 1, '', {slider: true});
  controls.number(rendering, _('Edge light'), ['glass-rim-intensity'], 0, 5, 0.1, '', {slider: true});
  controls.choice(rendering, _('Shadows'), [
    {title: N_('Off'), patch: {'shadow-intensity': 0}},
    {title: N_('Soft'), patch: {'shadow-radius': 50, 'shadow-intensity': 0.07}},
    {title: N_('Strong'), patch: {'shadow-radius': 50, 'shadow-intensity': 0.5}},
  ]);
  controls.number(rendering, _('Edge shading'), ['glass-ao-intensity'], 0, 1, 0.05, '', {slider: true});

  buildDesktopPage(desktop, controls);

  const effectsTail = collectGroups(effects, () => {
    new IconStyleRules(settings, controls).add(effects);
    new WindowRules(settings, controls).add(effects);
  });

  const renderingTail = collectGroups(advanced, () => {
    const diagnostics = controls.group(advanced, _('Troubleshooting'));
    controls.toggle(diagnostics, _('Logging'), 'output-logs');
    controls.toggle(diagnostics, _('Render diagnostics'), 'glass-debug-diagnostics', _('Adds rendering overhead; leave off for normal use.'));
    controls.toggle(diagnostics, _('Dump shortcut'), 'enable-dump-shortcut', _('A global shortcut that records the glass state for bug reports (Ctrl+Alt+L unless rebound).'));
  });
  let showAdvanced;
  controls.watch(['preferences-advanced'], () => {
    const enabled = settings.get_boolean('preferences-advanced');
    for (const group of [glass, behavior, surfaces, rendering]) group.visible = !enabled;
    if (enabled && !showAdvanced) {
      showAdvanced = buildAdvancedPreferences({appearance, effects, rendering: advanced}, controls);
      moveToEnd(effects, effectsTail);
      moveToEnd(advanced, renderingTail);
    }
    showAdvanced?.(enabled);
  });
  return controls;
}
