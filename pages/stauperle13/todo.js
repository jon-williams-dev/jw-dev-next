// The kids' to-do lists: a column each on the hallway screen, ticked off with a tap, each job
// earning screen time (up to 30 minutes a day). One child at a time on a phone.
//
// Parents change the lists from their phones: unlock once with the parents' PIN (remembered on that
// phone), then add jobs for a day or to repeat on chosen weekdays, change or drop one for a single
// day, and plan the days ahead. The hallway screen never shows the editing.

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import KioskLayout, { PairForm, isKioskMode, kioskFetch, parentKey, setParentKey } from '../../components/kiosk_layout'
import { JOKE_SETS } from '../../lib/jokes'
import {
    DAYS_AHEAD, EVERY_DAY, MAX_SCREEN_MINUTES, MINUTE_CHOICES, SCHOOL_DAYS, WEEKDAYS, WEEKENDS,
    addDays, dayLabel, dayList, earnedOn, keyOf, repeatLabel, skippedOn, weekdayOf,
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

// "today", "tomorrow", else "Wed 9 Dec", for the middle of a sentence.
const inSentence = (day, today) => { const label = dayLabel(day, today); return day <= addDays(today, 1) ? label.toLowerCase() : label }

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
    const [kiosk, setKiosk] = useState(true) // until known: no parent controls on the hallway screen
    const [notice, setNotice] = useState(null)

    useEffect(() => {
        setKiosk(isKioskMode())
        try { const k = Number(localStorage.getItem(KID_STORAGE)); if (k) setKidRaw(k) } catch { }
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
    const shown = day && today && day >= today ? day : today
    const parent = Boolean(data?.parent) && !kiosk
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

    const parentButton = !kiosk && (
        parent
            ? <button type="button" className={`${styles.parentButton} ${editing ? styles.parentOn : ''}`} onClick={() => setEditing(!editing)}>{editing ? 'Done' : 'Edit'}</button>
            : <button type="button" className={styles.parentButton} onClick={() => setUnlocking(!unlocking)}>Parents</button>
    )

    if (error?.code === 'unpaired') {
        return (
            <KioskLayout title="To-dos">
                <div className={styles.center}><p>This screen needs the family key.</p><PairForm onPaired={load} /></div>
            </KioskLayout>
        )
    }

    return (
        <KioskLayout title="To-dos" actions={parentButton}>
            <div className={styles.page}>
                {unlocking && !parent && (
                    <ParentUnlock
                        rejected={Boolean(parentKey()) && data && !data.parent}
                        onUnlock={async (pin) => { setParentKey(pin); await load(); setUnlocking(false); setEditing(true) }}
                        onCancel={() => setUnlocking(false)}
                    />
                )}

                {!data && <p className={styles.center}>{error ? `${error.message}, retrying…` : 'Loading…'}</p>}

                {data && (
                    <>
                        <DayPicker today={today} day={shown} onDay={setDay} />
                        <nav className={styles.kidChips} aria-label="Whose list">
                            {data.kids.map((k) => {
                                const list = dayList(data, shown, k.id)
                                const left = list.filter((i) => !i.done).length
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
                            {data.kids.map((k) => (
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

function ParentUnlock({ rejected, onUnlock, onCancel }) {
    const [pin, setPin] = useState('')
    return (
        <form className={styles.unlock} onSubmit={(e) => { e.preventDefault(); if (pin.trim()) onUnlock(pin) }}>
            <label>
                <span>{rejected ? 'That PIN wasn’t accepted, try again' : 'Parents’ PIN, to change the lists from this phone'}</span>
                <input type="password" inputMode="numeric" autoComplete="current-password" value={pin} onChange={(e) => setPin(e.target.value)} autoFocus />
            </label>
            <div className={styles.unlockButtons}>
                <button type="button" onClick={onCancel}>Cancel</button>
                <button type="submit" className={styles.primary}>Unlock</button>
            </div>
        </form>
    )
}

function DayPicker({ today, day, onDay }) {
    const last = addDays(today, DAYS_AHEAD)
    return (
        <div className={styles.dayPicker}>
            <button type="button" aria-label="Day before" disabled={day <= today} onClick={() => onDay(addDays(day, -1))}>‹</button>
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
    const offered = Math.min(MAX_SCREEN_MINUTES, items.reduce((sum, i) => sum + i.minutes, 0))
    const isToday = day === today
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

            <ScreenTime earned={earned} offered={offered} isToday={isToday} />

            {allDone && !editing && <Celebration day={day} kid={kid} earned={earned} />}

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

function RenameKid({ kid, onDone }) {
    const [name, setName] = useState(kid.name)
    return (
        <form className={styles.rename} onSubmit={(e) => { e.preventDefault(); onDone(name.trim()) }}>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} autoFocus aria-label="Name" />
            <button type="submit">Save</button>
        </form>
    )
}

// How much screen time the day's jobs have earned so far, out of what they could (up to 30 min).
function ScreenTime({ earned, offered, isToday }) {
    if (!offered && !earned) return null
    return (
        <div className={styles.screenTime}>
            <div className={styles.meter} role="meter" aria-valuemin={0} aria-valuemax={MAX_SCREEN_MINUTES} aria-valuenow={earned} aria-label="Screen time earned">
                <span style={{ width: `${(100 * earned) / MAX_SCREEN_MINUTES}%` }} />
                {offered < MAX_SCREEN_MINUTES && <i style={{ left: `${(100 * offered) / MAX_SCREEN_MINUTES}%` }} />}
            </div>
            <span className={styles.meterText}>
                {isToday ? <><b>{earned}</b> of {offered} min screen time</> : <>Up to {offered} min screen time</>}
            </span>
        </div>
    )
}

function Celebration({ day, kid, earned }) {
    const [setup, punchline] = jokeFor(day, kid.id)
    const [shown, setShown] = useState(false)
    return (
        <div className={styles.celebration}>
            <div className={styles.confetti} aria-hidden="true">{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ '--i': i }} />)}</div>
            <p className={styles.hooray}>All done, {kid.name}! {earned > 0 && <>🎮 {earned} min earned</>}</p>
            <button type="button" className={styles.joke} onClick={() => setShown(!shown)}>
                <span>{setup}</span>
                <b>{shown ? punchline : 'Tap for the answer'}</b>
            </button>
        </div>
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
            <span className={styles.fieldLabel}><ScreenIcon /> Screen time earned (up to {MAX_SCREEN_MINUTES} min a day)</span>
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
                    <RepeatPicker value={days} day={day} today={today} onChange={setDays} />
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

function JobEditor({ item, day, today, onSave, onRemove, onCancel }) {
    const [name, setName] = useState(item.name)
    const [minutes, setMinutes] = useState(item.minutes)
    const [days, setDays] = useState(item.routine?.days || '')
    const [scope, setScope] = useState('all') // a routine: change it every time, or just this day
    const theDay = dayLabel(day, today)

    return (
        <form className={styles.editor} onSubmit={(e) => { e.preventDefault(); if (name.trim()) onSave({ name, minutes, days: item.routine && scope === 'all' ? days : undefined, scope }) }}>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label="Job" autoFocus />
            <MinutePicker value={minutes} onChange={setMinutes} />
            {item.routine && (
                <>
                    <div className={styles.choices} role="group" aria-label="Change">
                        <button type="button" aria-pressed={scope === 'all'} className={scope === 'all' ? styles.chosen : ''} onClick={() => setScope('all')}>Every time</button>
                        <button type="button" aria-pressed={scope === 'day'} className={scope === 'day' ? styles.chosen : ''} onClick={() => setScope('day')}>{theDay} only</button>
                    </div>
                    {scope === 'all' && <RepeatPicker value={days} day={day} today={today} onChange={setDays} allowOnce={false} />}
                </>
            )}
            <div className={styles.editorButtons}>
                <button type="submit" className={styles.primary} disabled={!name.trim()}>Save</button>
                <button type="button" onClick={onCancel}>Cancel</button>
            </div>
            <div className={styles.editorButtons}>
                {item.routine ? (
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
