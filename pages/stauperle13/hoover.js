// The Roborock: what it's doing (with start / pause / send home), the last two weeks of cleaning
// as a chart, anything that needs a person, and how worn the brushes and filter are.
import { useCallback, useEffect, useState } from 'react'
import KioskLayout, { PairForm, kioskFetch } from '../../components/kiosk_layout'
import { VacuumIcon } from '../../components/kiosk_icons'
import { byDay, cleanStreak, duration, isCleaning, isOut, lastRun, problems, ranToday, stateLabel, timeOf } from '../../lib/hoover'
import base from '../../styles/todo.module.scss'
import styles from '../../styles/hoover.module.scss'

const API = '/api/roborock'
const DAYS = 14

function useHoover() {
    const [data, setData] = useState(null)
    const [error, setError] = useState(null)
    const load = useCallback(async (fresh) => {
        try {
            const res = await kioskFetch(`${API}${fresh ? '?fresh=1' : ''}`, { cache: 'no-store' })
            const body = await res.json().catch(() => ({}))
            if (res.status === 401) throw Object.assign(new Error('Not paired'), { code: 'unpaired' })
            setData(body)
            setError(null)
        } catch (err) {
            setError({ message: err.message || 'Couldn’t reach the server', code: err.code })
        }
    }, [])
    // Every 20 s while it's out, every minute otherwise.
    const out = isOut(data)
    useEffect(() => {
        load()
        const id = setInterval(() => { if (document.visibilityState === 'visible') load() }, out ? 20 * 1000 : 60 * 1000)
        return () => clearInterval(id)
    }, [load, out])
    return { data, error, load }
}

// The cleaning history, fetched once a visit (the server keeps it half an hour).
function useHistory(lastBegin) {
    const [history, setHistory] = useState(null)
    useEffect(() => {
        let live = true
        kioskFetch(`${API}?history=1`, { cache: 'no-store' })
            .then((res) => res.json())
            .then((body) => { if (live) setHistory(body) })
            .catch(() => { if (live) setHistory({ ok: false }) })
        return () => { live = false }
    }, [lastBegin]) // a new clean finished: fetch again
    return history
}

const ZONE = 'Europe/Berlin'
const dayIn = (d) => d.toLocaleDateString('en-CA', { timeZone: ZONE })
const when = (unix) => {
    const d = new Date(unix * 1000)
    const now = new Date()
    if (dayIn(d) === dayIn(now)) return `Today ${timeOf(unix)}`
    if (dayIn(d) === dayIn(new Date(now.getTime() - 86400000))) return `Yesterday ${timeOf(unix)}`
    return `${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: ZONE })} ${timeOf(unix)}`
}
const dateLabel = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

export default function Hoover() {
    const { data, error, load } = useHoover()
    const history = useHistory(lastRun(data))
    const [busy, setBusy] = useState(null) // the action being sent
    const [notice, setNotice] = useState(null)
    useEffect(() => {
        if (!notice) return
        const id = setTimeout(() => setNotice(null), 8000)
        return () => clearTimeout(id)
    }, [notice])

    const act = async (action) => {
        setBusy(action)
        try {
            const res = await kioskFetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) })
            const body = await res.json().catch(() => ({}))
            setNotice(res.ok ? { start: 'Cleaning started', pause: 'Paused', home: 'On its way home' }[action] : body.error || 'That didn’t work')
        } catch {
            setNotice('Couldn’t reach the server')
        }
        setBusy(null)
        load(true)
    }

    if (error?.code === 'unpaired') {
        return (
            <KioskLayout title="Hoover">
                <div className={base.center}><p>This screen needs the family key.</p><PairForm onPaired={load} /></div>
            </KioskLayout>
        )
    }

    const ok = data?.ok
    const days = byDay(history?.ok ? history.cleans : [], new Date(), DAYS)

    return (
        <KioskLayout title="Hoover">
            <div className={base.page}>
                {!data && <p className={base.center}>{error ? `${error.message}, retrying…` : 'Asking the hoover…'}</p>}
                {data && !ok && (
                    <section className={`${styles.card} ${styles.hero}`}>
                        <div className={styles.heroText}>
                            <h2>Can’t reach the hoover</h2>
                            <p className={styles.heroSub}>{data.error || 'It may be asleep or offline.'}</p>
                            <Buttons data={data} busy={busy} act={act} />
                        </div>
                    </section>
                )}
                {ok && (
                    <div className={styles.layout}>
                        <Hero data={data} busy={busy} act={act} />
                        <section className={`${styles.card} ${styles.chartCard}`}>
                            <div className={styles.cardHead}>
                                <h3>Last {DAYS} days</h3>
                                <span>{history ? (history.ok ? 'm² cleaned each day' : 'History unavailable') : 'Loading…'}</span>
                            </div>
                            <Stats days={days} totals={history?.ok ? history.totals : null} />
                            <Chart days={days} />
                        </section>
                        <Upkeep data={data} />
                    </div>
                )}
                {notice && <div className={base.notice} role="status">{notice}</div>}
            </div>
        </KioskLayout>
    )
}

