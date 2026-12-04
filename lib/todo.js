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
// What's beyond the limit goes to the bank.
const rawOn = (data, day, kid) => data.done.filter((d) => d.day === day && d.kid === kid).reduce((sum, d) => sum + d.minutes, 0)
export const earnedOn = (data, day, kid) => Math.min(MAX_SCREEN_MINUTES, rawOn(data, day, kid))
export const bankedOn = (data, day, kid) => Math.max(0, rawOn(data, day, kid) - MAX_SCREEN_MINUTES)

// The screen time bank: everything earned beyond the daily limit, less what's been spent.
export function bankOf(data, kid, today) {
    const old = (data.earnedBefore || []).filter((e) => e.kid === kid).reduce((sum, e) => sum + Math.max(0, e.minutes - MAX_SCREEN_MINUTES), 0)
    const recent = [...new Set(data.done.filter((d) => d.kid === kid && d.day <= today).map((d) => d.day))]
        .reduce((sum, day) => sum + bankedOn(data, day, kid), 0)
    const spent = (data.spent || []).filter((s) => s.kid === kid)
    const cashouts = (data.cashouts || []).filter((c) => c.kid === kid)
    const balance = old + recent - spent.reduce((sum, s) => sum + s.minutes, 0) - cashouts.reduce((sum, c) => sum + c.minutes, 0)
    return {
        balance: Math.max(0, balance),
        spentToday: spent.filter((s) => s.day === today),
        owed: cashouts.filter((c) => !c.paidAt), // swapped for pocket money, not handed over yet
        paidCents: cashouts.filter((c) => c.paidAt).reduce((sum, c) => sum + c.cents, 0),
    }
}

// Pocket money: banked minutes swapped for euros at the parents' rate (cents per 30 minutes).
export const DEFAULT_CENTS_PER_30 = 100
export const centsFor = (minutes, centsPer30) => Math.round((minutes * centsPer30) / 30)
export const euros = (cents) => (cents / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' })

// Streaks and stars: a day counts when a child finished every job on it. Days with nothing on the
// list are passed over, and today only counts once it's finished (it can't break a streak before
// midnight). `week` is Monday to Sunday: 'done', 'missed', 'today' (still going), 'none' or 'later'.
export const MILESTONES = { 3: 'Three days in a row!', 7: 'A whole week in a row!', 14: 'Two weeks in a row!', 30: 'Thirty days in a row. Legend!' }

export function progressOf(data, kid, today) {
    const past = data.days.filter((d) => d.kid === kid && d.day < today && d.total > 0).sort((a, b) => (a.day < b.day ? 1 : -1))
    const list = dayList(data, today, kid)
    const todayDone = list.length > 0 && list.every((i) => i.done)
    let streak = 0
    for (const d of past) { if (d.done < d.total) break; streak += 1 }
    if (todayDone) streak += 1
    const stars = past.filter((d) => d.done >= d.total).length + (todayDone ? 1 : 0)
    const monday = addDays(today, -weekdayOf(today))
    const week = WEEKDAYS.map((_, i) => {
        const day = addDays(monday, i)
        if (day > today) return 'later'
        if (day === today) return !list.length ? 'none' : todayDone ? 'done' : 'today'
        const row = past.find((d) => d.day === day)
        return !row ? 'none' : row.done >= row.total ? 'done' : 'missed'
    })
    return { streak, stars, week, todayDone }
}

// Everything a child has earned, for the Earnings overview: totals this week (from Monday), this
// month and ever; the last 14 days for the chart; and each day with something earned, spent or
// swapped, newest first.
export function earningsOf(data, kid, today) {
    const raw = new Map()
    for (const e of data.earnedBefore || []) if (e.kid === kid) raw.set(e.day, (raw.get(e.day) || 0) + e.minutes)
    for (const d of data.done) if (d.kid === kid && d.day <= today) raw.set(d.day, (raw.get(d.day) || 0) + d.minutes)
    const spent = (data.spent || []).filter((s) => s.kid === kid)
    const cashouts = (data.cashouts || []).filter((c) => c.kid === kid)

    const days = new Map()
    const dayOfThem = (day) => {
        if (!days.has(day)) days.set(day, { day, earned: 0, banked: 0, used: 0, swapped: 0, cents: 0 })
        return days.get(day)
    }
    for (const [day, minutes] of raw) Object.assign(dayOfThem(day), { earned: Math.min(MAX_SCREEN_MINUTES, minutes), banked: Math.max(0, minutes - MAX_SCREEN_MINUTES) })
    for (const s of spent) dayOfThem(s.day).used += s.minutes
    for (const c of cashouts) { const d = dayOfThem(c.day); d.swapped += c.minutes; d.cents += c.cents }

    const monday = addDays(today, -weekdayOf(today))
    const month = today.slice(0, 7)
    const total = (from) => [...days.values()].filter((d) => d.day >= from && d.day <= today).reduce((t, d) => ({
        earned: t.earned + d.earned, banked: t.banked + d.banked, used: t.used + d.used, swapped: t.swapped + d.swapped, cents: t.cents + d.cents,
    }), { earned: 0, banked: 0, used: 0, swapped: 0, cents: 0 })

    // The best run of finished days, as the streak counts them (days with nothing on are passed over).
    const { stars, todayDone } = progressOf(data, kid, today)
    let best = 0
    let run = 0
    const finished = data.days.filter((d) => d.kid === kid && d.day < today && d.total > 0).sort((a, b) => (a.day < b.day ? -1 : 1))
    for (const d of finished) { run = d.done >= d.total ? run + 1 : 0; best = Math.max(best, run) }
    if (todayDone) best = Math.max(best, run + 1)

    return {
        week: total(monday),
        month: total(`${month}-01`),
        ever: total(''),
        stars,
        best,
        paidCents: cashouts.filter((c) => c.paidAt).reduce((sum, c) => sum + c.cents, 0),
        owedCents: cashouts.filter((c) => !c.paidAt).reduce((sum, c) => sum + c.cents, 0),
        last14: Array.from({ length: 14 }, (_, i) => {
            const day = addDays(today, i - 13)
            return days.get(day) || { day, earned: 0, banked: 0, used: 0, swapped: 0, cents: 0 }
        }),
        history: [...days.values()].filter((d) => d.day <= today && (d.earned || d.banked || d.used || d.swapped))
            .sort((a, b) => (a.day < b.day ? 1 : -1)).slice(0, 30),
    }
}
