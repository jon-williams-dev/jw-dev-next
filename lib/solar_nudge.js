// "Good time for the washing machine": when the panels make more than the house uses. Exporting
// earns little, so spare solar power is best used at home. Read from the battery's live figures:
// what's charging the battery plus what's going out to the grid is power nobody in the house is
// using.
//
// The thresholds are here to tweak.
export const NUDGE = {
    goodW: 1500,      // spare power worth starting a washing machine or dishwasher on
    minCharge: 40,    // % battery, so a big appliance doesn't simply empty it again
    freeExportW: 800, // going out to the grid with the battery (nearly) full: it's free
    fullCharge: 95,   // %
    samples: 5,       // readings (a minute apart) a nudge must hold for, so a passing cloud doesn't flip it
}

// From one reading ({ battery: { charge, power }, grid: { power } }): { charge, spareW, exportW }.
export function sampleOf(status) {
    const charging = Math.max(0, status.battery?.power || 0)
    const exportW = Math.max(0, -(status.grid?.power || 0))
    return { charge: status.battery?.charge ?? 0, spareW: charging + exportW, exportW }
}

// From the latest readings, newest last: null, or { level: 'good' | 'free', text }. Each must have
// been good enough, so it's the weakest of them that counts.
export function nudgeFor(samples) {
    if (!samples.length) return null
    const spareW = Math.min(...samples.map((s) => s.spareW))
    const exportW = Math.min(...samples.map((s) => s.exportW))
    const charge = samples[samples.length - 1].charge
    if (charge >= NUDGE.fullCharge && exportW >= NUDGE.freeExportW) {
        return { level: 'free', text: 'Free solar power now: run the washer, dishwasher or dryer', short: 'Free power now!' }
    }
    if (spareW >= NUDGE.goodW && charge >= NUDGE.minCharge) {
        return { level: 'good', text: 'Spare solar power: good time for the washer or dishwasher', short: 'Spare sun now' }
    }
    return null
}
