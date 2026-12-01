// JW Overlap Chart (/jw-overlap): projects of items drawn as circles on one date line.
// Plain data and pure functions, so the page stays about the drawing and the forms.
//
// Dates are YYYY-MM-DD strings, treated as points in time at midnight UTC: an item from
// 1 to 11 June spans 10 days, and its circle runs from the 1 June tick to the 11 June tick.

export const PROJECT_STATUSES = ['Planned', 'Active', 'On hold', 'Completed', 'Cancelled']
export const ITEM_STATES = ['Pending', 'In progress', 'Blocked', 'Done', 'Cancelled']
export const PRIORITIES = ['Low', 'Medium', 'High', 'Critical']

// How demanding a job is overall (time, difficulty, know-how, sheer graft), not how long it runs:
// a quick job that needs an electrician is Hard. Weighted so the overview can add up workloads;
// a job nobody has rated yet counts as Moderate.
export const EFFORTS = ['Trivial', 'Easy', 'Moderate', 'Hard', 'Very hard']
export const EFFORT_WEIGHTS = { Trivial: 1, Easy: 2, Moderate: 3, Hard: 5, 'Very hard': 8 }
export const EFFORT_HINTS = {
    Trivial: 'Anyone can do it without thinking',
    Easy: 'A bit of time or care',
    Moderate: 'Real work: a day, or a tricky hour',
    Hard: 'Days of work, or needs skill or knowledge most people don’t have',
    'Very hard': 'Big, specialist or exhausting',
}
export const effortWeight = (item) => EFFORT_WEIGHTS[item.effort] ?? EFFORT_WEIGHTS.Moderate
export const COLOURS = ['#2f6fed', '#e8590c', '#2b8a3e', '#c2255c', '#7048e8', '#0c8599', '#e67700', '#495057']

// An item's colour comes from its priority (tags are for categories), and turns grey once it's Done.
export const PRIORITY_COLOURS = { Low: '#2b8a3e', Medium: '#2f6fed', High: '#e67700', Critical: '#c92a2a' }
export const DONE_COLOUR = '#98a2b3'
export const coloured = (project) => project && {
    ...project,
    items: project.items.map((i) => ({ ...i, colour: i.state === 'Done' ? DONE_COLOUR : PRIORITY_COLOURS[i.priority] || PRIORITY_COLOURS.Medium })),
}

const DAY_MS = 864e5
const DATE = /^\d{4}-\d{2}-\d{2}$/

// ── dates ────────────────────────────────────────────────────────────────────

export const isDate = (s) => DATE.test(s || '') && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
export const toMs = (s) => Date.parse(`${s}T00:00:00Z`)
export const fromMs = (ms) => new Date(ms).toISOString().slice(0, 10)
export const addDays = (s, n) => fromMs(toMs(s) + n * DAY_MS)
export const daysBetween = (a, b) => Math.round((toMs(b) - toMs(a)) / DAY_MS)

const fmt = (s, options) => new Date(toMs(s)).toLocaleDateString('en-GB', { timeZone: 'UTC', ...options })
export const fmtDate = (s) => fmt(s, { day: 'numeric', month: 'short', year: 'numeric' })
export const fmtShort = (s) => fmt(s, { day: 'numeric', month: 'short' })
export const fmtMonth = (s) => fmt(s, { month: 'short', year: 'numeric' })

// "1 Jun – 11 Jun 2026", with the year only once when both dates share it.
export function fmtRange(a, b) {
    return a.slice(0, 4) === b.slice(0, 4) ? `${fmtShort(a)} – ${fmtDate(b)}` : `${fmtDate(a)} – ${fmtDate(b)}`
}

export const fmtDuration = (a, b) => {
    const n = daysBetween(a, b)
    return `${n} day${n === 1 ? '' : 's'}`
}

// ── fields ───────────────────────────────────────────────────────────────────

export const parseTags = (text) => [...new Set(String(text || '').split(',').map((t) => t.trim()).filter(Boolean))]