// What it's doing: a ring (cleaning progress while it's out, else the battery), when it last ran,
// and the buttons that fit.
function Hero({ data, busy, act }) {
    const out = isOut(data)
    const cleaning = isCleaning(data)
    const progress = out && data.cleanPercent != null
    const value = progress ? data.cleanPercent : data.battery ?? 0
    const r = 52
    const c = 2 * Math.PI * r
    const t = lastRun(data)
    return (
        <section className={`${styles.card} ${styles.hero} ${data.error ? styles.heroAlert : ''}`}>
            <div className={styles.ring} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-label={progress ? 'Cleaning progress' : 'Battery'}>
                <svg viewBox="0 0 120 120" aria-hidden="true">
                    <circle cx="60" cy="60" r={r} className={styles.ringTrack} />
                    <circle cx="60" cy="60" r={r} className={`${styles.ringValue} ${progress ? styles.ringProgress : ''}`}
                        strokeDasharray={`${(c * value) / 100} ${c}`} transform="rotate(-90 60 60)" />
                </svg>
                <span className={styles.ringInside}>
                    <VacuumIcon className={`${styles.ringIcon} ${cleaning ? styles.spin : ''}`} />
                    <b>{value}%</b>
                    <small>{progress ? 'done' : 'battery'}</small>
                </span>
            </div>
            <div className={styles.heroText}>
                <h2>{stateLabel(data)}</h2>
                <p className={styles.heroSub}>
                    {out
                        ? [data.cleanAreaM2 != null && `${data.cleanAreaM2} m²`, data.cleanTimeS != null && duration(data.cleanTimeS), `battery ${data.battery}%`].filter(Boolean).join(' · ')
                        : t
                            ? <>Last ran <b>{when(t)}</b>{data.lastClean?.areaM2 != null && ` · ${data.lastClean.areaM2} m²`}{data.lastClean?.durationS != null && ` · ${duration(data.lastClean.durationS)}`}</>
                            : 'No cleans yet'}
                </p>
                {!out && t && !ranToday(data) && <p className={styles.due}>It hasn’t run today. It should run at least once a day.</p>}
                <Buttons data={data} busy={busy} act={act} />
            </div>
        </section>
    )
}

function Buttons({ data, busy, act }) {
    const out = isOut(data)
    const cleaning = isCleaning(data)
    return (
        <div className={styles.buttons}>
            {!cleaning && (
                <button type="button" className={`${styles.big} ${base.primary}`} onClick={() => act('start')} disabled={Boolean(busy)}>
                    {busy === 'start' ? 'Starting…' : data?.state === 'paused' ? 'Carry on' : 'Start cleaning'}
                </button>
            )}
            {cleaning && (
                <button type="button" className={styles.big} onClick={() => act('pause')} disabled={Boolean(busy)}>
                    {busy === 'pause' ? 'Pausing…' : 'Pause'}
                </button>
            )}
            {out && !['returning_home', 'docking'].includes(data.state) && (
                <button type="button" className={styles.big} onClick={() => act('home')} disabled={Boolean(busy)}>
                    {busy === 'home' ? 'Sending…' : 'Send home'}
                </button>
            )}
        </div>
    )
}

// Three figures: days in a row, days run out of the fortnight, and all time.
function Stats({ days, totals }) {
    const ran = days.filter((d) => d.count).length
    const streak = cleanStreak(days)
    return (
        <div className={styles.stats}>
            <div className={styles.stat}>
                <b>{streak}</b>
                <span>{streak === 1 ? 'day' : 'days'} in a row</span>
            </div>
            <div className={styles.stat}>
                <b>{ran}<small>/{days.length}</small></b>
                <span>days cleaned</span>
            </div>
            <div className={styles.stat}>
                <b>{totals?.areaM2 != null ? Math.round(totals.areaM2).toLocaleString('en-GB') : '–'}<small> m²</small></b>
                <span>{totals?.count != null ? `all time · ${totals.count} cleans` : 'all time'}</span>
            </div>
        </div>
    )
}

