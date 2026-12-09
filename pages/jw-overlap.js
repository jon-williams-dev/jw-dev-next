import Head from 'next/head'
import Image from 'next/image'
import { Inter } from 'next/font/google'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import {
    EFFORTS, EFFORT_HINTS, ITEM_STATES, ownerOrder, ownersOf, projectKey, searchItems, PRIORITIES, PROJECT_STATUSES,
    backupOf, blankItem, blankProject, cleanKey, coloured, dailyUpdate, findTicket, fmtRange, followsDates, fullUrl, isDate, itemMessage,
    lateDependencies, numbered, whenAgo, withActivity, paced, parseTags, projectProgress, readBackup, sampleProject, shortName, ticket, timeProgress, toMs, validateItem, validateProject, widenedFor, withProgress, withState,
} from '../lib/overlap'
import OverlapChart from '../components/overlap_chart'
import Overview from '../components/overlap_overview'
import { ActivityFeed, ItemActivity } from '../components/overlap_activity'
import { useOverlapStore } from '../components/overlap_store'
import { FilterBar, ItemDetails, ItemList, NO_FILTER, ProjectSummary, SearchBox, byDate, isFiltering, matches } from '../components/overlap_views'
import styles from '../styles/overlap.module.scss'

const inter = Inter({ subsets: ['latin'], weight: ['400', '500', '600', '700'] })

const todayLocal = () => new Date().toLocaleDateString('sv-SE') // YYYY-MM-DD
const UNDO_LIMIT = 50
const TOAST_MS = 6000

const ME_STORAGE = 'jw-overlap:me' // who's using this device, for the activity log

// Everyone who owns a job in any project, for picking who you are and whose calendar to subscribe to.
const peopleIn = (projects) => [...new Set(projects.flatMap((p) => ownerOrder(p)))]

// An item's own address: /jw-overlap?item=STA-12.
const itemUrl = (ref) => `${window.location.origin}/jw-overlap?item=${encodeURIComponent(ref)}`

