// The /jw-overlap project summary, filters and item table: used by the page itself (editable) and
// by the hallway screen's /stauperle13/overlap (look only: leave out the on… handlers).

import { Fragment, useEffect, useRef, useState } from 'react'
import { EFFORTS, EFFORT_HINTS, ITEM_STATES, PRIORITIES, PRIORITY_COLOURS, blockedText, blockersOf, busiest, daysBetween, fmtDuration, fmtRange, fmtShort, isOverdue, overdueBy, ownersOf, projectProgress, sequenced, shortUrl, ticket, toMs, waitingOn } from '../lib/overlap'
import styles from '../styles/overlap.module.scss'

const todayLocal = () => new Date().toLocaleDateString('sv-SE') // YYYY-MM-DD

// ── project summary ──────────────────────────────────────────────────────────

export function ProjectSummary({ project, onEdit, onDelete, onDailyUpdate, onCalendar }) {
    const count = (state) => project.items.filter((i) => i.state === state).length
    const peak = busiest(project)
    const today = todayLocal()
    const overdue = project.items.filter((i) => isOverdue(i, today)).length
    const left = daysBetween(today, project.end)
    const started = toMs(today) >= toMs(project.start)
    const stats = [
        ['Items', project.items.length],
        ['In progress', count('In progress')],
        ['Blocked', count('Blocked'), count('Blocked') > 0 ? 'warn' : null],
        ['Overdue', overdue, overdue > 0 ? 'danger' : null, overdue > 0 && 'past their dates, not done'],
        ['Done', count('Done')],
        ['Peak overlap', peak.count ? `${peak.count} at once` : '–', null, peak.date && `on ${fmtShort(peak.date)}`],
        [started ? 'Days left' : 'Starts in', !started ? daysBetween(today, project.start) : left > 0 ? left : 'Ended', null, started && left > 0 ? `until ${fmtShort(project.end)}` : null],
    ]
    return (
        <section className={styles.summary} aria-labelledby="project-title">
            <div className={styles.summaryHead}>
                <div>
                    <h1 id="project-title">{project.name}</h1>
                    <p className={styles.meta}>
                        <span className={styles.badge} data-tone={project.status}>{project.status}</span>
                        <span>{fmtRange(project.start, project.end)} · {fmtDuration(project.start, project.end)}</span>
                        {project.owner && <span>Owner: {project.owner}</span>}
                        <span>{project.priority} priority</span>
                    </p>
                </div>
                {(onDailyUpdate || onEdit) && (
                    <div className={styles.row}>
                        {onDailyUpdate && <button type="button" onClick={onDailyUpdate}>Daily update</button>}
                        {onCalendar && <button type="button" onClick={onCalendar}>Calendar</button>}
                        {onEdit && <button type="button" onClick={onEdit}>Edit project</button>}
                        {onDelete && <button type="button" className={styles.danger} onClick={onDelete}>Delete</button>}
                    </div>
                )}
            </div>
            {project.description && <p className={styles.description}>{project.description}</p>}
            <dl className={styles.stats}>
                {stats.map(([label, value, tone, sub]) => (
                    <div key={label} data-tone={tone || undefined}>
                        <dt>{label}</dt>
                        <dd>{value}{sub && <small>{sub}</small>}</dd>
                    </div>
                ))}
            </dl>
            <div className={styles.summaryFoot}>
                <Progress value={projectProgress(project)} label="Project progress, from its items" />
                {project.tags.length > 0 && <Tags tags={project.tags} />}
            </div>
            {project.notes && <p className={styles.notes}><Linkify text={project.notes} /></p>}
            <Links urls={project.links} />
        </section>
    )
}

function Progress({ value, label, colour }) {
    return (
        <div className={styles.progress}>
            <div className={styles.progressBar} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-label={label}>
                <div style={{ width: `${value}%`, background: colour }} />
            </div>
            <span>{value}%</span>
        </div>
    )
}

function Tags({ tags, className = '' }) {
    return <ul className={`${styles.tags} ${className}`}>{tags.map((t) => <li key={t}>{t}</li>)}</ul>
}

