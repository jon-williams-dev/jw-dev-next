// Countdowns for /stauperle13: family birthdays (added by the parents) and the school holidays in
// Baden-Württemberg (from OpenHolidays), plus Christmas. Shared by the page and the API.

import { addDays, dayOf } from './todo'

export { dayOf }

// Days from `today` to `day` ('YYYY-MM-DD'), both at noon UTC so summer time doesn't matter.
export const daysUntil = (day, today) => Math.round((Date.parse(`${day}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86400000)

// The next time a yearly date ('MM-DD') comes round, today included. 29 Feb is the 28th otherwise.
export function nextOccurrence(monthDay, today) {
    const year = Number(today.slice(0, 4))
    const on = (y) => {
        const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
        return `${y}-${monthDay === '02-29' && !leap ? '02-28' : monthDay}`
    }
    return on(year) >= today ? on(year) : on(year + 1)
}

// "16 days", "Tomorrow", "Today!".
export const inDays = (n) => (n === 0 ? 'Today!' : n === 1 ? 'Tomorrow' : `${n} days`)

export const HOLIDAY_NAMES = {
    weihnachtsferien: 'Christmas holidays',
    osterferien: 'Easter holidays',
    pfingstferien: 'Whitsun holidays',
    sommerferien: 'Summer holidays',
    herbstferien: 'Autumn holidays',
    winterferien: 'Winter holidays',
    faschingsferien: 'Carnival holidays',
}

// Everything coming up, soonest first: [{ key, kind, name, day, end?, days, age? }]. A holiday
// that's on now has `days` 0 and `left` (days until school starts again).
export function upcoming({ birthdays = [], holidays = [] }, today) {
    const items = []
    for (const b of birthdays) {
        const day = nextOccurrence(b.date.slice(5), today)
        const born = Number(b.date.slice(0, 4))
        items.push({ key: `b-${b.id}`, kind: 'birthday', name: b.name, day, days: daysUntil(day, today), age: born > 1900 ? Number(day.slice(0, 4)) - born : null })
    }
    const christmas = nextOccurrence('12-24', today)
    items.push({ key: `x-${christmas}`, kind: 'christmas', name: 'Christmas', nameDe: 'Heiligabend', day: christmas, days: daysUntil(christmas, today) })
    for (const h of holidays) {
        if (h.end < today) continue
        const on = h.start <= today
        items.push({
            key: `h-${h.start}`, kind: 'holiday', name: h.name, nameDe: h.nameDe && h.nameDe !== h.name ? h.nameDe : null, day: h.start, end: h.end,
            days: on ? 0 : daysUntil(h.start, today), on, left: on ? daysUntil(addDays(h.end, 1), today) : null,
        })
    }
    return items.sort((a, b) => a.days - b.days || (a.kind === 'holiday') - (b.kind === 'holiday'))
}
