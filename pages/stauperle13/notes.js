// The family message board: notes written on a phone ("Back at 6, pizza in the freezer") and
// drawings made with a finger on the hallway screen. Each stays until someone ticks it off, or
// until the day it was left for has passed. The home screen shows them in its Today strip.
import { useCallback, useEffect, useRef, useState } from 'react'
import KioskLayout, { PairForm, isKioskMode, kioskFetch } from '../../components/kiosk_layout'
import { BrushIcon, NoteIcon } from '../../components/kiosk_icons'
import { TIMETABLES } from '../../lib/stauperle_timetables'
import { addDays } from '../../lib/todo'
import base from '../../styles/todo.module.scss'
import styles from '../../styles/notes.module.scss'

const API = '/api/notes'
const POLL_MS = 30 * 1000
const FROM_STORAGE = 'stauperle13:note-from' // who's writing, remembered per phone
const KIDS = TIMETABLES.map((t) => t.name)
const PARENTS = ['Mum', 'Dad'] // as the kids call them, for the From buttons

function useNotes() {
    const [data, setData] = useState(null)
    const [error, setError] = useState(null)
    const load = useCallback(async () => {
        try {
            const res = await kioskFetch(API, { cache: 'no-store' })
            const body = await res.json().catch(() => ({}))
            if (!res.ok) throw Object.assign(new Error(body.error || `HTTP ${res.status}`), { code: body.code })
            setData(body)
            setError(null)
        } catch (err) {
            setError({ message: err.message || 'Couldn’t reach the server', code: err.code })
        }
    }, [])
    useEffect(() => {
        load()
        const id = setInterval(() => { if (document.visibilityState === 'visible') load() }, POLL_MS)
        return () => clearInterval(id)
    }, [load])
    const send = async (body) => {
        try {
            const res = await kioskFetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
            const answer = await res.json().catch(() => ({}))
            await load()
            return res.ok ? { ok: true } : { ok: false, error: answer.error || 'That didn’t work' }
        } catch {
            return { ok: false, error: 'Couldn’t reach the server' }
        }
    }
    return { data, error, load, send }
}

// "just now", "5 min ago", "2 h ago", "yesterday", "Mon 7 Dec".
export function ago(at, now = Date.now()) {
    const min = Math.round((now - Date.parse(at)) / 60000)
    if (min < 1) return 'just now'
    if (min < 60) return `${min} min ago`
    if (min < 12 * 60) return `${Math.round(min / 60)} h ago`
    const d = new Date(at)
    const day = (x) => x.toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin' })
    if (day(d) === day(new Date(now))) return `today ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' })}`
    if (day(d) === addDays(day(new Date(now)), -1)) return 'yesterday'
    return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/Berlin' })
}

