// The family shopping list for /stauperle13/should/shopping, in Turso (hosted SQLite / libSQL) like
// /spr. One list for everyone, so every device sees the same items.
//
// It's the family's, so like the calendar every request needs the kiosk key (x-kiosk-key header,
// STAUPERLE_KEY); development without a key is open.
//
// Three tables: the items on the list now; every item ever added, by name, with its last category
// and how often it's been added (for suggestions, kept after an item is bought or removed); and the
// family's route through the shop (the order of the categories). Names are matched ignoring case and
// the spaces around them, so the list never has the same thing twice.
//
//   GET                                     { items, history, order }
//   POST   { name, category?, qty? }        add (category from history, else Other; 1 of it):
//                                           { item }, or 409 { code: 'duplicate', item }
//   POST   { name, category, id, addedAt,   put back one just bought or removed (Undo), as it was
//            qty, restore: true }
//   PATCH  { id, name?, category?, qty? }   change one, and remember its category for next time
//   DELETE ?id=…                            take one off (bought or removed): { item }
//   DELETE ?history=<name>                  forget a name from the history
//   PUT    { order }                        save the route through the shop
import { randomUUID } from 'crypto'
import { database } from '../../lib/db'
import { kioskPaired } from '../../lib/kiosk_auth'
import { cleanCategory, cleanName, cleanQty, keyOf, routeOrder } from '../../lib/shopping'

export const config = { regions: ['fra1'] }

const SCHEMA = [
    `CREATE TABLE IF NOT EXISTS shopping_items (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        key TEXT NOT NULL UNIQUE,
        category TEXT NOT NULL,
        added_at TEXT NOT NULL,
        qty INTEGER NOT NULL DEFAULT 1
    )`,
    `CREATE TABLE IF NOT EXISTS shopping_history (
        key TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        count INTEGER NOT NULL DEFAULT 0,
        last_added TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS shopping_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        category_order TEXT NOT NULL
    )`,
]

// Lists from before quantities get the column, every item 1 of it. Another server instance may add
// it at the same moment, which is fine.
async function addQty() {
    const columns = (await database().execute('PRAGMA table_info(shopping_items)')).rows.map((r) => r.name)
    if (columns.includes('qty')) return
    await database().execute('ALTER TABLE shopping_items ADD COLUMN qty INTEGER NOT NULL DEFAULT 1')
        .catch((err) => { if (!/duplicate column/i.test(err.message)) throw err })
}

let ready = null
const schema = () => (ready ??= database().batch(SCHEMA, 'write').then(addQty).catch((err) => { ready = null; throw err }))

const item = (r) => ({ id: r.id, name: r.name, category: r.category, addedAt: r.added_at, qty: cleanQty(r.qty) })
const DATE = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/

async function everything() {
    const [items, history, settings] = await database().batch([
        'SELECT id, name, category, added_at, qty FROM shopping_items ORDER BY added_at',
        'SELECT key, name, category, count, last_added FROM shopping_history ORDER BY name',
        'SELECT category_order FROM shopping_settings WHERE id = 1',
    ], 'read')
    return {
        items: items.rows.map(item),
        history: history.rows.map((r) => ({ key: r.key, name: r.name, category: r.category, count: Number(r.count), lastAdded: r.last_added })),
        order: routeOrder(settings.rows[0] ? JSON.parse(settings.rows[0].category_order) : []),
    }
}

const byKey = async (key) => (await database().execute({ sql: 'SELECT id, name, category, added_at, qty FROM shopping_items WHERE key = ?', args: [key] })).rows[0]
const byId = async (id) => (await database().execute({ sql: 'SELECT id, name, category, added_at, qty FROM shopping_items WHERE id = ?', args: [String(id)] })).rows[0]

// Remembers a name with its category; `times` more adds (0 when only the category changed).
const remember = (name, category, at, times) => ({
    sql: `INSERT INTO shopping_history (key, name, category, count, last_added) VALUES (?, ?, ?, ?, ?)
          ON CONFLICT (key) DO UPDATE SET name = excluded.name, category = excluded.category,
            count = shopping_history.count + ?, last_added = CASE WHEN ? > 0 THEN excluded.last_added ELSE shopping_history.last_added END`,
    args: [keyOf(name), name, category, Math.max(times, 1), at, times, times],
})

