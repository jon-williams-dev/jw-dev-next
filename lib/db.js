// Shared Turso (hosted SQLite / libSQL) client for /spr, /jw-overlap, the shopping list and the
// VARTA readings pushed from home.
//
//   JW_DATABASE_URL="libsql://….turso.io"   the one database everything lives in
//   JW_DATABASE_TOKEN="..."                 a token for it
//
// Vercel's Turso integration sets TURSO_DATABASE_URL and TURSO_AUTH_TOKEN itself, and gives every
// deployment a brand-new empty database (dpl-…), so all data vanished on each deploy. The JW_
// names are ours alone; the TURSO_ ones are only a fallback.
//
// Without either URL, development uses a local SQLite file (.data/spr.db). Production
// refuses anything but a hosted database: a file or :memory: database on Vercel lives only as
// long as one server instance, so everything saved would quietly vanish.
//
// The first time a database is used it gets a birth certificate (db_meta): when, and from which
// deployment. /api/db-status shows it, so a database that's been emptied or swapped shows up
// as one born recently.

import { createClient } from '@libsql/client'
import { mkdirSync } from 'fs'

let db = null
let born = null

const databaseUrl = () => process.env.JW_DATABASE_URL || process.env.TURSO_DATABASE_URL

const HOSTED = /^(libsql|https|wss):\/\//

export function database() {
  if (db) return db
  let url = databaseUrl()
  if (!url) {
    if (process.env.NODE_ENV === 'production') throw new Error('JW_DATABASE_URL is not set')
    mkdirSync('.data', { recursive: true })
    url = 'file:.data/spr.db'
  }
  if (process.env.NODE_ENV === 'production' && !HOSTED.test(url)) {
    throw new Error('The database URL must be a hosted database (libsql://…), not a file')
  }
  db = createClient({ url, authToken: process.env.JW_DATABASE_URL ? process.env.JW_DATABASE_TOKEN : process.env.TURSO_AUTH_TOKEN })
  born = db.batch([
    `CREATE TABLE IF NOT EXISTS db_meta (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      created TEXT NOT NULL,
      commit_sha TEXT,
      deployment TEXT
    )`,
    {
      sql: 'INSERT INTO db_meta (id, created, commit_sha, deployment) VALUES (1, ?, ?, ?) ON CONFLICT (id) DO NOTHING',
      args: [new Date().toISOString(), process.env.VERCEL_GIT_COMMIT_SHA || null, process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_URL || null],
    },
  ], 'write').catch((err) => console.error('db_meta:', err.message))
  return db
}

// Resolves once the birth certificate is written (or found).
export function databaseBorn() {
  database()
  return born
}

// Where the database is (never the token), for /api/db-status.
export function databaseHost() {
  const url = databaseUrl() || 'file:.data/spr.db'
  try {
    const u = new URL(url)
    return u.protocol === 'file:' ? url : `${u.protocol}//${u.host}`
  } catch {
    return url.split('?')[0]
  }
}
