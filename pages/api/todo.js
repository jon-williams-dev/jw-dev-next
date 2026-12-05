// The kids' to-do lists for /stauperle13/todo, in Turso like the shopping list.
//
// Every request needs the kiosk key (x-kiosk-key), as for the shopping list: the hallway screen and
// the family's devices can see the lists and tick things off. Changing the lists also needs the
// parents' PIN (x-parent-key, STAUPERLE_PARENT_KEY), so only a parent's phone can.
//
// Routines repeat on chosen weekdays from the day they were set up; tasks are for one day. A day
// can be changed on its own: a routine skipped that day, or swapped for a one-day version. Ticking
// off keeps what the task was worth then, so later edits don't change screen time already earned.
//
//   GET  ?summary=1                     { today, left, total }  (for the home screen's tile)
//   GET                                 { today, parent, kids, routines, tasks, skips, done, history, days }
//   GET  ?day=YYYY-MM-DD (a past day)   { day, kids: [{ id, items, total, done }] }  (the archive)
//   POST { action: 'tick', day, kid, itemId, done }                 anyone (today only)
//   POST { action: 'spend', kid, minutes }                         anyone: use banked screen time today
//   POST { action: 'unspend', id }                                  anyone: undo today's spending
//   POST { action: 'cashout', kid, minutes }                       anyone: swap banked minutes for pocket money
//   POST { action: 'uncashout', id }                                anyone: undo today's swap, if not yet paid
//   POST { action: 'paid', id }                                     parents: the money was handed over
//   POST { action: 'rate', centsPer30 }                             parents: pocket money for 30 banked minutes
//   POST { action: 'add', kid, day, name, minutes, days? }          parents: days = repeat on those weekdays
//   POST { action: 'edit', id, day, name, minutes, days?, scope }   parents: scope 'day' or 'all' (routines)
//   POST { action: 'remove', id, day, scope }                       parents: scope 'day' or 'all' (routines)
//   POST { action: 'unskip', id, day }                              parents: put a skipped routine back
//   POST { action: 'rename', kid, name }                            parents
//   POST { action: 'forget', name }                                 parents: drop a name from the suggestions
import { randomUUID } from 'crypto'
import { database } from '../../lib/db'
import { kioskPaired, parentUnlocked } from '../../lib/kiosk_auth'
import { TIMETABLES } from '../../lib/stauperle_timetables'
import { bankOf, centsFor, DEFAULT_CENTS_PER_30, DAYS_AHEAD, KIDS, KID_COLOURS, addDays, cleanDays, cleanKid, cleanMinutes, cleanName, dayList, dayOf, isDay, keyOf } from '../../lib/todo'

export const config = { regions: ['fra1'] }

