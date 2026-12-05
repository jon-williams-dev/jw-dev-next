// The kids' to-do lists: a column each on the hallway screen, ticked off with a tap, each job
// earning screen time (up to 30 minutes a day; more goes into their bank, to spend another day).
// Finishing every job keeps a streak going and earns a star. One child at a time on a phone.
//
// Parents change the lists from their phones: unlock once with the parents' PIN (remembered on that
// phone), then add jobs for a day or to repeat on chosen weekdays, change or drop one for a single
// day, and plan the days ahead. On the hallway screen the PIN is asked for every time and forgotten
// again on Done, on leaving the page, or when the screen goes back home when nobody's using it.

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import KioskLayout, { PairForm, isKioskMode, kioskFetch, parentKey, setParentKey } from '../../components/kiosk_layout'
import Earnings from '../../components/todo_earnings'
import { JOKE_SETS } from '../../lib/jokes'
import {
    DAYS_AHEAD, EVERY_DAY, MAX_SCREEN_MINUTES, MILESTONES, MINUTE_CHOICES, SCHOOL_DAYS, WEEKDAYS, WEEKENDS,
    addDays, bankOf, bankedOn, centsFor, euros, dayLabel, dayList, earnedOn, keyOf, progressOf, repeatLabel, skippedOn, weekdayOf,
} from '../../lib/todo'
import styles from '../../styles/todo.module.scss'

const API = '/api/todo'
const POLL_MS = 15 * 1000
const KID_STORAGE = 'stauperle13:todo-kid' // whose list a phone shows

// The shared lists, kept in step with the server like the shopping list.
function useTodo() {
    const [data, setData] = useState(null)
    const [error, setError] = useState(null)
    const pending = useRef(0)

    const load = useCallback(async () => {
        if (pending.current) return
        try {
            const res = await kioskFetch(API, { cache: 'no-store' })
            const body = await res.json().catch(() => ({}))
            if (!res.ok) throw Object.assign(new Error(body.error || `HTTP ${res.status}`), { code: body.code })
            if (!pending.current) setData(body)
            setError(null)
        } catch (err) {
            setError({ message: err.message || 'Couldn’t reach the server', code: err.code })
        }
    }, [])

    useEffect(() => {
        load()
        const id = setInterval(() => { if (document.visibilityState === 'visible') load() }, POLL_MS)
        const onVisible = () => { if (document.visibilityState === 'visible') load() }
        document.addEventListener('visibilitychange', onVisible)
        return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVisible) }
    }, [load])

    // Shows `change` at once (if any), sends the action, then fetches the lists again.
    const send = async (body, change) => {
        if (change) setData((d) => d && change(d))
        pending.current += 1
        let answer
        try {
            const res = await kioskFetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
            answer = { ok: res.ok, status: res.status, ...(await res.json().catch(() => ({}))) }
        } catch {
            answer = { ok: false, status: 0, error: 'Couldn’t reach the server' }
        } finally {
            pending.current -= 1
        }
        await load()
        return answer
    }

    return { data, error, load, send }
}

// A day gone by, fetched when it's shown and kept: the past doesn't change.
function useArchive(day, today) {
    const [days, setDays] = useState({})
    const past = Boolean(day && today && day < today)
    const [version, setVersion] = useState(0)
    const reload = useCallback(() => setVersion((v) => v + 1), [])
    useEffect(() => {
        if (!past || (days[day] && days[day].version === version)) return
        let live = true
        kioskFetch(`${API}?day=${day}`, { cache: 'no-store' })
            .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
            .then((body) => { if (live) setDays((d) => ({ ...d, [day]: { ...body, version } })) })
            .catch(() => { if (live) setDays((d) => ({ ...d, [day]: { ...d[day], failed: !d[day], version } })) })
        return () => { live = false }
    }, [past, day, days, version])
    return [past ? days[day] || null : null, reload]
}

// The first day anything was on the lists: how far back the archive goes.
const firstDayOf = (data) => [...data.days, ...(data.earnedBefore || []), ...data.done, ...(data.spent || []), ...(data.cashouts || [])]
    .reduce((first, x) => (x.day < first ? x.day : first), data.today)

// "today", "tomorrow", else "Wed 9 Dec", for the middle of a sentence.
const inSentence = (day, today) => { const label = dayLabel(day, today); return [addDays(today, -1), today, addDays(today, 1)].includes(day) ? label.toLowerCase() : label }

// The same joke all day for the same child, a different one tomorrow.
const JOKES = JOKE_SETS.filter((s) => s.id === 'classic' || s.id === 'witze').flatMap((s) => s.jokes)
function jokeFor(day, kid) {
    let h = kid * 7919
    for (const c of day) h = (h * 31 + c.charCodeAt(0)) >>> 0
    return JOKES[h % JOKES.length]
}

