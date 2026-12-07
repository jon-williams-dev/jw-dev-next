// Countdowns: family birthdays, the school holidays and Christmas, the soonest first. Parents add
// and remove birthdays (with the parents' PIN, as for the kids' to-dos).
import { useCallback, useEffect, useState } from 'react'
import KioskLayout, { PairForm, kioskFetch } from '../../components/kiosk_layout'
import { ParentUnlock, pinRejected, useParents } from '../../components/parent_unlock'
import { inDays } from '../../lib/countdowns'
import { dayLabel } from '../../lib/todo'
import base from '../../styles/todo.module.scss'
import styles from '../../styles/countdowns.module.scss'

const API = '/api/countdowns'

function useCountdowns() {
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
        const id = setInterval(load, 10 * 60 * 1000)
        return () => clearInterval(id)
    }, [load])
    return { data, error, load }
}

// "Thu 24 Dec", "Tue 23 Dec – Sat 9 Jan".
const dateOf = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

export function describe(item, today) {
    if (item.kind === 'birthday') {
        const whose = `${item.name}’s birthday`
        return { title: whose, sub: [item.age && `${item.days === 0 ? 'Turns' : 'Turning'} ${item.age}`, item.days > 1 && dateOf(item.day)].filter(Boolean).join(' · ') }
    }
    if (item.kind === 'holiday') {
        if (item.on) return { title: item.name, sub: `On now! School again in ${item.left} day${item.left === 1 ? '' : 's'}` }
        return { title: item.name, sub: `${dateOf(item.day)} – ${dateOf(item.end)}` }
    }
    return { title: item.name, sub: item.days > 1 ? dateOf(item.day) : dayLabel(item.day, today) }
}

export default function Countdowns() {
    const { data, error, load } = useCountdowns()
    const { kiosk, parent, editing, setEditing, unlocking, setUnlocking, lock, unlock } = useParents(data ? data.parent : undefined, load)
    const [notice, setNotice] = useState(null)
    useEffect(() => {
        if (!notice) return
        const id = setTimeout(() => setNotice(null), 6000)
        return () => clearTimeout(id)
    }, [notice])

    const act = async (body) => {
        try {
            const res = await kioskFetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
            const answer = await res.json().catch(() => ({}))
            if (!res.ok) setNotice(answer.error || 'That didn’t work')
            await load()
            return res.ok
        } catch {
            setNotice('Couldn’t reach the server')
            return false
        }
    }

    if (error?.code === 'unpaired') {
        return (
            <KioskLayout title="Countdowns">
                <div className={base.center}><p>This screen needs the family key.</p><PairForm onPaired={load} /></div>
            </KioskLayout>
        )
    }

    const actions = parent
        ? <button type="button" className={`${base.parentButton} ${editing ? base.parentOn : ''}`} onClick={() => (editing ? lock() : setEditing(true))}>{editing ? 'Done' : 'Birthdays'}</button>
        : <button type="button" className={base.parentButton} onClick={() => setUnlocking(!unlocking)}>Parents</button>

    return (
        <KioskLayout title="Countdowns" actions={actions}>
            <div className={base.page}>
                {unlocking && !parent && (
                    <ParentUnlock rejected={pinRejected(data ? data.parent : undefined)} hallway={kiosk} what="change the birthdays"
                        onUnlock={unlock} onCancel={() => setUnlocking(false)} />
                )}
                {editing && parent && data && <Birthdays birthdays={data.birthdays} act={act} />}
                {!data && <p className={base.center}>{error ? `${error.message}, retrying…` : 'Loading…'}</p>}
                {data && (
                    <ul className={styles.cards}>
                        {data.items.map((item) => {
                            const { title, sub } = describe(item, data.today)
                            return (
                                <li key={item.key} className={`${styles.card} ${styles[item.kind] || ''} ${item.days === 0 ? styles.today : ''}`}>
                                    <span className={styles.number}>
                                        {item.days === 0 ? <b className={styles.now}>{item.on ? 'Now' : 'Today'}</b> : <><b>{item.days}</b><small>{item.days === 1 ? 'day' : 'days'}</small></>}
                                    </span>
                                    <span className={styles.what}>
                                        <strong>{item.days === 0 && !item.on ? `${title} today!` : title}</strong>
                                        {item.nameDe && <em className={styles.german} lang="de">{item.nameDe}</em>}
                                        {sub && <span>{sub}</span>}
                                    </span>
                                </li>
                            )
                        })}
                    </ul>
                )}
                {data && !data.birthdays.length && !editing && <p className={styles.note}>No birthdays yet: parents can add them with the Parents button.</p>}
                {notice && <div className={base.notice} role="status">{notice}</div>}
            </div>
        </KioskLayout>
    )
}

function Birthdays({ birthdays, act }) {
    const [editing, setEditing] = useState(null) // id of the birthday being changed
    const [added, setAdded] = useState(0) // a fresh, empty Add form after each one
    return (
        <section className={styles.birthdays}>
            <h2>Family birthdays</h2>
            {birthdays.map((b) => (editing === b.id ? (
                <BirthdayForm key={b.id} birthday={b} label="Save"
                    onSave={async (changed) => { if (await act({ action: 'edit', id: b.id, ...changed })) setEditing(null) }}
                    onCancel={() => setEditing(null)} />
            ) : (
                <div key={b.id} className={styles.birthdayRow}>
                    <span>{b.name}<small>{new Date(`${b.date.replace(/^0000/, '2000')}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(b.date.startsWith('0000') ? {} : { year: 'numeric' }), timeZone: 'UTC' })}</small></span>
                    <button type="button" onClick={() => setEditing(b.id)}>Edit</button>
                    <button type="button" onClick={() => act({ action: 'remove', id: b.id })}>Remove</button>
                </div>
            )))}
            <BirthdayForm key={added} label="Add" onSave={async (b) => { if (await act({ action: 'add', ...b })) setAdded((n) => n + 1) }} />
            <p className={styles.note}>The year of birth shows how old they’re turning.</p>
        </section>
    )
}

// A name and a date of birth: a new birthday, or one being changed.
function BirthdayForm({ birthday, label, onSave, onCancel }) {
    const [name, setName] = useState(birthday?.name || '')
    const [date, setDate] = useState(birthday?.date || '')
    const [busy, setBusy] = useState(false)
    const submit = async (e) => {
        e.preventDefault()
        if (!name.trim() || !date || busy) return
        setBusy(true)
        await onSave({ name, date })
        setBusy(false)
    }
    return (
        <form className={`${styles.addBirthday} ${onCancel ? styles.editBirthday : ''}`} onSubmit={submit}>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, e.g. Isla" maxLength={40} aria-label="Name" autoFocus={Boolean(onCancel)} />
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Date of birth" />
            <span className={styles.formButtons}>
                {onCancel && <button type="button" onClick={onCancel}>Cancel</button>}
                <button type="submit" className={base.primary} disabled={!name.trim() || !date || busy}>{label}</button>
            </span>
        </form>
    )
}