const newId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`)

export function blankProject(today) {
    return {
        id: newId(), name: '', key: '', description: '', start: today, end: addDays(today, 28), owner: '',
        status: 'Planned', progress: 0, priority: 'Medium', tags: [], notes: '', links: [], items: [],
    }
}

export function blankItem(project) {
    const used = new Set(project.items.map((i) => i.colour))
    const end = addDays(project.start, Math.min(7, daysBetween(project.start, project.end)))
    return {
        id: newId(), name: '', description: '', start: project.start, end, owner: '', effort: '',
        state: 'Pending', colour: COLOURS.find((c) => !used.has(c)) || COLOURS[project.items.length % COLOURS.length],
        progress: 0, priority: 'Medium', tags: [], notes: '', links: [], dependsOn: [],
    }
}

// ── references ───────────────────────────────────────────────────────────────

// Each item has a reference like STA-12 to mention in the chat: the project's short name (its `key`,
// or worked out from its name) and a number that stays with the item and is never reused.

// "Kitchen makeover (sample)" -> KM, "Stauperle13" -> STA.
export function shortName(name) {
    const words = String(name || '').replace(/\(.*?\)/g, '').match(/[\p{L}\d]+/gu) || []
    const letters = words.length > 1 ? words.map((w) => w[0]).join('') : (words[0] || '').slice(0, 3)
    return letters.toUpperCase().slice(0, 4) || 'IT'
}

export const cleanKey = (text) => String(text || '').toUpperCase().replace(/[^\p{L}\d]/gu, '').slice(0, 6)
export const projectKey = (project) => project.key || shortName(project.name)
export const ticket = (project, item) => (item.number ? `${projectKey(project)}-${item.number}` : '')

// Numbers the items saved before references existed, in date order, so every device works out the
// same numbers until the next save keeps them. `nextNumber` is the one the next new item gets.
export function numbered(project) {
    if (!project) return project
    const missing = byStart(project.items.filter((i) => !i.number))
    let next = Math.max(project.nextNumber || 1, ...project.items.map((i) => (i.number || 0) + 1))
    if (!missing.length && project.nextNumber === next) return project
    const numbers = new Map(missing.map((i) => [i.id, next++]))
    return { ...project, nextNumber: next, items: project.items.map((i) => (numbers.has(i.id) ? { ...i, number: numbers.get(i.id) } : i)) }
}

// ── progress ─────────────────────────────────────────────────────────────────

// A project's progress, from its items: their progress averaged by duration, so a 10-day job
// counts five times a 2-day one. Cancelled items don't count.
export function projectProgress(project) {
    const live = project.items.filter((i) => i.state !== 'Cancelled')
    const days = live.reduce((sum, i) => sum + daysBetween(i.start, i.end), 0)
    if (!days) return 0
    return Math.round(live.reduce((sum, i) => sum + i.progress * daysBetween(i.start, i.end), 0) / days)
}

// An item's state and progress follow each other: Done is 100% and Pending is 0%, and the other way
// round 100% is Done and anything started is In progress. Blocked and Cancelled stay as chosen.
export function withState(item, state) {
    const progress = state === 'Done' ? 100 : state === 'Pending' ? 0 : item.progress
    return { ...item, state, progress }
}

// How far through its dates an item is at the start of `today` (on day 28 of 39, the list's count,
// 27 days have gone: 69%), rounded to the slider's 5% steps: the progress it would have if the work
// kept pace with the time. Never 100%, since that would mark it Done: only a person can say that.
export function timeProgress(item, today) {
    const total = daysBetween(item.start, item.end)
    const gone = Math.min(Math.max(daysBetween(item.start, today), 0), total)
    const day = Math.min(gone + 1, total)
    return { day: toMs(today) < toMs(item.start) ? 0 : day, total, progress: Math.min(Math.round((gone / total) * 20) * 5, 95) }
}

// The project with each In progress item's progress following its dates, unless someone has set
// it by hand (manualProgress, from moving the slider).
export const followsDates = (item) => item.state === 'In progress' && !item.manualProgress
export const paced = (project, today) => project && {
    ...project,
    items: project.items.map((i) => (followsDates(i) ? { ...i, progress: timeProgress(i, today).progress } : i)),
}

export function withProgress(item, progress) {
    let state = item.state
    if (state !== 'Cancelled' && progress === 100) state = 'Done'
    else if (state === 'Done' || (state === 'Pending' && progress > 0)) state = 'In progress'
    else if (state === 'In progress' && progress === 0) state = 'Pending'
    return { ...item, progress, state }
}

// ── validation ───────────────────────────────────────────────────────────────
// Each returns { field: message } for the form; empty when everything is fine.

function common(v) {
    const errors = linkErrors(v)
    if (!v.name?.trim()) errors.name = 'Give it a name.'
    if (!isDate(v.start)) errors.start = 'Pick a start date.'
    if (!isDate(v.end)) errors.end = 'Pick an end date.'
    else if (isDate(v.start) && toMs(v.end) <= toMs(v.start)) errors.end = 'The end date must be after the start date.'
    const p = Number(v.progress)
    if (!Number.isFinite(p) || p < 0 || p > 100) errors.progress = 'Progress is a percentage from 0 to 100.'
    return errors
}

export function validateProject(project) {
    const errors = common(project)
    if (errors.start || errors.end) return errors
    const outside = project.items.filter((i) => toMs(i.start) < toMs(project.start) || toMs(i.end) > toMs(project.end))
    if (outside.length) {
        const names = outside.map((i) => `${i.name} (${fmtRange(i.start, i.end)})`).join(', ')
        errors.dates = `These dates would leave ${outside.length === 1 ? 'an item' : `${outside.length} items`} outside the project: ${names}. Move or shorten ${outside.length === 1 ? 'it' : 'them'} first, or widen the project.`
    }
    return errors
}

export function validateItem(item, project) {
    const errors = common(item)
    if (item.dependsOn.includes(item.id)) errors.dependsOn = 'An item can’t depend on itself.'
    else if (dependencyCycle(item, project)) errors.dependsOn = 'That would make the dependencies go round in a circle.'
    return errors
}

// ── links ──────────────────────────────────────────────────────────────────────

// What was typed, as a full address: "example.com/x" gets https:// in front.
export const fullUrl = (text) => {
    const t = String(text || '').trim()
    return !t || /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`
}

