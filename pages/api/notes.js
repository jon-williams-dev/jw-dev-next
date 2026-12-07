// The family message board for /stauperle13: notes written on a phone and drawings made on the
// hallway screen (or a phone). A note stays until someone ticks it off, or until the day it was
// left for has passed.
//
// Every request needs the kiosk key (x-kiosk-key); anyone with it can leave or clear a note.
//
//   GET  ?summary=1                       { today, notes }   without the drawings, for the home screen
//   GET                                   { today, notes }   notes: [{ id, text, image, from, until, at }]
//   POST { action: 'add', text?, image?, from?, until? }   image a PNG data URL; until 'YYYY-MM-DD'
//   POST { action: 'done', id }           ticked off
//   POST { action: 'undo', id }           put back
import { randomUUID } from 'crypto'
import { database } from '../../lib/db'
import { kioskPaired } from '../../lib/kiosk_auth'
import { dayOf, isDay } from '../../lib/todo'

export const config = { regions: ['fra1'], api: { bodyParser: { sizeLimit: '1mb' } } }

const MAX_TEXT = 280
const MAX_IMAGE = 700 * 1024 // characters of data URL
const SHOWN = 30
const SCHEMA = `CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY,
    text TEXT,
    image TEXT,
    author TEXT,
    until TEXT,
    created TEXT NOT NULL,
    done_at TEXT
)`

let ready = null
const schema = () => (ready ??= database().execute(SCHEMA).catch((err) => { ready = null; throw err }))

const clean = (s, max) => String(s ?? '').replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max)

export default async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store')
    if (!kioskPaired(req)) return res.status(401).json({ error: 'Not paired', code: 'unpaired' })
    const today = dayOf()
    try {
        await schema()
        if (req.method === 'GET') {
            const summary = req.query.summary !== undefined
            const rows = (await database().execute({
                sql: `SELECT id, text, ${summary ? 'image IS NOT NULL AS image' : 'image'}, author, until, created FROM notes
                      WHERE done_at IS NULL AND (until IS NULL OR until >= ?) ORDER BY created DESC LIMIT ?`,
                args: [today, SHOWN],
            })).rows
            const notes = rows.map((r) => ({ id: r.id, text: r.text || '', image: summary ? Boolean(r.image) : r.image || null, from: r.author || '', until: r.until || null, at: r.created }))
            return res.status(200).json({ today, notes })
        }
        if (req.method === 'POST') {
            const body = req.body || {}
            if (body.action === 'add') {
                const text = clean(body.text, MAX_TEXT)
                const image = typeof body.image === 'string' && body.image.startsWith('data:image/png;base64,') && body.image.length <= MAX_IMAGE ? body.image : null
                if (body.image && !image) return res.status(400).json({ error: 'That drawing is too big to keep' })
                if (!text && !image) return res.status(400).json({ error: 'Write something or draw something' })
                const until = isDay(body.until) && body.until >= today ? body.until : null
                const id = randomUUID()
                await database().execute({
                    sql: 'INSERT INTO notes (id, text, image, author, until, created) VALUES (?, ?, ?, ?, ?, ?)',
                    args: [id, text || null, image, clean(body.from, 24) || null, until, new Date().toISOString()],
                })
                return res.status(201).json({ id })
            }
            if (body.action === 'done' || body.action === 'undo') {
                await database().execute({ sql: 'UPDATE notes SET done_at = ? WHERE id = ?', args: [body.action === 'done' ? new Date().toISOString() : null, String(body.id)] })
                return res.status(200).json({ ok: true })
            }
            return res.status(400).json({ error: 'Unknown action' })
        }
        res.setHeader('Allow', 'GET, POST')
        return res.status(405).json({ error: 'Method not allowed' })
    } catch (err) {
        console.error('notes:', err.message)
        return res.status(500).json({ error: 'Couldn’t reach the database' })
    }
}
