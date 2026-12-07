// Countdowns for /stauperle13: family birthdays (kept in Turso, changed by parents) and the school
// holidays in Baden-Württemberg (from OpenHolidays, https://www.openholidaysapi.org, kept a day).
//
// Every request needs the kiosk key; adding or removing a birthday also needs the parents' PIN.
//
//   GET                              { today, parent, items, birthdays }   items: lib/countdowns upcoming()
//   POST { action: 'add', name, date }   parents: date 'YYYY-MM-DD' (the year gives the age; 0000 if unknown)
//   POST { action: 'edit', id, name, date }   parents
//   POST { action: 'remove', id }        parents
import { randomUUID } from 'crypto'
import { database } from '../../lib/db'
import { kioskPaired, parentUnlocked } from '../../lib/kiosk_auth'
import { HOLIDAY_NAMES, dayOf, upcoming } from '../../lib/countdowns'
import { addDays, cleanName } from '../../lib/todo'

export const config = { regions: ['fra1'] }

const STATE = 'DE-BW'
const HOLIDAYS_TTL = 24 * 60 * 60 * 1000
const SCHEMA = `CREATE TABLE IF NOT EXISTS countdown_birthdays (id TEXT PRIMARY KEY, name TEXT NOT NULL, date TEXT NOT NULL, created TEXT NOT NULL)`

let ready = null
const schema = () => (ready ??= database().execute(SCHEMA).catch((err) => { ready = null; throw err }))

// The school holidays from today to a year ahead. Single days off (a moveable day, Maundy Thursday)
// are left out: they're not much of a countdown.
let holidays = { at: 0, list: [] }
async function schoolHolidays(today) {
    if (Date.now() - holidays.at < HOLIDAYS_TTL) return holidays.list
    try {
        const url = `https://openholidaysapi.org/SchoolHolidays?countryIsoCode=DE&subdivisionCode=${STATE}&languageIsoCode=DE&validFrom=${addDays(today, -40)}&validTo=${addDays(today, 400)}`
        const res = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(8000) })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const list = (await res.json())
            .filter((h) => h.endDate > h.startDate)
            .map((h) => {
                const german = h.name?.find((n) => n.language === 'DE')?.text || h.name?.[0]?.text || 'Holidays'
                return { start: h.startDate, end: h.endDate, name: HOLIDAY_NAMES[german.toLowerCase()] || german, nameDe: german }
            })
        holidays = { at: Date.now(), list }
    } catch (err) {
        console.error('countdowns: holidays:', err.message)
        holidays.at = Date.now() - HOLIDAYS_TTL + 10 * 60 * 1000 // try again in 10 minutes
    }
    return holidays.list
}

const isDate = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(`${d.replace(/^0000/, '2000')}T12:00:00Z`))

export default async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store')
    if (!kioskPaired(req)) return res.status(401).json({ error: 'Not paired', code: 'unpaired' })
    const today = dayOf()
    const parent = parentUnlocked(req)
    try {
        await schema()
        if (req.method === 'GET') {
            const [rows, list] = await Promise.all([
                database().execute('SELECT id, name, date FROM countdown_birthdays ORDER BY substr(date, 6), name'),
                schoolHolidays(today),
            ])
            const birthdays = rows.rows.map((r) => ({ id: r.id, name: r.name, date: r.date }))
            return res.status(200).json({ today, parent, birthdays, items: upcoming({ birthdays, holidays: list }, today) })
        }
        if (req.method === 'POST') {
            if (!parent) return res.status(403).json({ error: 'Only parents can change the countdowns', code: 'parent' })
            const body = req.body || {}
            if (body.action === 'add' || body.action === 'edit') {
                const name = cleanName(body.name).slice(0, 40)
                if (!name) return res.status(400).json({ error: 'Type whose birthday it is' })
                if (!isDate(body.date)) return res.status(400).json({ error: 'Pick the date' })
                if (body.action === 'edit') {
                    await database().execute({ sql: 'UPDATE countdown_birthdays SET name = ?, date = ? WHERE id = ?', args: [name, body.date, String(body.id)] })
                    return res.status(200).json({ ok: true })
                }
                await database().execute({ sql: 'INSERT INTO countdown_birthdays (id, name, date, created) VALUES (?, ?, ?, ?)', args: [randomUUID(), name, body.date, new Date().toISOString()] })
                return res.status(201).json({ ok: true })
            }
            if (body.action === 'remove') {
                await database().execute({ sql: 'DELETE FROM countdown_birthdays WHERE id = ?', args: [String(body.id)] })
                return res.status(200).json({ ok: true })
            }
            return res.status(400).json({ error: 'Unknown action' })
        }
        res.setHeader('Allow', 'GET, POST')
        return res.status(405).json({ error: 'Method not allowed' })
    } catch (err) {
        console.error('countdowns:', err.message)
        return res.status(500).json({ error: 'Couldn’t reach the database' })
    }
}
