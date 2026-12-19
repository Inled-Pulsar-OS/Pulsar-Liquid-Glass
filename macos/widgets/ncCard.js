// A Notification Centre card shown as a desktop widget.
//
// The centre builds a fresh, independent copy of the card for this widget and
// keeps it up to date (see NotificationCentre.cardInstance), so the same
// widget can be in the centre and on the desktop at the same time.
//
// The centre is reached through its extension object, so nothing here breaks
// when it is not installed: the widget just stays empty.

import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {DesktopWidget} from '../lib/desktopWidget.js';

const NC_UUID = 'macos-notification-center@pulsar.local';
const REFRESH_SECONDS = 4;

function notificationCentre() {
    try {
        return Main.extensionManager.lookup(NC_UUID)?.stateObj?._nc ?? null;
    } catch (e) {
        return null;
    }
}

export const NcCardWidget = GObject.registerClass(
class NcCardWidget extends DesktopWidget {
    // prefix: 'nc-<id>' (settings keys), id: the widget's id in the registry.
    _init(extension, settings, prefix, id) {
        super._init(extension, settings, prefix);
        this._id = id;
        this._instance = null;
        this._wrap = new St.Bin({style_class: 'nc2-drawer nc2-hosted', style: 'padding: 0;'});
        this.body.add_child(this._wrap);
        this._adopt();
        this.start();
        // The centre builds its cards a moment after the extensions come up.
        this._retry = [300, 1500, 4000].map(ms => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            if (!this._instance) {
                this._adopt();
                if (this._instance)
                    this.start();
            }
            return GLib.SOURCE_REMOVE;
        }));
        this._tick = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, REFRESH_SECONDS, () => {
            try {
                this._instance?.refresh();
            } catch (e) {}
            return GLib.SOURCE_CONTINUE;
        });
    }

    _adopt() {
        const inst = notificationCentre()?.cardInstance?.(this._id);
        if (!inst)
            return;
        this._instance = inst;
        this._wrap.set_child(inst.card);
    }

    // --- DesktopWidget hooks ---

    sizeKeys() {
        return [];
    }

    readSize() {
        const size = this._instance?.card?._macSize;
        return size ? [size[0] + 8, size[1] + 8] : [160, 160];
    }

    layoutContent(width, height) {
        this._wrap.set_position(4, 4);
        this._wrap.set_size(width - 8, height - 8);
    }

    _onDestroy() {
        for (const id of [...(this._retry ?? []), this._tick]) {
            try {
                GLib.source_remove(id);
            } catch (e) {}
        }
        this._tick = 0;
        try {
            this._instance?.dispose();
        } catch (e) {}
        this._instance = null;
        super._onDestroy();
    }
});