const SCHEMA = [
    `CREATE TABLE IF NOT EXISTS todo_kids (id INTEGER PRIMARY KEY, name TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS todo_routines (
        id TEXT PRIMARY KEY, kid INTEGER NOT NULL, name TEXT NOT NULL, minutes INTEGER NOT NULL DEFAULT 0,
        days TEXT NOT NULL, starts TEXT NOT NULL, created TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS todo_tasks (
        id TEXT PRIMARY KEY, kid INTEGER NOT NULL, day TEXT NOT NULL, name TEXT NOT NULL,
        minutes INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS todo_tasks_day ON todo_tasks (day)`,
    `CREATE TABLE IF NOT EXISTS todo_skips (routine_id TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY (routine_id, day))`,
    `CREATE TABLE IF NOT EXISTS todo_done (
        day TEXT NOT NULL, kid INTEGER NOT NULL, item_id TEXT NOT NULL, name TEXT NOT NULL,
        minutes INTEGER NOT NULL DEFAULT 0, done_at TEXT NOT NULL, PRIMARY KEY (day, item_id)
    )`,
    // How each day went for each child (jobs, and how many were done), for streaks and stars. Today's
    // is kept up to date as the lists are looked at, so by midnight it holds how the day ended.
    `CREATE TABLE IF NOT EXISTS todo_days (
        day TEXT NOT NULL, kid INTEGER NOT NULL, total INTEGER NOT NULL, done INTEGER NOT NULL,
        PRIMARY KEY (day, kid)
    )`,
    // Banked screen time spent: minutes earned beyond the daily limit are saved up for another day.
    `CREATE TABLE IF NOT EXISTS todo_spent (
        id TEXT PRIMARY KEY, kid INTEGER NOT NULL, day TEXT NOT NULL, minutes INTEGER NOT NULL, at TEXT NOT NULL
    )`,
    // Banked minutes swapped for pocket money, at the parents' rate; paid once handed over.
    `CREATE TABLE IF NOT EXISTS todo_cashouts (
        id TEXT PRIMARY KEY, kid INTEGER NOT NULL, day TEXT NOT NULL, minutes INTEGER NOT NULL,
        cents INTEGER NOT NULL, at TEXT NOT NULL, paid_at TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS todo_settings (id INTEGER PRIMARY KEY CHECK (id = 1), cents_per_30 INTEGER NOT NULL)`,
    `INSERT INTO todo_settings (id, cents_per_30) VALUES (1, ${DEFAULT_CENTS_PER_30}) ON CONFLICT DO NOTHING`,
    `CREATE TABLE IF NOT EXISTS todo_history (
        key TEXT PRIMARY KEY, name TEXT NOT NULL, minutes INTEGER NOT NULL DEFAULT 0,
        count INTEGER NOT NULL DEFAULT 0, last_added TEXT NOT NULL
    )`,
    // The kids as in the school timetables; parents can rename them.
    ...Array.from({ length: KIDS }, (_, i) => ({ sql: 'INSERT INTO todo_kids (id, name) VALUES (?, ?) ON CONFLICT DO NOTHING', args: [i + 1, TIMETABLES[i]?.name || `Kid ${i + 1}`] })),
]

let ready = null
const schema = () => (ready ??= database().batch(SCHEMA, 'write').catch((err) => { ready = null; throw err }))

// Everything from yesterday to the last day that can be planned.
async function everything(today) {
    const from = addDays(today, -1)
    const to = addDays(today, DAYS_AHEAD)
    const [kids, routines, tasks, skips, done, history, days, earned, spent, cashouts, settings] = await database().batch([
        'SELECT id, name FROM todo_kids ORDER BY id',
        'SELECT id, kid, name, minutes, days, starts FROM todo_routines ORDER BY created',
        { sql: 'SELECT id, kid, day, name, minutes FROM todo_tasks WHERE day BETWEEN ? AND ? ORDER BY created', args: [from, to] },
        { sql: 'SELECT routine_id, day FROM todo_skips WHERE day BETWEEN ? AND ?', args: [from, to] },
        { sql: 'SELECT day, kid, item_id, minutes FROM todo_done WHERE day BETWEEN ? AND ?', args: [from, to] },
        'SELECT name, minutes, count FROM todo_history ORDER BY count DESC, last_added DESC LIMIT 60',
        'SELECT day, kid, total, done FROM todo_days ORDER BY day',
        { sql: 'SELECT day, kid, SUM(minutes) AS minutes FROM todo_done WHERE day < ? GROUP BY day, kid', args: [from] },
        'SELECT id, kid, day, minutes, at FROM todo_spent ORDER BY at',
        'SELECT id, kid, day, minutes, cents, at, paid_at FROM todo_cashouts ORDER BY at',
        'SELECT cents_per_30 FROM todo_settings WHERE id = 1',
    ], 'read')
    const data = {
        today,
        kids: kids.rows.map((r) => ({ id: Number(r.id), name: r.name, colour: KID_COLOURS[(Number(r.id) - 1) % KID_COLOURS.length] })),
        routines: routines.rows.map((r) => ({ id: r.id, kid: Number(r.kid), name: r.name, minutes: Number(r.minutes), days: r.days, starts: r.starts })),
        tasks: tasks.rows.map((r) => ({ id: r.id, kid: Number(r.kid), day: r.day, name: r.name, minutes: Number(r.minutes) })),
        skips: skips.rows.map((r) => ({ routineId: r.routine_id, day: r.day })),
        done: done.rows.map((r) => ({ day: r.day, kid: Number(r.kid), itemId: r.item_id, minutes: Number(r.minutes) })),
        history: history.rows.map((r) => ({ name: r.name, minutes: Number(r.minutes), count: Number(r.count) })),
        days: days.rows.map((r) => ({ day: r.day, kid: Number(r.kid), total: Number(r.total), done: Number(r.done) })),
        earnedBefore: earned.rows.map((r) => ({ day: r.day, kid: Number(r.kid), minutes: Number(r.minutes) })),
        spent: spent.rows.map((r) => ({ id: r.id, kid: Number(r.kid), day: r.day, minutes: Number(r.minutes), at: r.at })),
        cashouts: cashouts.rows.map((r) => ({ id: r.id, kid: Number(r.kid), day: r.day, minutes: Number(r.minutes), cents: Number(r.cents), at: r.at, paidAt: r.paid_at })),
        centsPer30: Number(settings.rows[0]?.cents_per_30 ?? DEFAULT_CENTS_PER_30),
    }
    await settle(data, today)
    return data
}

