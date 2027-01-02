// SPDX-License-Identifier: GPL-2.0-or-later
// Battery Safety: charge thresholds for GNOME Shell, powered by TLP.

import GObject from 'gi://GObject';
import St from 'gi://St';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {QuickMenuToggle, SystemIndicator} from 'resource:///org/gnome/shell/ui/quickSettings.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {
    PRESETS, SYSFS_ATTRS, TLP_PATHS, HELPER_PATH, OVERRIDE_MARKER,
    pickBattery, parseBattery, matchPreset, normaliseThresholds,
    buildApplyArgv, formatRange, toggleTarget, explainFailure,
} from './lib/battery.js';

Gio._promisify(Gio.File.prototype, 'load_contents_async');
Gio._promisify(Gio.File.prototype, 'enumerate_children_async');
Gio._promisify(Gio.Subprocess.prototype, 'communicate_utf8_async');

const POWER_SUPPLY = '/sys/class/power_supply';
const TITLE = 'Battery Safety';

async function readText(path) {
    try {
        const [bytes] = await Gio.File.new_for_path(path).load_contents_async(null);
        return new TextDecoder().decode(bytes);
    } catch {
        return undefined;
    }
}

async function findBattery() {
    const dir = Gio.File.new_for_path(POWER_SUPPLY);
    const names = [];
    try {
        const iter = await dir.enumerate_children_async('standard::name',
            Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT, null);
        for await (const info of iter)
            names.push(info.get_name());
    } catch {
        return null;
    }
    const supplies = await Promise.all(names.map(async name => ({
        name,
        type: await readText(`${POWER_SUPPLY}/${name}/type`),
        scope: await readText(`${POWER_SUPPLY}/${name}/scope`),
    })));
    return pickBattery(supplies);
}

async function readBattery(name) {
    const raw = {};
    await Promise.all(SYSFS_ATTRS.map(async attr => {
        raw[attr] = await readText(`${POWER_SUPPLY}/${name}/${attr}`);
    }));
    return parseBattery(raw);
}

async function run(argv, cancellable) {
    let cancelId = 0;
    try {
        const proc = Gio.Subprocess.new(argv,
            Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE);
        // Closes a pending password prompt; a helper already running as root finishes.
        cancelId = cancellable.connect(() => proc.force_exit());
        const [stdout, stderr] = await proc.communicate_utf8_async(null, cancellable);
        return {
            ok: proc.get_successful(), status: proc.get_exit_status(),
            stdout: stdout ?? '', stderr: stderr ?? '',
        };
    } catch (e) {
        return {ok: false, status: -1, stdout: '', stderr: e.message};
    } finally {
        if (cancelId)
            cancellable.disconnect(cancelId);
    }
}