export default function Todo() {
    const { data, error, load, send } = useTodo()
    const [day, setDay] = useState(null) // the day shown; null = today
    const [kid, setKidRaw] = useState(1) // the child shown on a phone
    const [editing, setEditing] = useState(false)
    const [unlocking, setUnlocking] = useState(false)
    const [kiosk, setKiosk] = useState(true) // until known: treated as the hallway screen
    const [unlockedHere, setUnlockedHere] = useState(false) // the hallway screen: PIN entered, not locked again
    const [notice, setNotice] = useState(null)
    const [earnings, setEarnings] = useState(false) // the Earnings overview instead of the lists
    const [printer, setPrinter] = useState(false) // a receipt printer on this server (the hallway Pi's)
    const [printing, setPrinting] = useState(false)
    useEffect(() => {
        kioskFetch('/api/print', { cache: 'no-store' }).then((r) => r.json()).then((b) => setPrinter(Boolean(b.printer))).catch(() => { })
    }, [])

    useEffect(() => {
        const hallway = isKioskMode()
        setKiosk(hallway)
        // The hallway screen never keeps a PIN (one saved before it became the hallway screen is
        // dropped), and locks again when the page is left.
        if (hallway) setParentKey('')
        try { const k = Number(localStorage.getItem(KID_STORAGE)); if (k) setKidRaw(k) } catch { }
        return () => { if (hallway) setParentKey('', false) }
    }, [])
    const setKid = (k) => {
        setKidRaw(k)
        try { localStorage.setItem(KID_STORAGE, String(k)) } catch { }
    }
    useEffect(() => {
        if (!notice) return
        const id = setTimeout(() => setNotice(null), 6000)
        return () => clearTimeout(id)
    }, [notice])

    const today = data?.today
    const first = data ? firstDayOf(data) : today
    const shown = day && today && day >= first ? day : today
    const past = shown < today
    const [archived, reloadArchive] = useArchive(shown, today)
    const parent = Boolean(data?.parent) && (!kiosk || unlockedHere)
    const lock = () => { setEditing(false); if (kiosk) { setParentKey('', false); setUnlockedHere(false); load() } }
    // A PIN that stopped working (changed on the server) leaves editing.
    useEffect(() => { if (data && !data.parent) setEditing(false) }, [data])

    const act = async (body, change) => {
        const answer = await send(body, change)
        if (!answer.ok) setNotice(answer.error || 'That didn’t work')
        return answer
    }

    const tick = (k, item) => act(
        { action: 'tick', day: today, kid: k, itemId: item.id, done: !item.done },
        (d) => ({ ...d, done: item.done
            ? d.done.filter((x) => !(x.day === today && x.itemId === item.id))
            : [...d.done, { day: today, kid: k, itemId: item.id, minutes: item.minutes }] }),
    )

    const parentButton = !earnings && (
        parent
            ? <button type="button" className={`${styles.parentButton} ${editing ? styles.parentOn : ''}`} onClick={() => (editing ? lock() : setEditing(true))}>{editing ? 'Done' : 'Edit'}</button>
            : <button type="button" className={styles.parentButton} onClick={() => setUnlocking(!unlocking)}>Parents</button>
    )
    const actions = (
        <>
            {printer && !earnings && !past && (
                <button type="button" className={`${styles.parentButton} ${printing ? styles.parentOn : ''}`} onClick={() => setPrinting(!printing)}>Print</button>
            )}
            <button type="button" className={`${styles.parentButton} ${earnings ? styles.parentOn : ''}`} onClick={() => { setEarnings(!earnings); setEditing(false) }}>
                {earnings ? 'Lists' : 'Earnings'}
            </button>
            {parentButton}
        </>
    )

    if (error?.code === 'unpaired') {
        return (
            <KioskLayout title="To-dos">
                <div className={styles.center}><p>This screen needs the family key.</p><PairForm onPaired={load} /></div>
            </KioskLayout>
        )
    }

    return (
        <KioskLayout title={earnings ? 'Earnings' : 'To-dos'} actions={actions}>
            <div className={styles.page}>
                {unlocking && !parent && (
                    <ParentUnlock
                        rejected={Boolean(parentKey()) && data && !data.parent}
                        hallway={kiosk}
                        onUnlock={async (pin) => { setParentKey(pin, !kiosk); setUnlockedHere(kiosk); await load(); setUnlocking(false); setEditing(true) }}
                        onCancel={() => setUnlocking(false)}
                    />
                )}

                {printing && data && !earnings && !past && (
                    <PrintLists data={data} day={shown} today={today} onClose={() => setPrinting(false)} />
                )}

                {!data && <p className={styles.center}>{error ? `${error.message}, retrying…` : 'Loading…'}</p>}

                {data && earnings && <Earnings data={data} today={today} kid={kid} onKid={setKid} />}

                {data && !earnings && (
                    <>
                        <DayPicker today={today} first={first} day={shown} onDay={setDay} />
                        {past && <p className={styles.archiveNote}>{archived?.failed ? 'Couldn’t load this day, try again in a moment.' : !archived ? 'Loading…' : editing && parent ? 'Tap a job to tick it off or untick it, ✎ to change it.' : 'How this day went.'}</p>}
                        {editing && parent && !past && <PocketMoneyRate centsPer30={data.centsPer30} act={act} />}
                        <nav className={styles.kidChips} aria-label="Whose list">
                            {data.kids.map((k) => {
                                const gone = past && archived?.kids?.find((a) => a.id === k.id)
                                const list = past ? gone?.items || [] : dayList(data, shown, k.id)
                                const left = gone ? Math.max(0, gone.total - gone.done) : list.filter((i) => !i.done).length
                                return (
                                    <button key={k.id} type="button" style={{ '--kid': k.colour }} aria-pressed={k.id === kid}
                                        className={`${styles.kidChip} ${k.id === kid ? styles.kidChipOn : ''}`} onClick={() => setKid(k.id)}>
                                        {k.name}
                                        {list.length > 0 && <small>{left || '✓'}</small>}
                                    </button>
                                )
                            })}
                        </nav>
                        <div className={styles.board}>
                            {past ? archived?.kids && data.kids.map((k) => (
                                <PastColumn key={k.id} data={data} kid={k} day={shown} today={today} away={k.id !== kid}
                                    editing={editing && parent} act={async (body) => { const answer = await act(body); reloadArchive(); return answer }}
                                    past={archived.kids.find((a) => a.id === k.id) || { items: [], total: 0, done: 0 }} />
                            )) : data.kids.map((k) => (
                                <KidColumn key={k.id} data={data} kid={k} day={shown} today={today} editing={editing && parent}
                                    away={k.id !== kid} onTick={(item) => tick(k.id, item)} act={act} />
                            ))}
                        </div>
                    </>
                )}
                {notice && <div className={styles.notice} role="status">{notice}</div>}
            </div>
        </KioskLayout>
    )
}

