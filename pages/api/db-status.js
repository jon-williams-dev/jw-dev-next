// Is the database the one it's always been? When it was first used (db_meta), from which
// deployment, where it is, and how much is in each table. Behind the family key, sent as
// x-kiosk-key or once as ?key=… from a browser.
//
//   GET /api/db-status?key=…
import { database, databaseBorn, databaseHost } from '../../lib/db'

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  const key = process.env.STAUPERLE_KEY
  const given = req.headers['x-kiosk-key'] || req.query.key
  if (key ? given !== key : process.env.NODE_ENV === 'production') return res.status(401).json({ error: 'Not paired' })
  try {
    await databaseBorn()
    const db = database()
    const meta = (await db.execute('SELECT created, commit_sha, deployment FROM db_meta WHERE id = 1')).rows[0]
    const names = (await db.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")).rows.map((r) => r.name)
    const counts = names.length ? await db.batch(names.map((n) => `SELECT COUNT(*) AS n FROM "${n.replace(/"/g, '')}"`), 'read') : []
    return res.status(200).json({
      host: databaseHost(),
      born: meta ? { at: meta.created, commit: meta.commit_sha, deployment: meta.deployment } : null,
      now: { at: new Date().toISOString(), commit: process.env.VERCEL_GIT_COMMIT_SHA || null, region: process.env.VERCEL_REGION || null },
      tables: Object.fromEntries(names.map((n, i) => [n, Number(counts[i].rows[0].n)])),
    })
  } catch (err) {
    return res.status(500).json({ error: err.message, host: databaseHost() })
  }
}
