// SPDX-License-Identifier: GPL-2.0-or-later

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {PRESETS, TLP_PATHS, HELPER_PATH, formatRange} from './lib/battery.js';

const REPO = 'https://github.com/Prarambha369/battery-safety';
const TOGGLE_CHOICES = [...PRESETS.filter(p => p.stop < 100), {id: 'custom', label: 'Custom'}];

export default class BatterySafetyPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window._settings = settings; // keep alive as long as the window
        const page = new Adw.PreferencesPage({title: 'Battery Safety', icon_name: 'battery-level-80-symbolic'});
        window.add(page);

        // Setup, shown only while something is missing
        const tlp = TLP_PATHS.some(p => GLib.file_test(p, GLib.FileTest.EXISTS));
        const helper = GLib.file_test(HELPER_PATH, GLib.FileTest.EXISTS);
        if (!tlp || !helper) {
            const setupGroup = new Adw.PreferencesGroup({
                title: 'Setup',
                description: 'Battery Safety shows your battery status right away. To change charge limits it needs two things, installed once.',
            });
            page.add(setupGroup);
            setupGroup.add(this._status('TLP', tlp,
                'Install the "tlp" package with your software manager or package manager.'));
            setupGroup.add(this._status('Battery Safety helper', helper,
                'A small script that applies the limits after you enter your password. The guide shows the two commands that install it.'));
            setupGroup.add(this._link(window, 'Open the setup guide', `${REPO}/blob/main/docs/GUIDE.md#2-one-time-setup`));
        }

        // Quick toggle
        const toggleGroup = new Adw.PreferencesGroup({
            title: 'Quick Toggle',
            description: 'Switching the Charge Limit toggle off lets the battery charge to 100%.',
        });
        page.add(toggleGroup);
        const combo = new Adw.ComboRow({
            title: 'Toggle turns on',
            model: Gtk.StringList.new(TOGGLE_CHOICES.map(p =>
                p.id === 'custom' ? 'Custom' : `${p.label} (${formatRange(p.start, p.stop, true)})`)),
        });
        const syncCombo = () => {
            combo.selected = Math.max(0, TOGGLE_CHOICES.findIndex(p => p.id === settings.get_string('preset')));
        };
        syncCombo();
        combo.connect('notify::selected', () => settings.set_string('preset', TOGGLE_CHOICES[combo.selected].id));
        settings.connect('changed::preset', syncCombo);
        toggleGroup.add(combo);

        // Custom limit
        const customGroup = new Adw.PreferencesGroup({
            title: 'Custom Limit',
            description: 'Used by Custom in the Quick Settings menu. Laptops that only support a stop limit ignore the start value.',
        });
        page.add(customGroup);
        const startRow = this._spin(settings, 'custom-start', 'Start charging below', 0, 99);
        const stopRow = this._spin(settings, 'custom-stop', 'Stop charging at', 1, 100);
        const check = () => {
            const bad = startRow.value >= stopRow.value;
            startRow.subtitle = bad ? 'Must be lower than the stop value' : '';
            for (const row of [startRow, stopRow]) {
                if (bad)
                    row.add_css_class('error');
                else
                    row.remove_css_class('error');
            }
        };
        startRow.connect('notify::value', check);
        stopRow.connect('notify::value', check);
        check();
        customGroup.add(startRow);
        customGroup.add(stopRow);

        // About
        const aboutGroup = new Adw.PreferencesGroup({title: 'About'});
        page.add(aboutGroup);
        aboutGroup.add(new Adw.ActionRow({
            title: 'Battery Safety',
            subtitle: `Version ${this.metadata['version-name'] ?? this.metadata.version}`,
        }));
        aboutGroup.add(this._link(window, 'Guide', `${REPO}/blob/main/docs/GUIDE.md`));
        aboutGroup.add(this._link(window, 'Source code', REPO));
        aboutGroup.add(this._link(window, 'Report a problem', `${REPO}/issues`));
        aboutGroup.add(this._link(window, 'Sponsor development', 'https://github.com/sponsors/Prarambha369'));
    }

    _status(title, ok, help) {
        const row = new Adw.ActionRow({title, subtitle: ok ? 'Installed' : `Not installed. ${help}`});
        row.subtitle_lines = 0;
        row.add_prefix(new Gtk.Image({
            icon_name: ok ? 'object-select-symbolic' : 'dialog-warning-symbolic',
            css_classes: [ok ? 'success' : 'warning'],
        }));
        return row;
    }

    _spin(settings, key, title, lower, upper) {
        const row = new Adw.SpinRow({
            title,
            adjustment: new Gtk.Adjustment({lower, upper, step_increment: 5, page_increment: 10}),
        });
        row.add_suffix(new Gtk.Label({label: '%', css_classes: ['dim-label']}));
        settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
        return row;
    }

    _link(window, title, uri) {
        const row = new Adw.ActionRow({title, subtitle: uri.replace(/^https:\/\//, ''), activatable: true});
        row.add_suffix(new Gtk.Image({icon_name: 'adw-external-link-symbolic'}));
        row.connect('activated', () => new Gtk.UriLauncher({uri}).launch(window, null, null));
        return row;
    }
}