// Notes with any http(s) links made clickable (and shortened).
function Linkify({ text }) {
    return text.split(/(https?:\/\/[^\s]+)/g).map((part, i) => (i % 2
        ? <a key={i} href={part} target="_blank" rel="noopener noreferrer" title={part}>{shortUrl(part)}</a>
        : <Fragment key={i}>{part}</Fragment>))
}

// The saved links, shortened; the full address shows on hover. With `max`, any beyond that wait
// behind a "+N more" button.
export function Links({ urls, max = Infinity }) {
    const [open, setOpen] = useState(false)
    if (!urls?.length) return null
    const hidden = open || urls.length <= max + 1 ? 0 : urls.length - max
    return (
        <ul className={styles.links}>
            {urls.slice(0, urls.length - hidden).map((url, i) => (
                <li key={i}>
                    <a href={url} target="_blank" rel="noopener noreferrer" title={url} onClick={(e) => e.stopPropagation()}>
                        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                            <path d="M6.5 9.5l3-3M7 4.5l1-1a2.8 2.8 0 014 4l-1 1M9 11.5l-1 1a2.8 2.8 0 01-4-4l1-1" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                        </svg>
                        {shortUrl(url)}
                    </a>
                </li>
            ))}
            {(hidden > 0 || open) && (
                <li>
                    <button type="button" className={styles.moreLinks} aria-expanded={open} onClick={(e) => { e.stopPropagation(); setOpen(!open) }}>
                        {open ? 'Show fewer' : `+${hidden} more`}
                    </button>
                </li>
            )}
        </ul>
    )
}

// ── filters ──────────────────────────────────────────────────────────────────

// Within a group any chosen value will do (Elena or Jonny); across groups all must match.
// `today` keeps the items whose dates take in today, `overdue` those past their dates and not done.
// `text` is the search: every word in it must turn up somewhere in the item (see searchText).
export const NO_FILTER = { text: '', hideDone: false, today: false, overdue: false, states: [], owners: [], priorities: [], efforts: [], tags: [] }
const NOT_RATED = 'Not rated'
const words = (text) => (text || '').toLowerCase().split(/\s+/).filter(Boolean)
export const isFiltering = (f) => words(f.text).length > 0 || f.hideDone || f.today || f.overdue || f.states.length > 0 || f.owners.length > 0 || f.priorities.length > 0 || f.efforts.length > 0 || f.tags.length > 0

// Everything about an item a search looks through: its reference, name, description, notes, owners,
// tags, state, priority, who and what it's waiting for, and its links.
const searchText = (item, project) => [
    project ? ticket(project, item) : '', item.name, item.description, item.notes, item.owner, ...(item.tags || []),
    item.state, item.priority, item.effort, item.blockedBy, item.blockedReason, ...(item.links || []),
].filter(Boolean).join(' \n ').toLowerCase()

// A word shaped like a reference (STA-12) only finds that item, not STA-120.
const REF = /^[a-z0-9]+-\d+$/
const found = (item, text, project) => {
    const want = words(text)
    if (!want.length) return true
    const hay = searchText(item, project), ref = project ? ticket(project, item).toLowerCase() : ''
    return want.every((w) => (REF.test(w) && ref ? ref === w : hay.includes(w)))
}

export const matches = (item, f, project) => found(item, f.text, project)
    && !(f.hideDone && item.state === 'Done')
    && (!f.today || isToday(item, todayLocal()))
    && (!f.overdue || isOverdue(item, todayLocal()))
    && (!f.states.length || f.states.includes(item.state))
    && (!f.owners.length || ownersOf(item).some((o) => f.owners.includes(o)))
    && (!f.priorities.length || f.priorities.includes(item.priority))
    && (!f.efforts.length || f.efforts.includes(item.effort || NOT_RATED))
    && (!f.tags.length || item.tags.some((t) => f.tags.includes(t)))

