// What the Roborock's status (from /api/roborock) means for the family: a label, whether it's out
// cleaning, and anything that needs a person.

const STATES = {
    cleaning: 'Cleaning', segment_cleaning: 'Cleaning rooms', zoned_cleaning: 'Cleaning a zone', spot_cleaning: 'Spot cleaning',
    starting: 'Starting', going_to_target: 'On its way', robot_status_mopping: 'Mopping', clean_mop_cleaning: 'Cleaning', clean_mop_mopping: 'Mopping',
    returning_home: 'Going home', docking: 'Docking', paused: 'Paused',
    emptying_the_bin: 'Emptying its bin', washing_the_mop: 'Washing the mop', washing_the_mop_2: 'Washing the mop', going_to_wash_the_mop: 'Going to wash the mop',
    charging: 'Charging', charging_complete: 'Ready', idle: 'Ready', sleeping: 'Ready',
    error: 'Needs help', charging_problem: 'Charging problem', device_offline: 'Offline', updating: 'Updating', mapping: 'Mapping',
}

const OUT = new Set(['cleaning', 'segment_cleaning', 'zoned_cleaning', 'spot_cleaning', 'starting', 'going_to_target', 'robot_status_mopping',
    'clean_mop_cleaning', 'clean_mop_mopping', 'returning_home', 'docking', 'paused', 'going_to_wash_the_mop', 'mapping'])

export const stateLabel = (s) => STATES[s?.state] || s?.stateLabel || 'Unknown'
export const isOut = (s) => OUT.has(s?.state) // away from the dock, or about to be
export const isCleaning = (s) => isOut(s) && !['paused', 'returning_home', 'docking'].includes(s?.state)

const WORN = 10 // % left: time to replace it

// Things a person needs to do, most urgent first.
export function problems(s) {
    if (!s?.ok) return []
    const list = []
    if (s.error) list.push(`Needs help: ${s.error}`)
    if (s.dockError) list.push(`Dock: ${s.dockError}`)
    if (s.dock?.dustBag === 'full') list.push('Change the dock’s dust bag')
    if (s.dock?.cleanWater && s.dock.cleanWater !== 'okay') list.push('Refill the clean water tank')
    if (s.dock?.dirtyWater && s.dock.dirtyWater !== 'okay') list.push('Empty the dirty water tank')
    for (const p of s.parts || []) if (p.left <= WORN) list.push(p.name.startsWith('Sensors') ? 'Clean the hoover’s sensors' : `Replace the hoover’s ${p.name.toLowerCase()}`)
    return list
}

// "52 min", "1 h 5 min".
export const duration = (seconds) => {
    const min = Math.round((seconds || 0) / 60)
    return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`
}