async function add(req, res) {
    const { restore } = req.body || {}
    const typed = cleanName(req.body?.name)
    if (!typed) return res.status(400).json({ error: 'Type what to add' })
    const key = keyOf(typed)
    const existing = await byKey(key)
    if (existing) return res.status(409).json({ code: 'duplicate', error: `${existing.name} is already on the list`, item: item(existing) })

    // Something added before keeps the way it was written then ("milk" brings back "Milk").
    const saved = (await database().execute({ sql: 'SELECT name, category FROM shopping_history WHERE key = ?', args: [key] })).rows[0]
    const name = restore || !saved ? typed : saved.name
    const category = req.body?.category ? cleanCategory(req.body.category) : cleanCategory(saved?.category)
    const now = new Date().toISOString()
    const id = restore && typeof req.body.id === 'string' ? req.body.id.slice(0, 64) : randomUUID()
    const addedAt = restore && DATE.test(req.body.addedAt || '') ? req.body.addedAt : now
    const qty = cleanQty(req.body?.qty)
    // The key is unique, so two devices adding the same thing at once still make one.
    const [inserted] = await database().batch([
        { sql: 'INSERT INTO shopping_items (id, name, key, category, added_at, qty) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING', args: [id, name, key, category, addedAt, qty] },
        remember(name, category, now, restore ? 0 : 1),
    ], 'write')
    if (!inserted.rowsAffected) {
        const other = await byKey(key)
        return res.status(409).json({ code: 'duplicate', error: `${name} is already on the list`, item: other && item(other) })
    }
    return res.status(201).json({ item: { id, name, category, addedAt, qty } })
}

async function change(req, res) {
    const found = await byId(req.body?.id)
    if (!found) return res.status(404).json({ error: 'That item isn’t on the list any more' })
    const name = req.body.name === undefined ? found.name : cleanName(req.body.name)
    if (!name) return res.status(400).json({ error: 'An item needs a name' })
    const category = req.body.category === undefined ? found.category : cleanCategory(req.body.category)
    const qty = req.body.qty === undefined ? cleanQty(found.qty) : cleanQty(req.body.qty)
    const key = keyOf(name)
    const clash = await byKey(key)
    if (clash && clash.id !== found.id) return res.status(409).json({ code: 'duplicate', error: `${clash.name} is already on the list`, item: item(clash) })
    await database().batch([
        { sql: 'UPDATE shopping_items SET name = ?, key = ?, category = ?, qty = ? WHERE id = ?', args: [name, key, category, qty, found.id] },
        remember(name, category, new Date().toISOString(), 0),
    ], 'write')
    return res.status(200).json({ item: { id: found.id, name, category, addedAt: found.added_at, qty } })
}

async function remove(req, res) {
    if (req.query.history !== undefined) {
        await database().execute({ sql: 'DELETE FROM shopping_history WHERE key = ?', args: [keyOf(req.query.history)] })
        return res.status(200).json({ ok: true })
    }
    const found = await byId(req.query.id)
    if (!found) return res.status(200).json({ item: null }) // already gone, e.g. bought on another device
    await database().execute({ sql: 'DELETE FROM shopping_items WHERE id = ?', args: [found.id] })
    return res.status(200).json({ item: item(found) })
}

async function saveOrder(req, res) {
    const order = routeOrder(req.body?.order)
    await database().execute({
        sql: `INSERT INTO shopping_settings (id, category_order) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET category_order = excluded.category_order`,
        args: [JSON.stringify(order)],
    })
    return res.status(200).json({ order })
}

export default async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store')
    if (!kioskPaired(req)) return res.status(401).json({ error: 'Not paired', code: 'unpaired' })
    try {
        await schema()
        if (req.method === 'GET') return res.status(200).json(await everything())
        if (req.method === 'POST') return await add(req, res)
        if (req.method === 'PATCH') return await change(req, res)
        if (req.method === 'DELETE') return await remove(req, res)
        if (req.method === 'PUT') return await saveOrder(req, res)
        res.setHeader('Allow', 'GET, POST, PATCH, DELETE, PUT')
        return res.status(405).json({ error: 'Method not allowed' })
    } catch (err) {
        console.error('shopping:', err.message)
        return res.status(500).json({ error: 'Couldn’t reach the database' })
    }
}
