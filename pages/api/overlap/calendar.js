// The /jw-overlap jobs as a calendar to subscribe to (Google, Apple, Outlook): one all-day event per
// job, from its start date to its end date, both included, as the page shows them.
//
//   GET /api/overlap/calendar                  every project's open jobs
//   GET /api/overlap/calendar?owner=Jonny      just Jonny's (and the jobs he shares)
//   GET /api/overlap/calendar?done=1           finished jobs too
//
// Calendar apps fetch it again every few hours (Google only about once a day), so it trails the page.
import { database } from '../../../lib/db'
import { calendarFeed } from '../../../lib/overlap'

export const config = { regions: ['fra1'] }

export default async function handler(req, res) {
    if (req.method !== 'GET') {
        res.setHeader('Allow', 'GET')
        return res.status(405).end()
    }
    try {
        const { rows } = await database().execute('SELECT data FROM overlap_state WHERE id = 1').catch(() => ({ rows: [] }))
        const data = rows[0] ? JSON.parse(rows[0].data) : { projects: [] }
        const origin = `https://${req.headers['x-forwarded-host'] || req.headers.host}`
        const owner = String(req.query.owner || '').trim()
        const ics = calendarFeed(data.projects, { owner, done: req.query.done === '1', origin, now: new Date() })
        res.setHeader('Content-Type', 'text/calendar; charset=utf-8')
        res.setHeader('Content-Disposition', `inline; filename="jw-overlap${owner ? `-${owner.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : ''}.ics"`)
        res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=600') // ten minutes at the edge
        return res.status(200).send(ics)
    } catch (err) {
        console.error('overlap calendar:', err.message)
        return res.status(500).send('Couldn’t reach the database')
    }
}
