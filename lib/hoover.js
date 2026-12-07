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

// It should run at least once a day. When it last started (unix seconds), and whether that was today.
const ZONE = 'Europe/Berlin'
const dayIn = (d) => d.toLocaleDateString('en-CA', { timeZone: ZONE })
export const lastRun = (s) => s?.lastClean?.begin || s?.lastCleanAt || null
export const ranToday = (s, now = new Date()) => { const t = lastRun(s); return t ? dayIn(new Date(t * 1000)) === dayIn(now) : false }
export const timeOf = (unix) => new Date(unix * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: ZONE })
export const REMIND_FROM_HOUR = 16 // after this, "hasn't run today" goes on the Today strip

// "Ran today 10:15", "Not run today", or nothing when it can't tell.
export function lastRunLabel(s, now = new Date()) {
    const t = lastRun(s)
    if (!t) return null
    return ranToday(s, now) ? `Ran today ${timeOf(t)}` : 'Not run today'
}

// The Today strip's nudge: late in the day, docked, and not run yet.
export function needsRun(s, now = new Date()) {
    if (!s?.ok || isOut(s) || !lastRun(s)) return false
    const hour = Number(now.toLocaleTimeString('en-GB', { hour: '2-digit', hour12: false, timeZone: ZONE }))
    return hour >= REMIND_FROM_HOUR && !ranToday(s, now)
}

// The cleaning history (/api/roborock?history=1) by day, for the chart: the last `n` days to
// today, each with the m² and minutes cleaned and how many cleans.
export function byDay(cleans = [], now = new Date(), n = 14) {
    const today = dayIn(now)
    const days = Array.from({ length: n }, (_, i) => {
        const d = new Date(`${today}T12:00:00Z`)
        d.setUTCDate(d.getUTCDate() - (n - 1 - i))
        return { day: d.toISOString().slice(0, 10), areaM2: 0, minutes: 0, count: 0 }
    })
    const index = new Map(days.map((d) => [d.day, d]))
    for (const c of cleans) {
        const d = index.get(dayIn(new Date(c.begin * 1000)))
        if (!d) continue
        d.areaM2 += c.areaM2 || 0
        d.minutes += Math.round((c.durationS || 0) / 60)
        d.count += 1
    }
    for (const d of days) d.areaM2 = Math.round(d.areaM2)
    return days
}

// Days in a row with a clean, up to today (today counts once it has run; before that, from yesterday).
export function cleanStreak(days) {
    let i = days.length - 1
    if (i >= 0 && !days[i].count) i -= 1
    let streak = 0
    while (i >= 0 && days[i].count) { streak += 1; i -= 1 }
    return streak
}