// A day gone by, for the archive: each child's list as it was, with what got ticked off. Ticked
// jobs come from what was written down when ticking (so later edits and removals don't change
// them); the rest are the routines and one-day jobs that fell on that day. The counts are the ones
// written down that day, where there are any.
async function archive(day) {
    const [kids, routines, tasks, skips, done, days] = await database().batch([
        'SELECT id FROM todo_kids ORDER BY id',
        'SELECT id, kid, name, minutes, days, starts FROM todo_routines ORDER BY created',
        { sql: 'SELECT id, kid, day, name, minutes FROM todo_tasks WHERE day = ? ORDER BY created', args: [day] },
        { sql: 'SELECT routine_id, day FROM todo_skips WHERE day = ?', args: [day] },
        { sql: 'SELECT kid, item_id, name, minutes FROM todo_done WHERE day = ? ORDER BY done_at', args: [day] },
        { sql: 'SELECT kid, total, done FROM todo_days WHERE day = ?', args: [day] },
    ], 'read')
    const data = {
        routines: routines.rows.map((r) => ({ id: r.id, kid: Number(r.kid), name: r.name, minutes: Number(r.minutes), days: r.days, starts: r.starts })),
        tasks: tasks.rows.map((r) => ({ id: r.id, kid: Number(r.kid), day: r.day, name: r.name, minutes: Number(r.minutes) })),
        skips: skips.rows.map((r) => ({ routineId: r.routine_id, day: r.day })),
        done: [],
    }
    return {
        day,
        kids: kids.rows.map((k) => {
            const kid = Number(k.id)
            const ticked = done.rows.filter((r) => Number(r.kid) === kid).map((r) => ({ id: r.item_id, name: r.name, minutes: Number(r.minutes), done: true }))
            const tickedIds = new Set(ticked.map((i) => i.id))
            const notDone = dayList(data, day, kid).filter((i) => !tickedIds.has(i.id)).map(({ id, name, minutes }) => ({ id, name, minutes, done: false }))
            const items = [...ticked, ...notDone]
            const row = days.rows.find((r) => Number(r.kid) === kid)
            return { id: kid, items, total: row ? Number(row.total) : items.length, done: row ? Number(row.done) : ticked.length }
        }),
    }
}

