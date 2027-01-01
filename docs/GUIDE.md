# Battery Safety guide

Battery Safety stops your laptop from charging to 100% all the time, which helps the battery last longer. This guide covers installing it, the one-time setup, everyday use, fixing problems and removing it.

- [1. Install](#1-install)
- [2. One-time setup](#2-one-time-setup)
- [3. First use](#3-first-use)
- [4. The presets](#4-the-presets)
- [5. Your own limit](#5-your-own-limit)
- [6. Troubleshooting](#6-troubleshooting)
- [7. Uninstall](#7-uninstall)

## 1. Install

You need GNOME 45 or newer on a laptop that supports charge limits. To check, run:

```sh
ls /sys/class/power_supply/BAT*/charge_control_end_threshold
```

If that prints a file name, your laptop supports it. Many ThinkPad, ASUS, Dell, Framework, Huawei, Lenovo, Samsung and System76 models do. See [TLP's list](https://linrunner.de/tlp/settings/bc-vendors.html).

Install the extension from [extensions.gnome.org](https://extensions.gnome.org/extension/11908/battery-safety/) with the *Extension Manager* app or your browser. You can also use a [release zip](https://github.com/Prarambha369/battery-safety/releases/latest):

```sh
gnome-extensions install --force battery-safety@misterbashyal.shell-extension.zip
```

Then log out and back in, and turn on **Battery Safety** in the *Extensions* app.

## 2. One-time setup

Right after installing, Battery Safety shows your battery status. To *change* the limit it needs two more things, installed once.

![Preferences window listing TLP and the helper as not installed, with a link to this guide](../assets/screenshots/setup.png)

**TLP** is the tool that talks to your laptop's battery firmware. Install the `tlp` package:

| Distribution | Command |
|---|---|
| Fedora | `sudo dnf install tlp` |
| Ubuntu, Debian | `sudo apt install tlp` |
| Arch, CachyOS | `sudo pacman -S tlp` |
| openSUSE | `sudo zypper install tlp` |

TLP conflicts with `power-profiles-daemon` and `tuned` on some systems. Follow [TLP's installation notes](https://linrunner.de/tlp/installation/index.html) for your distribution.

**The helper** is a short script that applies a new limit after you type your password. GNOME does not let extensions install anything as root, so you install it yourself. Read [the script](../helper/battery-safety-helper) first if you like, then run:

```sh
git clone https://github.com/Prarambha369/battery-safety.git
cd battery-safety
sudo install -D -m 755 helper/battery-safety-helper /usr/local/libexec/battery-safety-helper
sudo install -D -m 644 helper/io.github.prarambha369.battery-safety.policy /usr/share/polkit-1/actions/io.github.prarambha369.battery-safety.policy
```

Open Quick Settings again and the toggle is ready.

## 3. First use

Open Quick Settings (the top-right corner of the screen). You will see a **Charge Limit** toggle.

![Quick Settings with the Charge Limit toggle turned on, showing Conservation](../assets/screenshots/quick-settings.png)

- **Click the toggle** to turn the limit on or off. On uses your favourite preset (Conservation unless you change it in the preferences). Off lets the battery charge to 100%.
- **Click the arrow** on the toggle to open its menu and pick a preset.
- You type your password once for each change.
- While a limit is on, a small battery-and-shield icon appears in the top bar.

![The Charge Limit menu with Conservation checked, and battery details below](../assets/screenshots/menu.png)

The menu shows the limit your laptop is *really* using, read from the kernel, so it is always true even if something else changed it. Under the presets you see charge, battery health (how much of its original capacity is left) and, when your battery reports them, temperature and cycle count.

Limits stay in place after a restart.

## 4. The presets

| Preset | Charges between | Use it when |
|---|---|---|
| **Conservation** | 40% and 80% | Your laptop is plugged in most of the time. This is the gentlest on the battery. |
| **Balanced** | 20% and 90% | You unplug every day and want more runtime. |
| **Full Charge** | up to 100% | You need every minute, for example before a trip. Turn the limit back on afterwards. |

"Start" means the laptop only begins charging again once the battery drops below that level. Some laptops only support a stop value. On those, the menu shows "up to 80%" and the start value is ignored.

## 5. Your own limit

Open **Battery Safety Settings** at the bottom of the menu (or the *Extensions* app, then the gear next to Battery Safety).

![Battery Safety preferences: toggle preset, custom limit, and About links](../assets/screenshots/preferences.png)

- **Toggle turns on** picks what the toggle uses: Conservation, Balanced or Custom.
- **Custom Limit** sets your own start and stop values. Apply them with **Custom** in the Quick Settings menu. The start value must be lower than the stop value.

## 6. Troubleshooting

**The toggle says "Setup needed".** TLP or the helper is missing. Click the toggle to open the preferences, which show which one. See [One-time setup](#2-one-time-setup).

**The toggle says "Not supported".** Your laptop's kernel driver does not offer charge limits. Some brands need an extra kernel module, for example `acer-wmi-battery` on Acer. Check [TLP's list](https://linrunner.de/tlp/settings/bc-vendors.html).

**"Permission was not given, or the helper is missing."** You closed the password window without typing the password, or your account is not an administrator, or the helper file is not at `/usr/local/libexec/battery-safety-helper`.

**"This lasts until you restart, because /etc/tlp.conf sets its own limits."** Your `/etc/tlp.conf` has active `START_CHARGE_THRESH_*` or `STOP_CHARGE_THRESH_*` lines. TLP reads them last, so they win at boot. Put a `#` in front of those lines to let Battery Safety decide.

**The battery still charges to 100%.** Some laptops only apply a new limit after you unplug and plug in the charger again. Also make sure only one tool manages limits: turn off **Preserve Battery Health** in GNOME Settings, *Power*, and remove other battery-limit extensions.

**Something else.** Run `sudo tlp-stat -b` in a terminal and [open an issue](https://github.com/Prarambha369/battery-safety/issues) with its output.

## 7. Uninstall

1. Choose **Full Charge** in the menu, so the battery is not left limited.
2. Remove the extension in the *Extensions* app, or run `gnome-extensions uninstall battery-safety@misterbashyal`.
3. Remove the helper and the saved limit:

```sh
sudo rm /usr/local/libexec/battery-safety-helper \
        /usr/share/polkit-1/actions/io.github.prarambha369.battery-safety.policy \
        /etc/tlp.d/99-battery-safety.conf
```

You can keep or remove TLP itself. Many laptops remember the last limit even after a restart, so do step 1 first, or run `sudo tlp fullcharge` while on AC power.
