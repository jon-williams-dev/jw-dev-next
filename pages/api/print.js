// Prints on a receipt printer plugged into the machine this server runs on (the shopping list, the kids’ to-dos): the
// hallway Pi, with its MUNBYN on USB. The list goes to the printer as ESC/POS (lib/escpos.js), so
// it needs no driver, just write access to the device (the user in the `lp` group).
//
// PRINTER_DEVICE says where the printer is (default /dev/usb/lp0). Where there isn't one, like on
// Vercel, GET says so and the page prints through the browser instead.
//
//   GET                                { printer: true | false }
//   POST { byAisle?, paper? }           prints the shopping list as it is now: { ok: true }
//   POST { what: 'todo', day, lists }   prints the kids' to-do lists as the page shows them, a slip
//                                       each: lists = [{ name, streak, items: [{ name, minutes, done }] }]
import { access, constants, writeFile } from 'fs/promises'
import { database } from '../../lib/db'
import { receiptBytes, todoBytes } from '../../lib/escpos'
import { kioskPaired } from '../../lib/kiosk_auth'
import { PAPERS, cleanQty, routeOrder } from '../../lib/shopping'
import { MAX_SCREEN_MINUTES, cleanMinutes, cleanName } from '../../lib/todo'

// The to-do lists as sent by the page, tidied: up to three children, 50 jobs each.
const cleanLists = (lists) => (Array.isArray(lists) ? lists : []).slice(0, 3).map((l) => ({
    name: cleanName(l?.name).slice(0, 24) || 'To-dos',
    streak: Math.max(0, Math.round(Number(l?.streak) || 0)),
    items: (Array.isArray(l?.items) ? l.items : []).slice(0, 50).map((i) => ({ name: cleanName(i?.name), minutes: cleanMinutes(i?.minutes), done: Boolean(i?.done) })).filter((i) => i.name),
}))

const DEVICE = process.env.PRINTER_DEVICE || '/dev/usb/lp0'

const hasPrinter = () => access(DEVICE, constants.W_OK).then(() => true, () => false)

export default async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store')
    if (!kioskPaired(req)) return res.status(401).json({ error: 'Not paired', code: 'unpaired' })
    if (req.method === 'GET') return res.status(200).json({ printer: await hasPrinter() })
    if (req.method !== 'POST') {
        res.setHeader('Allow', 'GET, POST')
        return res.status(405).json({ error: 'Method not allowed' })
    }
    if (!(await hasPrinter())) return res.status(404).json({ error: 'There’s no printer here' })
    try {
        if (req.body?.what === 'todo') {
            const lists = cleanLists(req.body.lists)
            if (!lists.length) return res.status(400).json({ error: 'Pick whose list to print' })
            await writeFile(DEVICE, todoBytes(lists, { day: cleanName(req.body.day), maxMinutes: MAX_SCREEN_MINUTES }))
            return res.status(200).json({ ok: true })
        }
        const [items, settings] = await database().batch([
            'SELECT id, name, category, added_at, qty FROM shopping_items ORDER BY added_at',
            'SELECT category_order FROM shopping_settings WHERE id = 1',
        ], 'read')
        const list = items.rows.map((r) => ({ id: r.id, name: r.name, category: r.category, addedAt: r.added_at, qty: cleanQty(r.qty) }))
        const order = routeOrder(settings.rows[0] ? JSON.parse(settings.rows[0].category_order) : [])
        const columns = (PAPERS[Number(req.body?.paper)] || PAPERS[80]).columns
        await writeFile(DEVICE, receiptBytes(list, order, { byAisle: req.body?.byAisle !== false, columns }))
        return res.status(200).json({ ok: true })
    } catch (err) {
        console.error('print:', err.message)
        return res.status(500).json({ error: 'The printer didn’t answer. Is it on, with paper in?' })
    }
}