// Writes down how today stands for each child, where it's changed since last time.
async function settle(data, today) {
    const writes = []
    for (const { id: kid } of data.kids) {
        const list = dayList(data, today, kid)
        const total = list.length
        const done = list.filter((i) => i.done).length
        const row = data.days.find((d) => d.day === today && d.kid === kid)
        if (row ? row.total === total && row.done === done : !total) continue
        writes.push({
            sql: 'INSERT INTO todo_days (day, kid, total, done) VALUES (?, ?, ?, ?) ON CONFLICT (day, kid) DO UPDATE SET total = excluded.total, done = excluded.done',
            args: [today, kid, total, done],
        })
        if (row) Object.assign(row, { total, done })
        else data.days.push({ day: today, kid, total, done })
    }
    if (writes.length) await database().batch(writes, 'write')
}

const remember = (name, minutes, times) => ({
    sql: `INSERT INTO todo_history (key, name, minutes, count, last_added) VALUES (?, ?, ?, ?, ?)
          ON CONFLICT (key) DO UPDATE SET name = excluded.name, minutes = excluded.minutes,
            count = todo_history.count + ?, last_added = excluded.last_added`,
    args: [keyOf(name), name, minutes, Math.max(times, 1), new Date().toISOString(), times],
})

const routineById = async (id) => (await database().execute({ sql: 'SELECT id, kid, name, minutes, days, starts FROM todo_routines WHERE id = ?', args: [String(id)] })).rows[0]
const taskById = async (id) => (await database().execute({ sql: 'SELECT id, kid, day, name, minutes FROM todo_tasks WHERE id = ?', args: [String(id)] })).rows[0]

// Something a request names: a routine or a one-day task, with the day it's about.
async function target(body, today) {
    const day = isDay(body.day) ? body.day : null
    if (!day || day < today || day > addDays(today, DAYS_AHEAD)) return { error: 'Pick today or a day coming up' }
    const routine = await routineById(body.id)
    if (routine) return { day, routine }
    const task = await taskById(body.id)
    if (task) return { day, task }
    return { error: 'That isn’t on the list any more' }
}

async function tick(body, today) {
    if (body.day !== today) return [400, { error: 'Only today’s jobs can be ticked off' }]
    const kid = cleanKid(body.kid)
    const data = await everything(today)
    const item = kid && dayList(data, today, kid).find((i) => i.id === body.itemId)
    if (!item) return [404, { error: 'That isn’t on the list any more' }]
    if (body.done) {
        await database().execute({
            sql: 'INSERT INTO todo_done (day, kid, item_id, name, minutes, done_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING',
            args: [today, kid, item.id, item.name, item.minutes, new Date().toISOString()],
        })
    } else {
        await database().execute({ sql: 'DELETE FROM todo_done WHERE day = ? AND item_id = ?', args: [today, item.id] })
    }
    return [200, { ok: true }]
}

async function add(body, today) {
    const kid = cleanKid(body.kid)
    const name = cleanName(body.name)
    const day = isDay(body.day) ? body.day : null
    if (!kid) return [400, { error: 'Pick who it’s for' }]
    if (!name) return [400, { error: 'Type what needs doing' }]
    if (!day || day < today || day > addDays(today, DAYS_AHEAD)) return [400, { error: 'Pick today or a day coming up' }]
    const minutes = cleanMinutes(body.minutes)
    const days = body.days ? cleanDays(body.days) : null
    if (body.days && !days) return [400, { error: 'Pick at least one day for it to repeat on' }]
    const id = randomUUID()
    const now = new Date().toISOString()
    await database().batch([
        days
            ? { sql: 'INSERT INTO todo_routines (id, kid, name, minutes, days, starts, created) VALUES (?, ?, ?, ?, ?, ?, ?)', args: [id, kid, name, minutes, days, day, now] }
            : { sql: 'INSERT INTO todo_tasks (id, kid, day, name, minutes, created) VALUES (?, ?, ?, ?, ?, ?)', args: [id, kid, day, name, minutes, now] },
        remember(name, minutes, 1),
    ], 'write')
    return [201, { id }]
}

