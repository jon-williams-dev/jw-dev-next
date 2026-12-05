import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import KioskLayout, { kioskFetch, PairForm } from '../../../components/kiosk_layout'
import { CartIcon, PrinterIcon } from '../../../components/kiosk_icons'
import {
    CATEGORIES, CATEGORY_COLOURS, CATEGORY_EXAMPLES, MAX_QTY, OTHER, PAPERS, byAdded, cleanName, cleanQty, frequent, grouped, keyOf, onList, receiptSections, receiptText, routeOrder, suggestions, withQty, examplesOf,
} from '../../../lib/shopping'
import kiosk from '../../../styles/stauperle.module.scss'
import styles from '../../../styles/shopping.module.scss'

// The family shopping list: one list for everyone (pages/api/shopping.js), for the hallway screen
// and for a phone in the shop. Add at the top, tick things off as they go in the trolley, and
// everything ever added stays below to add again.

const API = '/api/shopping'
const POLL_MS = 15 * 1000
const UNDO_MS = 8 * 1000
const FLASH_MS = 1600
const VIEW_STORAGE = 'stauperle13:shopping-view' // grouped or as added, per device
const HISTORY_STORAGE = 'stauperle13:shopping-history' // the Previously added section open or closed
const GUIDE_STORAGE = 'stauperle13:shopping-guide' // the What goes where section open or closed
const PAPER_STORAGE = 'stauperle13:printer-paper' // 58 or 80 (mm), per device: the printer is attached to one
const DEFAULT_PAPER = 80 // the family's printer (MUNBYN P072, 80 mm with a cutter)

