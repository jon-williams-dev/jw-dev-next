// The Roborock: what it's doing, start / pause / send home, anything that needs a person, the last
// clean, and how worn the brushes and filter are.
import { useCallback, useEffect, useState } from 'react'
import KioskLayout, { PairForm, kioskFetch } from '../../components/kiosk_layout'
import { VacuumIcon } from '../../components/kiosk_icons'
import { duration, isCleaning, isOut, lastRun, problems, ranToday, stateLabel } from '../../lib/hoover'
import base from '../../styles/todo.module.scss'
import styles from '../../styles/hoover.module.scss'

const API = '/api/roborock'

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

const when = (unix) => {
    const d = new Date(unix * 1000)
    const day = (x) => x.toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin' })
    const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' })
    const today = new Date()
    if (day(d) === day(today)) return `Today ${time}`
    if (day(d) === day(new Date(today.getTime() - 86400000))) return `Yesterday ${time}`
    return `${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/Berlin' })} ${time}`
}

export default function Hoover() {
    const { data, error, load } = useHoover()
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
    const out = isOut(data)
    const cleaning = isCleaning(data)
    const todo = problems(data)

    return (
        <KioskLayout title="Hoover">
            <div className={base.page}>
                {!data && <p className={base.center}>{error ? `${error.message}, retrying…` : 'Asking the hoover…'}</p>}
                {data && !ok && (
                    <div className={styles.card}>
                        <p className={styles.offline}>{data.error || 'Couldn’t reach the hoover'}</p>
                        <button type="button" className={`${styles.big} ${base.primary}`} onClick={() => act('start')} disabled={Boolean(busy)}>
                            {busy === 'start' ? 'Starting…' : 'Start cleaning'}
                        </button>
                    </div>
                )}
                {ok && (
                    <div className={styles.layout}>
                        <section className={`${styles.card} ${styles.now}`}>
                            <div className={styles.state}>
                                <VacuumIcon className={`${styles.icon} ${cleaning ? styles.spin : ''}`} />
                                <div>
                                    <h2>{stateLabel(data)}</h2>
                                    <span className={styles.battery}>{data.battery ?? '?'}% battery</span>
                                </div>
                            </div>
                            {out && (
                                <div className={styles.progress}>
                                    {data.cleanPercent != null && (
                                        <div className={styles.bar} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={data.cleanPercent} aria-label="Done">
                                            <span style={{ width: `${data.cleanPercent}%` }} />
                                        </div>
                                    )}
                                    <span>
                                        {[data.cleanPercent != null && `${data.cleanPercent}% done`, data.cleanAreaM2 != null && `${data.cleanAreaM2} m²`, data.cleanTimeS != null && duration(data.cleanTimeS)].filter(Boolean).join(' · ')}
                                    </span>
                                </div>
                            )}
                            <div className={styles.buttons}>
                                {!cleaning && (
                                    <button type="button" className={`${styles.big} ${base.primary}`} onClick={() => act('start')} disabled={Boolean(busy)}>
                                        {busy === 'start' ? 'Starting…' : data.state === 'paused' ? 'Carry on' : 'Start cleaning'}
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
                        </section>

                        {todo.length > 0 && (
                            <section className={`${styles.card} ${styles.problems}`}>
                                <h3>Needs a person</h3>
                                <ul>{todo.map((t) => <li key={t}>{t}</li>)}</ul>
                            </section>
                        )}

                        {lastRun(data) && (
                            <section className={`${styles.card} ${ranToday(data) ? '' : styles.notToday}`}>
                                <h3>Last clean</h3>
                                <p className={styles.last}>
                                    <b>{when(lastRun(data))}</b>
                                    {data.lastClean && <span>{[data.lastClean.areaM2 != null && `${data.lastClean.areaM2} m²`, data.lastClean.durationS != null && duration(data.lastClean.durationS), data.lastClean.complete === false && 'didn’t finish'].filter(Boolean).join(' · ')}</span>}
                                    {!ranToday(data) && !out && <span className={styles.due}>It hasn’t run today: it should run at least once a day.</span>}
                                </p>
                            </section>
                        )}

                        {data.parts?.length > 0 && (
                            <section className={styles.card}>
                                <h3>Brushes &amp; filter</h3>
                                <ul className={styles.parts}>
                                    {data.parts.map((p) => (
                                        <li key={p.name} className={p.left <= 10 ? styles.worn : ''}>
                                            <span>{p.name}</span>
                                            <span className={styles.bar}><span style={{ width: `${p.left}%` }} /></span>
                                            <b>{p.left}%</b>
                                        </li>
                                    ))}
                                </ul>
                            </section>
                        )}
                    </div>
                )}
                {notice && <div className={base.notice} role="status">{notice}</div>}
            </div>
        </KioskLayout>
    )
}