async function edit(body, today) {
    const found = await target(body, today)
    if (found.error) return [404, { error: found.error }]
    const name = cleanName(body.name)
    if (!name) return [400, { error: 'A job needs a name' }]
    const minutes = cleanMinutes(body.minutes)
    const { day, routine, task } = found
    const writes = [remember(name, minutes, 0)]
    if (task) {
        writes.push({ sql: 'UPDATE todo_tasks SET name = ?, minutes = ? WHERE id = ?', args: [name, minutes, task.id] })
    } else if (body.scope === 'day') {
        // Just this day: the routine steps aside for a one-day copy with the changes.
        const now = new Date().toISOString()
        writes.push(
            { sql: 'INSERT INTO todo_skips (routine_id, day) VALUES (?, ?) ON CONFLICT DO NOTHING', args: [routine.id, day] },
            { sql: 'INSERT INTO todo_tasks (id, kid, day, name, minutes, created) VALUES (?, ?, ?, ?, ?, ?)', args: [randomUUID(), Number(routine.kid), day, name, minutes, now] },
            { sql: 'DELETE FROM todo_done WHERE day = ? AND item_id = ?', args: [day, routine.id] },
        )
    } else {
        const days = body.days === undefined ? routine.days : cleanDays(body.days)
        if (!days) return [400, { error: 'Pick at least one day for it to repeat on' }]
        writes.push({ sql: 'UPDATE todo_routines SET name = ?, minutes = ?, days = ? WHERE id = ?', args: [name, minutes, days, routine.id] })
    }
    await database().batch(writes, 'write')
    return [200, { ok: true }]
}

async function remove(body, today) {
    const found = await target(body, today)
    if (found.error) return [200, { ok: true }] // already gone
    const { day, routine, task } = found
    if (task) {
        await database().batch([
            { sql: 'DELETE FROM todo_tasks WHERE id = ?', args: [task.id] },
            { sql: 'DELETE FROM todo_done WHERE item_id = ?', args: [task.id] },
        ], 'write')
    } else if (body.scope === 'day') {
        await database().batch([
            { sql: 'INSERT INTO todo_skips (routine_id, day) VALUES (?, ?) ON CONFLICT DO NOTHING', args: [routine.id, day] },
            { sql: 'DELETE FROM todo_done WHERE day = ? AND item_id = ?', args: [day, routine.id] },
        ], 'write')
    } else {
        // Stopped for good. What was already ticked off keeps its screen time.
        await database().batch([
            { sql: 'DELETE FROM todo_routines WHERE id = ?', args: [routine.id] },
            { sql: 'DELETE FROM todo_skips WHERE routine_id = ?', args: [routine.id] },
        ], 'write')
    }
    return [200, { ok: true }]
}

// Spending banked screen time, today, by the child (like ticking off): no more than is in the bank.
async function spend(body, today) {
    const kid = cleanKid(body.kid)
    const minutes = Math.round(Number(body.minutes) || 0)
    if (!kid || minutes <= 0) return [400, { error: 'Pick how much to use' }]
    const data = await everything(today)
    if (minutes > bankOf(data, kid, today).balance) return [400, { error: 'There isn’t that much in the bank' }]
    await database().execute({ sql: 'INSERT INTO todo_spent (id, kid, day, minutes, at) VALUES (?, ?, ?, ?, ?)', args: [randomUUID(), kid, today, minutes, new Date().toISOString()] })
    return [201, { ok: true }]
}

// Swapping banked minutes for pocket money, by the child: the minutes leave the bank at once, the
// money is owed until a parent marks it paid.
async function cashout(body, today) {
    const kid = cleanKid(body.kid)
    const minutes = Math.round(Number(body.minutes) || 0)
    if (!kid || minutes <= 0) return [400, { error: 'Pick how much to swap' }]
    const data = await everything(today)
    if (minutes > bankOf(data, kid, today).balance) return [400, { error: 'There isn’t that much in the bank' }]
    const cents = centsFor(minutes, data.centsPer30)
    await database().execute({ sql: 'INSERT INTO todo_cashouts (id, kid, day, minutes, cents, at) VALUES (?, ?, ?, ?, ?, ?)', args: [randomUUID(), kid, today, minutes, cents, new Date().toISOString()] })
    return [201, { ok: true }]
}