// m² cleaned each day. A day it didn't run shows as a small mark on the baseline. Tapping (or
// pointing at) a day shows its figures underneath; the biggest day carries its number.
function Chart({ days }) {
    const [picked, setPicked] = useState(null)
    const slot = 40
    const barW = 22
    const plotH = 100
    const top = 18
    const W = days.length * slot
    const max = Math.max(10, ...days.map((d) => d.areaM2))
    // Two clean steps up the axis: 0, 40, 80 for a biggest day of 62 m².
    const step = [5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200, 250, 500].find((s) => s * 2 >= max) || Math.ceil(max / 2)
    const yMax = step * 2
    const y = (v) => top + plotH - (v / yMax) * plotH
    const biggest = days.reduce((a, d) => (d.areaM2 > a.areaM2 ? d : a), days[0])
    const shown = days.find((d) => d.day === picked) || days[days.length - 1]
    const today = days[days.length - 1].day
    const bar = (x, h) => `M${x},${top + plotH} v${-(h - 4)} q0,-4 4,-4 h${barW - 8} q4,0 4,4 v${h - 4} z` // rounded top, square base

    return (
        <figure className={styles.chart}>
            <svg viewBox={`-30 0 ${W + 30} ${top + plotH + 26}`} role="img" aria-label={`Area cleaned per day: ${days.map((d) => `${dateLabel(d.day)} ${d.count ? `${d.areaM2} m²` : 'no clean'}`).join(', ')}`}>
                {[0, yMax / 2, yMax].map((v) => (
                    <g key={v}>
                        <line x1="0" x2={W} y1={y(v)} y2={y(v)} className={styles.grid} />
                        <text x="-8" y={y(v) + 4} textAnchor="end" className={styles.axis}>{v}</text>
                    </g>
                ))}
                {days.map((d, i) => {
                    const x = i * slot + (slot - barW) / 2
                    const h = Math.max(6, (d.areaM2 / yMax) * plotH)
                    const on = d.day === shown.day
                    return (
                        <g key={d.day}>
                            {d.count
                                ? <path d={bar(x, h)} className={`${styles.bar} ${on ? styles.barOn : ''}`} />
                                : <circle cx={x + barW / 2} cy={top + plotH - 3} r="3" className={styles.missed} />}
                            {d === biggest && d.count > 0 && <text x={x + barW / 2} y={y(d.areaM2) - 6} textAnchor="middle" className={styles.value}>{d.areaM2}</text>}
                            <text x={x + barW / 2} y={top + plotH + 18} textAnchor="middle" className={`${styles.axis} ${d.day === today ? styles.axisToday : ''}`}>
                                {dateLabel(d.day).slice(0, 1)}
                            </text>
                            {/* The whole column is the target, bigger than the bar. */}
                            <rect x={i * slot} y="0" width={slot} height={top + plotH + 26} className={styles.hit}
                                onPointerEnter={() => setPicked(d.day)} onClick={() => setPicked(d.day)} />
                        </g>
                    )
                })}
            </svg>
            <figcaption className={styles.caption}>
                <b>{shown.day === today ? 'Today' : dateLabel(shown.day)}</b>
                {shown.count
                    ? <span>{shown.areaM2} m² · {shown.minutes} min{shown.count > 1 ? ` · ${shown.count} cleans` : ''}</span>
                    : <span className={styles.captionMissed}>{shown.day === today ? 'Not run yet' : 'Didn’t run'}</span>}
            </figcaption>
        </figure>
    )
}

// Anything that needs a person, and how worn the brushes and filter are.
function Upkeep({ data }) {
    const todo = problems(data)
    return (
        <section className={`${styles.card} ${styles.upkeep}`}>
            {todo.length > 0 && (
                <div className={styles.problems}>
                    <h3>Needs a person</h3>
                    <ul>{todo.map((t) => <li key={t}>{t}</li>)}</ul>
                </div>
            )}
            {data.parts?.length > 0 && (
                <>
                    <h3>Brushes &amp; filter</h3>
                    <ul className={styles.parts}>
                        {data.parts.map((p) => (
                            <li key={p.name} className={p.left <= 10 ? styles.worn : ''}>
                                <span>{p.name}</span>
                                <span className={styles.partBar}><span style={{ width: `${p.left}%` }} /></span>
                                <b>{p.left}%</b>
                            </li>
                        ))}
                    </ul>
                </>
            )}
            {!todo.length && !data.parts?.length && <p className={styles.heroSub}>Nothing needs doing.</p>}
        </section>
    )
}
