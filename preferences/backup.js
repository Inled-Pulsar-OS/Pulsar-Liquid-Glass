import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';
import {gettext as _, ngettext} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

// The settings as `dconf dump` writes them, so a file can also be loaded with
// `dconf load /org/gnome/shell/extensions/liquid-glass/`.
export function dumpSettings(settings) {
  const lines = settings.settings_schema.list_keys().sort()
    .map(key => `${key}=${settings.get_value(key).print(false)}`);
  return `[/]\n${lines.join('\n')}\n`;
}

// The values in `text` that are keys of the schema, of the right type and in range. `skipped` counts the lines that are not.
export function parseSettings(settings, text) {
  const schema = settings.settings_schema;
  const changes = [];
  let skipped = 0;
  for (const line of text.split('\n')) {
    const at = line.indexOf('=');
    if (at < 1 || line.startsWith('[')) continue;
    const key = line.slice(0, at).trim();
    if (!schema.has_key(key) || !settings.is_writable(key)) {
      skipped++;
      continue;
    }
    let value;
    try {
      value = GLib.Variant.parse(new GLib.VariantType(settings.get_value(key).get_type_string()), line.slice(at + 1).trim(), null, null);
    } catch {
      skipped++;
      continue;
    }
    if (schema.get_key(key).range_check(value)) changes.push([key, value]);
    else skipped++;
  }
  return {changes, skipped};
}

export function addBackup(page, controls, window) {
  const group = controls.group(page, _('Backup'), _('Keep your settings in a file, or move them to another computer.'));
  const toast = title => window.add_toast(new Adw.Toast({title}));
  const row = (title, subtitle, label, run) => {
    const action = new Adw.ActionRow({title, subtitle});
    const button = new Gtk.Button({label, valign: Gtk.Align.CENTER});
    button.connect('clicked', run);
    action.add_suffix(button);
    action.activatable_widget = button;
    group.add(action);
  };
  const dialog = title => new Gtk.FileDialog({title, initial_name: 'liquid-glass-settings.txt'});

  row(_('Export settings'), _('Saves every setting to a file'), _('Export…'), () => {
    dialog(_('Export Settings')).save(window, null, (self, result) => {
      let file;
      try {
        file = self.save_finish(result);
      } catch (error) {
        if (!error.matches(Gtk.DialogError, Gtk.DialogError.DISMISSED)) toast(_('Could not export: %s').format(error.message));
        return;
      }
      try {
        file.replace_contents(new TextEncoder().encode(dumpSettings(controls.settings)), null, false,
          Gio.FileCreateFlags.REPLACE_DESTINATION, null);
        toast(_('Settings exported'));
      } catch (error) {
        toast(_('Could not export: %s').format(error.message));
      }
    });
  });

  row(_('Import settings'), _('Loads a file saved with Export; settings it does not hold stay as they are'), _('Import…'), () => {
    dialog(_('Import Settings')).open(window, null, (self, result) => {
      let text;
      try {
        const [, bytes] = self.open_finish(result).load_contents(null);
        text = new TextDecoder().decode(bytes);
      } catch (error) {
        if (!error.matches(Gtk.DialogError, Gtk.DialogError.DISMISSED)) toast(_('Could not import: %s').format(error.message));
        return;
      }
      const {changes, skipped} = parseSettings(controls.settings, text);
      if (changes.length === 0) {
        toast(_('Nothing to import in that file'));
        return;
      }
      controls.commit(changes);
      toast(skipped
        ? ngettext('Imported %d setting, skipped %d', 'Imported %d settings, skipped %d', changes.length)
          .format(changes.length, skipped)
        : ngettext('Imported %d setting', 'Imported %d settings', changes.length).format(changes.length));
    });
  });
}