async function post(body, today, parent) {
    if (body.action === 'tick') return tick(body, today)
    if (body.action === 'spend') return spend(body, today)
    if (body.action === 'cashout') return cashout(body, today)
    if (body.action === 'uncashout') {
        await database().execute({ sql: 'DELETE FROM todo_cashouts WHERE id = ? AND day = ? AND paid_at IS NULL', args: [String(body.id), today] })
        return [200, { ok: true }]
    }
    if (body.action === 'unspend') {
        // Only today's, so a slip can be put right but the past stays as it was.
        await database().execute({ sql: 'DELETE FROM todo_spent WHERE id = ? AND day = ?', args: [String(body.id), today] })
        return [200, { ok: true }]
    }
    if (!parent) return [403, { error: 'Only parents can change the lists', code: 'parent' }]
    if (body.action === 'add') return add(body, today)
    if (body.action === 'edit') return edit(body, today)
    if (body.action === 'remove') return remove(body, today)
    if (body.action === 'unskip') {
        await database().execute({ sql: 'DELETE FROM todo_skips WHERE routine_id = ? AND day = ?', args: [String(body.id), String(body.day)] })
        return [200, { ok: true }]
    }
    if (body.action === 'paid') {
        await database().execute({ sql: 'UPDATE todo_cashouts SET paid_at = ? WHERE id = ? AND paid_at IS NULL', args: [new Date().toISOString(), String(body.id)] })
        return [200, { ok: true }]
    }
    if (body.action === 'rate') {
        const cents = Math.round(Number(body.centsPer30))
        if (!(cents >= 0 && cents <= 1000)) return [400, { error: 'Pick a rate between 0 and 10 € per 30 min' }]
        await database().execute({ sql: 'UPDATE todo_settings SET cents_per_30 = ? WHERE id = 1', args: [cents] })
        return [200, { ok: true }]
    }
    if (body.action === 'rename') {
        const kid = cleanKid(body.kid)
        const name = cleanName(body.name).slice(0, 24)
        if (!kid || !name) return [400, { error: 'Type a name' }]
        await database().execute({ sql: 'UPDATE todo_kids SET name = ? WHERE id = ?', args: [name, kid] })
        return [200, { ok: true }]
    }
    if (body.action === 'forget') {
        await database().execute({ sql: 'DELETE FROM todo_history WHERE key = ?', args: [keyOf(body.name)] })
        return [200, { ok: true }]
    }
    return [400, { error: 'Unknown action' }]
}

export default async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store')
    if (!kioskPaired(req)) return res.status(401).json({ error: 'Not paired', code: 'unpaired' })
    const today = dayOf()
    const parent = parentUnlocked(req)
    try {
        await schema()
        if (req.method === 'GET') {
            if (req.query.day !== undefined) {
                if (!isDay(req.query.day) || req.query.day >= today) return res.status(400).json({ error: 'Pick a day gone by' })
                return res.status(200).json(await archive(req.query.day))
            }
            const data = await everything(today)
            if (req.query.summary === undefined) return res.status(200).json({ ...data, parent })
            const lists = data.kids.map((k) => dayList(data, today, k.id))
            return res.status(200).json({ today, total: lists.flat().length, left: lists.flat().filter((i) => !i.done).length })
        }
        if (req.method === 'POST') {
            const [status, body] = await post(req.body || {}, today, parent)
            return res.status(status).json(body)
        }
        res.setHeader('Allow', 'GET, POST')
        return res.status(405).json({ error: 'Method not allowed' })
    } catch (err) {
        console.error('todo:', err.message)
        return res.status(500).json({ error: 'Couldn’t reach the database' })
    }
}