// JW Overlap Chart: plan a project as overlapping circles, one per item, on a single date line.
export default function OverlapPage() {
    const [me, setMeRaw] = useState('') // who's using this device
    useEffect(() => { try { setMeRaw(localStorage.getItem(ME_STORAGE) || '') } catch { } }, [])
    const setMe = (name) => {
        setMeRaw(name)
        try { localStorage.setItem(ME_STORAGE, name) } catch { }
    }
    const { state, setState, sync, stored, signIn, retry } = useOverlapStore(me) // { projects, currentId, activity }
    // Without the key the page is look only: nothing to change, nothing saved.
    const editable = !['readonly', 'badkey', 'local'].includes(sync.status)
    const [askingWho, setAskingWho] = useState(false)
    const [showingHistory, setShowingHistory] = useState(false)
    const [calendar, setCalendar] = useState(false)
    const [askingKey, setAskingKey] = useState(false)
    const [editingProject, setEditingProject] = useState(null) // a draft project, new or existing
    const [editingItem, setEditingItem] = useState(null) // a draft item
    const [sharing, setSharing] = useState(false) // the daily update dialog
    const [viewing, setViewing] = useState(null) // id of the item open in its own view
    const [active, setActive] = useState(null) // item highlighted in both the chart and the list
    const [filter, setFilter] = useState(NO_FILTER) // which items the chart and the list show
    const [toast, setToast] = useState(null) // { message, at }
    const history = useRef([]) // earlier states, for undo

    // Sync news (e.g. a newer copy from another device) shows as a toast.
    useEffect(() => { if (sync.message) setToast({ message: sync.message, at: Date.now() }) }, [sync.message])

    const current = state?.projects.find((p) => p.id === state.currentId) || state?.projects[0] || null
    const today = todayLocal()
    const project = useMemo(() => coloured(paced(numbered(current), today)), [current, today])
    useEffect(() => setFilter(NO_FILTER), [project?.id])
    const filtering = isFiltering(filter)
    const viewed = viewing && project?.items.find((i) => i.id === viewing)
    const shown = project && filtering ? { ...project, items: project.items.filter((i) => matches(i, filter, project)) } : project

    // Every change goes through here, so it can be undone, and goes in the activity log under whoever
    // this is (`note` in place of the details, as for a restore).
    const commit = (next, message, note = null) => {
        if (!editable) return
        history.current = [...history.current.slice(-(UNDO_LIMIT - 1)), state]
        setState(withActivity(state, next, me, undefined, note))
        setToast({ message, at: Date.now() })
    }

    const undo = () => {
        const previous = history.current.pop()
        if (!previous) return
        setState(previous)
        setToast({ message: 'Undone', at: Date.now() })
    }

    // A link to an item (?item=STA-12) opens its view, in whichever project it's in, once the
    // projects are in: waiting for the server's copy if this browser's doesn't have it.
    const linked = useRef(typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('item'))
    useEffect(() => {
        if (!state || !linked.current) return
        const found = findTicket(state.projects, linked.current)
        if (!found && sync.status === 'loading') return
        if (found) {
            if (found.project.id !== current?.id) switchProject(found.project.id)
            setViewing(found.item.id)
        } else {
            setToast({ message: `There’s no item ${linked.current.toUpperCase()}`, at: Date.now(), plain: true })
            const url = new URL(window.location.href)
            url.searchParams.delete('item')
            window.history.replaceState(window.history.state, '', url)
        }
        linked.current = null
    }, [state, sync.status]) // eslint-disable-line react-hooks/exhaustive-deps

    // The address bar follows the open item, so it can be copied from there too.
    const viewedRef = viewed ? ticket(project, viewed) : null
    useEffect(() => {
        if (linked.current) return // still opening a link
        const url = new URL(window.location.href)
        if ((url.searchParams.get('item') || null) === viewedRef) return
        if (viewedRef) url.searchParams.set('item', viewedRef)
        else url.searchParams.delete('item')
        window.history.replaceState(window.history.state, '', url)
    }, [viewedRef])

    // Share sheet on phones; elsewhere the message, with its link, is copied.
    const shareItem = async (item) => {
        const text = itemMessage(project, item, today, itemUrl(ticket(project, item)))
        if (typeof navigator.share === 'function') return navigator.share({ text }).catch(() => { /* closed the share sheet */ })
        try {
            await navigator.clipboard.writeText(text)
            setToast({ message: `Copied a link to ${ticket(project, item)}`, at: Date.now(), plain: true })
        } catch { window.prompt('Copy the link:', text) }
    }

    useEffect(() => {
        if (!toast) return
        const id = setTimeout(() => setToast(null), TOAST_MS)
        return () => clearTimeout(id)
    }, [toast])

    // Ctrl/Cmd+Z, except while typing or in a dialog (where it undoes the typing).
    useEffect(() => {
        const onKey = (e) => {
            if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.key.toLowerCase() !== 'z') return
            if (document.querySelector('dialog[open]') || e.target.closest?.('input, textarea, select')) return
            e.preventDefault()
            undo()
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    })

    // Also stores the project's progress as worked out from its items, so the saved data agrees with the page.
    const withProject = (next) => {
        const synced = { ...next, progress: projectProgress(next) }
        return { ...state, projects: state.projects.map((p) => (p.id === synced.id ? synced : p)) }
    }

    const saveProject = (next) => {
        const exists = state.projects.some((p) => p.id === next.id)
        commit({ projects: exists ? state.projects.map((p) => (p.id === next.id ? next : p)) : [...state.projects, next], currentId: next.id },
            exists ? `Saved “${next.name}”` : `Created “${next.name}”`)
        setEditingProject(null)
    }

    const deleteProject = (p) => {
        if (!window.confirm(`Delete “${p.name}” and its ${p.items.length} item${p.items.length === 1 ? '' : 's'}?`)) return
        const projects = state.projects.filter((x) => x.id !== p.id)
        commit({ projects, currentId: projects[0]?.id ?? null }, `Deleted “${p.name}”`)
        setEditingProject(null)
    }

    const saveItem = (item, message) => {
        const exists = project.items.some((i) => i.id === item.id)
        const fresh = !item.number // a new item takes the next reference number
        if (fresh) item = { ...item, number: project.nextNumber }
        // Remember the day it was marked Done, for the overview; forget it if it's reopened.
        if (item.state === 'Done' && !item.doneAt) item = { ...item, doneAt: today }
        else if (item.state !== 'Done' && item.doneAt) item = { ...item, doneAt: undefined }
        const widened = widenedFor(project, item)
        const grew = widened.start !== project.start || widened.end !== project.end
        commit(withProject({ ...widened, ...(fresh ? { nextNumber: project.nextNumber + 1 } : {}), items: withItem(project, item) }),
            (message || `${exists ? 'Saved' : 'Added'} “${item.name}”`) + (grew ? `: the project now runs ${fmtRange(widened.start, widened.end)}` : ''))
        setEditingItem(null)
    }

    // From dragging a row in the table: `items` is the new running order, `moved` the item at its new
    // dates. The table keeps this order from then on (manualOrder) until it's sorted by date again.
    const reorderItems = (items, moved, where) => {
        const widened = widenedFor(project, moved)
        const grew = widened.start !== project.start || widened.end !== project.end
        commit(withProject({ ...widened, manualOrder: true, items: items.map((i) => (i.id === moved.id ? moved : i)) }),
            `“${moved.name}” now ${fmtRange(moved.start, moved.end)}, ${where}` + (grew ? `: the project now runs ${fmtRange(widened.start, widened.end)}` : ''))
    }

    const sortByDate = () => commit(withProject({ ...project, manualOrder: false, items: byDate(project.items) }), 'Items sorted by date')

    // From dragging or the arrow keys on the chart.
    const moveItem = (item) => saveItem(item, `“${item.name}” now ${fmtRange(item.start, item.end)}`)

    const deleteItem = (item) => {
        const items = project.items.filter((i) => i.id !== item.id)
            .map((i) => ({ ...i, dependsOn: i.dependsOn.filter((d) => d !== item.id), ...(i.blockedOn ? { blockedOn: i.blockedOn.filter((d) => d !== item.id) } : {}) }))
        commit(withProject({ ...project, items }), `Deleted “${item.name}”`)
        setEditingItem(null)
        setActive(null)
    }

    const restoreSample = () => {
        const sample = sampleProject()
        commit({ projects: [...state.projects.filter((p) => p.id !== sample.id), sample], currentId: sample.id }, 'Restored the sample project')
    }

    // A backup is every project in one file, downloaded.
    const downloadBackup = () => {
        const url = URL.createObjectURL(new Blob([backupOf(state.projects)], { type: 'application/json' }))
        const a = Object.assign(document.createElement('a'), { href: url, download: `jw-overlap-backup-${today}.json` })
        a.click()
        URL.revokeObjectURL(url)
    }

    // Restoring replaces every project with the backup's, after asking; Undo puts them back.
    const restoreBackup = async (file) => {
        if (!file) return
        let backup
        try { backup = readBackup(await file.text()) } catch (e) {
            setToast({ message: e.message, at: Date.now(), plain: true })
            return
        }
        const n = backup.projects.length, items = backup.projects.reduce((sum, p) => sum + p.items.length, 0)
        const when = backup.exported ? `, saved ${new Date(backup.exported).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}` : ''
        const plural = (k, word) => `${k} ${word}${k === 1 ? '' : 's'}`
        if (!window.confirm(`Replace all your projects with the backup's ${plural(n, 'project')} and ${plural(items, 'item')}${when}?\n\nThis changes them for everyone. You can undo it straight afterwards.`)) return
        const keep = backup.projects.some((p) => p.id === state.currentId)
        commit({ projects: backup.projects, currentId: keep ? state.currentId : backup.projects[0]?.id ?? null }, `Restored ${plural(n, 'project')} from the backup`,
            `restored a backup${when ? ` (${when.slice(2)})` : ''}`)
        setActive(null)
        setViewing(null)
    }
    const backupInput = useRef(null)

    // A copy the server kept (see HistoryDialog), in place of everything now; Undo puts it back.
    const restoreVersion = (version) => {
        const keep = version.data.projects.some((p) => p.id === state.currentId)
        const when = whenAgo(version.updated)
        commit({ ...version.data, activity: state.activity, currentId: keep ? state.currentId : version.data.projects[0]?.id ?? null },
            `Restored the copy from ${when}`, `restored the copy from ${when}`)
        setShowingHistory(false)
        setActive(null)
        setViewing(null)
    }

    const switchProject = (id) => {
        setState((s) => ({ ...s, currentId: id }))
        setActive(null)
    }

    return (
        <div className={`${styles.app} ${inter.className}`}>
            <Head>
                <title>JW Overlap Chart</title>
                <meta name="description" content="Plan a project as overlapping circles on one timeline." />
                <meta name="robots" content="noindex" />
                <meta name="viewport" content="width=device-width, initial-scale=1" />
            </Head>

            <header className={styles.bar}>
                <Logo className={styles.brand} priority />
                {state && (
                    <div className={styles.barActions}>
                        <SyncStatus sync={sync} onSignIn={() => setAskingKey(true)} onRetry={retry} />
                        {editable && sync.status !== 'loading' && (
                            <button type="button" className={styles.whoButton} onClick={() => setAskingWho(true)} title="Who’s using this device, for the activity log">
                                <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
                                    <circle cx="8" cy="5" r="3" fill="currentColor" />
                                    <path d="M2 15c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5z" fill="currentColor" />
                                </svg>
                                {me || 'Who are you?'}
                            </button>
                        )}
                        {state.projects.length > 0 && (
                            <label className={styles.switcher}>
                                <span className={styles.srOnly}>Project</span>
                                <select value={project?.id || ''} onChange={(e) => switchProject(e.target.value)}>
                                    {state.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                                </select>
                            </label>
                        )}
                        {editable && <button type="button" className={styles.primary} onClick={() => setEditingProject(blankProject(todayLocal()))}>+ New project</button>}
                    </div>
                )}
            </header>

            <main className={styles.main}>
                {state && !editable && sync.status !== 'loading' && (
                    <div className={styles.viewOnly} role="status">
                        <span><strong>View only.</strong> {sync.status === 'badkey' ? 'That key doesn’t unlock editing.' : 'You can look around, share and subscribe; changing anything needs the key.'}</span>
                        <button type="button" onClick={() => setAskingKey(true)}>Unlock editing</button>
                    </div>
                )}
                {state && editable && sync.status !== 'loading' && !me && (
                    <div className={styles.viewOnly} role="status">
                        <span><strong>Who’s using this device?</strong> So the activity log can say who changed what.</span>
                        <button type="button" onClick={() => setAskingWho(true)}>Choose</button>
                    </div>
                )}

                {!state ? null : !project ? (
                    <section className={styles.empty}>
                        <Logo className={styles.emptyLogo} width={360} />
                        <h1>No projects yet</h1>
                        <p className={styles.muted}>Create a project, then add items to see where they overlap.</p>
                        <div className={styles.row}>
                            <button type="button" className={styles.primary} onClick={() => setEditingProject(blankProject(todayLocal()))}>Create a project</button>
                            <button type="button" onClick={restoreSample}>Load the sample</button>
                        </div>
                    </section>
                ) : (
                    <>
                        <ProjectSummary project={project} onDailyUpdate={() => setSharing(true)} onCalendar={() => setCalendar(true)}
                            onEdit={editable ? () => setEditingProject(project) : null} onDelete={editable ? () => deleteProject(project) : null} />

                        <section className={styles.card} aria-labelledby="chart-title">
                            <div className={styles.cardHead}>
                                <h2 id="chart-title">Timeline</h2>
                                {editable && <button type="button" className={styles.primary} onClick={() => setEditingItem(blankItem(project))}>+ Add item</button>}
                            </div>
                            <FilterBar project={project} filter={filter} setFilter={setFilter} count={shown.items.length} />
                            <OverlapChart project={shown} active={active} setActive={setActive} onOpen={editable ? setEditingItem : (item) => setViewing(item.id)} onChange={moveItem}
                                readOnly={!editable} zoomable
                                onReset={() => { setFilter(NO_FILTER); setActive(null) }} />
                        </section>

                        <section className={styles.card} aria-labelledby="items-title">
                            <div className={styles.cardHead}>
                                <h2 id="items-title">Items <span className={styles.count}>{filtering ? `${shown.items.length} of ${project.items.length}` : project.items.length}</span></h2>
                                {editable && project.manualOrder && <button type="button" onClick={sortByDate}>Sort by date</button>}
                            </div>
                            {project.items.length > 1 && <SearchBox project={project} value={filter.text} onChange={(text) => setFilter((f) => ({ ...f, text }))} />}
                            {/* Reordering needs every row in view, so it's off while filtering. */}
                            <ItemList project={shown} active={active} setActive={setActive} onView={(item) => setViewing(item.id)} onOpen={editable ? setEditingItem : null} onShare={shareItem}
                                onDelete={(item) => window.confirm(`Delete “${item.name}”?`) && deleteItem(item)}
                                onReorder={filtering || !editable ? null : reorderItems} />
                        </section>

                        <Overview project={project} />

                        <ActivityFeed project={project} activity={state.activity} onView={setViewing} />
                    </>
                )}

                <footer className={styles.storage}>
                    {!editable ? (
                        <>
                            View only.
                            {' '}<button type="button" className={styles.link} onClick={() => setAskingKey(true)}>Unlock editing</button>
                        </>
                    ) : !stored ? (
                        <>This browser won’t keep a copy (private window or storage full), so changes made offline are lost on reload.</>
                    ) : (
                        <>
                            Saved to the server, so every browser sees the same projects, with a copy here for when you’re offline.
                        </>
                    )}
                    {state && (
                        <>
                            {' · '}
                            <button type="button" className={styles.link} onClick={() => setShowingHistory(true)}>History</button>
                            {state.projects.length > 0 && <>{' · '}<button type="button" className={styles.link} onClick={downloadBackup}>Download a backup</button></>}
                            {editable && <>{' · '}<button type="button" className={styles.link} onClick={() => backupInput.current.click()}>Restore from a backup</button></>}
                            <input ref={backupInput} type="file" accept="application/json,.json" hidden
                                onChange={(e) => { restoreBackup(e.target.files[0]); e.target.value = '' }} />
                        </>
                    )}
                </footer>
            </main>

            {toast && (
                <div className={styles.toast} role="status" key={toast.at}>
                    <span>{toast.message}</span>
                    {!toast.plain && history.current.length > 0 && <button type="button" onClick={undo}>Undo</button>}
                    <button type="button" className={styles.toastClose} onClick={() => setToast(null)} aria-label="Dismiss">×</button>
                </div>
            )}

            {askingWho && <WhoDialog people={peopleIn(state?.projects || [])} me={me} onChoose={(name) => { setMe(name); setAskingWho(false) }} onClose={() => setAskingWho(false)} />}
            {showingHistory && <HistoryDialog editable={editable} onRestore={restoreVersion} onClose={() => setShowingHistory(false)} />}
            {calendar && state && <CalendarDialog people={peopleIn(state.projects)} onClose={() => setCalendar(false)} />}

            {askingKey && <KeyDialog rejected={sync.status === 'badkey'} onSubmit={(key) => { signIn(key); setAskingKey(false) }} onClose={() => setAskingKey(false)} />}

            {sharing && project && <DailyUpdateDialog project={project} onClose={() => setSharing(false)} />}

            {viewed && (
                <ItemDialog project={project} item={viewed} activity={state.activity} onClose={() => setViewing(null)} onView={setViewing}
                    onEdit={editable ? () => { setViewing(null); setEditingItem(viewed) } : null} />
            )}

            {editingProject && (
                <ProjectEditor
                    project={editingProject}
                    isNew={!state.projects.some((p) => p.id === editingProject.id)}
                    onSave={saveProject}
                    onDelete={deleteProject}
                    onClose={() => setEditingProject(null)}
                />
            )}
            {editingItem && project && (
                <ItemEditor
                    item={editingItem}
                    project={project}
                    isNew={!project.items.some((i) => i.id === editingItem.id)}
                    onSave={(item) => saveItem(item)}
                    onDelete={(item) => window.confirm(`Delete “${item.name}”?`) && deleteItem(item)}
                    onClose={() => setEditingItem(null)}
                />
            )}
        </div>
    )
}

// ── saving ───────────────────────────────────────────────────────────────────

const SYNC_LABELS = { loading: 'Connecting…', saving: 'Saving…', saved: 'Saved', offline: 'Offline', badkey: 'Key not accepted', local: 'View only', readonly: 'View only' }

function SyncStatus({ sync, onSignIn, onRetry }) {
    const time = sync.updated && new Date(sync.updated).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
    const title = {
        saved: time ? `Saved to the server at ${time}` : 'Saved to the server',
        offline: 'Can’t reach the server: changes are kept in this browser. Click to try again.',
        local: 'View only. Click to enter the key that unlocks editing.',
        readonly: 'View only. Click to enter the key that unlocks editing.',
        badkey: 'The key wasn’t accepted. Click to enter it again.',
    }[sync.status]
    const action = { local: onSignIn, readonly: onSignIn, badkey: onSignIn, offline: onRetry }[sync.status]
    const content = <><span className={styles.syncDot} aria-hidden="true" />{SYNC_LABELS[sync.status]}</>
    return action
        ? <button type="button" className={styles.sync} data-status={sync.status} title={title} onClick={action}>{content}</button>
        : <span className={styles.sync} data-status={sync.status} title={title} role="status">{content}</span>
}

function KeyDialog({ rejected, onSubmit, onClose }) {
    const [value, setValue] = useState('')
    const id = useId()
    return (
        <Modal title="Unlock editing" onClose={onClose}>
            <form onSubmit={(e) => { e.preventDefault(); if (value.trim()) onSubmit(value) }}>
                <p className={styles.dialogNote}>
                    Anyone can look at the projects; changing them needs the key. This device remembers it.
                </p>
                {rejected && <p className={styles.alert} role="alert">That key wasn’t accepted. Check it and try again.</p>}
                <div className={styles.field}>
                    <label htmlFor={id}>Key</label>
                    <input id={id} type="password" autoComplete="current-password" value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
                    <p className={styles.fieldHint}>Or open the page once as /jw-overlap?key=… on each device.</p>
                </div>
                <div className={styles.dialogActions}>
                    <span className={styles.spacer} />
                    <button type="button" onClick={onClose}>Cancel</button>
                    <button type="submit" className={styles.primary}>Unlock</button>
                </div>
            </form>
        </Modal>
    )
}

// ── one item ─────────────────────────────────────────────────────────────────

// An item's own view, with its link to send: WhatsApp, the share sheet, or copied.
function ItemDialog({ project, item, activity, onClose, onEdit, onView }) {
    const ref = ticket(project, item)
    const url = itemUrl(ref)
    const text = itemMessage(project, item, todayLocal(), url)
    const [copied, setCopied] = useState(false)
    const canShare = typeof navigator.share === 'function'
    useEffect(() => setCopied(false), [item.id])

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(url)
            setCopied(true)
        } catch { window.prompt('Copy the link:', url) }
    }
    const share = () => navigator.share({ text }).catch(() => { /* closed the share sheet */ })

    return (
        <Modal title={ref || 'Item'} onClose={onClose}>
            <ItemDetails project={project} item={item} onView={onView} />
            <div className={styles.itemView}><ItemActivity item={item} activity={activity} /></div>
            <div className={styles.dialogActions}>
                <button type="button" onClick={copy}>{copied ? 'Link copied' : 'Copy link'}</button>
                {canShare && <button type="button" onClick={share}>Share…</button>}
                <a className={styles.button} href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">WhatsApp</a>
                <span className={styles.spacer} />
                {onEdit && <button type="button" className={styles.primary} onClick={onEdit}>Edit</button>}
            </div>
        </Modal>
    )
}

