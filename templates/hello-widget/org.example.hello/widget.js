// Hello: the smallest useful Pulsar WidgetKit widget (spec 1).
//
// The host (desktop or Notification Centre) draws the card, the glass and handles dragging. This file only
// builds an actor, keeps it up to date and cleans up after itself.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

export default {
    create(host) {
        // Colours come from the host: they follow light/dark mode and the wallpaper. Never hard-code them.
        let theme = host.theme;
        let ticks = 0;

        const box = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
            y_expand: true,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            style: 'spacing: 4px;',
        });
        const greeting = new St.Label({x_align: Clutter.ActorAlign.CENTER});
        const clock = new St.Label({x_align: Clutter.ActorAlign.CENTER});
        const counter = new St.Label({x_align: Clutter.ActorAlign.CENTER});
        box.add_child(greeting);
        box.add_child(clock);
        box.add_child(counter);

        const style = () => {
            // host.kind is 'desktop' or 'nc'; host.size is [width, height] in logical pixels.
            const big = Math.round(Math.min(host.size[0], host.size[1]) / 4);
            greeting.style = `color: ${theme.foreground}; font-size: ${Math.max(12, Math.round(big / 2))}px;`;
            clock.style = `color: ${theme.foreground}; font-size: ${Math.max(16, big)}px; font-weight: 700;`;
            counter.style = `color: ${theme.accent}; font-size: 11px;`;
        };

        const updateClock = () => {
            clock.text = GLib.DateTime.new_now_local().format('%H:%M');
        };
        const updateText = () => {
            // Text that needs translating goes through host.tr(key, fallback): it reads locale/<lang>.json.
            greeting.text = host.tr('greeting', 'Hello');
            counter.text = host.tr('ticks', 'Updates: %s').replace('%s', String(ticks));
        };

        host.onTheme(t => { theme = t; style(); });      // appearance or wallpaper changed
        host.onResize(() => style());                    // the host resized the card
        host.timer(10, () => { ticks++; updateText(); }); // the host removes its timers when the widget is destroyed
        style();
        updateText();
        updateClock();

        return {
            actor: box,
            refresh: updateClock,    // optional; the host calls it every few seconds
            destroy() {},            // optional; free anything you created that the host does not know about
        };
    },
};
