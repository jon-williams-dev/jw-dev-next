// The Earnings overview on the kids' to-do page: a card per child with what they've earned this
// week, this month and ever, their stars and best streak, pocket money paid and to collect, the
// last 14 days as bars, and a day-by-day history.

import { MAX_SCREEN_MINUTES, WEEKDAYS, dayLabel, earningsOf, euros, weekdayOf } from '../lib/todo'
import styles from '../styles/todo.module.scss'

const CHART_MAX = 60 // minutes at the top of the chart; a taller day is cut off, its number still shown

export default function Earnings({ data, today, kid, onKid }) {
    return (
        <>
            <nav className={styles.kidChips} aria-label="Whose earnings">
                {data.kids.map((k) => (
                    <button key={k.id} type="button" style={{ '--kid': k.colour }} aria-pressed={k.id === kid}
                        className={`${styles.kidChip} ${k.id === kid ? styles.kidChipOn : ''}`} onClick={() => onKid(k.id)}>
                        {k.name}
                    </button>
                ))}
            </nav>
            <div className={styles.board}>
                {data.kids.map((k) => <KidEarnings key={k.id} data={data} kid={k} today={today} away={k.id !== kid} />)}
            </div>
        </>
    )
}

function KidEarnings({ data, kid, today, away }) {
    const e = earningsOf(data, kid.id, today)
    return (
        <section className={`${styles.column} ${away ? styles.away : ''}`} style={{ '--kid': kid.colour }} aria-label={`${kid.name}’s earnings`}>
            <header className={styles.kidHead}>
                <span className={styles.avatar} aria-hidden="true">{kid.name.slice(0, 1).toUpperCase()}</span>
                <h2 className={styles.kidName}>{kid.name}</h2>
            </header>

            <div className={styles.totals}>
                <Total label="This week" t={e.week} />
                <Total label="This month" t={e.month} />
                <Total label="Ever" t={e.ever} />
            </div>

            <dl className={styles.facts}>
                <div><dt>Stars</dt><dd className={styles.factStars}>★ {e.stars}</dd></div>
                <div><dt>Best streak</dt><dd className={styles.factStreak}>{e.best} {e.best === 1 ? 'day' : 'days'}</dd></div>
                <div><dt>Pocket money paid</dt><dd>{euros(e.paidCents)}</dd></div>
                <div><dt>To collect</dt><dd className={e.owedCents ? styles.factOwed : ''}>{euros(e.owedCents)}</dd></div>
            </dl>

            <Chart days={e.last14} today={today} />

            <h3 className={styles.historyTitle}>Day by day</h3>
            {e.history.length ? (
                <ul className={styles.history}>
                    {e.history.map((d) => (
                        <li key={d.day}>
                            <b>{dayLabel(d.day, today)}</b>
                            <span>
                                {[
                                    d.earned && `${d.earned} min earned`,
                                    d.banked && `+${d.banked} to the bank`,
                                    d.used && `${d.used} min from the bank`,
                                    d.swapped && `${d.swapped} min → ${euros(d.cents)}`,
                                ].filter(Boolean).join(' · ')}
                            </span>
                        </li>
                    ))}
                </ul>
            ) : <p className={styles.empty}>Nothing earned yet. Tick off a job to start!</p>}
        </section>
    )
}

function Total({ label, t }) {
    return (
        <div className={styles.total}>
            <span className={styles.totalLabel}>{label}</span>
            <b className={styles.totalMain}>{t.earned + t.banked}<small> min</small></b>
            <span className={styles.totalSub}>
                {t.banked > 0 && <>+{t.banked} banked<br /></>}
                {t.used > 0 && <>{t.used} used<br /></>}
                {t.cents > 0 && <>{euros(t.cents)} swapped</>}
            </span>
        </div>
    )
}

// The last 14 days: what counted towards the day's screen time, with what went to the bank on top,
// and a line at the daily limit.
function Chart({ days, today }) {
    const W = 280
    const H = 96
    const gap = 4
    const bar = (W - gap * (days.length - 1)) / days.length
    const y = (m) => H - (Math.min(m, CHART_MAX) / CHART_MAX) * H
    return (
        <figure className={styles.chart}>
            <figcaption>Last 14 days, minutes earned</figcaption>
            <svg viewBox={`0 -14 ${W} ${H + 30}`} role="img" aria-label={days.map((d) => `${dayLabel(d.day, today)}: ${d.earned + d.banked} min`).join(', ')}>
                <line x1="0" x2={W} y1={y(MAX_SCREEN_MINUTES)} y2={y(MAX_SCREEN_MINUTES)} className={styles.chartLimit} />
                <text x={W} y={y(MAX_SCREEN_MINUTES) - 3} textAnchor="end" className={styles.chartLabel}>{MAX_SCREEN_MINUTES} min a day</text>
                {days.map((d, i) => {
                    const x = i * (bar + gap)
                    const all = d.earned + d.banked
                    return (
                        <g key={d.day}>
                            <title>{`${dayLabel(d.day, today)}: ${d.earned} min${d.banked ? ` + ${d.banked} banked` : ''}`}</title>
                            {d.earned > 0 && <rect x={x} y={y(d.earned)} width={bar} height={H - y(d.earned)} rx="3" className={styles.chartEarned} />}
                            {d.banked > 0 && <rect x={x} y={y(all)} width={bar} height={Math.max(0, y(d.earned) - y(all) - 2)} rx="3" className={styles.chartBanked} />}
                            {all > CHART_MAX && <text x={x + bar / 2} y={-3} textAnchor="middle" className={styles.chartLabel}>{all}</text>}
                            <text x={x + bar / 2} y={H + 14} textAnchor="middle" className={`${styles.chartLabel} ${d.day === today ? styles.chartToday : ''}`}>
                                {WEEKDAYS[weekdayOf(d.day)].slice(0, 1)}
                            </text>
                        </g>
                    )
                })}
            </svg>
            <div className={styles.legend}>
                <span><i className={styles.chartEarned} /> Screen time</span>
                <span><i className={styles.chartBanked} /> To the bank</span>
            </div>
        </figure>
    )
}