// Strict on purpose: browsers will happily turn "not a link" into a URL.
const isWebUrl = (url) => {
    if (/\s/.test(url)) return false
    try {
        const u = new URL(url)
        return ['http:', 'https:'].includes(u.protocol) && u.hostname.includes('.')
    } catch { return false }
}

function linkErrors(value) {
    const bad = (value.links || []).findIndex((url) => !isWebUrl(url))
    return bad < 0 ? {} : { links: `Link ${bad + 1} isn’t a web address.` }
}

// A link short enough to read: the site, and the end of the path if there is one.
//   https://www.amazon.de/Some-Long-Name/dp/B0C9X7/ref=sr_1  ->  amazon.de/…/ref=sr_1
export function shortUrl(url, max = 32) {
    let u
    try { u = new URL(url) } catch { return url.length > max ? `${url.slice(0, max - 1)}…` : url }
    const host = u.hostname.replace(/^www\./, '')
    const parts = u.pathname.split('/').filter(Boolean)
    const last = parts.length ? decodeURIComponent(parts[parts.length - 1]) : ''
    const text = !last ? host : `${host}/${parts.length > 1 ? '…/' : ''}${last}`
    return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

// The project, stretched if need be to take in the item's dates: an item outside it widens it.
export function widenedFor(project, item) {
    return {
        ...project,
        start: toMs(item.start) < toMs(project.start) ? item.start : project.start,
        end: toMs(item.end) > toMs(project.end) ? item.end : project.end,
    }
}

// The item moved in the running order, keeping its length: straight after `prev` (starting as it
// ends), or, at the top with no prev, straight before `next` (ending as it starts).
export function sequenced(item, prev, next) {
    const length = daysBetween(item.start, item.end)
    if (prev) return { ...item, start: prev.end, end: addDays(prev.end, length) }
    return { ...item, start: addDays(next.start, -length), end: next.start }
}

// Whether `item` (with its new dependsOn) can reach itself through the project's dependencies.
function dependencyCycle(item, project) {
    const deps = new Map(project.items.map((i) => [i.id, i.dependsOn]))
    deps.set(item.id, item.dependsOn)
    const seen = new Set()
    const stack = [...item.dependsOn]
    while (stack.length) {
        const id = stack.pop()
        if (id === item.id) return true
        if (seen.has(id)) continue
        seen.add(id)
        stack.push(...(deps.get(id) || []))
    }
    return false
}

// Dependencies that finish after this item starts: allowed, but worth pointing out.
export function lateDependencies(item, project) {
    return project.items.filter((d) => item.dependsOn.includes(d.id) && toMs(d.end) > toMs(item.start))
}

// Past its end date but not Done (or Cancelled): running out of time doesn't finish anything.
export const isOverdue = (item, today) => !['Done', 'Cancelled'].includes(item.state) && toMs(item.end) < toMs(today)
export const overdueBy = (item, today) => {
    const n = daysBetween(item.end, today)
    return `Overdue by ${n} day${n === 1 ? '' : 's'}`
}

// ── overview ─────────────────────────────────────────────────────────────────

// "Elena, Jonny" (or "Elena & Jonny") is two owners.
export const ownersOf = (item) => (item.owner || '').split(/[,&]/).map((o) => o.trim()).filter(Boolean)

// Who a Blocked item is waiting on ("Elena, Jonny", or someone outside the team like "Electrician"),
// and what for: other jobs in the project (blockedOn, their ids) and in words (blockedReason).
// All kept only while it's Blocked.
export const blockersOf = (item) => (item.state === 'Blocked' ? ownersOf({ owner: item.blockedBy }) : [])
export const waitingOn = (item, project) => (item.state !== 'Blocked' ? []
    : (item.blockedOn || []).map((id) => project.items.find((i) => i.id === id)).filter(Boolean))

// "by Elena, waiting for STA-4 Tile delivery, the quote"; `short` gives just the jobs' references
// (✓ once done), for the table.
export function blockedText(item, project, short = false) {
    if (item.state !== 'Blocked') return ''
    const jobs = waitingOn(item, project).map((i) => (short
        ? `${ticket(project, i)}${i.state === 'Done' ? ' ✓' : ''}`
        : `${[ticket(project, i), i.name].filter(Boolean).join(' ')}${i.state === 'Done' ? ' (done)' : ''}`))
    const waits = [...jobs, item.blockedReason].filter(Boolean)
    return [
        blockersOf(item).length > 0 && `by ${blockersOf(item).join(', ')}`,
        waits.length > 0 && `waiting for ${waits.join(', ')}`,
    ].filter(Boolean).join(', ')
}

// Jobs matching a search by reference or name ("sta-4", "tiles"), references first, up to `max`.
export function searchItems(project, query, max = 6) {
    const q = query.trim().toLowerCase()
    if (!q) return []
    const scored = project.items.map((i) => {
        const ref = ticket(project, i).toLowerCase(), name = i.name.toLowerCase()
        const score = ref === q ? 0 : ref.startsWith(q) ? 1 : name.startsWith(q) ? 2 : name.includes(q) ? 3 : ref.includes(q) ? 4 : -1
        return { i, score }
    }).filter((x) => x.score >= 0)
    return scored.sort((a, b) => a.score - b.score || (a.i.number || 0) - (b.i.number || 0)).slice(0, max).map((x) => x.i)
}

// When it was marked Done; items done before that was recorded count as done on their end date.
export const doneOn = (item) => item.doneAt || item.end
export const onTime = (item) => toMs(doneOn(item)) <= toMs(item.end)

// The Monday of the week `date` is in.
export const weekOf = (date) => addDays(date, -((new Date(toMs(date)).getUTCDay() + 6) % 7))

// Everyone who owns an item, in the order they first own one by reference number: a fixed order
// (and so a fixed colour) that results never shuffle.
export function ownerOrder(project) {
    const order = []
    for (const item of [...project.items].sort((a, b) => (a.number || 0) - (b.number || 0))) {
        for (const o of ownersOf(item)) if (!order.includes(o)) order.push(o)
    }
    return order
}

// For each person, in ownerOrder: how many jobs they have (cancelled ones aside), how many of those
// are still open, the open ones' workload (their efforts' weights added up) and how many of them
// aren't rated yet, and the workload they've already done (all time, so the effort of a finished job
// isn't lost); then how many jobs they finished from `from` (null for all time) to today, with
// the workload of those and how many were on time; what they have overdue now; and how many
// blocked jobs are waiting on them. A shared job counts in full for each of its owners.
export function ownerStats(project, today, from) {
    const rows = new Map(ownerOrder(project).map((owner) => [owner,
        { owner, assigned: 0, open: 0, workload: 0, unrated: 0, workloadDoneAll: 0, done: 0, workloadDone: 0, onTime: 0, overdue: 0, blocking: 0 }]))
    const row = (owner) => rows.get(owner)
    for (const item of project.items) {
        const owners = ownersOf(item)
        if (item.state !== 'Cancelled') {
            for (const o of owners) {
                row(o).assigned += 1
                if (item.state !== 'Done') {
                    row(o).open += 1
                    row(o).workload += effortWeight(item)
                    if (!EFFORT_WEIGHTS[item.effort]) row(o).unrated += 1
                } else {
                    row(o).workloadDoneAll += effortWeight(item)
                }
            }
        }
        if (item.state === 'Done' && (!from || toMs(doneOn(item)) >= toMs(from)) && toMs(doneOn(item)) <= toMs(today)) {
            for (const o of owners) {
                const r = row(o)
                r.done += 1
                r.workloadDone += effortWeight(item)
                if (onTime(item)) r.onTime += 1
            }
        }
        if (isOverdue(item, today)) owners.forEach((o) => { row(o).overdue += 1 })
        for (const b of blockersOf(item)) if (rows.has(b)) row(b).blocking += 1
    }
    return [...rows.values()]
}

// What each owner got done in each of the last `weeks` weeks, oldest first: [{ week, byOwner: { Elena: 3 } }].
// Counts jobs, or with `weigh` = effortWeight, their workload.
export function weeklyDone(project, today, weeks = 8, weigh = () => 1) {
    const first = addDays(weekOf(today), -7 * (weeks - 1))
    const out = Array.from({ length: weeks }, (_, i) => ({ week: addDays(first, 7 * i), byOwner: {} }))
    for (const item of project.items) {
        if (item.state !== 'Done' || toMs(doneOn(item)) > toMs(today)) continue
        const i = daysBetween(first, weekOf(doneOn(item))) / 7
        if (i < 0 || i >= weeks) continue
        for (const o of ownersOf(item)) out[i].byOwner[o] = (out[i].byOwner[o] || 0) + weigh(item)
    }
    return out
}

// ── daily update ─────────────────────────────────────────────────────────────

// The day's update for a chat group (WhatsApp, Signal…): what's open today, what starts and ends
// today and tomorrow, and what's overdue. Plain text with no *bold*, since Signal would show the stars.
// An item is open from its start date to its end date, both included, as the page shows them.
export function dailyUpdate(project, today, url) {
    const tomorrow = addDays(today, 1)
    const day = (d) => ({ [addDays(today, -1)]: 'yesterday', [today]: 'today', [tomorrow]: 'tomorrow' })[d] || fmtShort(d)
    const live = byStart(project.items.filter((i) => i.state !== 'Cancelled'))
    const unfinished = live.filter((i) => i.state !== 'Done')

    const details = (i, ...extra) => [i.owner, ...extra].filter(Boolean).join(', ')
    const line = (i, ...extra) => `• ${[ticket(project, i), i.name].filter(Boolean).join(' ')}${details(i, ...extra) ? ` (${details(i, ...extra)})` : ''}`
    const status = (i) => (i.state === 'Blocked' ? ['BLOCKED', blockedText(i, project)].filter(Boolean).join(' ') : `${i.progress}%`)
    const section = (title, items, describe) => (items.length ? [`${title} (${items.length})`, ...items.map(describe)] : [])

    const open = unfinished.filter((i) => toMs(i.start) <= toMs(today) && toMs(i.end) >= toMs(today))
    const starting = live.filter((i) => i.start === tomorrow)
    const startingToday = live.filter((i) => i.start === today)
    const endingToday = unfinished.filter((i) => i.end === today)
    const ending = unfinished.filter((i) => i.end === tomorrow)
    const overdue = unfinished.filter((i) => isOverdue(i, today))

    const sections = [
        open.length
            ? section('Open today', open, (i) => line(i, status(i), `until ${day(i.end)}`))
            : ['Nothing open today.'],
        section('Starting today', startingToday, (i) => line(i, `until ${day(i.end)}`)),
        section('Ending today', endingToday, (i) => line(i, status(i))),
        section('Starting tomorrow', starting, (i) => line(i, `until ${day(i.end)}`)),
        section('Ending tomorrow', ending, (i) => line(i, status(i))),
        section('Overdue', overdue, (i) => line(i, status(i), `was due ${day(i.end)}`)),
    ].filter((s) => s.length)

    const heading = `${project.name}: ${fmt(today, { weekday: 'short', day: 'numeric', month: 'short' })}`
    return [heading, ...sections.map((s) => s.join('\n')), url].filter(Boolean).join('\n\n')
}

// ── activity ─────────────────────────────────────────────────────────────────

// What changed between two copies of an item, as { key: phrase }: "marked it Done", "moved it to 3 – 5 Dec".
// Keys let a later change of the same kind replace an earlier one when entries are merged.
// Progress counts only when it was set by hand; the colour and number follow from other things.
export function itemChanges(before, after) {
    // Missing, empty text and an empty list all count as nothing.
    const plain = (v) => (v == null || v === '' || (Array.isArray(v) && !v.length) ? '' : JSON.stringify(v))
    const same = (k) => plain(before[k]) === plain(after[k])
    const out = {}
    if (!same('name')) out.name = `renamed it from “${before.name}”`
    if (!same('start') || !same('end')) out.dates = `moved it to ${fmtRange(after.start, after.end)}`
    if (!same('owner')) out.owner = after.owner ? `gave it to ${after.owner}` : 'took the owner off'
    if (!same('state')) out.state = after.state === 'Done' ? 'marked it Done' : `set it to ${after.state}`
    if (after.state === 'Blocked' && (!same('blockedBy') || !same('blockedReason') || !same('blockedOn'))) out.blocked = 'changed what it’s waiting for'
    if (!same('priority')) out.priority = `made it ${after.priority} priority`
    if (!same('effort')) out.effort = after.effort ? `rated it ${after.effort}` : 'cleared its effort'
    if (after.manualProgress && after.state !== 'Done' && !same('progress')) out.progress = `set progress to ${after.progress}%`
    if (!same('description')) out.description = 'edited the description'
    if (!same('notes')) out.notes = 'edited the notes'
    if (!same('tags')) out.tags = 'changed the tags'
    if (!same('links')) out.links = 'changed the links'
    if (!same('dependsOn')) out.dependsOn = 'changed what it depends on'
    return out
}

const PROJECT_FIELDS = ['name', 'key', 'description', 'start', 'end', 'owner', 'status', 'priority', 'tags', 'notes', 'links']
const ACTIVITY_LIMIT = 500
const MERGE_MS = 5 * 60 * 1000 // one person's changes to one thing this close together make one entry

// `next` with what changed since `prev` added to its activity log (newest first): one entry per
// item (or project) changed, saying who did it. `note` stands in for the details, as for a restore.
// An entry: { id, at, who, projectId, itemId, ref, name, changes: { key: phrase } }.
export function withActivity(prev, next, who, at = new Date().toISOString(), note = null) {
    const entries = []
    const add = (projectId, itemId, ref, name, changes) => {
        if (Object.keys(changes).length) entries.push({ id: newId(), at, who: who || '', projectId, itemId, ref, name, changes })
    }
    if (note) add(null, null, '', '', { note })
    else {
        const before = new Map((prev?.projects || []).map((p) => [p.id, p]))
        for (const raw of next.projects) {
            const p = numbered(raw), old = before.get(p.id)
            before.delete(p.id)
            if (!old) { add(p.id, null, '', p.name, { project: 'created the project' }); continue }
            const changed = PROJECT_FIELDS.filter((k) => JSON.stringify(old[k] ?? '') !== JSON.stringify(p[k] ?? ''))
            if (changed.length) add(p.id, null, '', p.name, { project: 'edited the project' })
            const items = new Map(old.items.map((i) => [i.id, i]))
            for (const item of p.items) {
                const was = items.get(item.id)
                items.delete(item.id)
                add(p.id, item.id, ticket(p, item), item.name, was ? itemChanges(was, item) : { added: 'added it' })
            }
            for (const gone of items.values()) add(p.id, gone.id, ticket(numbered(old), gone), gone.name, { deleted: 'deleted it' })
        }
        for (const gone of before.values()) add(gone.id, null, '', gone.name, { project: 'deleted the project' })
    }
    if (!entries.length) return prev?.activity && !next.activity ? { ...next, activity: prev.activity } : next

    // Fold each into the latest entry when it's the same person, the same thing and soon after.
    let log = [...(prev?.activity || next.activity || [])]
    for (const e of entries) {
        const last = log[0]
        if (last && Date.parse(e.at) - Date.parse(last.at) < MERGE_MS && last.who === e.who && last.projectId === e.projectId
            && last.itemId === e.itemId && !e.changes.note && !e.changes.deleted && !last.changes.note) {
            log[0] = { ...last, at: e.at, ref: e.ref || last.ref, name: e.name, changes: { ...last.changes, ...e.changes } }
        } else log = [e, ...log]
    }
    return { ...next, activity: log.slice(0, ACTIVITY_LIMIT) }
}

// An entry's changes as a sentence part: "marked it Done, moved it to 3 – 5 Dec".
export const activityText = (entry) => Object.values(entry.changes).join(', ')

// "just now", "5 min ago", "3 h ago", "yesterday 14:05", "2 Dec 14:05".
export function whenAgo(iso, now = new Date()) {
    const ms = now - new Date(iso)
    if (ms < 60 * 1000) return 'just now'
    if (ms < 60 * 60 * 1000) return `${Math.floor(ms / 60000)} min ago`
    if (ms < 6 * 60 * 60 * 1000) return `${Math.floor(ms / 3600000)} h ago`
    const d = new Date(iso)
    const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
    const day = d.toLocaleDateString('sv-SE'), today = now.toLocaleDateString('sv-SE')
    if (day === today) return `today ${time}`
    if (day === addDays(today, -1)) return `yesterday ${time}`
    return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) })} ${time}`
}

// ── calendar feed ────────────────────────────────────────────────────────────

const icsText = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
const icsDate = (d) => d.replace(/-/g, '')
const bytes = (s) => new TextEncoder().encode(s).length
// Lines longer than 75 bytes go on over several, each after the first starting with a space.
function icsFold(line) {
    const out = []
    let rest = line, limit = 75
    while (bytes(rest) > limit) {
        let n = limit
        while (bytes(rest.slice(0, n)) > limit) n--
        if (/[\uD800-\uDBFF]/.test(rest[n - 1])) n-- // not between the halves of an emoji
        out.push(rest.slice(0, n))
        rest = rest.slice(n)
        limit = 74
    }
    out.push(rest)
    return out.join('\r\n ')
}

// Every project's jobs (or one owner's) as an iCalendar file: all-day events, the end date included.
// Cancelled jobs are left out, and done ones unless `done`.
export function calendarFeed(projects, { owner = '', done = false, origin = '', now = new Date() } = {}) {
    const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')
    const wanted = owner.toLowerCase()
    const events = []
    for (const raw of projects) {
        const p = numbered(raw)
        for (const item of p.items) {
            if (item.state === 'Cancelled' || (item.state === 'Done' && !done)) continue
            if (wanted && !ownersOf(item).some((o) => o.toLowerCase() === wanted)) continue
            const ref = ticket(p, item)
            const url = origin && ref ? `${origin}/jw-overlap?item=${encodeURIComponent(ref)}` : ''
            const mark = item.state === 'Done' ? '✓ ' : item.state === 'Blocked' ? 'Blocked: ' : ''
            const state = item.state === 'In progress' ? `In progress, ${item.progress}%`
                : item.state === 'Blocked' ? ['Blocked', blockedText(item, p)].filter(Boolean).join(' ') : item.state
            const about = [
                `${p.name}: ${state}`,
                item.owner && `Owner: ${item.owner}`,
                item.description,
                url,
            ].filter(Boolean).join('\n')
            events.push([
                'BEGIN:VEVENT',
                `UID:${item.id}@jw-overlap`,
                `DTSTAMP:${stamp}`,
                `DTSTART;VALUE=DATE:${icsDate(item.start)}`,
                `DTEND;VALUE=DATE:${icsDate(addDays(item.end, 1))}`,
                `SUMMARY:${icsText(`${mark}${[ref, item.name].filter(Boolean).join(' ')}${item.owner && !wanted ? ` (${item.owner})` : ''}`)}`,
                `DESCRIPTION:${icsText(about)}`,
                url && `URL:${url}`,
                'TRANSP:TRANSPARENT', // shows as free: a job running for weeks doesn't block the days
                'END:VEVENT',
            ].filter(Boolean))
        }
    }
    const spelt = projects.flatMap((p) => p.items.flatMap(ownersOf)).find((o) => o.toLowerCase() === wanted) || owner
    const name = owner ? `JW Overlap: ${spelt}` : 'JW Overlap'
    return [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//jon-williams.dev//JW Overlap//EN',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        `X-WR-CALNAME:${icsText(name)}`,
        'X-PUBLISHED-TTL:PT1H',
        'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
        ...events.flat(),
        'END:VCALENDAR',
    ].map(icsFold).join('\r\n') + '\r\n'
}

// ── backups ──────────────────────────────────────────────────────────────────

// Every project as one JSON file, to keep somewhere safe.
export const backupOf = (projects, at = new Date()) =>
    JSON.stringify({ app: 'jw-overlap', exported: at.toISOString(), projects }, null, 2)

// The projects in a backup file, checked enough to be sure they'll draw; or an Error saying what's wrong.
export function readBackup(text) {
    let data
    try { data = JSON.parse(text) } catch { throw new Error('That file isn’t a backup: it isn’t JSON.') }
    const projects = Array.isArray(data) ? data : data?.projects
    if (!Array.isArray(projects)) throw new Error('That file isn’t a JW Overlap backup: it has no projects.')
    const dated = (x) => x && typeof x.id === 'string' && typeof x.name === 'string' && isDate(x.start) && isDate(x.end)
    projects.forEach((p, n) => {
        if (!dated(p) || !Array.isArray(p.items)) throw new Error(`Project ${n + 1} in the backup is missing its name, dates or items.`)
        const bad = p.items.findIndex((i) => !dated(i))
        if (bad >= 0) throw new Error(`Item ${bad + 1} of “${p.name}” in the backup is missing its name or dates.`)
    })
    // Older or hand-edited files may lack the newer fields: fill them in.
    const listed = (v) => (Array.isArray(v) ? v : [])
    return {
        exported: data.exported || null,
        projects: projects.map((p) => ({
            ...p, tags: listed(p.tags), links: listed(p.links),
            items: p.items.map((i) => ({ state: 'Pending', priority: 'Medium', progress: 0, ...i, tags: listed(i.tags), links: listed(i.links), dependsOn: listed(i.dependsOn) })),
        })),
    }
}

// ── links to items ───────────────────────────────────────────────────────────

// The project and item a reference like "sta-12" points to, in any of the projects, or null.
export function findTicket(projects, ref) {
    const wanted = String(ref || '').trim().toUpperCase()
    for (const p of projects) {
        const project = numbered(p)
        const item = project.items.find((i) => ticket(project, i).toUpperCase() === wanted)
        if (item) return { project, item }
    }
    return null
}

// One item, for sending to someone: its reference and name, when and who, how far along, and the link.
export function itemMessage(project, item, today, url) {
    const day = (d) => ({ [addDays(today, -1)]: 'yesterday', [today]: 'today', [addDays(today, 1)]: 'tomorrow' })[d] || fmtShort(d)
    const state = item.state === 'In progress' ? `In progress, ${item.progress}%`
        : item.state === 'Blocked' ? ['Blocked', blockedText(item, project)].filter(Boolean).join(' ') : item.state
    const open = !['Done', 'Cancelled'].includes(item.state)
    const due = isOverdue(item, today) ? `overdue, was due ${day(item.end)}`
        : open && [today, addDays(today, 1)].includes(item.end) ? `ends ${day(item.end)}` : null
    return [
        [ticket(project, item), item.name].filter(Boolean).join(' '),
        [fmtRange(item.start, item.end), item.owner, state, due].filter(Boolean).join(' · '),
        url,
    ].filter(Boolean).join('\n')
}

const byStart = (items) => [...items].sort((a, b) => toMs(a.start) - toMs(b.start) || toMs(a.end) - toMs(b.end))

// ── geometry ─────────────────────────────────────────────────────────────────

// One linear scale for the project: the circle's left edge is its start, its right edge its end,
// so its diameter is the distance between them and its centre is halfway.
export function circleFor(item, project, x0, pxPerDay) {
    const left = x0 + daysBetween(project.start, item.start) * pxPerDay
    const right = x0 + daysBetween(project.start, item.end) * pxPerDay
    return { cx: (left + right) / 2, r: (right - left) / 2, left, right }
}

// New dates for an item moved (both ends) or resized ('start' or 'end') by `days`, kept inside the
// project and at least a day long.
export function nudged(project, item, mode, days) {
    const total = daysBetween(project.start, project.end)
    let s = daysBetween(project.start, item.start)
    let e = daysBetween(project.start, item.end)
    if (mode === 'move') {
        const k = Math.min(Math.max(days, -s), total - e)
        s += k
        e += k
    } else if (mode === 'start') s = Math.min(Math.max(s + days, 0), e - 1)
    else e = Math.max(Math.min(e + days, total), s + 1)
    return { start: addDays(project.start, s), end: addDays(project.start, e) }
}

// Days two items share: 0 when apart.
export const sharedDays = (a, b) => Math.max(0, Math.min(daysBetween(a.start, b.end), daysBetween(b.start, a.end), daysBetween(a.start, a.end), daysBetween(b.start, b.end)))

export const contains = (outer, inner) => toMs(outer.start) <= toMs(inner.start) && toMs(outer.end) >= toMs(inner.end)

// The day with the most items running at once (cancelled ones don't count).
export function busiest(project) {
    const live = project.items.filter((i) => i.state !== 'Cancelled')
    let best = { count: 0, date: null }
    for (let d = 0; d < daysBetween(project.start, project.end); d++) {
        const date = addDays(project.start, d)
        const count = live.filter((i) => toMs(i.start) <= toMs(date) && toMs(i.end) > toMs(date)).length
        if (count > best.count) best = { count, date }
    }
    return best
}

// Ticks at least `minGap` px apart: every 1, 2, 3, 7 or 14 days, or on the 1st of every 1–12 months.
export function ticksFor(project, pxPerDay, minGap = 56) {
    const total = daysBetween(project.start, project.end)
    const step = [1, 2, 3, 7, 14].find((n) => n * pxPerDay >= minGap)
    if (step) {
        const ticks = []
        for (let d = 0; d <= total; d += step) ticks.push({ date: addDays(project.start, d), day: d, label: fmtShort(addDays(project.start, d)) })
        return ticks
    }
    const months = [1, 2, 3, 6, 12].find((n) => n * 30.4 * pxPerDay >= minGap) || 12
    const ticks = []
    const s = new Date(toMs(project.start))
    let y = s.getUTCFullYear()
    let m = s.getUTCMonth() + (s.getUTCDate() === 1 ? 0 : 1)
    for (;;) {
        y += Math.floor(m / 12)
        m %= 12
        const date = fromMs(Date.UTC(y, m, 1))
        if (toMs(date) > toMs(project.end)) break
        if (m % months === 0) ticks.push({ date, day: daysBetween(project.start, date), label: fmtMonth(date) })
        m += 1
    }
    return ticks
}

// ── storage ──────────────────────────────────────────────────────────────────

export const STORAGE_KEY = 'jw-overlap:v1'

export function sampleProject() {
    const item = (fields) => ({ description: '', owner: '', progress: 0, priority: 'Medium', tags: [], notes: '', dependsOn: [], ...fields })
    const demo = item({ id: 'sample-demo', name: 'Strip out old kitchen', start: '2026-06-01', end: '2026-06-11', owner: 'Jon', state: 'Done', colour: '#e8590c', progress: 100, priority: 'High', tags: ['building'] })
    const electrics = item({ id: 'sample-electrics', name: 'New electrics and plumbing', start: '2026-06-06', end: '2026-06-16', owner: 'Sparks Ltd', state: 'In progress', colour: '#2f6fed', progress: 40, priority: 'High', tags: ['trades'], dependsOn: [demo.id] })
    const inspection = item({ id: 'sample-inspection', name: 'Safety inspection', start: '2026-06-07', end: '2026-06-09', owner: 'Inspector', state: 'Pending', colour: '#2b8a3e', description: 'Sits inside both of the big jobs.' })
    const fit = item({ id: 'sample-fit', name: 'Fit units and paint', start: '2026-06-14', end: '2026-06-21', owner: 'Jon', state: 'Blocked', blockedBy: 'Elena', blockedReason: 'the worktop order', colour: '#c2255c', notes: 'Waiting on the worktop delivery.', dependsOn: [electrics.id] })
    return {
        id: 'sample', name: 'Kitchen makeover (sample)', description: 'An example to edit or delete: two jobs overlap, and the inspection sits inside both.',
        start: '2026-06-01', end: '2026-06-21', owner: 'Jon', status: 'Active', progress: 48, priority: 'Medium',
        tags: ['home', 'sample'], notes: 'Inspiration: https://example.com/kitchens', items: [demo, electrics, inspection, fit],
    }
}

// The saved projects, or the sample on a first visit.
export function loadState() {
    try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEY))
        if (saved && Array.isArray(saved.projects)) return saved
    } catch { /* unreadable or blocked: start fresh */ }
    const project = sampleProject()
    return { projects: [project], currentId: project.id }
}

// Returns whether it was saved (private windows and full storage can refuse).
export function saveState(state) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
        return true
    } catch {
        return false
    }
}
