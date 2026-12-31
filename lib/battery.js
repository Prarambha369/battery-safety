// SPDX-License-Identifier: GPL-2.0-or-later
//
// Pure helpers with no GNOME imports, so they can be unit tested with node.

export const PRESETS = [
    {id: 'conservation', label: 'Conservation', start: 40, stop: 80},
    {id: 'balanced', label: 'Balanced', start: 20, stop: 90},
    {id: 'full', label: 'Full Charge', start: 0, stop: 100},
];

export const START_VALUES = [20, 30, 40, 50, 60, 70];
export const STOP_VALUES = [60, 70, 75, 80, 85, 90, 95, 100];

// sysfs attribute names, newest first. Older ThinkPads use charge_*_threshold.
export const START_ATTRS = ['charge_control_start_threshold', 'charge_start_threshold'];
export const STOP_ATTRS = ['charge_control_end_threshold', 'charge_stop_threshold'];

export const SYSFS_ATTRS = [
    'capacity', 'status', 'cycle_count', 'temp',
    'energy_full', 'energy_full_design', 'charge_full', 'charge_full_design',
    ...START_ATTRS, ...STOP_ATTRS,
];

function toInt(value) {
    if (value === undefined || value === null)
        return null;
    const n = parseInt(String(value).trim(), 10);
    return Number.isFinite(n) ? n : null;
}

function firstInt(raw, names) {
    for (const name of names) {
        const n = toInt(raw[name]);
        if (n !== null)
            return n;
    }
    return null;
}

/**
 * Pick the system battery from a list of power supplies.
 *
 * @param {Array<{name: string, type: string, scope?: string}>} supplies
 * @returns {string|null} the power supply name, e.g. "BAT0"
 */
export function pickBattery(supplies) {
    const batteries = supplies
        .filter(s => s.type?.trim() === 'Battery' && s.scope?.trim() !== 'Device')
        .map(s => s.name)
        .sort();
    return batteries[0] ?? null;
}

/**
 * Turn raw sysfs attribute strings into battery state.
 *
 * @param {{[key: string]: (string|undefined)}} raw attribute name -> file content
 * @returns {object}
 */
export function parseBattery(raw) {
    const capacity = toInt(raw.capacity);
    const status = raw.status?.trim() || 'Unknown';

    let full = toInt(raw.energy_full);
    let design = toInt(raw.energy_full_design);
    if (full === null || !design) {
        full = toInt(raw.charge_full);
        design = toInt(raw.charge_full_design);
    }
    const health = full !== null && design ? Math.min(100, (full / design) * 100) : null;

    // power_supply "temp" is in tenths of a degree Celsius.
    const tempRaw = toInt(raw.temp);
    const temperature = tempRaw !== null ? tempRaw / 10 : null;

    const cycles = toInt(raw.cycle_count);

    const start = firstInt(raw, START_ATTRS);
    const stop = firstInt(raw, STOP_ATTRS);

    return {
        capacity,
        status,
        charging: status === 'Charging',
        health,
        temperature,
        cycles: cycles !== null && cycles > 0 ? cycles : null,
        start,
        stop,
        supportsStart: start !== null,
        supportsStop: stop !== null,
    };
}

/**
 * Name the preset matching the current thresholds, if any.
 *
 * Hardware without a start threshold matches on the stop value alone.
 *
 * @param {number} start start threshold
 * @param {number} stop stop threshold
 * @param {boolean} supportsStart whether the hardware has a start threshold
 * @returns {object|null} the preset
 */
export function matchPreset(start, stop, supportsStart = true) {
    if (stop === null || stop === undefined)
        return null;
    return PRESETS.find(p => p.stop === stop && (!supportsStart || p.start === (start ?? 0))) ?? null;
}

/**
 * Validate a requested threshold pair and normalise it for `tlp setcharge`.
 *
 * @param {number} start start threshold
 * @param {number} stop stop threshold
 * @param {boolean} supportsStart whether the hardware has a start threshold
 * @returns {{start: number, stop: number}}
 * @throws {Error} on invalid input
 */
export function normaliseThresholds(start, stop, supportsStart) {
    const s = supportsStart ? Number(start) : 0;
    const e = Number(stop);
    if (!Number.isInteger(s) || !Number.isInteger(e))
        throw new Error('Thresholds must be whole numbers');
    if (e < 1 || e > 100)
        throw new Error('Stop threshold must be between 1 and 100');
    if (s < 0 || s > 99)
        throw new Error('Start threshold must be between 0 and 99');
    if (supportsStart && s >= e)
        throw new Error('Start threshold must be lower than stop threshold');
    return {start: s, stop: e};
}

// Installed once by the user, outside the extension, so only root can change it.
export const HELPER_PATH = '/usr/local/libexec/battery-safety-helper';

// Printed by the helper when /etc/tlp.conf sets thresholds of its own.
export const OVERRIDE_MARKER = 'tlp-conf-overrides';

/**
 * @param {number} start start threshold
 * @param {number} stop stop threshold
 * @returns {string[]} the command that applies them
 */
export function buildApplyArgv(start, stop) {
    return ['pkexec', HELPER_PATH, String(start), String(stop)];
}

/**
 * Human-readable range, e.g. "40–80%" or "up to 80%".
 *
 * @param {number} start start threshold
 * @param {number} stop stop threshold
 * @param {boolean} supportsStart whether the hardware has a start threshold
 * @returns {string}
 */
export function formatRange(start, stop, supportsStart) {
    if (stop === null || stop === undefined)
        return 'not supported';
    if (!supportsStart || !start)
        return `up to ${stop}%`;
    return `${start}–${stop}%`;
}
