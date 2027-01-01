<p align="center">
  <img src="assets/banner.png" alt="Battery Safety: charge limits for your laptop battery, right in GNOME Quick Settings">
</p>

<p align="center">
  <img alt="GNOME Shell" src="https://img.shields.io/badge/GNOME_Shell-45–51-4a86cf?logo=gnome&logoColor=white">
  <img alt="License: GPL-2.0-or-later" src="https://img.shields.io/badge/license-GPL--2.0--or--later-blue">
  <a href="https://github.com/Prarambha369/battery-safety/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/Prarambha369/battery-safety?color=2ec27e"></a>
</p>

<p align="center">
  <img src="assets/screenshots/menu.png" width="420" alt="The Charge Limit menu in GNOME Quick Settings with Conservation checked and battery details below">
</p>

Keeping a lithium-ion battery between roughly 20% and 80% instead of at 100% slows its wear considerably, which matters most for laptops that stay plugged in. Battery Safety adds a **Charge Limit** toggle to GNOME's Quick Settings, powered by [TLP](https://linrunner.de/tlp/).

**New here? Read the [guide](docs/GUIDE.md)**: install, setup, each preset, troubleshooting and uninstall, with pictures.

## Features

- **A Quick Settings toggle**: on holds the battery at your favourite preset, off charges to 100%. A small top-bar icon shows while a limit is on.
- **Presets in the toggle's menu**: *Conservation* (40–80%), *Balanced* (20–90%) and *Full Charge* (0–100%), plus *Custom*.
- **Your own limit**: set any start and stop value in the preferences window.
- **Honest status**: shows the thresholds your firmware is actually using, read directly from the kernel. It doesn't assume the last button you pressed took effect.
- **Battery health at a glance**: charge, health (current vs. design capacity), and, where your battery reports them, temperature and cycle count.
- **Survives reboots**: limits are saved to a TLP drop-in file.
- **Clear setup**: if TLP or the helper is missing, the toggle says "Setup needed" and the preferences tell you exactly what to install.
- **Password-protected changes** through polkit, with no background daemons and no polling of external commands.
- **Works with stop-only hardware**: if your laptop only supports a stop threshold, the start value is ignored.

### Compared with GNOME's *Preserve Battery Health*

GNOME Settings has a built-in on/off option on some laptops. Battery Safety is for you if you want to choose the exact values, switch presets in one click, see health and cycle count, or your laptop does not show GNOME's option. Use one or the other, not both.

## Requirements

| | |
|---|---|
| GNOME Shell | 45, 46, 47, 48, 49, 50, 51 |
| [TLP](https://linrunner.de/tlp/) | 1.4 or newer (uses `tlp setcharge`) |
| Hardware | A laptop whose kernel driver exposes charge thresholds: many ThinkPad, ASUS, Dell, Huawei, Lenovo, Framework and System76 models, among others. See [TLP's battery care list](https://linrunner.de/tlp/settings/bc-vendors.html). |
| polkit | For the password prompt (`pkexec`). Installed by default on GNOME. |
| Root helper | Installed once by you, see [One-time setup](#one-time-setup). |

Check whether your laptop supports thresholds:

```sh
ls /sys/class/power_supply/BAT*/charge_control_*_threshold
```

## Installation

### From extensions.gnome.org

<a href="https://extensions.gnome.org/extension/11908/battery-safety/"><img alt="Get it on GNOME Extensions" src="https://img.shields.io/badge/Get_it_on-GNOME_Extensions-4a86cf?logo=gnome&logoColor=white&style=for-the-badge" height="40"></a>

Install it from [extensions.gnome.org/extension/11908/battery-safety](https://extensions.gnome.org/extension/11908/battery-safety/) with the browser integration, or with the *Extension Manager* app. The extension is waiting for review, and the install button will work once it's approved.

### From a release

1. Download `battery-safety@misterbashyal.shell-extension.zip` from the [latest release](https://github.com/Prarambha369/battery-safety/releases/latest).
2. Install and enable it:
   ```sh
   gnome-extensions install --force battery-safety@misterbashyal.shell-extension.zip
   ```
3. Log out and back in (Wayland), then enable **Battery Safety** in the *Extensions* app or run:
   ```sh
   gnome-extensions enable battery-safety@misterbashyal
   ```

### From source

```sh
git clone https://github.com/Prarambha369/battery-safety.git
cd battery-safety
./scripts/pack.sh
gnome-extensions install --force dist/battery-safety@misterbashyal.shell-extension.zip
```

## One-time setup

Changing a charge limit needs root. GNOME does not allow extensions to install anything as root, so you install a small helper script and its polkit policy yourself, once. Read [the script](helper/battery-safety-helper) first if you like, then run:

```sh
git clone https://github.com/Prarambha369/battery-safety.git
cd battery-safety
sudo install -D -m 755 helper/battery-safety-helper /usr/local/libexec/battery-safety-helper
sudo install -D -m 644 helper/io.github.prarambha369.battery-safety.policy /usr/share/polkit-1/actions/io.github.prarambha369.battery-safety.policy
```

Until the helper is installed, the menu shows your battery status, the toggle says *Setup needed*, and the preferences link to these steps. Open Quick Settings again after installing. The [guide](docs/GUIDE.md#2-one-time-setup) also shows how to install TLP on each distribution.

To remove it:

```sh
sudo rm /usr/local/libexec/battery-safety-helper /usr/share/polkit-1/actions/io.github.prarambha369.battery-safety.policy
```

## How it works

| Action | What happens |
|---|---|
| Reading status | Reads `/sys/class/power_supply/BAT*/`. No root access and no subprocesses. |
| Changing a limit | Runs the helper with `pkexec`. It calls `tlp setcharge START STOP`, so the change applies immediately, then writes `/etc/tlp.d/99-battery-safety.conf` so it persists. On laptops with two batteries, TLP's first battery is the one changed. |
| Undoing it | Turn the toggle off (or choose *Full Charge*), then optionally delete `/etc/tlp.d/99-battery-safety.conf`. If you have your own thresholds configured in TLP, delete the file and run `sudo tlp setcharge` (no arguments) to apply them. With no other thresholds configured, there is nothing for TLP to restore and many laptops keep the last limit even across reboots, so choose *Full Charge* first, or run `sudo tlp fullcharge` while on AC power. |

> [!NOTE]
> TLP reads `/etc/tlp.conf` **after** the drop-in directory. If you have uncommented `START_CHARGE_THRESH_*` / `STOP_CHARGE_THRESH_*` lines there, they win at the next boot. Battery Safety detects this and tells you the change is only active until reboot.

## Settings

Open **Battery Safety Settings** from the toggle's menu to choose what the toggle turns on and to set a custom limit. One hidden setting remains:

```sh
# How often the menu refreshes, in seconds (default 30; it also refreshes whenever you open the menu)
gsettings --schemadir ~/.local/share/gnome-shell/extensions/battery-safety@misterbashyal/schemas \
  set org.gnome.shell.extensions.battery-safety refresh-interval 60
```

## Development

```sh
npm test                       # unit tests for parsing and validation (node ≥ 20)
./scripts/smoke-test.sh 45     # load the extension in headless GNOME Shell in Docker
./scripts/pack.sh              # build dist/*.shell-extension.zip
```

Watch logs on a real session with `journalctl -f -o cat /usr/bin/gnome-shell`.

## Support

If Battery Safety saves your battery, consider [sponsoring the project](https://github.com/sponsors/Prarambha369). Bug reports and pull requests are welcome.

## License

[GPL-2.0-or-later](LICENSE) © Prarambha369 ([misterbashyal](https://github.com/Prarambha369))
