// An on-screen keyboard for the hallway screen: the Pi's touchscreen has no keyboard, so in kiosk
// mode (?kiosk=1) tapping any text field opens this along the bottom of the screen. It types into
// whichever field has focus, at the caret, as real typing would (React's onChange sees it), and
// its Enter submits that field's form. The keys never take focus, so the field stays active.

import { useEffect, useRef, useState } from 'react'
import styles from '../styles/kiosk_keyboard.module.scss'

// German layout (QWERTZ, with ä ö ü ß), as the family's other keyboards. Letters first; the
// numbers are a tap away (123), so the keyboard leaves the screen as much room as it can.
const LETTERS = [
    ['q', 'w', 'e', 'r', 't', 'z', 'u', 'i', 'o', 'p', 'ü'],
    ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', 'ö', 'ä'],
    ['y', 'x', 'c', 'v', 'b', 'n', 'm', 'ß', ',', '.', '-'],
]
const NUMBERS = [
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
    ['%', '/', '(', ')', '+', '€', ':', '!', '?', '"'],
    ['&', '@', '#', '*', '=', ';', "'", ',', '.', '-'],
]
// Capitals, except ß (whose capital would be "SS").
const upperOf = (ch) => (ch === 'ß' ? ch : ch.toUpperCase())

const TEXT_TYPES = ['', 'text', 'search', 'password', 'email', 'url', 'tel', 'number']
const typeable = (el) => el && !el.disabled && !el.readOnly &&
    (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && TEXT_TYPES.includes((el.getAttribute('type') || '').toLowerCase())))

// Changes a field's value the way typing does, so a React-controlled field updates.
function typeInto(el, change) {
    const start = el.selectionStart ?? el.value.length
    const end = el.selectionEnd ?? el.value.length
    const { value, caret } = change(el.value, start, end)
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value)
    try { el.setSelectionRange(caret, caret) } catch { } // number fields have no caret
    el.dispatchEvent(new Event('input', { bubbles: true }))
}

const insert = (text) => (value, start, end) => ({ value: value.slice(0, start) + text + value.slice(end), caret: start + text.length })
const backspace = (value, start, end) => (start !== end
    ? { value: value.slice(0, start) + value.slice(end), caret: start }
    : { value: value.slice(0, Math.max(0, start - 1)) + value.slice(start), caret: Math.max(0, start - 1) })

export default function KioskKeyboard() {
    const [field, setField] = useState(null) // the field being typed into
    const [shift, setShift] = useState(false) // the next letter in capitals
    const [caps, setCaps] = useState(false) // every letter in capitals (shift tapped twice)
    const [numbers, setNumbers] = useState(false) // the numbers and symbols instead of letters
    const repeat = useRef(null)

    // Opens for whichever text field gets focus; closes when focus goes anywhere else.
    useEffect(() => {
        const onFocus = (e) => {
            if (!typeable(e.target)) return
            setField(e.target)
            // A capital to start with, as a phone does (not for keys and passwords).
            setShift(!e.target.value && e.target.type !== 'password')
        }
        const onBlur = () => setTimeout(() => {
            if (!typeable(document.activeElement)) setField(null)
        }, 0)
        document.addEventListener('focusin', onFocus)
        document.addEventListener('focusout', onBlur)
        return () => {
            document.removeEventListener('focusin', onFocus)
            document.removeEventListener('focusout', onBlur)
        }
    }, [])

    useEffect(() => () => clearInterval(repeat.current), [])

    if (!field) return null

    const upper = shift || caps
    const type = (ch) => {
        if (!field.isConnected) return setField(null)
        typeInto(field, insert(upper ? upperOf(ch) : ch))
        if (shift && !caps) setShift(false)
    }
    const erase = () => {
        if (!field.isConnected) return setField(null)
        typeInto(field, backspace)
        if (!field.value && field.type !== 'password') setShift(true)
    }
    const enter = () => {
        if (field.form) field.form.requestSubmit()
        else field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
        // After adding, the field is empty again: a capital for the next one.
        setTimeout(() => { if (field.isConnected && !field.value) setShift(field.type !== 'password') }, 0)
    }
    const tapShift = () => {
        if (caps) { setCaps(false); setShift(false) }
        else if (shift) setCaps(true)
        else setShift(true)
    }
    const close = () => { field.blur(); setField(null) }

    // Holding backspace keeps deleting.
    const startErase = () => {
        erase()
        clearInterval(repeat.current)
        const began = Date.now()
        repeat.current = setInterval(() => { if (Date.now() - began > 450) erase() }, 70)
    }
    const stopErase = () => clearInterval(repeat.current)

    // Keys act on pointer down and never take focus away from the field.
    const keep = (e) => e.preventDefault()
    const key = (label, action, className = '', extra = {}, id = label) => (
        <button key={id} type="button" tabIndex={-1} className={`${styles.key} ${className}`} onMouseDown={keep}
            onPointerDown={(e) => { e.preventDefault(); action() }} {...extra}>{label}</button>
    )

    return (
        <div className={styles.keyboard} role="group" aria-label="On-screen keyboard" onMouseDown={keep}>
            {(numbers ? NUMBERS : LETTERS).map((row, n) => (
                <div key={n} className={styles.row}>
                    {row.map((ch) => key(upper && !numbers ? upperOf(ch) : ch, () => type(ch), '', {}, ch))}
                    {n === 0 && key('⌫', () => {}, styles.wide, {
                        'aria-label': 'Delete',
                        onPointerDown: (e) => { e.preventDefault(); startErase() },
                        onPointerUp: stopErase, onPointerLeave: stopErase, onPointerCancel: stopErase,
                    })}
                </div>
            ))}
            <div className={styles.row}>
                {numbers
                    ? key('', () => {}, `${styles.wide} ${styles.blank}`, { 'aria-hidden': true, disabled: true }, 'blank')
                    : key('⇧', tapShift, `${styles.wide} ${upper ? styles.on : ''} ${caps ? styles.caps : ''}`, { 'aria-label': caps ? 'Caps lock on' : 'Shift', 'aria-pressed': upper })}
                {key(numbers ? 'ABC' : '123', () => setNumbers(!numbers), styles.wide, { 'aria-label': numbers ? 'Letters' : 'Numbers' })}
                {key('', () => type(' '), styles.space, { 'aria-label': 'Space' })}
                {key('Enter', enter, `${styles.wide} ${styles.enter}`)}
                {key('Hide', close, styles.wide, { 'aria-label': 'Hide the keyboard' })}
            </div>
        </div>
    )
}