// The shared list, kept in step with the server: each change shows at once and is then sent; the
// list is fetched again every few seconds (and on coming back to the page) for other devices' changes.
function useShopping() {
    const [data, setData] = useState(null) // { items, history, order }
    const [error, setError] = useState(null) // { message, code }
    const pending = useRef(0)

    const load = useCallback(async () => {
        if (pending.current) return // a change is on its way; its answer comes first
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

    // Shows `change` at once, then sends the request; `done` gets the answer. On failure the list is
    // fetched again, so it shows what the server really has.
    const send = async (change, method, body, query = '') => {
        if (change) setData((d) => d && change(d))
        pending.current += 1
        try {
            const res = await kioskFetch(`${API}${query}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })
            const answer = await res.json().catch(() => ({}))
            return { ok: res.ok, status: res.status, ...answer }
        } catch {
            return { ok: false, status: 0, error: 'Couldn’t reach the server' }
        } finally {
            pending.current -= 1
        }
    }

    return { data, setData, error, load, send }
}

// Adds one item to the history in the page's copy, as the server does.
const remembered = (history, item, times) => {
    const key = keyOf(item.name)
    const old = history.find((h) => h.key === key)
    const now = new Date().toISOString()
    return old
        ? history.map((h) => (h.key === key ? { ...h, name: item.name, category: item.category, count: h.count + times, lastAdded: times ? now : h.lastAdded } : h))
        : [...history, { key, name: item.name, category: item.category, count: Math.max(times, 1), lastAdded: now }]
}

export default function Shopping() {
    const { data, setData, error, load, send } = useShopping()
    const [text, setText] = useState('')
    const [category, setCategory] = useState('') // '' = from the history, else Other
    const [notice, setNotice] = useState(null) // { message, tone } under the add field
    const [toast, setToast] = useState(null) // { message, undo: item, at }
    const [flash, setFlash] = useState(null) // id of the item to point at
    const [editing, setEditing] = useState(null) // id of the item being edited
    const [view, setViewRaw] = useState('grouped')
    const [routing, setRouting] = useState(false) // reordering the categories
    const [showHistory, setShowHistoryRaw] = useState(true)
    const [showGuide, setShowGuideRaw] = useState(false)
    const [picked, setPicked] = useState(0) // highlighted suggestion
    const [printing, setPrinting] = useState(false) // the print preview
    const input = useRef(null)
    const listId = useId()

    useEffect(() => {
        try {
            setViewRaw(localStorage.getItem(VIEW_STORAGE) === 'added' ? 'added' : 'grouped')
            setShowHistoryRaw(localStorage.getItem(HISTORY_STORAGE) !== 'closed')
            setShowGuideRaw(localStorage.getItem(GUIDE_STORAGE) === 'open')
        } catch { }
    }, [])
    const setShowGuide = (open) => {
        setShowGuideRaw(open)
        try { localStorage.setItem(GUIDE_STORAGE, open ? 'open' : 'closed') } catch { }
    }
    const setShowHistory = (open) => {
        setShowHistoryRaw(open)
        try { localStorage.setItem(HISTORY_STORAGE, open ? 'open' : 'closed') } catch { }
    }
    const setView = (v) => {
        setViewRaw(v)
        setRouting(false)
        try { localStorage.setItem(VIEW_STORAGE, v) } catch { }
    }

    useEffect(() => {
        if (!toast) return
        const id = setTimeout(() => setToast(null), UNDO_MS)
        return () => clearTimeout(id)
    }, [toast])
    useEffect(() => {
        if (!flash) return
        document.getElementById(`item-${flash}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
        const id = setTimeout(() => setFlash(null), FLASH_MS)
        return () => clearTimeout(id)
    }, [flash])

    const items = data?.items || []
    const history = data?.history || []
    const hints = useMemo(() => suggestions(history, items, text), [history, items, text])
    const quick = useMemo(() => frequent(history, items), [history, items])
    const groups = useMemo(() => grouped(items, data?.order), [items, data?.order])
    const typedDuplicate = text.trim() ? onList(items, text) : null

    const pointAt = (item, message) => {
        setNotice({ message, tone: 'warn' })
        setFlash(item.id)
    }

    // Adds `name` (with `cat`, or its saved category, or Other) unless it's on the list already.
    const add = async (name, cat = '') => {
        const clean = cleanName(name)
        if (!clean) return
        const already = onList(items, clean)
        if (already) return pointAt(already, `${already.name} is already on the list`)
        const saved = history.find((h) => h.key === keyOf(clean))
        const item = { id: `new-${Date.now()}`, name: saved?.name || clean, category: cat || saved?.category || OTHER, addedAt: new Date().toISOString(), qty: 1 }
        setText('')
        setCategory('')
        setNotice(null)
        setPicked(0)
        const answer = await send((d) => ({ ...d, items: [...d.items, item], history: remembered(d.history, item, 1) }), 'POST', { name: clean, ...(cat ? { category: cat } : {}) })
        if (answer.ok) setData((d) => ({ ...d, items: d.items.map((i) => (i.id === item.id ? answer.item : i)) }))
        else if (answer.code === 'duplicate') {
            setData((d) => ({ ...d, items: [...d.items.filter((i) => i.id !== item.id && i.id !== answer.item?.id), ...(answer.item ? [answer.item] : [])] }))
            if (answer.item) pointAt(answer.item, `${answer.item.name} is already on the list`)
        } else failed(answer)
    }

    const failed = (answer) => {
        setNotice({ message: answer.error || 'That didn’t save. Try again.', tone: 'error' })
        load()
    }

    // Bought or removed: off the list at once, with Undo for a while.
    const takeOff = async (item, verb) => {
        setEditing(null)
        setToast({ message: `${verb} ${withQty(item)}`, undo: item, at: Date.now() })
        const answer = await send((d) => ({ ...d, items: d.items.filter((i) => i.id !== item.id) }), 'DELETE', null, `?id=${encodeURIComponent(item.id)}`)
        if (!answer.ok) failed(answer)
    }

    const undo = async () => {
        const item = toast?.undo
        setToast(null)
        if (!item || onList(items, item.name)) return
        const answer = await send((d) => ({ ...d, items: [...d.items, item] }), 'POST', { ...item, restore: true })
        if (!answer.ok && answer.code !== 'duplicate') failed(answer)
        else if (answer.code === 'duplicate') load()
    }

    const save = async (item, changes) => {
        setEditing(null)
        const name = cleanName(changes.name)
        if (!name) return
        const clash = onList(items.filter((i) => i.id !== item.id), name)
        if (clash) return pointAt(clash, `${clash.name} is already on the list`)
        const next = { ...item, name, category: changes.category }
        const answer = await send((d) => ({ ...d, items: d.items.map((i) => (i.id === item.id ? next : i)), history: remembered(d.history, next, 0) }),
            'PATCH', { id: item.id, name, category: changes.category })
        if (!answer.ok) failed(answer)
    }

    // One more or one fewer: shows at once, each tap sent as the new number.
    const setQty = async (item, qty) => {
        const next = cleanQty(qty)
        if (next === cleanQty(item.qty)) return
        const answer = await send((d) => ({ ...d, items: d.items.map((i) => (i.id === item.id ? { ...i, qty: next } : i)) }), 'PATCH', { id: item.id, qty: next })
        if (!answer.ok) failed(answer)
    }

    const forget = async (h) => {
        const answer = await send((d) => ({ ...d, history: d.history.filter((x) => x.key !== h.key) }), 'DELETE', null, `?history=${encodeURIComponent(h.name)}`)
        if (!answer.ok) failed(answer)
    }

    const move = async (from, step) => {
        const order = routeOrder(data.order)
        const to = from + step
        if (to < 0 || to >= order.length) return
        ;[order[from], order[to]] = [order[to], order[from]]
        const answer = await send((d) => ({ ...d, order }), 'PUT', { order })
        if (!answer.ok) failed(answer)
    }

    const submit = (e) => {
        e.preventDefault()
        // Enter on a highlighted suggestion adds that one, with its saved category.
        const hint = picked > 0 ? hints[picked - 1] : null
        if (hint && !hint.listed) add(hint.name, hint.category)
        else add(text, category)
        input.current?.focus() // ready for the next one
    }

    const onKey = (e) => {
        if (!hints.length) return
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            setPicked((n) => (n + (e.key === 'ArrowDown' ? 1 : -1) + hints.length + 1) % (hints.length + 1))
        } else if (e.key === 'Escape') setText('')
    }

    if (!data) {
        const unpaired = error?.code === 'unpaired'
        return (
            <KioskLayout title="Shopping">
                <section className={kiosk.placeholder} style={{ '--accent': '#3ddc97' }}>
                    <CartIcon />
                    <h2>{unpaired ? 'Enter the family key' : error ? 'Shopping list unavailable' : 'Loading the list…'}</h2>
                    {unpaired && <p>This device needs the key once to show the shopping list. It’s remembered afterwards.</p>}
                    {error && !unpaired && <p>{error.message} · retrying</p>}
                    {unpaired && <PairForm onPaired={load} />}
                </section>
            </KioskLayout>
        )
    }

    const row = (item) => editing === item.id ? (
        <ItemEditor key={item.id} item={item} onSave={(changes) => save(item, changes)} onRemove={() => takeOff(item, 'Removed')} onCancel={() => setEditing(null)} />
    ) : (
        <li key={item.id} id={`item-${item.id}`} className={`${styles.item} ${flash === item.id ? styles.flash : ''}`}>
            <button type="button" role="checkbox" aria-checked="false" className={styles.check} onClick={() => takeOff(item, 'Bought')} aria-label={`Bought ${item.name}`}>
                <span aria-hidden="true" />
            </button>
            <button type="button" className={styles.itemName} onClick={() => setEditing(item.id)} aria-label={`Edit ${item.name}`}>
                <span>{item.name}</span>
                {view === 'added' && <small style={{ '--cat': CATEGORY_COLOURS[item.category] }}>{item.category}</small>}
            </button>
            <div className={styles.qty} role="group" aria-label={`How many ${item.name}`}>
                <button type="button" onClick={() => setQty(item, cleanQty(item.qty) - 1)} disabled={cleanQty(item.qty) <= 1} aria-label={`One fewer ${item.name}`}>−</button>
                <output className={cleanQty(item.qty) > 1 ? styles.qtyMore : ''} aria-live="polite">{cleanQty(item.qty)}×</output>
                <button type="button" onClick={() => setQty(item, cleanQty(item.qty) + 1)} disabled={cleanQty(item.qty) >= MAX_QTY} aria-label={`One more ${item.name}`}>+</button>
            </div>
        </li>
    )

    return (
        <KioskLayout title="Shopping">
            <div className={styles.page}>
                <form className={styles.addBar} onSubmit={submit} autoComplete="off" data-typing={text.trim() ? '' : undefined}>
                    <div className={styles.addRow}>
                        <input ref={input} className={styles.addInput} value={text} placeholder="Add an item…" aria-label="Add an item" enterKeyHint="done"
                            role="combobox" aria-expanded={hints.length > 0} aria-controls={listId} aria-autocomplete="list"
                            aria-activedescendant={picked > 0 && hints[picked - 1] ? `${listId}-${picked - 1}` : undefined}
                            onChange={(e) => { setText(e.target.value); setNotice(null); setPicked(0) }} onKeyDown={onKey} />
                        <select className={styles.addCategory} value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
                            <option value="">Category</option>
                            {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                        </select>
                        <button type="submit" className={styles.addButton} disabled={!text.trim()} aria-label="Add"><span className={styles.long}>Add</span><span className={styles.short} aria-hidden="true">+</span></button>
                    </div>
                    {category && text.trim() && !typedDuplicate && !notice && (
                        <p className={styles.categoryHint} style={{ '--cat': CATEGORY_COLOURS[category] }}><b>{category}</b> is for things like {examplesOf(category, 5)}</p>
                    )}
                    {typedDuplicate && !notice && <p className={styles.notice} data-tone="warn">{typedDuplicate.name} is already on the list</p>}
                    {notice && <p className={styles.notice} data-tone={notice.tone} role="status">{notice.message}</p>}
                    {hints.length > 0 && (
                        <ul className={styles.suggestions} id={listId} role="listbox" aria-label="Added before">
                            {hints.map((h, n) => (
                                <li key={h.key} id={`${listId}-${n}`} role="option" aria-selected={picked === n + 1}>
                                    <button type="button" onMouseDown={(e) => e.preventDefault()} disabled={h.listed}
                                        onClick={() => add(h.name, h.category)}>
                                        <span className={styles.dot} style={{ '--cat': CATEGORY_COLOURS[h.category] }} aria-hidden="true" />
                                        <span className={styles.suggestionName}>{h.name}</span>
                                        <small>{h.listed ? 'Already on the list' : h.category}</small>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </form>

                <div className={styles.toolbar}>
                    <span className={styles.count}>{items.length ? `${items.length} to buy` : 'Nothing to buy'}</span>
                    <div className={styles.segmented} role="group" aria-label="Show the list">
                        <button type="button" aria-pressed={view === 'grouped'} onClick={() => setView('grouped')}><span className={styles.long}>By aisle</span><span className={styles.short}>Aisle</span></button>
                        <button type="button" aria-pressed={view === 'added'} onClick={() => setView('added')}><span className={styles.long}>As added</span><span className={styles.short}>Added</span></button>
                    </div>
                    {view === 'grouped' && (
                        <button type="button" className={styles.routeButton} aria-pressed={routing} onClick={() => setRouting(!routing)}>
                            {routing ? 'Done' : <><span className={styles.long}>Shop order</span><span className={styles.short}>Order</span></>}
                        </button>
                    )}
                    <button type="button" className={styles.printButton} onClick={() => setPrinting(true)} disabled={!items.length} aria-label="Print the list" title="Print the list">
                        <PrinterIcon />
                    </button>
                </div>

                {routing ? (
                    <section className={styles.route} aria-label="Shop order">
                        <p>Put the categories in the order you walk round the shop. It’s saved for everyone.</p>
                        <ol>
                            {routeOrder(data.order).map((c, n, all) => (
                                <li key={c}>
                                    <span className={styles.dot} style={{ '--cat': CATEGORY_COLOURS[c] }} aria-hidden="true" />
                                    <span className={styles.routeName}>{c}<small>{examplesOf(c)}</small></span>
                                    <button type="button" onClick={() => move(n, -1)} disabled={n === 0} aria-label={`Move ${c} earlier`}>↑</button>
                                    <button type="button" onClick={() => move(n, 1)} disabled={n === all.length - 1} aria-label={`Move ${c} later`}>↓</button>
                                </li>
                            ))}
                        </ol>
                    </section>
                ) : !items.length ? (
                    <p className={styles.empty}>All done. Add something above, or tap one you’ve had before below.</p>
                ) : view === 'grouped' ? (
                    groups.map((g) => (
                        <section key={g.category} className={styles.group} style={{ '--cat': CATEGORY_COLOURS[g.category] }}>
                            <h2>{g.category} <span>{g.items.length}</span></h2>
                            <ul className={styles.list}>{g.items.map(row)}</ul>
                        </section>
                    ))
                ) : (
                    <ul className={styles.list}>{byAdded(items).map(row)}</ul>
                )}

                <section className={styles.history}>
                    <button type="button" className={styles.historyToggle} aria-expanded={showGuide} onClick={() => setShowGuide(!showGuide)}>
                        <span>What goes where</span>
                        <span aria-hidden="true">{showGuide ? '▾' : '▸'}</span>
                    </button>
                    {showGuide && <CategoryGuide />}
                </section>

                {history.length > 0 && (
                    <section className={styles.history}>
                        <button type="button" className={styles.historyToggle} aria-expanded={showHistory} onClick={() => setShowHistory(!showHistory)}>
                            <span>Previously added</span>
                            <span aria-hidden="true">{showHistory ? '▾' : '▸'}</span>
                        </button>
                        {showHistory && <PreviousItems quick={quick} history={history} items={items} onAdd={(h) => add(h.name, h.category)} onForget={forget} />}
                    </section>
                )}
            </div>

            {printing && <PrintDialog items={items} order={data.order} byAisle={view === 'grouped'} onClose={() => setPrinting(false)} />}

            {toast && (
                <div className={styles.toast} role="status" key={toast.at}>
                    <span>{toast.message}</span>
                    {toast.undo && <button type="button" onClick={undo}>Undo</button>}
                </div>
            )}
        </KioskLayout>
    )
}

// The printout, as the receipt printer will show it: paper width (remembered on this device, as the
// printer is attached to one), by aisle or as added. Print uses the device's own printing, so any
// printer it knows (USB, Bluetooth, AirPrint) will do; the text copy is for printer apps that only
// take plain text.
function PrintDialog({ items, order, byAisle: aisleView, onClose }) {
    const [paper, setPaperRaw] = useState(DEFAULT_PAPER)
    const [byAisle, setByAisle] = useState(aisleView)
    const [copied, setCopied] = useState(false)
    useEffect(() => { try { const saved = Number(localStorage.getItem(PAPER_STORAGE)); if (PAPERS[saved]) setPaperRaw(saved) } catch { } }, [])
    const setPaper = (p) => {
        setPaperRaw(p)
        try { localStorage.setItem(PAPER_STORAGE, String(p)) } catch { }
    }
    const now = useMemo(() => new Date(), [])
    // A printer plugged into this server (the hallway Pi's) prints the list itself, straight away;
    // elsewhere it's the browser's print dialog.
    const [printer, setPrinter] = useState(false)
    const [status, setStatus] = useState(null) // 'printing', 'printed' or an error
    useEffect(() => {
        kioskFetch('/api/print', { cache: 'no-store' }).then((r) => r.json()).then((b) => setPrinter(Boolean(b.printer))).catch(() => { })
    }, [])
    const print = async () => {
        if (!printer) return window.print()
        setStatus('printing')
        try {
            const res = await kioskFetch('/api/print', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ byAisle, paper }) })
            const body = await res.json().catch(() => ({}))
            setStatus(res.ok ? 'printed' : body.error || 'That didn’t print')
        } catch {
            setStatus('Couldn’t reach the printer')
        }
    }
    const text = receiptText(items, order, { byAisle, columns: PAPERS[paper].columns, now })
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(text)
            setCopied(true)
        } catch { window.prompt('Copy the list:', text) }
    }
    const share = () => navigator.share({ text }).catch(() => { /* closed the share sheet */ })
    const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

    useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape') onClose() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [onClose])

    return (
        <div className={styles.printOverlay} role="dialog" aria-modal="true" aria-label="Print the list" onClick={(e) => e.target === e.currentTarget && onClose()}>
            <div className={styles.printDialog}>
                <div className={styles.printHead}>
                    <h2>Print the list</h2>
                    <button type="button" className={styles.printClose} onClick={onClose} aria-label="Close">×</button>
                </div>
                <div className={styles.printOptions}>
                    <div className={styles.segmented} role="group" aria-label="Paper">
                        {Object.entries(PAPERS).map(([mm, p]) => (
                            <button key={mm} type="button" aria-pressed={paper === Number(mm)} onClick={() => setPaper(Number(mm))}>{p.label}</button>
                        ))}
                    </div>
                    <div className={styles.segmented} role="group" aria-label="Layout">
                        <button type="button" aria-pressed={byAisle} onClick={() => setByAisle(true)}>By aisle</button>
                        <button type="button" aria-pressed={!byAisle} onClick={() => setByAisle(false)}>As added</button>
                    </div>
                </div>
                <div className={styles.paperPreview}>
                    <Receipt items={items} order={order} byAisle={byAisle} paper={paper} now={now} />
                </div>
                <div className={styles.printActions}>
                    <button type="button" onClick={copy}>{copied ? 'Copied' : 'Copy as text'}</button>
                    {canShare && <button type="button" onClick={share}>Share…</button>}
                    <span className={styles.spacer} />
                    {status && status !== 'printing' && <span className={status === 'printed' ? styles.printStatus : styles.printError} role="status">{status === 'printed' ? 'Printed ✓' : status}</span>}
                    <button type="button" className={styles.primary} onClick={print} disabled={status === 'printing'}>
                        {status === 'printing' ? 'Printing…' : status === 'printed' ? 'Print again' : 'Print'}
                    </button>
                </div>
            </div>
            {/* What actually prints: on its own, outside the kiosk's fixed full-screen layout. */}
            {createPortal(<div className={styles.printOnly}><Receipt items={items} order={order} byAisle={byAisle} paper={paper} now={now} /></div>, document.body)}
        </div>
    )
}

function Receipt({ items, order, byAisle, paper, now }) {
    return (
        <div className={styles.receipt} style={{ '--paper': PAPERS[paper].printWidth }}>
            <h1>Shopping list</h1>
            <p className={styles.receiptDate}>{now.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>
            {receiptSections(items, order, byAisle).map((s) => (
                <section key={s.title || 'all'}>
                    {s.title && <h2>{s.title}</h2>}
                    <ul>{s.items.map((i) => <li key={i.id}>{cleanQty(i.qty) > 1 && <b>{cleanQty(i.qty)}×</b>}{i.name}</li>)}</ul>
                </section>
            ))}
            <p className={styles.receiptCount}>{items.length} item{items.length === 1 ? '' : 's'}</p>
        </div>
    )
}

// One item opened up: its name and category to change, or remove it altogether.
function ItemEditor({ item, onSave, onRemove, onCancel }) {
    const [name, setName] = useState(item.name)
    const [category, setCategory] = useState(item.category)
    return (
        <li className={`${styles.item} ${styles.editing}`}>
            <form className={styles.editor} onSubmit={(e) => { e.preventDefault(); onSave({ name, category }) }}>
                <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Name" autoFocus />
                <div className={styles.chips} role="radiogroup" aria-label="Category">
                    {CATEGORIES.map((c) => (
                        <button key={c} type="button" role="radio" aria-checked={category === c} style={{ '--cat': CATEGORY_COLOURS[c] }} onClick={() => setCategory(c)}>{c}</button>
                    ))}
                </div>
                <p className={styles.categoryHint} style={{ '--cat': CATEGORY_COLOURS[category] }}><b>{category}</b> is for things like {examplesOf(category, 6)}</p>
                <div className={styles.editorActions}>
                    <button type="button" className={styles.remove} onClick={onRemove}>Remove</button>
                    <span className={styles.spacer} />
                    <button type="button" onClick={onCancel}>Cancel</button>
                    <button type="submit" className={styles.primary} disabled={!name.trim()}>Save</button>
                </div>
            </form>
        </li>
    )
}

// Every category with what typically goes in it, in the same colours as the list.
function CategoryGuide() {
    return (
        <ul className={styles.guide}>
            {CATEGORIES.map((c) => (
                <li key={c} style={{ '--cat': CATEGORY_COLOURS[c] }}>
                    <h3>{c}</h3>
                    <p>{CATEGORY_EXAMPLES[c].join(', ')}</p>
                </li>
            ))}
        </ul>
    )
}

// Everything added before: the most added for one tap, then all of them A to Z.
function PreviousItems({ quick, history, items, onAdd, onForget }) {
    const [all, setAll] = useState(false)
    return (
        <div className={styles.previous}>
            {quick.length > 0 && (
                <>
                    <h3>Frequently added</h3>
                    <div className={styles.quick}>
                        {quick.map((h) => (
                            <button key={h.key} type="button" onClick={() => onAdd(h)} style={{ '--cat': CATEGORY_COLOURS[h.category] }}>
                                <span aria-hidden="true">+</span> {h.name}
                            </button>
                        ))}
                    </div>
                </>
            )}
            <button type="button" className={styles.allToggle} aria-expanded={all} onClick={() => setAll(!all)}>
                {all ? 'Hide the full list' : `Everything added before (${history.length})`}
            </button>
            {all && (
                <ul className={styles.allList}>
                    {history.map((h) => {
                        const listed = Boolean(onList(items, h.name))
                        return (
                            <li key={h.key}>
                                <span className={styles.dot} style={{ '--cat': CATEGORY_COLOURS[h.category] }} aria-hidden="true" />
                                <span className={styles.allName}>{h.name}<small>{h.category}{h.count > 1 ? ` · added ${h.count} times` : ''}</small></span>
                                {listed ? <span className={styles.listed}>On the list</span>
                                    : <button type="button" onClick={() => onAdd(h)} aria-label={`Add ${h.name}`}>Add</button>}
                                <button type="button" className={styles.forget} onClick={() => onForget(h)} aria-label={`Forget ${h.name}`} title="Forget">×</button>
                            </li>
                        )
                    })}
                </ul>
            )}
        </div>
    )
}