const BatterySafetyIndicator = GObject.registerClass(
class BatterySafetyIndicator extends SystemIndicator {
    _init(extension) {
        super._init();

        this._extension = extension;
        this._settings = extension.getSettings();
        this._battery = null;
        this._state = null;
        this._busy = false;
        this._setup = {tlp: false, helper: false};
        this._cancellable = new Gio.Cancellable();

        this._gicon = Gio.FileIcon.new(
            extension.dir.resolve_relative_path('icons/battery-safety-symbolic.svg'));

        // Top bar icon, shown only while a limit is active.
        this._panelIcon = this._addIndicator();
        this._panelIcon.gicon = this._gicon;
        this._panelIcon.visible = false;

        this._toggle = new QuickMenuToggle({title: 'Charge Limit', gicon: this._gicon, toggleMode: false});
        this._clickedId = this._toggle.connect('clicked', () => this._onToggleClicked());
        this._buildMenu();
        this.quickSettingsItems.push(this._toggle);

        this._settingsChangedId = this._settings.connect('changed', (_s, key) => {
            if (key === 'refresh-interval')
                this._scheduleRefresh();
            else
                this._render();
        });
        // The whole Quick Settings menu, so setup changes show as soon as it opens.
        this._menuOpenId = Main.panel.statusArea.quickSettings.menu.connect('open-state-changed', (_menu, open) => {
            if (open)
                this._refresh();
        });

        this._scheduleRefresh();
        this._refresh();
    }

    _buildMenu() {
        const menu = this._toggle.menu;
        menu.setHeader(this._gicon, 'Charge Limit', '');

        this._presetItems = new Map();
        for (const preset of [...PRESETS, {id: 'custom', label: 'Custom'}]) {
            const item = new PopupMenu.PopupMenuItem(preset.label);
            item.label.x_expand = true;
            item._range = new St.Label({style_class: 'battery-safety-range'});
            item.add_child(item._range);
            item.connect('activate', () => {
                const t = preset.id === 'custom' ? this._customTarget() : preset;
                this._apply(t.start, t.stop, t.label);
            });
            menu.addMenuItem(item);
            this._presetItems.set(preset.id, item);
        }

        this._setupItem = new PopupMenu.PopupMenuItem('');
        this._setupItem.connect('activate', () => this._openPreferences());
        menu.addMenuItem(this._setupItem);

        menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this._detailsItem = new PopupMenu.PopupMenuItem('', {reactive: false, can_focus: false});
        this._detailsItem.add_style_class_name('battery-safety-info');
        menu.addMenuItem(this._detailsItem);

        menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        menu.addAction('Battery Safety Settings', () => this._openPreferences());
    }

    _customTarget() {
        return {
            id: 'custom', label: 'Custom',
            start: this._settings.get_int('custom-start'), stop: this._settings.get_int('custom-stop'),
        };
    }

    _openPreferences() {
        Main.panel.statusArea.quickSettings.menu.close();
        this._extension.openPreferences();
    }

    _scheduleRefresh() {
        if (this._timeoutId)
            GLib.source_remove(this._timeoutId);
        const seconds = Math.max(5, this._settings.get_int('refresh-interval'));
        this._timeoutId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, seconds, () => {
            this._refresh();
            return GLib.SOURCE_CONTINUE;
        });
    }

    async _refresh() {
        // Refreshes can overlap (timer, menu open, after apply); only the
        // newest one may update the state.
        const generation = this._refreshGeneration = (this._refreshGeneration ?? 0) + 1;
        try {
            if (!this._battery)
                this._battery = await findBattery();
            const state = this._battery ? await readBattery(this._battery) : null;
            if (this._cancellable.is_cancelled() || generation !== this._refreshGeneration)
                return;
            this._state = state;
            this._setup = {
                tlp: TLP_PATHS.some(p => GLib.file_test(p, GLib.FileTest.EXISTS)),
                helper: GLib.file_test(HELPER_PATH, GLib.FileTest.EXISTS),
            };
            this._render();
        } catch (e) {
            console.error(`${TITLE}: refresh failed: ${e}`);
        }
    }

    // Why limits cannot be changed right now, or null when they can.
    _blocker() {
        const s = this._state;
        if (!s)
            return {short: 'No battery', long: 'No laptop battery found'};
        if (!s.supportsStop)
            return {short: 'Not supported', long: 'This laptop does not support charge limits'};
        if (!this._setup.tlp)
            return {short: 'Setup needed', long: 'Install TLP to change limits', setup: true};
        if (!this._setup.helper)
            return {short: 'Setup needed', long: 'Finish setup to change limits', setup: true};
        return null;
    }

    _render() {
        if (!this._settings)
            return;
        const s = this._state;
        const blocker = this._blocker();
        const supportsStart = s?.supportsStart ?? true;
        const active = s ? matchPreset(s.start, s.stop, supportsStart) : null;
        const custom = this._customTarget();
        const isLimited = !!s?.supportsStop && s.stop !== null && s.stop < 100;

        for (const [id, item] of this._presetItems) {
            const p = id === 'custom' ? custom : PRESETS.find(x => x.id === id);
            item._range.text = formatRange(p.start, p.stop, supportsStart);
            const current = active ? active.id === id
                : id === 'custom' && isLimited && s.stop === custom.stop &&
                  (!supportsStart || s.start === custom.start);
            item.setOrnament(current ? PopupMenu.Ornament.CHECK : PopupMenu.Ornament.NONE);
            item.setSensitive(!blocker && !this._busy);
        }
        this._presetItems.get('custom').visible = !blocker;

        this._setupItem.visible = !!blocker?.setup;
        if (blocker?.setup)
            this._setupItem.label.text = `${blocker.long}: open setup`;

        this._toggle.checked = isLimited;
        let subtitle;
        if (this._busy)
            subtitle = 'Applying…';
        else if (blocker)
            subtitle = blocker.short;
        else if (!isLimited)
            subtitle = 'Off';
        else
            subtitle = active?.label ?? formatRange(s.start, s.stop, supportsStart);
        this._toggle.subtitle = subtitle;
        this._panelIcon.visible = this._toggle.checked;

        let header;
        if (!s)
            header = blocker.long;
        else if (!s.supportsStop)
            header = blocker.long;
        else
            header = isLimited ? `Charging ${formatRange(s.start, s.stop, supportsStart)}` : 'Charging to 100%';
        this._toggle.menu.setHeader(this._gicon, 'Charge Limit', header);

        const details = [];
        if (s?.capacity !== null && s?.capacity !== undefined)
            details.push(`Battery ${s.capacity}%, ${s.status.toLowerCase()}`);
        if (s?.health !== null && s?.health !== undefined)
            details.push(`Health ${s.health.toFixed(0)}%`);
        if (s?.temperature !== null && s?.temperature !== undefined)
            details.push(`${s.temperature.toFixed(0)} °C`);
        if (s?.cycles)
            details.push(`${s.cycles} cycles`);
        this._detailsItem.visible = details.length > 0;
        // Two lines: the menu is too narrow for all four details on one.
        this._detailsItem.label.text = [details.slice(0, 2), details.slice(2)]
            .filter(d => d.length).map(d => d.join(' · ')).join('\n');
    }

    async _onToggleClicked() {
        if (this._busy)
            return;
        let blocker = this._blocker();
        if (blocker?.setup) {
            // The user may have just finished setup.
            await this._refresh();
            blocker = this._blocker();
        }
        if (blocker?.setup) {
            this._openPreferences();
        } else if (!blocker) {
            if (this._toggle.checked) {
                const full = PRESETS.find(p => p.id === 'full');
                this._apply(full.start, full.stop, full.label);
            } else {
                const t = toggleTarget(this._settings.get_string('preset'),
                    this._settings.get_int('custom-start'), this._settings.get_int('custom-stop'));
                this._apply(t.start, t.stop, t.label);
            }
        }
    }

    async _apply(start, stop, label) {
        if (this._busy || !this._state || this._blocker())
            return;

        let values, argv;
        try {
            values = normaliseThresholds(start, stop, this._state.supportsStart);
            argv = buildApplyArgv(values.start, values.stop);
        } catch (e) {
            Main.notify(TITLE, `${e.message}. Change the custom limit in Battery Safety settings.`);
            return;
        }

        this._busy = true;
        this._render();
        const result = await run(argv, this._cancellable);
        this._busy = false;
        if (this._cancellable.is_cancelled())
            return;

        if (result.ok) {
            const range = formatRange(values.start, values.stop, this._state.supportsStart);
            const msg = values.stop < 100 ? `${label}: charging ${range}` : 'Limit off: charging to 100%';
            Main.notify(TITLE, result.stdout.includes(OVERRIDE_MARKER)
                ? `${msg}. This lasts until you restart, because /etc/tlp.conf sets its own limits.`
                : msg);
        } else {
            const msg = explainFailure(result);
            if (msg)
                Main.notify(TITLE, msg);
        }
        await this._refresh();
    }

    destroy() {
        this._cancellable.cancel();
        if (this._timeoutId) {
            GLib.source_remove(this._timeoutId);
            this._timeoutId = null;
        }
        if (this._settingsChangedId) {
            this._settings.disconnect(this._settingsChangedId);
            this._settingsChangedId = null;
        }
        if (this._menuOpenId) {
            Main.panel.statusArea.quickSettings.menu.disconnect(this._menuOpenId);
            this._menuOpenId = null;
        }
        this._toggle.disconnect(this._clickedId);
        this._settings = null;
        this.quickSettingsItems.forEach(item => item.destroy());
        super.destroy();
    }
});

export default class BatterySafetyExtension extends Extension {
    enable() {
        this._indicator = new BatterySafetyIndicator(this);
        Main.panel.statusArea.quickSettings.addExternalIndicator(this._indicator);
    }

    disable() {
        this._indicator?.destroy();
        this._indicator = null;
    }
}
