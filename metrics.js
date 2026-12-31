// Pure logic, no GNOME imports, so it can be tested with plain gjs.
// Layout: struct gpu_metrics_v3_0 in Linux drivers/gpu/drm/amd/include/kgd_pp_interface.h

const MISSING16 = 0xffff;
const MISSING32 = 0xffffffff;

// Usual sustained watts by power mode on the ZBook Ultra G1a with HP's 140 W charger.
// These come from owners' measurements, because the driver doesn't report the real limits without root.
const G1A_USUAL_WATTS = {performance: 70, balanced: 60, 'low-power': 45};

export function usualWatts({isG1a, profile, onAc}) {
    return isG1a && onAc !== false ? G1A_USUAL_WATTS[profile] ?? null : null;
}

export function parseMetrics(bytes) {
    if (!bytes || bytes.byteLength < 260)
        return null;
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (v.getUint8(2) !== 3 || v.getUint8(3) !== 0)
        return null;
    const u16 = o => { const n = v.getUint16(o, true); return n === MISSING16 ? null : n; };
    const u32 = o => { const n = v.getUint32(o, true); return n === MISSING32 ? null : n; };
    const div = (n, d) => n === null ? null : n / d;
    return {
        watts: div(u32(112), 1000),
        gfxWatts: div(u32(124), 1000),
        gfxTemp: div(u16(4), 100),
        skinTemp: div(u16(40), 100),
        counters: {
            prochot: u32(228), spl: u32(232), fppt: u32(236), sppt: u32(240),
            core: u32(244), gfx: u32(248), soc: u32(252),
        },
    };
}

// The counters only ever grow, so what matters is how much each grew between two reads.
// AMD doesn't document the unit. It behaves like milliseconds, which is what this assumes.
export function limiterShares(prev, now, elapsedMs) {
    const out = {};
    for (const k of Object.keys(now)) {
        if (!prev || prev[k] === null || now[k] === null || elapsedMs <= 0) {
            out[k] = 0;
            continue;
        }
        const grew = (now[k] - prev[k]) >>> 0; // survives a 32-bit wrap
        out[k] = Math.min(1, grew / elapsedMs);
    }
    return out;
}

const THRESHOLD = 0.05;

// kind: ok | heat | cap | reduced | battery | starting
export function judge({watts, shares, usual, onAc}) {
    if (!shares)
        return {kind: 'starting', short: '', text: 'Taking a first reading'};
    const heat = Math.max(shares.core, shares.gfx, shares.soc, shares.prochot);
    const power = Math.max(shares.spl, shares.fppt, shares.sppt);
    if (heat < THRESHOLD && power < THRESHOLD)
        return {kind: 'ok', short: '', text: 'Nothing is holding it back'};
    if (power < THRESHOLD) {
        const where = shares.prochot >= THRESHOLD && shares.prochot === heat ? 'the laptop asked the chip to slow down'
            : shares.core === heat ? 'the processor is too hot'
                : shares.gfx === heat ? 'the graphics are too hot' : 'the chip is too hot';
        return {kind: 'heat', short: 'Hot', text: `Slowed by heat: ${where}`};
    }
    if (onAc === false)
        return {kind: 'battery', short: 'Capped', text: 'At the battery power limit'};
    // A power limit is active well under the usual level: the limit itself has been lowered.
    if (usual && watts !== null && watts < usual * 0.88)
        return {kind: 'reduced', short: 'Limit cut', text: `Held near ${Math.round(watts)} W, below the usual ${usual} W`};
    return {kind: 'cap', short: 'Capped', text: usual ? `At its normal ${usual} W limit` : 'At its power limit'};
}

export function panelText(watts, temp, verdict) {
    if (watts === null || watts === undefined)
        return 'No reading';
    const parts = [`${Math.round(watts)} W`];
    if (temp !== null && temp !== undefined)
        parts.push(`${Math.round(temp)}°`);
    if (verdict?.short)
        parts.push(verdict.short);
    return parts.join('  ');
}

// Heat and a power limit can hold the chip back together, so name both.
export function withHeat(v, shares, temp) {
    if (!['cap', 'reduced', 'battery'].includes(v.kind))
        return v;
    const slowed = Math.max(shares.core, shares.gfx, shares.soc, shares.prochot) >= THRESHOLD;
    if (!slowed && !(temp >= 95))
        return v;
    return {kind: 'heat', short: `Hot, ${v.short.toLowerCase()}`, text: `${v.text}, and ${slowed ? 'slowed by heat' : 'very hot'}`};
}