// Prints the day's lists on the hallway's receipt printer, a slip per child, to take away and tick.
function PrintLists({ data, day, today, onClose }) {
    const lists = data.kids.map((k) => ({ kid: k, items: dayList(data, day, k.id) }))
    const [chosen, setChosen] = useState(() => new Set(lists.filter((l) => l.items.length).map((l) => l.kid.id)))
    const [status, setStatus] = useState(null)
    const toggle = (id) => setChosen((c) => { const n = new Set(c); if (n.has(id)) n.delete(id); else n.add(id); return n })
    const print = async () => {
        setStatus('printing')
        const date = new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
        const body = {
            what: 'todo',
            day: day === today ? `Today, ${date}` : date,
            lists: lists.filter((l) => chosen.has(l.kid.id)).map((l) => ({
                name: l.kid.name,
                streak: day === today ? progressOf(data, l.kid.id, today).streak : 0,
                items: l.items.map((i) => ({ name: i.name, minutes: i.minutes, done: i.done })),
            })),
        }
        try {
            const res = await kioskFetch('/api/print', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
            const answer = await res.json().catch(() => ({}))
            setStatus(res.ok ? 'printed' : answer.error || 'That didn’t print')
        } catch {
            setStatus('Couldn’t reach the printer')
        }
    }
    return (
        <div className={styles.unlock}>
            <div className={styles.printKids}>
                <span>Print {inSentence(day, today)}’s list for</span>
                <div>
                    {lists.map(({ kid, items }) => (
                        <button key={kid.id} type="button" style={{ '--kid': kid.colour }} aria-pressed={chosen.has(kid.id)}
                            className={`${styles.kidChip} ${chosen.has(kid.id) ? styles.kidChipOn : ''}`} onClick={() => toggle(kid.id)}>
                            {kid.name}<small>{items.length}</small>
                        </button>
                    ))}
                </div>
            </div>
            <div className={styles.unlockButtons}>
                {status && status !== 'printing' && <span className={status === 'printed' ? styles.printed : styles.danger} role="status">{status === 'printed' ? 'Printed ✓' : status}</span>}
                <button type="button" onClick={onClose}>{status === 'printed' ? 'Close' : 'Cancel'}</button>
                <button type="button" className={styles.primary} onClick={print} disabled={!chosen.size || status === 'printing'}>
                    {status === 'printing' ? 'Printing…' : status === 'printed' ? 'Print again' : 'Print'}
                </button>
            </div>
        </div>
    )
}

function ParentUnlock({ rejected, hallway, onUnlock, onCancel }) {
    const [pin, setPin] = useState('')
    return (
        <form className={styles.unlock} onSubmit={(e) => { e.preventDefault(); if (pin.trim()) onUnlock(pin) }}>
            <label>
                <span>{rejected ? 'That PIN wasn’t accepted, try again' : hallway ? 'Parents’ PIN (asked each time on this screen)' : 'Parents’ PIN, to change the lists from this phone'}</span>
                <input type="password" inputMode="numeric" autoComplete="current-password" value={pin} onChange={(e) => setPin(e.target.value)} autoFocus />
            </label>
            <div className={styles.unlockButtons}>
                <button type="button" onClick={onCancel}>Cancel</button>
                <button type="submit" className={styles.primary}>Unlock</button>
            </div>
        </form>
    )
}

function DayPicker({ today, first, day, onDay }) {
    const last = addDays(today, DAYS_AHEAD)
    return (
        <div className={styles.dayPicker}>
            <button type="button" aria-label="Day before" disabled={day <= first} onClick={() => onDay(addDays(day, -1))}>‹</button>
            <button type="button" className={styles.dayName} onClick={() => onDay(null)} disabled={day === today}>
                {dayLabel(day, today)}
                {day !== today && <small>back to today</small>}
            </button>
            <button type="button" aria-label="Next day" disabled={day >= last} onClick={() => onDay(addDays(day, 1))}>›</button>
        </div>
    )
}

function KidColumn({ data, kid, day, today, editing, away, onTick, act }) {
    const [open, setOpen] = useState(null) // id of the job being changed
    const [renaming, setRenaming] = useState(false)
    const items = dayList(data, day, kid.id)
    const skipped = editing ? skippedOn(data, day, kid.id) : []
    const earned = earnedOn(data, day, kid.id)
    const banked = bankedOn(data, day, kid.id)
    const offered = items.reduce((sum, i) => sum + i.minutes, 0)
    const isToday = day === today
    const progress = progressOf(data, kid.id, today)
    const bank = bankOf(data, kid.id, today)
    const allDone = isToday && items.length > 0 && items.every((i) => i.done)
    const left = items.filter((i) => !i.done).length

    return (
        <section className={`${styles.column} ${away ? styles.away : ''} ${allDone ? styles.allDone : ''}`} style={{ '--kid': kid.colour }} aria-label={kid.name}>
            <header className={styles.kidHead}>
                <span className={styles.avatar} aria-hidden="true">{kid.name.slice(0, 1).toUpperCase()}</span>
                {renaming
                    ? <RenameKid kid={kid} onDone={async (name) => { setRenaming(false); if (name && name !== kid.name) await act({ action: 'rename', kid: kid.id, name }) }} />
                    : editing
                        ? <button type="button" className={styles.kidName} onClick={() => setRenaming(true)}>{kid.name} <small>rename</small></button>
                        : <h2 className={styles.kidName}>{kid.name}</h2>}
                <span className={styles.left}>{items.length ? (left ? `${left} to do` : 'All done') : ''}</span>
            </header>

            <Progress progress={progress} />

            <ScreenTime earned={earned} banked={banked} offered={offered} isToday={isToday}
                spent={isToday ? bank.spentToday.reduce((sum, x) => sum + x.minutes, 0) : 0} />

            {isToday && <Bank kid={kid} bank={bank} today={today} centsPer30={data.centsPer30} editing={editing} act={act} />}

            {allDone && !editing && <Celebration day={day} kid={kid} earned={earned} streak={progress.streak} />}

            <ul className={styles.items}>
                {items.map((item) => (
                    <li key={item.id}>
                        {editing && open === item.id ? (
                            <JobEditor item={item} day={day} today={today}
                                onCancel={() => setOpen(null)}
                                onSave={async (body) => { setOpen(null); await act({ action: 'edit', id: item.id, day, ...body }) }}
                                onRemove={async (scope) => { setOpen(null); await act({ action: 'remove', id: item.id, day, scope }) }} />
                        ) : (
                            <button type="button"
                                className={`${styles.item} ${item.done ? styles.done : ''} ${!isToday && !editing ? styles.later : ''}`}
                                aria-pressed={isToday ? item.done : undefined}
                                disabled={!editing && !isToday}
                                onClick={() => (editing ? setOpen(item.id) : onTick(item))}>
                                <span className={styles.check} aria-hidden="true">{item.done ? '✓' : ''}</span>
                                <span className={styles.itemName}>
                                    {item.name}
                                    {item.routine && editing && <small>{repeatLabel(item.routine.days)}</small>}
                                </span>
                                {item.minutes > 0 && <span className={styles.minutes} title="Screen time"><ScreenIcon />+{item.minutes} min</span>}
                                {editing && <span className={styles.editHint} aria-hidden="true">✎</span>}
                            </button>
                        )}
                    </li>
                ))}
            </ul>
            {!items.length && <p className={styles.empty}>{editing ? 'Nothing yet for this day.' : 'Nothing to do. Lucky!'}</p>}

            {editing && skipped.length > 0 && (
                <div className={styles.skipped}>
                    <span>Taken off this day:</span>
                    {skipped.map((r) => (
                        <button key={r.id} type="button" onClick={() => act({ action: 'unskip', id: r.id, day })}>{r.name} <small>put back</small></button>
                    ))}
                </div>
            )}

            {editing && <AddJob data={data} kid={kid} day={day} today={today} items={items} act={act} />}
        </section>
    )
}

// A day gone by, read-only: what was on the list, what got ticked off and what it earned.
function PastColumn({ data, kid, day, today, away, past, editing, act }) {
    const [open, setOpen] = useState(null) // id of the job being changed
    const { items, total, done } = past
    const raw = items.filter((i) => i.done).reduce((sum, i) => sum + i.minutes, 0)
    const earned = Math.min(MAX_SCREEN_MINUTES, raw)
    const banked = raw - earned
    const used = (data.spent || []).filter((s) => s.kid === kid.id && s.day === day).reduce((sum, s) => sum + s.minutes, 0)
    const swaps = (data.cashouts || []).filter((c) => c.kid === kid.id && c.day === day)
    const allDone = total > 0 && done >= total
    const facts = [
        `${earned} min screen time earned`,
        banked > 0 && `+${banked} to the bank`,
        used > 0 && `${used} min from the bank`,
        swaps.length > 0 && `${swaps.reduce((sum, c) => sum + c.minutes, 0)} min swapped for ${euros(swaps.reduce((sum, c) => sum + c.cents, 0))}`,
    ].filter(Boolean)
    return (
        <section className={`${styles.column} ${away ? styles.away : ''} ${allDone ? styles.allDone : ''}`} style={{ '--kid': kid.colour }} aria-label={`${kid.name}, ${dayLabel(day, today)}`}>
            <header className={styles.kidHead}>
                <span className={styles.avatar} aria-hidden="true">{kid.name.slice(0, 1).toUpperCase()}</span>
                <h2 className={styles.kidName}>{kid.name}</h2>
                <span className={`${styles.left} ${allDone ? styles.pastStar : ''}`}>
                    {!total ? '' : allDone ? <><StarIcon /> All done</> : `${done} of ${total} done`}
                </span>
            </header>
            {(total > 0 || raw > 0 || used > 0 || swaps.length > 0) && (
                <div className={styles.screenTime}>
                    <div className={styles.meter} role="meter" aria-valuemin={0} aria-valuemax={MAX_SCREEN_MINUTES} aria-valuenow={earned} aria-label="Screen time earned">
                        <span style={{ width: `${(100 * earned) / MAX_SCREEN_MINUTES}%` }} />
                    </div>
                    <span className={styles.meterText}>{facts.join(' · ')}</span>
                </div>
            )}
            <ul className={styles.items}>
                {items.map((item) => {
                    const row = (
                        <>
                            <span className={styles.check} aria-hidden="true">{item.done ? '✓' : ''}</span>
                            <span className={styles.itemName}>{item.name}{!item.done && <small>not done</small>}</span>
                            {item.minutes > 0 && <span className={styles.minutes} title="Screen time"><ScreenIcon />+{item.minutes} min</span>}
                        </>
                    )
                    return (
                        <li key={item.id}>
                            {editing && open === item.id ? (
                                <JobEditor item={item} day={day} today={today} past
                                    onCancel={() => setOpen(null)}
                                    onSave={async (body) => { setOpen(null); await act({ action: 'edit', id: item.id, day, ...body, scope: 'day' }) }}
                                    onRemove={async () => { setOpen(null); await act({ action: 'remove', id: item.id, day, kid: kid.id, scope: 'day' }) }} />
                            ) : editing ? (
                                <div className={styles.pastRow}>
                                    <button type="button" className={`${styles.item} ${item.done ? styles.done : styles.missed}`} aria-pressed={item.done}
                                        onClick={() => act({ action: 'tick', day, kid: kid.id, itemId: item.id, done: !item.done })}>
                                        {row}
                                    </button>
                                    <button type="button" className={styles.pastEdit} aria-label={`Change ${item.name}`} onClick={() => setOpen(item.id)}>✎</button>
                                </div>
                            ) : (
                                <div className={`${styles.item} ${item.done ? styles.done : styles.missed}`}>{row}</div>
                            )}
                        </li>
                    )
                })}
            </ul>
            {!items.length && <p className={styles.empty}>Nothing on this day.</p>}
            {editing && <AddJob data={data} kid={kid} day={day} today={today} items={items} act={act} />}
        </section>
    )
}

function RenameKid({ kid, onDone }) {
    const [name, setName] = useState(kid.name)
    return (
        <form className={styles.rename} onSubmit={(e) => { e.preventDefault(); onDone(name.trim()) }}>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} autoFocus aria-label="Name" />
            <button type="submit">Save</button>
        </form>
    )
}