// Chips to narrow down a busy project: only the choices its items actually have.
export function FilterBar({ project, filter, setFilter, count }) {
    if (project.items.length < 2) return null
    const distinct = (values) => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b))
    const groups = [
        ['states', 'State', ITEM_STATES.filter((st) => project.items.some((i) => i.state === st))],
        ['owners', 'Owner', distinct(project.items.flatMap(ownersOf))],
        ['priorities', 'Priority', [...PRIORITIES].reverse().filter((p) => project.items.some((i) => i.priority === p))],
        ['efforts', 'Effort', [...EFFORTS, NOT_RATED].filter((e) => project.items.some((i) => (i.effort || NOT_RATED) === e))],
        ['tags', 'Tag', distinct(project.items.flatMap((i) => i.tags))],
    ].filter(([, , values]) => values.length > 1)
    const toggle = (key, value) => setFilter((f) => ({ ...f, [key]: f[key].includes(value) ? f[key].filter((v) => v !== value) : [...f[key], value] }))
    return (
        <div className={styles.filters} role="group" aria-label="Show only">
            <button type="button" aria-pressed={filter.hideDone} onClick={() => setFilter((f) => ({ ...f, hideDone: !f.hideDone }))}>Hide done</button>
            <button type="button" aria-pressed={filter.today} onClick={() => setFilter((f) => ({ ...f, today: !f.today }))}>Today</button>
            <button type="button" aria-pressed={filter.overdue} onClick={() => setFilter((f) => ({ ...f, overdue: !f.overdue }))}>Overdue</button>
            {groups.map(([key, label, values]) => (
                <span key={key} className={styles.filterGroup} role="group" aria-label={label}>
                    <span className={styles.filterLabel}>{label}</span>
                    {values.map((v) => <button key={v} type="button" aria-pressed={filter[key].includes(v)} onClick={() => toggle(key, v)}>{v}</button>)}
                </span>
            ))}
            {isFiltering(filter) && (
                <span className={styles.filterCount}>
                    Showing {count} of {project.items.length}
                    <button type="button" className={styles.link} onClick={() => setFilter(NO_FILTER)}>Clear</button>
                </span>
            )}
        </div>
    )
}

