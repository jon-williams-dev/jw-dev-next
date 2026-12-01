// Saved projects for /jw-overlap, in Turso (hosted SQLite / libSQL) like /spr.
//
//   OVERLAP_KEY="some-long-random-string"   locks saving to that key (x-overlap-key header)
//
// Anyone can look; with OVERLAP_KEY set, only someone with the key can change anything (the page
// picks the key up once from /jw-overlap?key=... and remembers it). Without OVERLAP_KEY, anyone can.
// Either way the page keeps a copy in the browser for when it's offline.
//
// Everything is one JSON document ({ projects, currentId, activity }) with a version number. A save
// must name the version it was based on, so two devices can't silently overwrite each other: a stale
// save gets 409 and the latest copy back. Saves are also kept for 30 days, so any of them can be
// restored: one per 10 minutes of editing, the last save in each.
//
//   GET                            { data, version, updated, canEdit }  (data null before the first save)
//   GET ?history                   { versions: [{ id, updated, who, summary }] }, newest first
//   GET ?history=<id>              { data, updated, who }
//   PUT { data, version, who }     { version, updated }, or 409 { data, version, updated }
import { createHash, timingSafeEqual } from 'crypto'
import { database } from '../../lib/db'

// Run next to the database rather than Vercel's default US region.
export const config = { regions: ['fra1'] }

const MAX_BYTES = 900 * 1024
const KEEP_DAYS = 30
const SNAPSHOT_MINUTES = 10 // saves closer together than this replace the latest kept copy

const SCHEMA = [
    `CREATE TABLE IF NOT EXISTS overlap_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        data TEXT NOT NULL,
        version INTEGER NOT NULL,
        updated TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS overlap_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        data TEXT NOT NULL,
        updated TEXT NOT NULL,
        who TEXT NOT NULL DEFAULT '',
        summary TEXT NOT NULL DEFAULT ''
    )`,
]

let ready = null
const schema = () => (ready ??= database().batch(SCHEMA, 'write').catch((err) => { ready = null; throw err }))

const digest = (s) => createHash('sha256').update(String(s)).digest()

// Whether this request may save: anyone, unless OVERLAP_KEY is set.
function canEdit(req) {
    const key = process.env.OVERLAP_KEY
    if (!key) return true
    return timingSafeEqual(digest(req.headers['x-overlap-key'] || ''), digest(key))
}

async function current() {
    const { rows } = await database().execute('SELECT data, version, updated FROM overlap_state WHERE id = 1')
    const row = rows[0]
    return row ? { data: JSON.parse(row.data), version: Number(row.version), updated: row.updated } : { data: null, version: 0, updated: null }
}

const valid = (data) => data && typeof data === 'object' && Array.isArray(data.projects)
    && data.projects.every((p) => p && typeof p.id === 'string' && Array.isArray(p.items))

// "2 projects, 50 items", to tell the kept copies apart without loading them.
const summarise = (data) => {
    const items = data.projects.reduce((n, p) => n + p.items.length, 0)
    return `${data.projects.length} project${data.projects.length === 1 ? '' : 's'}, ${items} item${items === 1 ? '' : 's'}`
}

// Keeps this save in the history: a new copy if the last one is over SNAPSHOT_MINUTES old, else
// in place of it; and lets go of copies older than KEEP_DAYS.
async function keep(text, data, updated, who) {
    const db = database()
    const since = new Date(Date.parse(updated) - SNAPSHOT_MINUTES * 60 * 1000).toISOString()
    const { rows } = await db.execute({ sql: 'SELECT id FROM overlap_history WHERE updated > ? ORDER BY id DESC LIMIT 1', args: [since] })
    const args = [text, updated, who, summarise(data)]
    await db.batch([
        rows[0]
            ? { sql: 'UPDATE overlap_history SET data = ?, updated = ?, who = ?, summary = ? WHERE id = ?', args: [...args, rows[0].id] }
            : { sql: 'INSERT INTO overlap_history (data, updated, who, summary) VALUES (?, ?, ?, ?)', args },
        { sql: 'DELETE FROM overlap_history WHERE updated < ?', args: [new Date(Date.parse(updated) - KEEP_DAYS * 86400 * 1000).toISOString()] },
    ], 'write')
}

async function history(req, res) {
    const id = Number(req.query.history)
    if (id) {
        const { rows } = await database().execute({ sql: 'SELECT data, updated, who FROM overlap_history WHERE id = ?', args: [id] })
        if (!rows[0]) return res.status(404).json({ error: 'That copy is no longer kept' })
        return res.status(200).json({ data: JSON.parse(rows[0].data), updated: rows[0].updated, who: rows[0].who })
    }
    const { rows } = await database().execute('SELECT id, updated, who, summary FROM overlap_history ORDER BY id DESC')
    return res.status(200).json({ versions: rows.map((r) => ({ id: Number(r.id), updated: r.updated, who: r.who, summary: r.summary })) })
}

export default async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store')
    try {
        await schema()
        if (req.method === 'GET') {
            if ('history' in req.query) return history(req, res)
            return res.status(200).json({ ...(await current()), canEdit: canEdit(req) })
        }

        if (req.method === 'PUT') {
            if (!canEdit(req)) return res.status(401).json({ error: 'That key doesn’t unlock editing', code: 'unauthorised' })
            const { data, version, who } = req.body || {}
            if (!valid(data) || !Number.isInteger(version)) return res.status(400).json({ error: 'Expected { data: { projects }, version }' })
            const text = JSON.stringify(data)
            if (Buffer.byteLength(text) > MAX_BYTES) return res.status(413).json({ error: 'That’s too much to save in one go' })

            const updated = new Date().toISOString()
            // Inserts the first copy, or replaces the saved one only if it's still the version the
            // page started from.
            const result = await database().execute({
                sql: `INSERT INTO overlap_state (id, data, version, updated) VALUES (1, ?, 1, ?)
                      ON CONFLICT (id) DO UPDATE SET data = excluded.data, version = overlap_state.version + 1, updated = excluded.updated
                      WHERE overlap_state.version = ?`,
                args: [text, updated, version],
            })
            const latest = await current()
            if (!result.rowsAffected) return res.status(409).json({ error: 'Changed on another device', ...latest })
            await keep(text, data, updated, String(who || '').slice(0, 60)).catch((err) => console.error('overlap history:', err.message))
            return res.status(200).json({ version: latest.version, updated: latest.updated })
        }

        res.setHeader('Allow', 'GET, PUT')
        return res.status(405).json({ error: 'Method not allowed' })
    } catch (err) {
        console.error('overlap:', err.message)
        return res.status(500).json({ error: 'Couldn’t reach the database' })
    }
}