export default function Notes() {
    const { data, error, load, send } = useNotes()
    const [mode, setMode] = useState(null) // 'write' | 'draw'
    const [notice, setNotice] = useState(null) // { text, undo? }
    const [kiosk, setKiosk] = useState(false)
    const [now, setNow] = useState(() => Date.now())

    useEffect(() => {
        setKiosk(isKioskMode())
        const id = setInterval(() => setNow(Date.now()), 60 * 1000)
        // ?write=1 / ?draw=1 (from the home screen) open straight away.
        const q = new URLSearchParams(window.location.search)
        if (q.has('write')) setMode('write')
        if (q.has('draw')) setMode('draw')
        return () => clearInterval(id)
    }, [])
    useEffect(() => {
        if (!notice) return
        const id = setTimeout(() => setNotice(null), 8000)
        return () => clearTimeout(id)
    }, [notice])

    const post = async (note) => {
        const answer = await send({ action: 'add', ...note })
        if (!answer.ok) { setNotice({ text: answer.error }); return false }
        setMode(null)
        return true
    }
    const done = async (note) => {
        const answer = await send({ action: 'done', id: note.id })
        setNotice(answer.ok ? { text: 'Ticked off', undo: note.id } : { text: answer.error })
    }

    if (error?.code === 'unpaired') {
        return (
            <KioskLayout title="Notes">
                <div className={base.center}><p>This screen needs the family key.</p><PairForm onPaired={load} /></div>
            </KioskLayout>
        )
    }

    const actions = (
        <>
            <button type="button" className={`${base.parentButton} ${mode === 'write' ? base.parentOn : ''}`} onClick={() => setMode(mode === 'write' ? null : 'write')}>
                <NoteIcon className={styles.buttonIcon} /><span className={styles.buttonText}>Write</span>
            </button>
            <button type="button" className={`${base.parentButton} ${mode === 'draw' ? base.parentOn : ''}`} onClick={() => setMode(mode === 'draw' ? null : 'draw')}>
                <BrushIcon className={styles.buttonIcon} /><span className={styles.buttonText}>Draw</span>
            </button>
        </>
    )

    return (
        <KioskLayout title="Notes" actions={actions}>
            <div className={base.page}>
                {mode === 'write' && <WriteNote kiosk={kiosk} today={data?.today} onPost={post} onCancel={() => setMode(null)} />}
                {mode === 'draw' && <DrawNote kiosk={kiosk} today={data?.today} onPost={post} onCancel={() => setMode(null)} />}

                {!data && <p className={base.center}>{error ? `${error.message}, retrying…` : 'Loading…'}</p>}
                {data && !data.notes.length && !mode && (
                    <div className={base.center}>
                        <p>No notes. Leave one for the family!</p>
                        <div className={styles.emptyButtons}>
                            <button type="button" onClick={() => setMode('write')}><NoteIcon /> Write a note</button>
                            <button type="button" onClick={() => setMode('draw')}><BrushIcon /> Draw something</button>
                        </div>
                    </div>
                )}
                {data && data.notes.length > 0 && (
                    <ul className={styles.board}>
                        {data.notes.map((note, i) => (
                            <li key={note.id} className={styles.note} style={{ '--tilt': `${((i * 37) % 5) - 2}deg`, '--paper': PAPERS[i % PAPERS.length] }}>
                                {note.image && <img src={note.image} alt={`A drawing${note.from ? ` by ${note.from}` : ''}`} className={styles.drawing} />}
                                {note.text && <p className={styles.text}>{note.text}</p>}
                                <footer>
                                    <span>
                                        {note.from && <b>{note.from}</b>}
                                        {note.from && ' · '}{ago(note.at, now)}
                                        {note.until && <> · {note.until === data.today ? 'until tonight' : `until ${new Date(`${note.until}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}`}</>}
                                    </span>
                                    <button type="button" className={styles.done} onClick={() => done(note)} aria-label="Tick off">✓</button>
                                </footer>
                            </li>
                        ))}
                    </ul>
                )}
                {notice && (
                    <div className={base.notice} role="status">
                        {notice.text}
                        {notice.undo && <button type="button" className={styles.undo} onClick={async () => { setNotice(null); await send({ action: 'undo', id: notice.undo }) }}>Undo</button>}
                    </div>
                )}
            </div>
        </KioskLayout>
    )
}

// Sticky-note colours for the cards, in turn.
const PAPERS = ['#ffe28a', '#ffc1d9', '#bfe6ff', '#c8f2c2', '#e3d2ff']

// Who it's from: typed on a phone (and remembered), or a tap on the hallway screen.
function From({ value, onChange, kiosk }) {
    return (
        <div className={styles.from}>
            <span className={base.fieldLabel}>From</span>
            <div className={styles.fromChoices}>
                {[...KIDS, ...PARENTS].map((name) => (
                    <button key={name} type="button" aria-pressed={value === name} className={value === name ? base.chosen : ''} onClick={() => onChange(value === name ? '' : name)}>{name}</button>
                ))}
                {!kiosk && <input value={[...KIDS, ...PARENTS].includes(value) ? '' : value} onChange={(e) => onChange(e.target.value)} placeholder="or type a name" maxLength={24} aria-label="From" />}
            </div>
        </div>
    )
}

function Until({ value, onChange, today }) {
    const choices = [['', 'Until ticked off'], [today, 'Until tonight'], [today && addDays(today, 1), 'Until tomorrow']]
    return (
        <div className={base.choices} role="group" aria-label="How long">
            {choices.map(([day, label]) => (
                <button key={label} type="button" aria-pressed={value === day} className={value === day ? base.chosen : ''} onClick={() => onChange(day)}>{label}</button>
            ))}
        </div>
    )
}

function useFrom(kiosk) {
    const [from, setFromRaw] = useState('')
    useEffect(() => { if (!kiosk) try { setFromRaw(localStorage.getItem(FROM_STORAGE) || '') } catch { } }, [kiosk])
    const setFrom = (name) => {
        setFromRaw(name)
        if (!kiosk) try { localStorage.setItem(FROM_STORAGE, name) } catch { }
    }
    return [from, setFrom]
}

function WriteNote({ kiosk, today, onPost, onCancel }) {
    const [text, setText] = useState('')
    const [from, setFrom] = useFrom(kiosk)
    const [until, setUntil] = useState('')
    const [busy, setBusy] = useState(false)
    const submit = async (e) => {
        e.preventDefault()
        if (!text.trim() || busy) return
        setBusy(true)
        if (await onPost({ text, from, until: until || undefined })) setText('')
        setBusy(false)
    }
    return (
        <form className={styles.compose} onSubmit={submit}>
            <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Back at 6, pizza in the freezer…" maxLength={280} rows={3} autoFocus aria-label="Note" />
            <From value={from} onChange={setFrom} kiosk={kiosk} />
            <Until value={until} onChange={setUntil} today={today} />
            <div className={base.unlockButtons}>
                <button type="button" onClick={onCancel}>Cancel</button>
                <button type="submit" className={base.primary} disabled={!text.trim() || busy}>Pin it up</button>
            </div>
        </form>
    )
}

// ── drawing ─────────────────────────────────────────────────────────────────

const W = 1000
const H = 560
const INKS = ['#ffffff', '#ffd23f', '#ff6fa8', '#4fd1ff', '#3ddc97', '#ff8a3d', '#b18cff']
const SIZES = [6, 14, 28]

// A finger (or mouse) drawing. The strokes are kept, so the last one can be undone.
function DrawNote({ kiosk, today, onPost, onCancel }) {
    const canvas = useRef(null)
    const strokes = useRef([])
    const current = useRef(null)
    const [ink, setInk] = useState(INKS[1])
    const [size, setSize] = useState(SIZES[1])
    const [count, setCount] = useState(0)
    const [from, setFrom] = useFrom(kiosk)
    const [text, setText] = useState('')
    const [until, setUntil] = useState('')
    const [busy, setBusy] = useState(false)

    const paint = useCallback(() => {
        const ctx = canvas.current?.getContext('2d')
        if (!ctx) return
        ctx.clearRect(0, 0, W, H)
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        for (const s of [...strokes.current, current.current].filter(Boolean)) {
            ctx.strokeStyle = s.ink
            ctx.fillStyle = s.ink
            ctx.lineWidth = s.size
            if (s.points.length === 1) {
                ctx.beginPath(); ctx.arc(s.points[0][0], s.points[0][1], s.size / 2, 0, Math.PI * 2); ctx.fill()
                continue
            }
            ctx.beginPath()
            ctx.moveTo(...s.points[0])
            for (const p of s.points.slice(1)) ctx.lineTo(...p)
            ctx.stroke()
        }
    }, [])

    const at = (e) => {
        const box = canvas.current.getBoundingClientRect()
        return [((e.clientX - box.left) / box.width) * W, ((e.clientY - box.top) / box.height) * H]
    }
    const down = (e) => {
        e.preventDefault()
        canvas.current.setPointerCapture(e.pointerId)
        current.current = { ink, size, points: [at(e)] }
        paint()
    }
    const move = (e) => {
        if (!current.current) return
        current.current.points.push(at(e))
        paint()
    }
    const up = () => {
        if (!current.current) return
        strokes.current.push(current.current)
        current.current = null
        setCount(strokes.current.length)
        paint()
    }
    const undo = () => { strokes.current.pop(); setCount(strokes.current.length); paint() }
    const clear = () => { strokes.current = []; setCount(0); paint() }

    const submit = async () => {
        if (!count || busy) return
        setBusy(true)
        const image = canvas.current.toDataURL('image/png')
        if (await onPost({ image, text, from, until: until || undefined })) clear()
        setBusy(false)
    }

    return (
        <div className={styles.compose}>
            <div className={styles.tools}>
                <div className={styles.inks} role="group" aria-label="Colour">
                    {INKS.map((c) => (
                        <button key={c} type="button" aria-pressed={ink === c} aria-label={`Colour ${c}`} className={ink === c ? styles.inkOn : ''} style={{ background: c }} onClick={() => setInk(c)} />
                    ))}
                </div>
                <div className={styles.sizes} role="group" aria-label="Brush">
                    {SIZES.map((s) => (
                        <button key={s} type="button" aria-pressed={size === s} aria-label={`Brush ${s}`} className={size === s ? base.chosen : ''} onClick={() => setSize(s)}>
                            <i style={{ width: Math.max(6, s / 1.6), height: Math.max(6, s / 1.6), background: ink }} />
                        </button>
                    ))}
                </div>
                <button type="button" className={styles.tool} onClick={undo} disabled={!count}>Undo</button>
                <button type="button" className={styles.tool} onClick={clear} disabled={!count}>Clear</button>
                <span className={styles.toolsEnd}>
                    <button type="button" className={styles.tool} onClick={onCancel}>Cancel</button>
                    <button type="button" className={`${styles.tool} ${base.primary}`} onClick={submit} disabled={!count || busy}>Pin it up</button>
                </span>
            </div>
            <canvas ref={canvas} width={W} height={H} className={styles.canvas}
                onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
            {!kiosk && <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a few words (optional)" maxLength={280} aria-label="Words" />}
            <From value={from} onChange={setFrom} kiosk={kiosk} />
            <Until value={until} onChange={setUntil} today={today} />
        </div>
    )
}