// The streak (days in a row with every job done), the stars (every such day ever) and this week.
function Progress({ progress }) {
    const { streak, stars, week } = progress
    const said = { done: 'all done', missed: 'not finished', today: 'today, still going', none: 'nothing on', later: 'still to come' }
    return (
        <div className={styles.progress}>
            <span className={`${styles.streak} ${streak ? '' : styles.quiet}`} title="Days in a row with everything done">
                <FlameIcon /> {streak} {streak === 1 ? 'day' : 'days'}
            </span>
            <span className={`${styles.stars} ${stars ? '' : styles.quiet}`} title="Days with everything done">
                <StarIcon /> {stars}
            </span>
            <ol className={styles.week} aria-label="This week">
                {week.map((state, i) => (
                    <li key={i} className={styles[`week_${state}`]} aria-label={`${WEEKDAYS[i]}: ${said[state]}`}>
                        <i />{WEEKDAYS[i].slice(0, 1)}
                    </li>
                ))}
            </ol>
        </div>
    )
}

// How much screen time the day's jobs have earned so far, out of what they could (up to 30 min a
// day), with what went to the bank and what came out of it.
function ScreenTime({ earned, banked, spent, offered, isToday }) {
    if (!offered && !earned && !spent) return null
    const limit = Math.min(MAX_SCREEN_MINUTES, offered)
    return (
        <div className={styles.screenTime}>
            {offered > 0 && (
                <div className={styles.meter} role="meter" aria-valuemin={0} aria-valuemax={MAX_SCREEN_MINUTES} aria-valuenow={earned} aria-label="Screen time earned">
                    <span style={{ width: `${(100 * earned) / MAX_SCREEN_MINUTES}%` }} />
                    {limit < MAX_SCREEN_MINUTES && <i style={{ left: `${(100 * limit) / MAX_SCREEN_MINUTES}%` }} />}
                </div>
            )}
            <span className={styles.meterText}>
                {offered > 0 && (isToday ? <><b>{earned}</b> of {limit} min screen time</> : <>Up to {limit} min screen time</>)}
                {offered > MAX_SCREEN_MINUTES && (isToday
                    ? <> · <span className={styles.toBank}>+{banked} min to the bank</span></>
                    : <> · {offered - MAX_SCREEN_MINUTES} more for the bank</>)}
                {spent > 0 && <>{offered > 0 && ' · '}<span className={styles.toBank}>+{spent} min from the bank</span></>}
            </span>
        </div>
    )
}