// The search, above the item list (it narrows the chart too, like the chips). "/" jumps to it from anywhere on the page (not while typing or in a
// dialog); Escape clears it, then leaves it.
export function SearchBox({ project, value, onChange }) {
    const ref = useRef(null)
    useEffect(() => {
        const onKey = (e) => {
            if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
            if (document.querySelector('dialog[open]') || e.target.closest?.('input, textarea, select, [contenteditable]')) return
            e.preventDefault()
            ref.current?.focus()
            ref.current?.select()
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [])
    const example = project.items.find((i) => i.number)
    return (
        <label className={styles.search}>
            <span className={styles.searchField}>
                <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
                    <circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" strokeWidth="1.8" />
                    <path d="M10.5 10.5l3.5 3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
                <span className={styles.srOnly}>Search the items</span>
                <input ref={ref} type="search" value={value} enterKeyHint="search" autoComplete="off" spellCheck={false}
                    placeholder={`Search: a word, a name${example ? `, ${ticket(project, example)}` : ''}…`}
                    onChange={(e) => onChange(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key !== 'Escape') return
                        if (value) { e.preventDefault(); onChange('') } else e.currentTarget.blur()
                    }} />
                {!value && <kbd aria-hidden="true">/</kbd>}
            </span>
        </label>
    )
}

// ── item list ────────────────────────────────────────────────────────────────

// The priority with signal bars, one more lit for each level up, in its colour (the circles' too).
function PriorityTag({ value }) {
    const level = PRIORITIES.indexOf(value) + 1
    return (
        <span className={styles.prio} data-level={value} style={{ color: PRIORITY_COLOURS[value] }}>
            <svg width="14" height="12" viewBox="0 0 14 12" aria-hidden="true">
                {PRIORITIES.map((p, i) => <rect key={p} x={i * 3.5} y={9 - i * 3} width="2.5" height={3 + i * 3} rx="1" className={i < level ? styles.prioOn : ''} />)}
            </svg>
            {value}
        </span>
    )
}

// An "i" after an item's name when it has a description or notes, showing them on hover, focus or
// tap. The card is fixed to the window, since the table's scroll box would cut it off, and closes
// on scrolling rather than drift away from its row.
function InfoTip({ item }) {
    const [at, setAt] = useState(null) // where the card goes, while it's open
    const ref = useRef(null)
    useEffect(() => {
        if (!at) return
        const close = () => setAt(null)
        window.addEventListener('scroll', close, true)
        window.addEventListener('resize', close)
        return () => {
            window.removeEventListener('scroll', close, true)
            window.removeEventListener('resize', close)
        }
    }, [at])
    if (!item.description && !item.notes) return null

    // Below the icon, or above it near the bottom of the window; kept clear of the sides.
    const open = () => {
        const r = ref.current.getBoundingClientRect()
        const left = Math.min(Math.max(r.left + r.width / 2, 176), window.innerWidth - 176)
        setAt(r.bottom < window.innerHeight - 240 ? { top: r.bottom + 6, left } : { bottom: window.innerHeight - r.top + 6, left })
    }
    const close = () => setAt(null)
    return (
        <>
            {/* A tap fires the hover and focus too, so clicking only ever opens: it closes on leaving or tapping elsewhere. */}
            <button ref={ref} type="button" className={styles.infoButton} aria-label={`About ${item.name}`} aria-expanded={!!at}
                onMouseEnter={open} onMouseLeave={close} onFocus={open} onBlur={close} onClick={open}>
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                    <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="1.5" />
                    <circle cx="8" cy="4.8" r="1" fill="currentColor" />
                    <path d="M8 7.3v4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
            </button>
            {at && (
                <div className={styles.infoTip} role="tooltip" style={at}>
                    {item.description && <p><strong>Description</strong>{item.description}</p>}
                    {item.notes && <p><strong>Notes</strong>{item.notes}</p>}
                </div>
            )}
        </>
    )
}

// A red warning triangle, for an item past its end date and not done.
function WarningIcon({ label }) {
    return (
        <svg className={styles.warning} width="16" height="16" viewBox="0 0 16 16" role="img" aria-label={label}>
            <title>{label}</title>
            <path d="M8 1.5 15 14H1z" fill="currentColor" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
            <path d="M8 6v3.5" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
            <circle cx="8" cy="11.8" r="0.9" fill="#fff" />
        </svg>
    )
}

// The effort as a word and five dots, one more filled for each level up; the hint on hover.
function EffortTag({ value }) {
    const level = EFFORTS.indexOf(value) + 1
    return (
        <span className={styles.effortTag} title={`${value} effort: ${EFFORT_HINTS[value]}`}>
            <svg width="26" height="6" viewBox="0 0 26 6" aria-hidden="true">
                {EFFORTS.map((e, i) => <circle key={e} cx={3 + i * 5} cy="3" r="2" className={i < level ? styles.effortOn : ''} />)}
            </svg>
            {value}
        </span>
    )
}

// The row buttons' icons: share (an arrow out of a box), edit (a pencil) and delete (a bin).
const ACTION_PATHS = {
    share: 'M8 1.5v8.5M4.8 4.5 8 1.5l3.2 3M5 7H3.5v7.5h9V7H11',
    edit: 'M10.8 2.2l3 3L5.5 13.5l-3.6.6.6-3.6zM9.3 3.7l3 3',
    delete: 'M2.5 4h11M6.5 4V2.5h3V4M4 4l.7 10h6.6L12 4M6.8 6.5v5M9.2 6.5v5',
}
function ActionIcon({ name }) {
    return (
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path d={ACTION_PATHS[name]} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
    )
}

// Whether the item is going on today.
const isToday = (item, today) => toMs(item.start) <= toMs(today) && toMs(today) <= toMs(item.end)

export const byDate = (items) => [...items].sort((a, b) => toMs(a.start) - toMs(b.start) || toMs(a.end) - toMs(b.end) || a.name.localeCompare(b.name))

// Rows can be dragged by their grip (or moved with ↑ ↓ on it) to change the running order: the item
// keeps its length and is rescheduled to start as the item above it ends. A name opens the item's
// view (onView), or else its editor (onOpen). Without the on… handlers (the hallway screen) it's look
// only: tapping a row highlights its circle.
// Open and done items separately, so a finished job doesn't crowd the list: done ones go in a
// section of their own underneath, closed unless opened (remembered on the device). The chart
// still shows everything. Dragging to reorder is for open items, as only they still move.
const DONE_STORAGE = 'jw-overlap:show-done'

export function ItemList({ project, active, setActive, onView, onOpen, onShare, onDelete, onReorder }) {
    const [drag, setDrag] = useState(null) // { id, y0, dy, mids: [row midpoints of the other items], gap }
    const [showDone, setShowDoneRaw] = useState(false)
    const rows = useRef({})
    useEffect(() => { try { setShowDoneRaw(localStorage.getItem(DONE_STORAGE) === 'open') } catch { } }, [])
    const setShowDone = (open) => {
        setShowDoneRaw(open)
        try { localStorage.setItem(DONE_STORAGE, open ? 'open' : 'closed') } catch { }
    }
    // In date order, or in the order rows were dragged into.
    const all = project.manualOrder ? project.items : byDate(project.items)
    const items = all.filter((i) => i.state !== 'Done')
    const done = all.filter((i) => i.state === 'Done')
    const today = todayLocal()
    if (!all.length) return <p className={styles.muted}>{onOpen ? 'Nothing here yet. Use “Add item” to start the chart.' : 'Nothing here yet.'}</p>

    // Moves `item` into the gap before others[gap] (others = every open item but this one, in
    // order). Done items keep their places in the whole order.
    const place = (item, gap) => {
        const others = items.filter((i) => i.id !== item.id)
        if (gap === items.indexOf(item) || !others.length) return
        const prev = others[gap - 1], next = others[gap]
        const moved = sequenced(item, prev, next)
        const open = [...others.slice(0, gap), moved, ...others.slice(gap)]
        let n = 0
        onReorder(all.map((i) => (i.state === 'Done' ? i : open[n++])), moved, prev ? `after “${prev.name}”` : `before “${next.name}”`)
    }

    const gripDown = (e, item) => {
        if (e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        const mids = items.filter((i) => i.id !== item.id).map((i) => {
            const r = rows.current[i.id].getBoundingClientRect()
            return r.top + r.height / 2
        })
        setDrag({ id: item.id, y0: e.clientY, dy: 0, mids, gap: items.indexOf(item) })
    }
    const gripMove = (e) => {
        if (!drag) return
        setDrag({ ...drag, dy: e.clientY - drag.y0, gap: drag.mids.filter((m) => m < e.clientY).length })
    }
    const gripUp = (item) => {
        if (!drag) return
        setDrag(null)
        place(item, drag.gap)
    }
    const gripKey = (e, item) => {
        const step = { ArrowUp: -1, ArrowDown: 1 }[e.key]
        if (!step) return
        e.preventDefault()
        const at = items.indexOf(item)
        if (at + step >= 0 && at + step < items.length) place(item, at + step)
    }

    // Where a dragged row would land: a line above the row it would go before (or below the last).
    const others = drag ? items.filter((i) => i.id !== drag.id) : []
    const lineBefore = drag && drag.gap !== items.findIndex((i) => i.id === drag.id) ? others[drag.gap]?.id : null
    const lineAfterLast = drag && drag.gap === others.length && drag.gap !== items.length - 1

    const table = (list, reorder, label) => (
        <div className={styles.tableScroll}>
            <table className={styles.table} aria-label={label}>
                <thead>
                    <tr>
                        <th scope="col"><span className={styles.srOnly}>Order</span></th>
                        <th scope="col">Item</th>
                        <th scope="col">Dates & owner</th>
                        <th scope="col">State</th>
                        <th scope="col">Priority & progress</th>
                        {onOpen && <th scope="col"><span className={styles.srOnly}>Actions</span></th>}
                    </tr>
                </thead>
                <tbody>
                    {list.map((item, n) => (
                        <tr key={item.id} ref={(el) => { rows.current[item.id] = el }}
                            className={[isToday(item, today) && styles.rowToday, isOverdue(item, today) && styles.rowOverdue, active === item.id && styles.rowActive, drag?.id === item.id && styles.rowDragging,
                                lineBefore === item.id && styles.dropBefore, lineAfterLast && list === items && n === items.length - 1 && styles.dropAfter].filter(Boolean).join(' ')}
                            style={{ '--item': item.colour, ...(drag?.id === item.id ? { transform: `translateY(${drag.dy}px)` } : {}) }}
                            onMouseEnter={() => setActive(item.id)} onMouseLeave={() => setActive((a) => (a === item.id ? null : a))}>
                            <td className={styles.gripCell}>
                                {reorder && <button type="button" className={styles.grip} aria-label={`Move ${item.name}: up and down arrows change its place in the order`}
                                    onPointerDown={(e) => gripDown(e, item)} onPointerMove={gripMove} onPointerUp={() => gripUp(item)} onPointerCancel={() => setDrag(null)}
                                    onKeyDown={(e) => gripKey(e, item)}>
                                    <svg viewBox="0 0 10 16" width="10" height="16" aria-hidden="true">
                                        {[3, 8, 13].map((y) => <Fragment key={y}><circle cx="2.5" cy={y} r="1.4" /><circle cx="7.5" cy={y} r="1.4" /></Fragment>)}
                                    </svg>
                                </button>}
                            </td>
                            <td>
                                <div className={styles.nameRow}>
                                    <button type="button" className={styles.itemName} onClick={() => (onView || onOpen || ((i) => setActive(i.id)))(item)}
                                        onFocus={() => setActive(item.id)} onBlur={() => setActive((a) => (a === item.id ? null : a))}>
                                        <span className={styles.swatch} style={{ background: item.colour }} aria-hidden="true" />
                                        {isOverdue(item, today) && <WarningIcon label={overdueBy(item, today)} />}
                                        <span className={styles.nameStack}><span className={styles.ticket}>{ticket(project, item)}</span><span className={styles.itemTitle} title={item.name}>{item.name}</span></span>
                                    </button>
                                    <InfoTip item={item} />
                                </div>
                                {item.tags.length > 0 && <Tags tags={item.tags} className={styles.rowTags} />}
                                <Links urls={item.links} max={2} />
                            </td>
                            <td className={styles.nowrap}>
                                {fmtRange(item.start, item.end)}
                                {isOverdue(item, today) ? (
                                    <span className={`${styles.cellNote} ${styles.overdueNote}`}>{overdueBy(item, today)}</span>
                                ) : isToday(item, today) ? (
                                    <span className={`${styles.cellNote} ${styles.todayNote}`}>
                                        Day {Math.min(daysBetween(item.start, today) + 1, daysBetween(item.start, item.end))} of {daysBetween(item.start, item.end)}
                                    </span>
                                ) : <span className={styles.cellNote}>{fmtDuration(item.start, item.end)}</span>}
                                {item.owner && (
                                    <span className={styles.cellOwners}>
                                        {ownersOf(item).map((o) => (
                                            <span key={o} className={styles.cellOwner}>
                                                <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
                                                    <circle cx="8" cy="5" r="3" fill="currentColor" />
                                                    <path d="M2 15c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5z" fill="currentColor" />
                                                </svg>
                                                {o}
                                            </span>
                                        ))}
                                    </span>
                                )}
                            </td>
                            <td>
                                <span className={styles.badges}>
                                    <span className={styles.badge} data-tone={item.state}>{item.state}</span>
                                    {isOverdue(item, today) && <span className={styles.badge} data-tone="Overdue">Overdue</span>}
                                </span>
                                {blockedText(item, project) && <span className={styles.blockedNote} title={`Blocked ${blockedText(item, project)}`}>{blockedText(item, project, true)}</span>}
                            </td>
                            <td className={styles.progressCell}>
                                <span className={styles.progressMeta}>
                                    <PriorityTag value={item.priority} />
                                    {item.effort && <EffortTag value={item.effort} />}
                                </span>
                                <Progress value={item.progress} label={`${item.name} progress`} colour={item.colour} />
                            </td>
                            {onOpen && (
                                <td className={styles.rowActions}>
                                    {onShare && <button type="button" onClick={() => onShare(item)} aria-label={`Share ${item.name}`} title="Share"><ActionIcon name="share" /></button>}
                                    <button type="button" onClick={() => onOpen(item)} aria-label={`Edit ${item.name}`} title="Edit"><ActionIcon name="edit" /></button>
                                    <button type="button" className={styles.danger} onClick={() => onDelete(item)} aria-label={`Delete ${item.name}`} title="Delete"><ActionIcon name="delete" /></button>
                                </td>
                            )}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    )

    return (
        <>
            {items.length > 0 ? table(items, Boolean(onReorder), 'Open items') : <p className={styles.muted}>Everything here is done.</p>}
            {done.length > 0 && (
                <section className={styles.doneSection}>
                    <button type="button" className={styles.doneToggle} aria-expanded={showDone} onClick={() => setShowDone(!showDone)}>
                        <span className={styles.doneChevron} aria-hidden="true">{showDone ? '▾' : '▸'}</span>
                        Done
                        <span className={styles.doneCount}>{done.length}</span>
                    </button>
                    {showDone && table(done, false, 'Done items')}
                </section>
            )}
        </>
    )
}

// ── one item ─────────────────────────────────────────────────────────────────

// Everything about one item, for its own view (/jw-overlap?item=STA-12). With onView, the jobs it's
// waiting on open theirs.
export function ItemDetails({ project, item, onView }) {
    const today = todayLocal()
    const waits = waitingOn(item, project)
    const after = item.dependsOn.map((id) => project.items.find((i) => i.id === id)).filter(Boolean)
    const when = isOverdue(item, today) ? <span className={styles.overdueNote}>{overdueBy(item, today)}</span>
        : isToday(item, today) ? <span className={styles.todayNote}>Day {Math.min(daysBetween(item.start, today) + 1, daysBetween(item.start, item.end))} of {daysBetween(item.start, item.end)}</span>
            : fmtDuration(item.start, item.end)
    return (
        <div className={styles.itemView} style={{ '--item': item.colour }}>
            <div className={styles.itemViewHead}>
                <span className={styles.swatch} style={{ background: item.colour }} aria-hidden="true" />
                {isOverdue(item, today) && <WarningIcon label={overdueBy(item, today)} />}
                <h3>{item.name}</h3>
            </div>
            <span className={styles.badges}>
                <span className={styles.badge} data-tone={item.state}>{item.state}</span>
                {isOverdue(item, today) && <span className={styles.badge} data-tone="Overdue">Overdue</span>}
            </span>
            <dl className={styles.itemFacts}>
                <div><dt>Dates</dt><dd>{fmtRange(item.start, item.end)}<small>{when}</small></dd></div>
                <div><dt>Owner{ownersOf(item).length === 1 ? '' : 's'}</dt><dd>{item.owner || <span className={styles.muted}>Nobody yet</span>}</dd></div>
                <div><dt>Priority</dt><dd><PriorityTag value={item.priority} /></dd></div>
                <div><dt>Effort</dt><dd>{item.effort ? <EffortTag value={item.effort} /> : <span className={styles.muted}>Not rated</span>}</dd></div>
                {blockedText(item, project) && (
                    <div className={styles.itemFactWide}>
                        <dt>Blocked</dt>
                        <dd className={styles.blockedFact}>
                            {blockersOf(item).length > 0 && <span>By {blockersOf(item).join(', ')}</span>}
                            {(waits.length > 0 || item.blockedReason) && (
                                <span className={styles.waitList}>
                                    Waiting for
                                    {waits.map((w) => (
                                        <button key={w.id} type="button" className={styles.waitJob} data-done={w.state === 'Done' || undefined}
                                            onClick={onView ? () => onView(w.id) : undefined} disabled={!onView}>
                                            <span className={styles.ticket}>{ticket(project, w)}</span> {w.name}{w.state === 'Done' && ' ✓'}
                                        </button>
                                    ))}
                                    {item.blockedReason && <span>{item.blockedReason}</span>}
                                </span>
                            )}
                        </dd>
                    </div>
                )}
                <div className={styles.itemFactWide}><dt>Progress</dt><dd><Progress value={item.progress} label={`${item.name} progress`} colour={item.colour} /></dd></div>
                {after.length > 0 && (
                    <div className={styles.itemFactWide}><dt>After</dt><dd>{after.map((i) => `${ticket(project, i)} ${i.name}`.trim()).join(', ')}</dd></div>
                )}
            </dl>
            {item.tags.length > 0 && <Tags tags={item.tags} />}
            {item.description && <section><h4>Description</h4><p>{item.description}</p></section>}
            {item.notes && <section><h4>Notes</h4><p className={styles.notes}><Linkify text={item.notes} /></p></section>}
            <Links urls={item.links} />
        </div>
    )
}
