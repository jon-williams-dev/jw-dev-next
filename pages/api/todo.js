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
//   GET                                 { today, parent, kids, routines, tasks, skips, done, history }
//   POST { action: 'tick', day, kid, itemId, done }                 anyone (today only)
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
import { DAYS_AHEAD, KIDS, KID_COLOURS, addDays, cleanDays, cleanKid, cleanMinutes, cleanName, dayList, dayOf, isDay, keyOf } from '../../lib/todo'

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
    const [kids, routines, tasks, skips, done, history] = await database().batch([
        'SELECT id, name FROM todo_kids ORDER BY id',
        'SELECT id, kid, name, minutes, days, starts FROM todo_routines ORDER BY created',
        { sql: 'SELECT id, kid, day, name, minutes FROM todo_tasks WHERE day BETWEEN ? AND ? ORDER BY created', args: [from, to] },
        { sql: 'SELECT routine_id, day FROM todo_skips WHERE day BETWEEN ? AND ?', args: [from, to] },
        { sql: 'SELECT day, kid, item_id, minutes FROM todo_done WHERE day BETWEEN ? AND ?', args: [from, to] },
        'SELECT name, minutes, count FROM todo_history ORDER BY count DESC, last_added DESC LIMIT 60',
    ], 'read')
    return {
        today,
        kids: kids.rows.map((r) => ({ id: Number(r.id), name: r.name, colour: KID_COLOURS[(Number(r.id) - 1) % KID_COLOURS.length] })),
        routines: routines.rows.map((r) => ({ id: r.id, kid: Number(r.kid), name: r.name, minutes: Number(r.minutes), days: r.days, starts: r.starts })),
        tasks: tasks.rows.map((r) => ({ id: r.id, kid: Number(r.kid), day: r.day, name: r.name, minutes: Number(r.minutes) })),
        skips: skips.rows.map((r) => ({ routineId: r.routine_id, day: r.day })),
        done: done.rows.map((r) => ({ day: r.day, kid: Number(r.kid), itemId: r.item_id, minutes: Number(r.minutes) })),
        history: history.rows.map((r) => ({ name: r.name, minutes: Number(r.minutes), count: Number(r.count) })),
    }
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

async function post(body, today, parent) {
    if (body.action === 'tick') return tick(body, today)
    if (!parent) return [403, { error: 'Only parents can change the lists', code: 'parent' }]
    if (body.action === 'add') return add(body, today)
    if (body.action === 'edit') return edit(body, today)
    if (body.action === 'remove') return remove(body, today)
    if (body.action === 'unskip') {
        await database().execute({ sql: 'DELETE FROM todo_skips WHERE routine_id = ? AND day = ?', args: [String(body.id), String(body.day)] })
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