const SPEND_CHOICES = [10, 15, 30]

// The screen time bank: what's saved up, used today as screen time or swapped for pocket money
// (either undone the same day if it was a slip), and the pocket money still to be handed over.
function Bank({ kid, bank, today, centsPer30, editing, act }) {
    const [open, setOpen] = useState(false)
    const { balance, spentToday, owed } = bank
    if (!balance && !spentToday.length && !owed.length) return null
    const choices = [...new Set([...SPEND_CHOICES.filter((m) => m < balance), balance])].filter((m) => m > 0)
    const label = (m) => (m === balance && m > SPEND_CHOICES[SPEND_CHOICES.length - 1] ? `All ${m} min` : `${m} min`)
    const owedCents = owed.reduce((sum, c) => sum + c.cents, 0)
    const run = async (body) => { setOpen(false); await act(body) }
    return (
        <div className={styles.bank}>
            <div className={styles.bankLine}>
                <button type="button" className={styles.bankButton} aria-expanded={open} onClick={() => setOpen(!open)}>
                    <BankIcon /> <span>Bank: <b>{balance} min</b></span> <small>{open ? 'close' : balance ? 'use it' : ''}</small>
                </button>
                {owedCents > 0 && <span className={styles.owed}>{euros(owedCents)} pocket money to collect</span>}
            </div>
            {open && (
                <div className={styles.bankPanel}>
                    {balance > 0 ? (
                        <>
                            <div className={styles.bankRow}>
                                <span><ScreenIcon /> Screen time today:</span>
                                {choices.map((m) => (
                                    <button key={m} type="button" onClick={() => run({ action: 'spend', kid: kid.id, minutes: m })}>{label(m)}</button>
                                ))}
                            </div>
                            {centsPer30 > 0 && (
                                <div className={styles.bankRow}>
                                    <span>€ Pocket money:</span>
                                    {choices.map((m) => (
                                        <button key={m} type="button" className={styles.money} onClick={() => run({ action: 'cashout', kid: kid.id, minutes: m })}>
                                            {label(m)} → {euros(centsFor(m, centsPer30))}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </>
                    ) : <span>The bank is empty. Earn more than {MAX_SCREEN_MINUTES} min in a day to save some up.</span>}
                    {spentToday.map((x) => (
                        <button key={x.id} type="button" className={styles.undo} onClick={() => act({ action: 'unspend', id: x.id })}>
                            Used {x.minutes} min today <small>undo</small>
                        </button>
                    ))}
                </div>
            )}
            {(open || editing) && owed.map((c) => (
                <div key={c.id} className={styles.owedRow}>
                    <span>{c.minutes} min → <b>{euros(c.cents)}</b> to collect</span>
                    {editing
                        ? <button type="button" className={styles.paid} onClick={() => act({ action: 'paid', id: c.id })}>Paid</button>
                        : c.day === today && <button type="button" className={styles.undoSmall} onClick={() => act({ action: 'uncashout', id: c.id })}>undo</button>}
                </div>
            ))}
        </div>
    )
}

// Parents: how much pocket money 30 banked minutes are worth.
const RATE_CHOICES = [0, 50, 100, 150, 200]
function PocketMoneyRate({ centsPer30, act }) {
    return (
        <div className={styles.rate}>
            <span>Pocket money for 30 banked min:</span>
            <div className={styles.choices} role="group" aria-label="Pocket money rate">
                {[...new Set([...RATE_CHOICES, centsPer30])].sort((a, b) => a - b).map((c) => (
                    <button key={c} type="button" aria-pressed={c === centsPer30} className={c === centsPer30 ? styles.chosen : ''}
                        onClick={() => c !== centsPer30 && act({ action: 'rate', centsPer30: c })}>
                        {c ? euros(c) : 'Off'}
                    </button>
                ))}
            </div>
        </div>
    )
}

function Celebration({ day, kid, earned, streak }) {
    const [setup, punchline] = jokeFor(day, kid.id)
    const [shown, setShown] = useState(false)
    const milestone = MILESTONES[streak]
    return (
        <div className={`${styles.celebration} ${milestone ? styles.milestone : ''}`}>
            <div className={styles.confetti} aria-hidden="true">{Array.from({ length: milestone ? 28 : 14 }, (_, i) => <i key={i} style={{ '--i': i }} />)}</div>
            {milestone && <p className={styles.milestoneText}><FlameIcon /> {streak}-day streak! {milestone}</p>}
            <p className={styles.hooray}>All done, {kid.name}! {earned > 0 && <><ScreenIcon /> {earned} min earned</>}</p>
            <button type="button" className={styles.joke} onClick={() => setShown(!shown)}>
                <span>{setup}</span>
                <b>{shown ? punchline : 'Tap for the answer'}</b>
            </button>
        </div>
    )
}

function FlameIcon() {
    return (
        <svg className={styles.screenIcon} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M12.5 2.5c.6 3.2-1 5-2.6 6.8C8.3 11 7 12.6 7 15a5 5 0 0 0 10 0c0-1.6-.6-3-1.6-4.2-.2 1.4-.9 2.4-2 2.9.6-3.6-.2-7.6-.9-11.2Z" />
        </svg>
    )
}

function StarIcon() {
    return (
        <svg className={styles.screenIcon} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="m12 2.8 2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3-4.6-4.4 6.3-.9Z" />
        </svg>
    )
}

function BankIcon() {
    return (
        <svg className={styles.screenIcon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 9.5 12 4l9 5.5M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20.5h18" />
        </svg>
    )
}

// A game controller: marks minutes as screen time. Drawn, as the Pi may have no emoji font.
function ScreenIcon() {
    return (
        <svg className={styles.screenIcon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M7 7h10a5 5 0 0 1 4.8 6.4l-.9 3.1a2.5 2.5 0 0 1-4.3.9L14.5 15h-5l-2.1 2.4a2.5 2.5 0 0 1-4.3-.9l-.9-3.1A5 5 0 0 1 7 7Z" />
            <path d="M7.5 10v3M6 11.5h3" />
            <circle cx="16" cy="11" r=".6" fill="currentColor" />
            <circle cx="17.5" cy="13" r=".6" fill="currentColor" />
        </svg>
    )
}

function MinutePicker({ value, onChange }) {
    return (
        <div className={styles.field}>
            <span className={styles.fieldLabel}><ScreenIcon /> Screen time earned ({MAX_SCREEN_MINUTES} min a day, more goes to the bank)</span>
            <div className={styles.choices} role="group" aria-label="Screen time earned">
                {MINUTE_CHOICES.map((m) => (
                    <button key={m} type="button" aria-pressed={value === m} className={value === m ? styles.chosen : ''} onClick={() => onChange(m)}>
                        {m ? `+${m} min` : 'None'}
                    </button>
                ))}
            </div>
        </div>
    )
}

// Which weekdays a job repeats on: '' is just the one day.
function RepeatPicker({ value, onChange, day, today, allowOnce = true }) {
    const toggle = (i) => {
        const base = value || '0000000'
        const next = base.split('').map((c, j) => (j === i ? (c === '1' ? '0' : '1') : c)).join('')
        onChange(next.includes('1') ? next : allowOnce ? '' : base)
    }
    const presets = [
        ...(allowOnce ? [['', `Just ${inSentence(day, today)}`]] : []),
        [EVERY_DAY, 'Every day'], [SCHOOL_DAYS, 'Mon–Fri'], [WEEKENDS, 'Weekends'],
    ]
    return (
        <div className={styles.repeat}>
            <span className={styles.fieldLabel}>Repeat</span>
            <div className={styles.choices} role="group" aria-label="Repeat">
                {presets.map(([days, label]) => (
                    <button key={label} type="button" aria-pressed={value === days} className={value === days ? styles.chosen : ''} onClick={() => onChange(days)}>{label}</button>
                ))}
            </div>
            <div className={styles.weekdays} role="group" aria-label="Repeat on">
                {WEEKDAYS.map((w, i) => (
                    <button key={w} type="button" aria-pressed={value[i] === '1'} className={value[i] === '1' ? styles.chosen : ''} onClick={() => toggle(i)}>{w.slice(0, 2)}</button>
                ))}
            </div>
        </div>
    )
}

function AddJob({ data, kid, day, today, items, act }) {
    const [name, setName] = useState('')
    const [minutes, setMinutes] = useState(0)
    const [days, setDays] = useState('')
    const [busy, setBusy] = useState(false)
    const listId = useId()
    const onList = new Set(items.map((i) => keyOf(i.name)))
    const usual = useMemo(() => data.history.filter((h) => !onList.has(keyOf(h.name))).slice(0, 8), [data.history, items]) // eslint-disable-line react-hooks/exhaustive-deps

    // A name used before brings back its screen time.
    const typed = (value) => {
        setName(value)
        const known = data.history.find((h) => keyOf(h.name) === keyOf(value))
        if (known) setMinutes(known.minutes)
    }
    const submit = async (e) => {
        e?.preventDefault()
        if (!name.trim() || busy) return
        setBusy(true)
        const answer = await act({ action: 'add', kid: kid.id, day, name, minutes, days: days || undefined })
        setBusy(false)
        if (answer.ok) { setName(''); setMinutes(0); setDays('') }
    }
    return (
        <form className={styles.add} onSubmit={submit}>
            <div className={styles.addRow}>
                <input value={name} onChange={(e) => typed(e.target.value)} placeholder={`Add a job for ${kid.name}`} list={listId} maxLength={60} enterKeyHint="done" />
                <button type="submit" className={styles.primary} disabled={!name.trim() || busy}>Add</button>
            </div>
            <datalist id={listId}>{data.history.map((h) => <option key={h.name} value={h.name} />)}</datalist>
            {name.trim() ? (
                <>
                    <MinutePicker value={minutes} onChange={setMinutes} />
                    {day >= today && <RepeatPicker value={days} day={day} today={today} onChange={setDays} />}
                    {days && <p className={styles.hint}>Repeats {repeatLabel(days)}, from {inSentence(day, today)}.{days[weekdayOf(day)] !== '1' && ` Not on ${WEEKDAYS[weekdayOf(day)]}s, so not on this list.`}</p>}
                </>
            ) : usual.length > 0 && (
                <div className={styles.usual}>
                    {usual.map((h) => (
                        <button key={h.name} type="button" onClick={() => typed(h.name)}>{h.name}{h.minutes > 0 && <small> <ScreenIcon />+{h.minutes} min</small>}</button>
                    ))}
                </div>
            )}
        </form>
    )
}

// On a day gone by (`past`) a change is for that day only, and a job no longer on the lists can
// only be taken off.
function JobEditor({ item, day, today, past = false, onSave, onRemove, onCancel }) {
    const [name, setName] = useState(item.name)
    const [minutes, setMinutes] = useState(item.minutes)
    const [days, setDays] = useState(item.routine?.days || '')
    const [scope, setScope] = useState('all') // a routine: change it every time, or just this day
    const theDay = dayLabel(day, today)

    return (
        <form className={styles.editor} onSubmit={(e) => { e.preventDefault(); if (name.trim()) onSave({ name, minutes, days: item.routine && scope === 'all' ? days : undefined, scope }) }}>
            {past && item.onList === false ? <p className={styles.hint}>{item.name} isn’t on the lists any more, so it can only be taken off this day.</p> : (
                <>
                    <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label="Job" autoFocus />
                    <MinutePicker value={minutes} onChange={setMinutes} />
                </>
            )}
            {item.routine && !past && (
                <>
                    <div className={styles.choices} role="group" aria-label="Change">
                        <button type="button" aria-pressed={scope === 'all'} className={scope === 'all' ? styles.chosen : ''} onClick={() => setScope('all')}>Every time</button>
                        <button type="button" aria-pressed={scope === 'day'} className={scope === 'day' ? styles.chosen : ''} onClick={() => setScope('day')}>{theDay} only</button>
                    </div>
                    {scope === 'all' && <RepeatPicker value={days} day={day} today={today} onChange={setDays} allowOnce={false} />}
                </>
            )}
            <div className={styles.editorButtons}>
                {!(past && item.onList === false) && <button type="submit" className={styles.primary} disabled={!name.trim()}>Save</button>}
                <button type="button" onClick={onCancel}>Cancel</button>
            </div>
            <div className={styles.editorButtons}>
                {past ? (
                    <button type="button" className={styles.danger} onClick={() => onRemove('day')}>Take off {inSentence(day, today)}</button>
                ) : item.routine ? (
                    <>
                        <button type="button" className={styles.danger} onClick={() => onRemove('day')}>Skip {inSentence(day, today)}</button>
                        <button type="button" className={styles.danger} onClick={() => onRemove('all')}>Stop repeating</button>
                    </>
                ) : (
                    <button type="button" className={styles.danger} onClick={() => onRemove('day')}>Remove</button>
                )}
            </div>
        </form>
    )
}
