// The /jw-overlap overview, under the items: what each person has on (jobs, and their workload by
// effort, done and to go), what they've got done (this week, this month or all time) and what got
// done each week, in jobs or workload. People keep a fixed order, so it shows progress, not a ranking.

import { useState } from 'react'
import { EFFORT_WEIGHTS, addDays, effortWeight, fmtShort, ownerOrder, ownerStats, weekOf, weeklyDone } from '../lib/overlap'
import styles from '../styles/overlap.module.scss'

const todayLocal = () => new Date().toLocaleDateString('sv-SE') // YYYY-MM-DD

const PERIODS = [['week', 'This week'], ['month', 'This month'], ['all', 'All time']]
const SERIES = 4 // owners with their own colour; the rest share "Others"
const WEEKS = 8
const MEASURES = [['workload', 'Workload'], ['jobs', 'Jobs']]

// Each owner keeps one colour (--series-1…4, set in the styles), by their place in ownerOrder.
function ownerColours(project) {
    const order = ownerOrder(project)
    return (owner) => {
        const i = order.indexOf(owner)
        return i >= 0 && i < SERIES ? `var(--series-${i + 1})` : 'var(--series-other)'
    }
}

export default function Overview({ project }) {
    const [period, setPeriod] = useState('week')
    const today = todayLocal()
    const from = { week: weekOf(today), month: `${today.slice(0, 8)}01`, all: null }[period]
    const rows = ownerStats(project, today, from)
    if (!rows.length) return null
    const colour = ownerColours(project)
    const top = Math.max(...rows.map((r) => r.done), 1)
    const heaviest = Math.max(...rows.map((r) => r.workload + r.workloadDoneAll), 1)
    const unrated = project.items.filter((i) => !EFFORT_WEIGHTS[i.effort] && !['Done', 'Cancelled'].includes(i.state)).length

    return (
        <section className={styles.card} aria-labelledby="overview-title">
            <div className={styles.cardHead}>
                <h2 id="overview-title">Overview</h2>
                <div className={styles.segmented} role="group" aria-label="Period">
                    {PERIODS.map(([key, label]) => (
                        <button key={key} type="button" aria-pressed={period === key} onClick={() => setPeriod(key)}>{label}</button>
                    ))}
                </div>
            </div>

            <div className={styles.tableScroll}>
                <table className={`${styles.table} ${styles.board}`}>
                    <thead>
                        <tr>
                            <th scope="col">Who</th>
                            <th scope="col" className={styles.num}>Assigned</th>
                            <th scope="col" className={styles.num}>Open</th>
                            <th scope="col">Workload <span className={styles.thNote}>done · to go</span></th>
                            <th scope="col">Jobs done</th>
                            <th scope="col" className={styles.num}>On time</th>
                            <th scope="col" className={styles.num}>Overdue now</th>
                            <th scope="col" className={styles.num}>Blocking</th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((r) => (
                            <tr key={r.owner}>
                                <td className={styles.nowrap}><span className={styles.swatch} style={{ background: colour(r.owner) }} aria-hidden="true" /> {r.owner}</td>
                                <td className={styles.num}>{r.assigned}</td>
                                <td className={styles.num}>{r.open}</td>
                                <td>
                                    <WorkBar done={r.workloadDoneAll} open={r.workload} max={heaviest} colour={colour(r.owner)} />
                                    <span className={styles.cellNote}>
                                        {r.workloadDoneAll} done · {r.workload} to go{r.unrated > 0 && ` · ${r.unrated} not rated yet`}
                                    </span>
                                </td>
                                <td>
                                    <Bar value={r.done} max={top} colour={colour(r.owner)} />
                                    {r.done > 0 && <span className={styles.cellNote}>workload {r.workloadDone}</span>}
                                </td>
                                <td className={styles.num}>{r.done ? `${Math.round((r.onTime / r.done) * 100)}%` : <span className={styles.muted}>–</span>}</td>
                                <td className={styles.num}>{r.overdue ? <span className={styles.overdueNote}>{r.overdue}</span> : <span className={styles.muted}>0</span>}</td>
                                <td className={styles.num}>{r.blocking ? <strong className={styles.blockedFact}>{r.blocking}</strong> : <span className={styles.muted}>0</span>}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            <WeeklyChart project={project} today={today} colour={colour} />

            <p className={styles.boardNote}>
                Workload adds up each job’s effort: {Object.entries(EFFORT_WEIGHTS).map(([e, n]) => `${e} ${n}`).join(' · ')}.
                {' '}{unrated > 0 ? `${unrated} open job${unrated === 1 ? ' isn’t rated yet and counts as Moderate until it is.' : 's aren’t rated yet and count as Moderate until they are.'}` : 'Every open job is rated.'}
                {' '}Assigned, Open and Workload cover everyone’s jobs so far (cancelled ones aside), so a finished job keeps its effort; Jobs done and On time are for the period chosen above.
                {' '}A shared job counts in full for each of its owners, and on time means done by its end date.
                {' '}Blocking is how many blocked jobs are waiting on that person.
            </p>
        </section>
    )
}

// A bar from the left, as long as `value` is of `max`, with the number after it.
function Bar({ value, max, colour }) {
    return (
        <div className={styles.barCell}>
            <span className={styles.barTrack} aria-hidden="true">
                {value > 0 && <span style={{ width: `${(value / max) * 100}%`, background: colour }} />}
            </span>
            <strong>{value}</strong>
        </div>
    )
}

// A bar from the left: the workload done in the owner's colour, then what's still to go, fainter.
function WorkBar({ done, open, max, colour }) {
    return (
        <div className={styles.barCell}>
            <span className={`${styles.barTrack} ${styles.barSplit}`} aria-hidden="true">
                {done > 0 && <span style={{ width: `${(done / max) * 100}%`, background: colour }} />}
                {open > 0 && <span className={styles.barToGo} style={{ width: `${(open / max) * 100}%`, background: colour }} />}
            </span>
            <strong>{done + open}</strong>
        </div>
    )
}

// What got done per week, in jobs or workload, stacked by owner: columns grow from one baseline,
// a 2px gap between owners.
function WeeklyChart({ project, today, colour }) {
    const [hover, setHover] = useState(null) // index of the week under the pointer
    const [measure, setMeasure] = useState('workload')
    const noun = measure === 'jobs' ? 'Jobs done' : 'Workload done'
    const weeks = weeklyDone(project, today, WEEKS, measure === 'jobs' ? undefined : effortWeight)
    const owners = ownerOrder(project)
    const shown = owners.filter((o) => weeks.some((w) => w.byOwner[o]))
    const total = (w) => Object.values(w.byOwner).reduce((a, b) => a + b, 0)
    const max = Math.max(...weeks.map(total), 0)

    // Clean ticks: 0 and steps of 1, 2, 5, 10… to at least the tallest week.
    const step = [1, 2, 5, 10, 20, 50, 100].find((s) => max / s <= 4) || 200
    const ceiling = Math.max(step, Math.ceil(max / step) * step)
    const ticks = Array.from({ length: ceiling / step + 1 }, (_, i) => i * step)

    const W = 640, H = 200, left = 32, right = 8, top = 10, bottom = 26
    const band = (W - left - right) / WEEKS
    const barW = Math.min(24, band * 0.6)
    const y = (v) => top + (H - top - bottom) * (1 - v / ceiling)

    return (
        <figure className={styles.weekly}>
            <figcaption>
                <span className={styles.weeklyTitle}>
                    {noun} per week
                    <span className={styles.segmented} role="group" aria-label="Measure">
                        {MEASURES.map(([key, label]) => (
                            <button key={key} type="button" aria-pressed={measure === key} onClick={() => setMeasure(key)}>{label}</button>
                        ))}
                    </span>
                </span>
                {shown.length > 0 && (
                    <span className={styles.legend}>
                        {shown.map((o) => <span key={o}><span className={styles.swatch} style={{ background: colour(o) }} aria-hidden="true" />{o}</span>)}
                    </span>
                )}
            </figcaption>
            {max === 0 ? (
                <p className={styles.muted}>Nothing marked Done in the last {WEEKS} weeks yet: the first job finished starts the chart.</p>
            ) : (
                <div className={styles.weeklyPlot}>
                    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${noun} per week for the last ${WEEKS} weeks`}>
                        {ticks.map((t) => (
                            <g key={t}>
                                <line x1={left} x2={W - right} y1={y(t)} y2={y(t)} className={styles.gridLine} />
                                <text x={left - 6} y={y(t)} dy="0.32em" textAnchor="end" className={styles.axisText}>{t}</text>
                            </g>
                        ))}
                        {weeks.map((w, i) => {
                            const x = left + band * i + (band - barW) / 2
                            let base = 0
                            const segments = shown.filter((o) => w.byOwner[o]).map((o) => {
                                const s = { o, y0: y(base), y1: y(base + w.byOwner[o]) }
                                base += w.byOwner[o]
                                return s
                            })
                            const label = `Week of ${fmtShort(w.week)}: ${segments.length ? segments.map((s) => `${s.o} ${w.byOwner[s.o]}`).join(', ') : 'nothing done'}`
                            return (
                                <g key={w.week} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
                                    tabIndex={0} role="img" aria-label={label}>
                                    {/* the hit area: the whole band, taller than the marks */}
                                    <rect x={left + band * i} y={top} width={band} height={H - top - bottom} fill="transparent" />
                                    {hover === i && <rect x={left + band * i} y={top} width={band} height={H - top - bottom} className={styles.weekHover} />}
                                    <clipPath id={`week-${i}`}>
                                        <path d={roundedTop(x, y(total(w)), barW, y(0) - y(total(w)), 4)} />
                                    </clipPath>
                                    <g clipPath={`url(#week-${i})`}>
                                        {segments.map((s, k) => (
                                            <rect key={s.o} x={x} y={s.y1} width={barW} height={Math.max(s.y0 - s.y1 - (k > 0 ? 2 : 0), 0)} style={{ fill: colour(s.o) }} />
                                        ))}
                                    </g>
                                    <text x={left + band * i + band / 2} y={H - 8} textAnchor="middle" className={styles.axisText}>{fmtShort(w.week)}</text>
                                </g>
                            )
                        })}
                        <line x1={left} x2={W - right} y1={y(0)} y2={y(0)} className={styles.baseLine} />
                    </svg>
                    {hover !== null && (
                        <div className={styles.weekTip} style={{ left: `${((left + band * hover + band / 2) / W) * 100}%` }} role="status">
                            <strong>Week of {fmtShort(weeks[hover].week)} – {fmtShort(addDays(weeks[hover].week, 6))}</strong>
                            {shown.filter((o) => weeks[hover].byOwner[o]).length
                                ? shown.filter((o) => weeks[hover].byOwner[o]).map((o) => (
                                    <span key={o}><span className={styles.swatch} style={{ background: colour(o) }} aria-hidden="true" />{o} <b>{weeks[hover].byOwner[o]}</b></span>
                                ))
                                : <span className={styles.muted}>Nothing done</span>}
                        </div>
                    )}
                </div>
            )}
        </figure>
    )
}

// A column with its top corners rounded and its foot square on the baseline.
function roundedTop(x, y, w, h, r) {
    if (h <= 0) return ''
    r = Math.min(r, h, w / 2)
    return `M${x} ${y + h}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h}Z`
}
