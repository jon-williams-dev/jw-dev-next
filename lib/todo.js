// The kids' to-do lists (/stauperle13/todo, /api/todo): shared by the page and the API.
//
// A day's list for one child is their routines that fall on that weekday (from the day each was
// set up, and not skipped that day) plus anything added for that day only. Ticking one off
// earns its screen time minutes, up to MAX_SCREEN_MINUTES a day.

export const KIDS = 3
export const MAX_SCREEN_MINUTES = 30
export const MINUTE_CHOICES = [0, 5, 10, 15]
export const DAYS_AHEAD = 13 // how far ahead the lists can be seen and planned
export const KID_COLOURS = ['#4fd1ff', '#ffb020', '#ff6fa8'] // Flynn blue, Jack yellow, Isla pink
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export const EVERY_DAY = '1111111'
export const SCHOOL_DAYS = '1111100'
export const WEEKENDS = '0000011'

const ZONE = 'Europe/Berlin' // the family's days start and end at midnight here

// 'YYYY-MM-DD' in the family's time zone.
export const dayOf = (at = new Date()) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)

const noon = (day) => new Date(`${day}T12:00:00Z`)
export const addDays = (day, n) => { const d = noon(day); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
export const weekdayOf = (day) => (noon(day).getUTCDay() + 6) % 7 // Monday 0 … Sunday 6
export const isDay = (day) => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && !isNaN(noon(day))

// "Today", "Tomorrow", else "Wed 9 Dec".
export function dayLabel(day, today) {
    if (day === today) return 'Today'
    if (day === addDays(today, 1)) return 'Tomorrow'
    if (day === addDays(today, -1)) return 'Yesterday'
    return noon(day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
}

// "Every day", "Mon–Fri", "Weekends", else "Mon, Wed, Fri".
export function repeatLabel(days) {
    if (days === EVERY_DAY) return 'Every day'
    if (days === SCHOOL_DAYS) return 'Mon–Fri'
    if (days === WEEKENDS) return 'Weekends'
    return WEEKDAYS.filter((_, i) => days[i] === '1').join(', ')
}

export const cleanName = (name) => String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)
export const keyOf = (name) => cleanName(name).toLowerCase()
export const cleanMinutes = (m) => Math.max(0, Math.min(MAX_SCREEN_MINUTES, Math.round(Number(m) || 0)))
export const cleanDays = (days) => (typeof days === 'string' && /^[01]{7}$/.test(days) && days.includes('1') ? days : null)
export const cleanKid = (kid) => { const n = Number(kid); return Number.isInteger(n) && n >= 1 && n <= KIDS ? n : null }

// One child's list for one day: [{ id, name, minutes, routine, done }], routines first.
export function dayList(data, day, kid) {
    const weekday = weekdayOf(day)
    const skipped = new Set(data.skips.filter((s) => s.day === day).map((s) => s.routineId))
    const done = new Set(data.done.filter((d) => d.day === day && d.kid === kid).map((d) => d.itemId))
    const routines = data.routines
        .filter((r) => r.kid === kid && r.days[weekday] === '1' && r.starts <= day && !skipped.has(r.id))
        .map((r) => ({ id: r.id, name: r.name, minutes: r.minutes, routine: r }))
    const once = data.tasks
        .filter((t) => t.kid === kid && t.day === day)
        .map((t) => ({ id: t.id, name: t.name, minutes: t.minutes, routine: null }))
    return [...routines, ...once].map((item) => ({ ...item, done: done.has(item.id) }))
}

// Routines that would be on the list that day but were taken off it, for putting back.
export const skippedOn = (data, day, kid) => {
    const weekday = weekdayOf(day)
    const ids = new Set(data.skips.filter((s) => s.day === day).map((s) => s.routineId))
    return data.routines.filter((r) => r.kid === kid && ids.has(r.id) && r.days[weekday] === '1' && r.starts <= day)
}

// Screen time earned that day: what was ticked off, as it was when ticked, up to the daily limit.
export const earnedOn = (data, day, kid) => Math.min(MAX_SCREEN_MINUTES,
    data.done.filter((d) => d.day === day && d.kid === kid).reduce((sum, d) => sum + d.minutes, 0))
