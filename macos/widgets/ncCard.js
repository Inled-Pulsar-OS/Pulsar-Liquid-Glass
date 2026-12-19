// A Notification Centre widget living on the desktop.
//
// The card is built and owned by the Notification Centre extension (it keeps
// it up to date either way); this widget only lends it a glass and a place on
// the desktop. Moving a widget between the centre and the desktop therefore
// re-parents the same card and never builds a second copy of it.
//
// The centre is reached through its extension object, so nothing here breaks
// when it is not installed: the widget just stays empty and hidden.

import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {DesktopWidget} from '../lib/desktopWidget.js';

const NC_UUID = 'macos-notification-center@pulsar.local';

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
        this._card = null;
        this._wrap = new St.Bin({style_class: 'nc2-drawer nc2-hosted', style: 'padding: 0;'});
        this.body.add_child(this._wrap);
        this._adopt();
        this.start();
        // The card is built a moment after the extensions come up: try again.
        this._retry = [300, 1500, 4000].map(ms => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            if (!this._card)
                this._adopt();
            if (this._card)
                this.start();
            return GLib.SOURCE_REMOVE;
        }));
    }

    _adopt() {
        const nc = notificationCentre();
        const card = nc?.widgetActor?.(this._id);
        if (!card)
            return;
        try {
            card.get_parent()?.remove_child(card);
        } catch (e) {}
        this._wrap.set_child(card);
        this._card = card;
    }

    _release() {
        const card = this._card;
        this._card = null;
        if (!card)
            return;
        try {
            this._wrap.remove_child(card);
        } catch (e) {}
        // Back to the centre, if that is where the layout wants it.
        try {
            notificationCentre()?.widgetReleased?.(this._id, card);
        } catch (e) {}
    }

    // --- DesktopWidget hooks ---

    sizeKeys() {
        return [];
    }

    readSize() {
        const size = this._card?._macSize;
        return size ? [size[0] + 8, size[1] + 8] : [160, 160];
    }

    layoutContent(width, height) {
        this._wrap.set_position(4, 4);
        this._wrap.set_size(width - 8, height - 8);
    }

    _onDestroy() {
        for (const id of this._retry ?? []) {
            try {
                GLib.source_remove(id);
            } catch (e) {}
        }
        this._release();
        super._onDestroy();
    }
});
