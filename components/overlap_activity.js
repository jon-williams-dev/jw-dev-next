// Who changed what on /jw-overlap: the project's latest changes, under the overview, and one item's
// in its own view. The log itself is kept with the projects (lib/overlap.js, withActivity).

import { useState } from 'react'
import { activityText, whenAgo } from '../lib/overlap'
import styles from '../styles/overlap.module.scss'

const SHOWN = 12

function Entry({ entry, onView, items, showItem = true }) {
    const exists = entry.itemId && items?.some((i) => i.id === entry.itemId)
    const what = entry.itemId ? (
        exists && onView
            ? <button type="button" className={styles.activityItem} onClick={() => onView(entry.itemId)}><span className={styles.ticket}>{entry.ref}</span> {entry.name}</button>
            : <span className={styles.activityItem}><span className={styles.ticket}>{entry.ref}</span> {entry.name}</span>
    ) : null
    return (
        <li>
            <span className={styles.activityWho}>{entry.who || 'Someone'}</span>
            {' '}{activityText(entry)}
            {showItem && what && <>{entry.changes.project ? ' ' : ': '}{what}</>}
            <time dateTime={entry.at} title={new Date(entry.at).toLocaleString('en-GB')}>{whenAgo(entry.at)}</time>
        </li>
    )
}

// The project's changes, newest first, a dozen at a time.
export function ActivityFeed({ project, activity = [], onView }) {
    const [count, setCount] = useState(SHOWN)
    const entries = activity.filter((e) => e.projectId === project.id || e.projectId === null)
    return (
        <section className={styles.card} aria-labelledby="activity-title">
            <div className={styles.cardHead}>
                <h2 id="activity-title">Activity</h2>
            </div>
            {entries.length ? (
                <>
                    <ul className={styles.activity}>
                        {entries.slice(0, count).map((e) => <Entry key={e.id} entry={e} onView={onView} items={project.items} />)}
                    </ul>
                    {entries.length > count && (
                        <button type="button" className={styles.link} onClick={() => setCount((n) => n + SHOWN * 2)}>Show more</button>
                    )}
                </>
            ) : <p className={styles.muted}>Changes show up here, with who made them, from now on.</p>}
        </section>
    )
}

// One item's changes, for its own view.
export function ItemActivity({ item, activity = [] }) {
    const entries = activity.filter((e) => e.itemId === item.id).slice(0, 8)
    if (!entries.length) return null
    return (
        <section>
            <h4>Activity</h4>
            <ul className={`${styles.activity} ${styles.activityCompact}`}>
                {entries.map((e) => <Entry key={e.id} entry={e} showItem={false} />)}
            </ul>
        </section>
    )
}
