// The Roborock vacuum, from the Stauperle 13 kiosk: what it's doing, and start / pause / home.
//
// Runs scripts/roborock_start.py (python-roborock), so it only works where that's set up: the Pi.
// See the top of the script for the one-time setup. ROBOROCK_PYTHON points at the Python that
// has python-roborock installed (defaults to the project's .venv-roborock). ROBOROCK_ROUTINE names
// the Roborock app routine to run instead of the default full clean.
//
//   GET                                    status (see the script), kept STATUS_TTL_MS
//   GET ?history=1                         the recent cleans and all-time totals, kept HISTORY_TTL_MS
//   POST { action: 'start' | 'pause' | 'home' }   (no body: start)
//
// Needs the kiosk key (x-kiosk-key header), like the calendar.
import { execFile } from 'child_process'
import path from 'path'
import { kioskPaired } from '../../lib/kiosk_auth'

const TIMEOUT_MS = 60 * 1000
const STATUS_TTL_MS = 20 * 1000 // each reading starts Python and connects to Roborock: not every poll
const HISTORY_TTL_MS = 30 * 60 * 1000 // a request per clean: now and then is plenty

// Paths put together at run time, where the build can't see them: given a path it can work out,
// the build follows it to bundle what's there, and the venv's python is a link out of the project
// (to the system's), which stops the build altogether.
const local = (...parts) => [process.cwd(), ...parts].join(path.sep)
const python = () => process.env.ROBOROCK_PYTHON || local('.venv-roborock', 'bin', 'python')
const script = () => local('scripts', 'roborock_start.py')

const FAILED = { history: 'Could not load the cleaning history', start: 'Could not start the vacuum', pause: 'Could not pause the vacuum', home: 'Could not send it home', status: 'Could not reach the vacuum' }

function run(command) {
  return new Promise((resolve) => {
    execFile(python(), ['-I', script(), command], { timeout: TIMEOUT_MS }, (err, stdout) => {
      try {
        resolve(JSON.parse(stdout.trim().split('\n').pop()))
      } catch {
        resolve({ ok: false, setup: err?.code === 'ENOENT', error: err?.code === 'ENOENT' ? 'Roborock is not set up on this machine' : err?.killed ? 'Timed out' : FAILED[command] })
      }
    })
  })
}

// One reading at a time, shared by everyone asking.
let latest = null // { at, value }
let reading = null
function status(fresh) {
  if (!fresh && latest && Date.now() - latest.at < STATUS_TTL_MS) return latest.value
  reading ||= run('status').then((value) => {
    latest = { at: Date.now(), value: { ...value, at: new Date().toISOString() } }
    // A clean newer than the history knows about: fetch the history again next time.
    const newest = history?.value?.cleans?.[0]?.begin || 0
    if (value.lastClean?.begin > newest) history = null
    return latest.value
  }).finally(() => { reading = null })
  return reading
}

let history = null // { at, value }
let historyReading = null
function cleaningHistory() {
  if (history && Date.now() - history.at < HISTORY_TTL_MS) return history.value
  historyReading ||= run('history').then((value) => {
    // A failed read is kept only briefly, so the next visit tries again.
    history = { at: value.ok ? Date.now() : Date.now() - HISTORY_TTL_MS + 60 * 1000, value }
    return value
  }).finally(() => { historyReading = null })
  return historyReading
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store')
  if (!kioskPaired(req)) {
    return res.status(401).json({ error: 'Not paired', code: 'unpaired' })
  }
  if (req.method === 'GET' && req.query.history !== undefined) {
    const value = await cleaningHistory()
    return res.status(value.ok ? 200 : value.setup ? 404 : 502).json(value)
  }
  if (req.method === 'GET') {
    const value = await status(req.query.fresh !== undefined)
    return res.status(value.ok ? 200 : value.setup ? 404 : 502).json(value)
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST')
    return res.status(405).json({ error: 'Method not allowed' })
  }

  const action = ['pause', 'home'].includes(req.body?.action) ? req.body.action : 'start'
  const result = await run(action)
  latest = null // what it's doing has changed
  if (action === 'start') history = null // a new clean on the way
  res.status(result.ok ? 200 : 502).json(result.ok ? { name: result.name } : { error: result.error })
}
