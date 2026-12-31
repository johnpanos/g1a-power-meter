import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {parseMetrics, limiterShares, judge, panelText, usualWatts, withHeat} from './metrics.js';

const INTERVAL_S = 3;
// For testing without the hardware: point this at a folder laid out like /sys
const ROOT = GLib.getenv('G1A_POWER_METER_ROOT') ?? '/sys';
const MODES = {performance: 'Performance', balanced: 'Balanced', 'low-power': 'Power saver'};

function listDir(path) {
    const names = [];
    try {
        const e = Gio.File.new_for_path(path).enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
        for (let i = e.next_file(null); i; i = e.next_file(null))
            names.push(i.get_name());
        e.close(null);
    } catch {
        // folder isn't there: nothing to list
    }
    return names.sort();
}

function readSmall(path) {
    try {
        const [, b] = GLib.file_get_contents(path);
        return new TextDecoder().decode(b).trim();
    } catch {
        return null;
    }
}

function findSources() {
    const drm = `${ROOT}/class/drm`;
    const metrics = listDir(drm).filter(n => /^card\d+$/.test(n)).map(n => `${drm}/${n}/device/gpu_metrics`)
        .find(p => GLib.file_test(p, GLib.FileTest.EXISTS)) ?? null;
    const hw = `${ROOT}/class/hwmon`;
    const k10 = listDir(hw).find(n => readSmall(`${hw}/${n}/name`) === 'k10temp');
    const ps = `${ROOT}/class/power_supply`;
    const mains = listDir(ps).find(n => readSmall(`${ps}/${n}/type`) === 'Mains');
    return {
        metrics,
        cpuTemp: k10 ? `${hw}/${k10}/temp1_input` : null,
        ac: mains ? `${ps}/${mains}/online` : null,
        profile: `${ROOT}/firmware/acpi/platform_profile`,
        isG1a: /ZBook Ultra G1a/i.test(readSmall(`${ROOT}/class/dmi/id/product_name`) ?? ''),
    };
}

const Indicator = GObject.registerClass(
class G1aPowerIndicator extends PanelMenu.Button {
    _init() {
        super._init(0.5, 'G1a Power Meter');
        const box = new St.BoxLayout({style_class: 'panel-status-menu-box'});
        this._icon = new St.Icon({icon_name: 'power-profile-performance-symbolic', style_class: 'system-status-icon'});
        this._label = new St.Label({text: '…', y_align: Clutter.ActorAlign.CENTER, style_class: 'g1a-label'});
        box.add_child(this._icon);
        box.add_child(this._label);
        this.add_child(box);

        this._status = new PopupMenu.PopupMenuItem('Taking a first reading', {activate: false, hover: false, style_class: 'g1a-status'});
        this.menu.addMenuItem(this._status);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this._rows = {};
        for (const [key, name] of [['watts', 'Chip power'], ['limit', 'Usual limit'], ['gfx', 'Graphics power'], ['cpu', 'Processor'],
            ['skin', 'Case'], ['mode', 'Power mode'], ['source', 'Power source']]) {
            const item = new PopupMenu.PopupBaseMenuItem({activate: false, hover: false});
            item.add_child(new St.Label({text: name, x_expand: true}));
            const value = new St.Label({text: '', style_class: 'g1a-value'});
            item.add_child(value);
            this.menu.addMenuItem(item);
            this._rows[key] = value;
        }
        this._src = findSources();
        this._prev = null;
        this._cancel = new Gio.Cancellable();
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, INTERVAL_S, () => {
            this._refresh();
            return GLib.SOURCE_CONTINUE;
        });
        this._refresh();
    }

    _refresh() {
        if (this._busy)
            return;
        if (!this._src.metrics) {
            this._src = findSources();
            if (!this._src.metrics) {
                this._show(null, null, null, null);
                return;
            }
        }
        this._busy = true;
        // Reading this asks the graphics driver for fresh numbers, so don't block the desktop on it.
        Gio.File.new_for_path(this._src.metrics).load_contents_async(this._cancel, (f, res) => {
            let m = null;
            try {
                const [, bytes] = f.load_contents_finish(res);
                m = parseMetrics(bytes);
            } catch (e) {
                if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                    return;
            }
            this._busy = false;
            this._update(m);
        });
    }

    _update(m) {
        const raw = this._src.cpuTemp ? parseInt(readSmall(this._src.cpuTemp)) : NaN;
        const cpu = Number.isFinite(raw) ? raw / 1000 : null;
        const ac = this._src.ac ? readSmall(this._src.ac) : null;
        const onAc = ac === null ? null : ac === '1';
        const profile = readSmall(this._src.profile);
        const usual = usualWatts({isG1a: this._src.isG1a, profile, onAc});
        let verdict = null;
        if (m) {
            const now = GLib.get_monotonic_time() / 1000;
            const shares = this._prev ? limiterShares(this._prev.counters, m.counters, now - this._prev.at) : null;
            this._prev = {counters: m.counters, at: now};
            verdict = withHeat(judge({watts: m.watts, shares, usual, onAc}), shares, cpu);
        } else {
            this._prev = null;
        }
        this._show(m, cpu, verdict, {onAc, profile, usual});
    }

    _show(m, cpu, verdict, ctx) {
        this._label.text = panelText(m?.watts, cpu, verdict);
        for (const k of ['heat', 'reduced'])
            this._label[verdict?.kind === k ? 'add_style_class_name' : 'remove_style_class_name'](`g1a-${k}`);
        this._status.label.text = verdict?.text ?? "This laptop's power readings aren't available";
        const w = n => n === null || n === undefined ? 'Not reported' : `${n.toFixed(1)} W`;
        const c = n => n === null || n === undefined ? 'Not reported' : `${Math.round(n)} °C`;
        this._rows.watts.text = w(m?.watts);
        this._rows.limit.text = ctx?.usual ? `${ctx.usual} W` : 'Not known';
        this._rows.gfx.text = w(m?.gfxWatts);
        this._rows.cpu.text = c(cpu);
        this._rows.skin.text = c(m?.skinTemp);
        this._rows.mode.text = MODES[ctx?.profile] ?? ctx?.profile ?? 'Not reported';
        this._rows.source.text = ctx?.onAc === true ? 'Charger' : ctx?.onAc === false ? 'Battery' : 'Not reported';
    }

    destroy() {
        if (this._timer) {
            GLib.source_remove(this._timer);
            this._timer = null;
        }
        this._cancel?.cancel();
        this._cancel = null;
        super.destroy();
    }
});

export default class G1aPowerMeter extends Extension {
    enable() {
        this._indicator = new Indicator();
        Main.panel.addToStatusArea(this.uuid, this._indicator);
    }

    disable() {
        this._indicator?.destroy();
        this._indicator = null;
    }
}