// ── who, history, calendar ───────────────────────────────────────────────────

// Who's using this device: one of the project's people, or another name.
function WhoDialog({ people, me, onChoose, onClose }) {
    const [other, setOther] = useState(people.includes(me) ? '' : me)
    const id = useId()
    return (
        <Modal title="Who’s using this device?" onClose={onClose}>
            <p className={styles.dialogNote}>The activity log and the history say who made each change. This device remembers it.</p>
            <div className={styles.tagPicker} role="group" aria-label="People">
                {people.map((p) => <button key={p} type="button" aria-pressed={me === p} onClick={() => onChoose(p)}>{p}</button>)}
            </div>
            <form className={styles.whoOther} onSubmit={(e) => { e.preventDefault(); if (other.trim()) onChoose(other.trim()) }}>
                <label htmlFor={id}>Someone else</label>
                <input id={id} value={other} onChange={(e) => setOther(e.target.value)} placeholder="Your name" />
                <button type="submit" disabled={!other.trim()}>Use this name</button>
            </form>
        </Modal>
    )
}

// The copies the server kept over the last 30 days (one per ten minutes of editing), newest first,
// grouped by day; any can be restored, and Undo puts things back.
function HistoryDialog({ editable, onRestore, onClose }) {
    const [versions, setVersions] = useState(null)
    const [error, setError] = useState(null)
    const [busy, setBusy] = useState(null)
    useEffect(() => {
        fetch('/api/overlap?history', { cache: 'no-store' }).then((r) => r.json())
            .then((body) => (body.versions ? setVersions(body.versions) : setError(body.error || 'Couldn’t load the history')))
            .catch(() => setError('Couldn’t reach the server'))
    }, [])
    const restore = async (v) => {
        if (!window.confirm(`Replace everything with the copy from ${whenAgo(v.updated)} (${v.summary})?\n\nThis changes it for everyone. You can undo it straight afterwards.`)) return
        setBusy(v.id)
        try {
            const body = await (await fetch(`/api/overlap?history=${v.id}`, { cache: 'no-store' })).json()
            if (!body.data) throw new Error(body.error)
            onRestore(body)
        } catch (e) {
            setError(e.message || 'Couldn’t load that copy')
            setBusy(null)
        }
    }
    const days = []
    for (const v of versions || []) {
        const day = new Date(v.updated).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
        if (days.at(-1)?.day !== day) days.push({ day, versions: [] })
        days.at(-1).versions.push(v)
    }
    return (
        <Modal title="History" onClose={onClose}>
            <p className={styles.dialogNote}>
                The server keeps a copy every ten minutes or so while people make changes, for 30 days.
                {editable ? ' Restoring one replaces everything for everyone, and can be undone.' : ' Unlock editing to restore one.'}
            </p>
            {error && <p className={styles.alert} role="alert">{error}</p>}
            {!versions && !error && <p className={styles.muted}>Loading…</p>}
            {versions && !versions.length && <p className={styles.muted}>Nothing kept yet: the first copy is kept with the next change.</p>}
            <div className={styles.historyList}>
                {days.map((d) => (
                    <section key={d.day}>
                        <h3>{d.day}</h3>
                        <ul>
                            {d.versions.map((v, n) => (
                                <li key={v.id}>
                                    <span>
                                        <strong>{new Date(v.updated).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</strong>
                                        {' '}{v.who || 'Someone'}
                                        <small>{v.summary}{d === days[0] && n === 0 ? ' · the latest' : ''}</small>
                                    </span>
                                    {editable && !(d === days[0] && n === 0) && (
                                        <button type="button" onClick={() => restore(v)} disabled={busy !== null}>{busy === v.id ? 'Restoring…' : 'Restore'}</button>
                                    )}
                                </li>
                            ))}
                        </ul>
                    </section>
                ))}
            </div>
        </Modal>
    )
}

// Links to subscribe to the jobs in a calendar app: everyone's, or one person's.
function CalendarDialog({ people, onClose }) {
    const [who, setWho] = useState('')
    const [done, setDone] = useState(false)
    const [copied, setCopied] = useState(false)
    const query = new URLSearchParams({ ...(who ? { owner: who } : {}), ...(done ? { done: '1' } : {}) }).toString()
    const url = `${window.location.origin}/api/overlap/calendar${query ? `?${query}` : ''}`
    const webcal = url.replace(/^https?:/, 'webcal:')
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(url)
            setCopied(true)
        } catch { window.prompt('Copy the link:', url) }
    }
    useEffect(() => setCopied(false), [url])
    return (
        <Modal title="Calendar" onClose={onClose}>
            <p className={styles.dialogNote}>
                Subscribe to see the jobs in your calendar app, one all-day event each, kept up to date
                (Apple and Outlook check every hour or so, Google only about once a day).
            </p>
            <div className={styles.field}>
                <span className={styles.fieldLabel}>Whose jobs</span>
                <div className={styles.tagPicker} role="radiogroup" aria-label="Whose jobs">
                    <button type="button" role="radio" aria-checked={!who} onClick={() => setWho('')}>Everyone’s</button>
                    {people.map((p) => <button key={p} type="button" role="radio" aria-checked={who === p} onClick={() => setWho(p)}>{p}</button>)}
                </div>
            </div>
            <label className={styles.check}>
                <input type="checkbox" checked={done} onChange={(e) => setDone(e.target.checked)} /> Include finished jobs
            </label>
            <p className={styles.calendarUrl}><code>{url}</code></p>
            <div className={styles.dialogActions}>
                <button type="button" onClick={copy}>{copied ? 'Copied' : 'Copy link'}</button>
                <span className={styles.spacer} />
                <a className={styles.button} href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`} target="_blank" rel="noreferrer">Google Calendar</a>
                <a className={`${styles.button} ${styles.primary}`} href={webcal}>Apple / Outlook</a>
            </div>
        </Modal>
    )
}

// ── daily update ─────────────────────────────────────────────────────────────

// Today's update, ready to post to the group: WhatsApp opens with it filled in, Share hands it to
// the phone's share sheet (Signal, WhatsApp, …), Copy is for pasting anywhere else. Sending is
// always one tap by hand: neither app lets a website post to a group on its own.
function DailyUpdateDialog({ project, onClose }) {
    const text = useMemo(() => dailyUpdate(project, todayLocal(), `${window.location.origin}/jw-overlap`), [project])
    const [copied, setCopied] = useState(false)
    const canShare = typeof navigator.share === 'function'

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(text)
            setCopied(true)
        } catch { window.prompt('Copy the update:', text) }
    }
    const share = () => navigator.share({ text }).catch(() => { /* closed the share sheet */ })

    return (
        <Modal title="Daily update" onClose={onClose}>
            <p className={styles.dialogNote}>Today’s update for the group. Send it, then pick the group in the app.</p>
            <pre className={styles.digest}>{text}</pre>
            <div className={styles.dialogActions}>
                <button type="button" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
                <span className={styles.spacer} />
                {canShare && <button type="button" onClick={share}>Share…</button>}
                <a className={`${styles.button} ${styles.primary}`} href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">WhatsApp</a>
            </div>
        </Modal>
    )
}

// ── item list ────────────────────────────────────────────────────────────────

// The items with `item` added or saved. In a dragged (manual) order, an item whose dates changed
// goes to its place by date among the others, so the table never contradicts the dates; the rest
// keep their order.
function withItem(project, item) {
    const old = project.items.find((i) => i.id === item.id)
    if (old && (!project.manualOrder || (old.start === item.start && old.end === item.end))) return project.items.map((i) => (i.id === item.id ? item : i))
    const others = project.items.filter((i) => i.id !== item.id)
    if (!project.manualOrder) return [...others, item]
    const at = others.findIndex((o) => byDate([o, item])[0] === item)
    return at < 0 ? [...others, item] : [...others.slice(0, at), item, ...others.slice(at)]
}

// ── editors ──────────────────────────────────────────────────────────────────

function Modal({ title, onClose, children }) {
    const ref = useRef(null)
    useEffect(() => {
        const dialog = ref.current
        dialog.showModal()
        // showModal focuses the first button (the ×), undoing the form's autoFocus: put it back.
        dialog.querySelector('form input, form textarea, form select')?.focus()
        return () => dialog.close()
    }, [])
    return (
        <dialog ref={ref} className={styles.dialog} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose() }}
            onClick={(e) => e.target === ref.current && onClose()}>
            <div className={styles.dialogBody}>
                <div className={styles.dialogHead}>
                    <h2>{title}</h2>
                    <button type="button" className={styles.close} onClick={onClose} aria-label="Close">×</button>
                </div>
                {children}
            </div>
        </dialog>
    )
}

// Every tag used in the project, on it or its items, A to Z.
const tagsIn = (project) => [...new Set([...project.tags, ...project.items.flatMap((i) => i.tags)])].sort((a, b) => a.localeCompare(b))

// The form's copy of a project or item: tags as text, the rest as stored.
const toDraft = (v) => ({ ...v, tagsText: v.tags.join(', '), links: v.links || [] })
const people = (text) => parseTags(String(text || '').replace(/&/g, ',')).join(', ')
const fromDraft = ({ tagsText, ...v }) => ({ ...v, name: v.name.trim(), owner: people(v.owner), tags: parseTags(tagsText), progress: Number(v.progress), links: v.links.map(fullUrl).filter(Boolean) })

function useDraft(initial) {
    const [draft, setDraft] = useState(() => toDraft(initial))
    const [errors, setErrors] = useState({})
    const set = (field) => (e) => setDraft((d) => ({ ...d, [field]: e.target.value }))
    return { draft, setDraft, errors, setErrors, set }
}

function Field({ label, error, children, wide, hint }) {
    const id = useId()
    const errorId = `${id}-error`
    return (
        <div className={`${styles.field} ${wide ? styles.wide : ''}`}>
            <label htmlFor={id}>{label}</label>
            {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': error ? errorId : undefined })}
            {hint && !error && <p className={styles.fieldHint}>{hint}</p>}
            {error && <p className={styles.error} id={errorId}>{error}</p>}
        </div>
    )
}

// Name, dates, owner, progress, priority, tags, description, notes and links: shared by both editors.
// A project's progress comes from its items, so it gets `progressNote` instead of a slider;
// an item passes `onProgress` to keep its state in step.
// `knownTags` are the tags already used, offered as chips to pick from.
function CommonFields({ draft, set, setDraft, errors, progressNote, onProgress, progressExtra, knownTags = [] }) {
    const chosen = parseTags(draft.tagsText)
    const toggleTag = (tag) => setDraft((d) => {
        const tags = parseTags(d.tagsText)
        return { ...d, tagsText: (tags.includes(tag) ? tags.filter((t) => t !== tag) : [...tags, tag]).join(', ') }
    })
    return (
        <>
            <Field label="Name *" error={errors.name} wide>{(a) => <input {...a} value={draft.name} onChange={set('name')} autoFocus />}</Field>
            <Field label="Start date *" error={errors.start}>{(a) => <input {...a} type="date" value={draft.start} onChange={set('start')} />}</Field>
            <Field label="End date *" error={errors.end}>{(a) => <input {...a} type="date" value={draft.end} onChange={set('end')} />}</Field>
            <Field label="Owner" hint="Separate several with commas">{(a) => <input {...a} value={draft.owner} onChange={set('owner')} placeholder="e.g. Elena, Jonny" />}</Field>
            <Field label="Priority">{(a) => <select {...a} value={draft.priority} onChange={set('priority')}>{PRIORITIES.map((p) => <option key={p}>{p}</option>)}</select>}</Field>
            {progressNote ? (
                <div className={styles.field}>
                    <span className={styles.fieldLabel}>Progress</span>
                    <p className={styles.autoValue}>{progressNote}</p>
                </div>
            ) : (
                <Field label={`Progress: ${draft.progress}%`} error={errors.progress}>
                    {(a) => <><input {...a} type="range" min={0} max={100} step={5} value={draft.progress} onChange={onProgress || set('progress')} />{progressExtra}</>}
                </Field>
            )}
            <Field label="Tags" wide={knownTags.length > 0} hint={knownTags.length ? 'Pick from the ones already used, or type new ones, separated with commas' : 'Separate with commas'}>
                {(a) => (
                    <>
                        <input {...a} value={draft.tagsText} onChange={set('tagsText')} />
                        {knownTags.length > 0 && (
                            <div className={styles.tagPicker} role="group" aria-label="Tags already used">
                                {knownTags.map((t) => <button key={t} type="button" aria-pressed={chosen.includes(t)} onClick={() => toggleTag(t)}>{t}</button>)}
                            </div>
                        )}
                    </>
                )}
            </Field>
            <Field label="Description" wide>{(a) => <textarea {...a} rows={2} value={draft.description} onChange={set('description')} />}</Field>
            <Field label="Notes" wide>{(a) => <textarea {...a} rows={2} value={draft.notes} onChange={set('notes')} />}</Field>
            <LinkFields links={draft.links} error={errors.links} onChange={(links) => setDraft((d) => ({ ...d, links }))} />
        </>
    )
}

// As many links as you like, one box each.
function LinkFields({ links, error, onChange }) {
    const list = useRef(null)
    const add = () => {
        onChange([...links, ''])
        requestAnimationFrame(() => [...list.current.querySelectorAll('input')].pop()?.focus())
    }
    return (
        <fieldset className={`${styles.field} ${styles.wide}`} aria-describedby={error ? 'links-error' : undefined}>
            <legend>Links</legend>
            <div className={styles.linkFields} ref={list}>
                {links.map((url, i) => (
                    <div key={i} className={styles.linkField}>
                        <input type="url" inputMode="url" placeholder="https://…" aria-label={`Link ${i + 1}`} value={url}
                            onChange={(e) => onChange(links.map((u, j) => (j === i ? e.target.value : u)))}
                            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }} />
                        <button type="button" aria-label={`Remove link ${i + 1}`} onClick={() => onChange(links.filter((_, j) => j !== i))}>×</button>
                    </div>
                ))}
                <button type="button" className={styles.addLink} onClick={add}>+ Add link</button>
            </div>
            {error && <p className={styles.error} id="links-error">{error}</p>}
        </fieldset>
    )
}

function ProjectEditor({ project, isNew, onSave, onDelete, onClose }) {
    const { draft, setDraft, errors, setErrors, set } = useDraft(project)
    const submit = (e) => {
        e.preventDefault()
        const next = fromDraft(draft)
        const found = validateProject(next)
        setErrors(found)
        if (!Object.keys(found).length) onSave(next)
    }
    return (
        <Modal title={isNew ? 'New project' : 'Edit project'} onClose={onClose}>
            <form onSubmit={submit} noValidate>
                {errors.dates && <p className={styles.alert} role="alert">{errors.dates}</p>}
                <div className={styles.form}>
                    <CommonFields draft={draft} set={set} setDraft={setDraft} errors={errors} knownTags={tagsIn(project)}
                        progressNote={isNew ? 'Worked out from the items as you add them' : `${projectProgress(project)}%, worked out from the items`} />
                    <Field label="Status">{(a) => <select {...a} value={draft.status} onChange={set('status')}>{PROJECT_STATUSES.map((s) => <option key={s}>{s}</option>)}</select>}</Field>
                    <Field label="Short name" hint={`Items are referred to as ${draft.key || shortName(draft.name)}-1, ${draft.key || shortName(draft.name)}-2…`}>
                        {(a) => <input {...a} value={draft.key || ''} placeholder={shortName(draft.name)} autoCapitalize="characters"
                            onChange={(e) => setDraft((d) => ({ ...d, key: cleanKey(e.target.value) }))} />}
                    </Field>
                </div>
                <div className={styles.dialogActions}>
                    {!isNew && <button type="button" className={styles.danger} onClick={() => onDelete(project)}>Delete project</button>}
                    <span className={styles.spacer} />
                    <button type="button" onClick={onClose}>Cancel</button>
                    <button type="submit" className={styles.primary}>{isNew ? 'Create project' : 'Save'}</button>
                </div>
            </form>
        </Modal>
    )
}

function ItemEditor({ item, project, isNew, onSave, onDelete, onClose }) {
    const { draft, setDraft, errors, setErrors, set } = useDraft(item)
    const others = project.items.filter((i) => i.id !== item.id)
    const late = lateDependencies(draft, project)
    const wider = isDate(draft.start) && isDate(draft.end) && toMs(draft.end) > toMs(draft.start) ? widenedFor(project, draft) : project
    const widens = wider.start !== project.start || wider.end !== project.end
    // While it's in progress the progress follows the dates, until the slider is moved.
    const pace = draft.state === 'In progress' && isDate(draft.start) && isDate(draft.end) && toMs(draft.end) > toMs(draft.start)
        ? timeProgress(draft, todayLocal()) : null
    const following = pace && followsDates(draft)
    useEffect(() => {
        if (following && Number(draft.progress) !== pace.progress) setDraft((d) => ({ ...d, progress: pace.progress }))
    }, [following, pace?.progress, draft.progress, setDraft])

    const toggleDependency = (id) => setDraft((d) => ({ ...d, dependsOn: d.dependsOn.includes(id) ? d.dependsOn.filter((x) => x !== id) : [...d.dependsOn, id] }))

    // Whoever it's blocked by: anyone on the project, offered as chips, or someone typed in.
    const blockers = ownersOf({ owner: draft.blockedBy })
    const team = [...new Set([...ownerOrder(project), ...project.items.flatMap((i) => ownersOf({ owner: i.blockedBy }))])]
    const toggleBlocker = (name) => setDraft((d) => {
        const now = ownersOf({ owner: d.blockedBy })
        return { ...d, blockedBy: (now.includes(name) ? now.filter((n) => n !== name) : [...now, name]).join(', ') }
    })

    const submit = (e) => {
        e.preventDefault()
        const { blockedBy, blockedReason, blockedOn, ...rest } = fromDraft(draft)
        // What it's blocked by only means something while it's Blocked.
        const next = rest.state === 'Blocked'
            ? { ...rest, blockedBy: people(blockedBy), blockedReason: (blockedReason || '').trim(), blockedOn: blockedOn || [] } : rest
        const found = validateItem(next, project)
        setErrors(found)
        if (!Object.keys(found).length) onSave(next)
    }

    return (
        <Modal title={isNew ? 'New item' : `Edit ${ticket(project, item) || 'item'}`} onClose={onClose}>
            <form onSubmit={submit} noValidate>
                <p className={styles.dialogNote}>
                    {widens
                        ? <>These dates are outside the project, so saving widens it to {fmtRange(wider.start, wider.end)}.</>
                        : <>The project runs {fmtRange(project.start, project.end)}. Dates outside it widen the project.</>}
                </p>
                <div className={styles.form}>
                    <CommonFields draft={draft} set={set} setDraft={setDraft} errors={errors} knownTags={tagsIn(project)}
                        onProgress={(e) => setDraft((d) => ({ ...withProgress(d, Number(e.target.value)), manualProgress: true }))}
                        progressExtra={following ? (
                            <p className={styles.fieldHint}>
                                {pace.day > 0 ? `Follows the dates: day ${pace.day} of ${pace.total}.` : 'Follows the dates once it starts.'} Move the slider to set it yourself.
                            </p>
                        ) : pace && (
                            <button type="button" className={styles.paceButton} onClick={() => setDraft((d) => ({ ...d, manualProgress: false }))}>
                                Follow the dates: {pace.progress}% <span className={styles.muted}>(day {pace.day} of {pace.total})</span>
                            </button>
                        )} />
                    <Field label="State">{(a) => <select {...a} value={draft.state}
                        onChange={(e) => setDraft((d) => ({ ...withState(d, e.target.value), manualProgress: e.target.value === 'In progress' ? false : d.manualProgress }))}>{ITEM_STATES.map((s) => <option key={s}>{s}</option>)}</select>}</Field>
                    {draft.state === 'Blocked' && (
                        <>
                            <Field label="Blocked by" hint={team.length ? 'Pick who it’s waiting on, or type a name' : 'Who it’s waiting on'}>
                                {(a) => (
                                    <>
                                        <input {...a} value={draft.blockedBy || ''} onChange={set('blockedBy')} placeholder="e.g. Elena, Electrician" />
                                        {team.length > 0 && (
                                            <div className={styles.tagPicker} role="group" aria-label="People on the project">
                                                {team.map((n) => <button key={n} type="button" aria-pressed={blockers.includes(n)} onClick={() => toggleBlocker(n)}>{n}</button>)}
                                            </div>
                                        )}
                                    </>
                                )}
                            </Field>
                            <Field label="Waiting for" wide hint="What has to happen first, in words, and any jobs it’s waiting on">
                                {(a) => (
                                    <>
                                        <input {...a} value={draft.blockedReason || ''} onChange={set('blockedReason')} placeholder="e.g. the worktop order" />
                                        <JobPicker project={project} self={item.id} chosen={draft.blockedOn || []}
                                            onChange={(blockedOn) => setDraft((d) => ({ ...d, blockedOn }))} />
                                    </>
                                )}
                            </Field>
                        </>
                    )}
                    <Field label="Effort" wide hint={draft.effort ? EFFORT_HINTS[draft.effort] : 'How demanding is it overall, not how long it runs? Until it’s rated it counts as Moderate.'}>
                        {(a) => (
                            <div id={a.id} className={styles.effortPicker} role="radiogroup" aria-label="Effort">
                                {EFFORTS.map((e) => (
                                    <button key={e} type="button" role="radio" aria-checked={draft.effort === e} title={EFFORT_HINTS[e]}
                                        onClick={() => setDraft((d) => ({ ...d, effort: d.effort === e ? '' : e }))}>{e}</button>
                                ))}
                            </div>
                        )}
                    </Field>

                    <fieldset className={`${styles.field} ${styles.wide}`} aria-describedby={errors.dependsOn ? 'deps-error' : undefined}>
                        <legend>Depends on</legend>
                        {others.length ? (
                            <div className={styles.deps}>
                                {others.map((o) => (
                                    <label key={o.id} className={styles.dep}>
                                        <input type="checkbox" checked={draft.dependsOn.includes(o.id)} onChange={() => toggleDependency(o.id)} />
                                        <span className={styles.swatch} style={{ background: o.colour }} aria-hidden="true" />
                                        {o.name} <span className={styles.muted}>{fmtRange(o.start, o.end)}</span>
                                    </label>
                                ))}
                            </div>
                        ) : <p className={styles.muted}>No other items in this project yet.</p>}
                        {errors.dependsOn && <p className={styles.error} id="deps-error">{errors.dependsOn}</p>}
                        {!errors.dependsOn && late.length > 0 && (
                            <p className={styles.fieldHint}>Heads up: {late.map((d) => d.name).join(', ')} {late.length === 1 ? 'ends' : 'end'} after this starts.</p>
                        )}
                    </fieldset>
                </div>
                <div className={styles.dialogActions}>
                    {!isNew && <button type="button" className={styles.danger} onClick={() => onDelete(item)}>Delete item</button>}
                    <span className={styles.spacer} />
                    <button type="button" onClick={onClose}>Cancel</button>
                    <button type="submit" className={styles.primary}>{isNew ? 'Add item' : 'Save'}</button>
                </div>
            </form>
        </Modal>
    )
}

// Jobs picked by searching their reference or name: the chosen ones as chips (× takes one off),
// matches in a list under the search box. ↑ ↓ move through them, Enter picks, Escape clears.
function JobPicker({ project, self, chosen, onChange }) {
    const [query, setQuery] = useState('')
    const [at, setAt] = useState(0)
    const listId = useId()
    const picked = chosen.map((id) => project.items.find((i) => i.id === id)).filter(Boolean)
    const matches = searchItems({ ...project, items: project.items.filter((i) => i.id !== self && !chosen.includes(i.id)) }, query)
    const pick = (i) => {
        onChange([...chosen, i.id])
        setQuery('')
        setAt(0)
    }
    const onKey = (e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            if (matches.length) setAt((n) => (n + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length)
        } else if (e.key === 'Enter') {
            e.preventDefault() // not the form's submit
            if (matches[at]) pick(matches[at])
        } else if (e.key === 'Escape' && query) {
            e.preventDefault()
            e.stopPropagation() // not the dialog's close
            setQuery('')
        }
    }
    return (
        <div className={styles.jobPicker}>
            {picked.length > 0 && (
                <ul className={styles.jobChips} aria-label="Jobs it’s waiting on">
                    {picked.map((i) => (
                        <li key={i.id}>
                            <span className={styles.swatch} style={{ background: i.colour }} aria-hidden="true" />
                            <span className={styles.ticket}>{ticket(project, i)}</span> {i.name}
                            <button type="button" aria-label={`Not waiting on ${i.name}`} onClick={() => onChange(chosen.filter((id) => id !== i.id))}>×</button>
                        </li>
                    ))}
                </ul>
            )}
            <input type="search" value={query} placeholder={`Find a job it’s waiting on: ${projectKey(project)}-4 or a word from its name`} aria-label="Find a job it’s waiting on"
                role="combobox" aria-expanded={matches.length > 0} aria-controls={listId} aria-autocomplete="list"
                aria-activedescendant={matches[at] ? `${listId}-${matches[at].id}` : undefined}
                onChange={(e) => { setQuery(e.target.value); setAt(0) }} onKeyDown={onKey} />
            {query.trim() && (
                <ul className={styles.jobMatches} id={listId} role="listbox">
                    {matches.length ? matches.map((i, n) => (
                        <li key={i.id} id={`${listId}-${i.id}`} role="option" aria-selected={n === at}
                            onMouseDown={(e) => e.preventDefault()} onClick={() => pick(i)} onMouseEnter={() => setAt(n)}>
                            <span className={styles.swatch} style={{ background: i.colour }} aria-hidden="true" />
                            <span className={styles.ticket}>{ticket(project, i)}</span>
                            <span className={styles.jobName}>{i.name}</span>
                            <span className={styles.muted}>{i.state}</span>
                        </li>
                    )) : <li className={styles.muted}>No job matches “{query.trim()}”</li>}
                </ul>
            )}
        </div>
    )
}

// public/jw-overlap/logo.png: the circles and the name, on white (blended away by the styles).
// `width` is the displayed width, so Next serves a copy that size rather than the 2120px original.
function Logo({ className, width = 222, priority }) {
    return <Image src="/jw-overlap/logo.png" alt="JW Overlap Chart" width={width} height={Math.round((width * 400) / 2120)} className={`${styles.logo} ${className}`} priority={priority} />
}
