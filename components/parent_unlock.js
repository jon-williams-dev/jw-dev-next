// The parents' PIN for pages where only parents can change things (the kids' to-dos, countdowns).
// A phone remembers it; the hallway screen asks each time and forgets it again when locked or left.

import { useEffect, useState } from 'react'
import { isKioskMode, parentKey, setParentKey } from './kiosk_layout'
import styles from '../styles/todo.module.scss'

// `serverSaysParent` is what the page's API answered (it checked the PIN); `load` fetches again.
export function useParents(serverSaysParent, load) {
    const [kiosk, setKiosk] = useState(true) // until known: treated as the hallway screen
    const [unlockedHere, setUnlockedHere] = useState(false)
    const [editing, setEditing] = useState(false)
    const [unlocking, setUnlocking] = useState(false)

    useEffect(() => {
        const hallway = isKioskMode()
        setKiosk(hallway)
        // The hallway screen never keeps a PIN (one saved before it became the hallway screen is
        // dropped), and locks again when the page is left.
        if (hallway) setParentKey('')
        return () => { if (hallway) setParentKey('', false) }
    }, [])

    const parent = Boolean(serverSaysParent) && (!kiosk || unlockedHere)
    // A PIN that stopped working (changed on the server) leaves editing.
    useEffect(() => { if (serverSaysParent === false) setEditing(false) }, [serverSaysParent])

    const lock = () => { setEditing(false); if (kiosk) { setParentKey('', false); setUnlockedHere(false); load() } }
    const unlock = async (pin) => { setParentKey(pin, !kiosk); setUnlockedHere(kiosk); await load(); setUnlocking(false); setEditing(true) }

    return { kiosk, parent, editing, setEditing, unlocking, setUnlocking, lock, unlock }
}

export function ParentUnlock({ rejected, hallway, what = 'change the lists', onUnlock, onCancel }) {
    const [pin, setPin] = useState('')
    return (
        <form className={styles.unlock} onSubmit={(e) => { e.preventDefault(); if (pin.trim()) onUnlock(pin) }}>
            <label>
                <span>{rejected ? 'That PIN wasn’t accepted, try again' : hallway ? 'Parents’ PIN (asked each time on this screen)' : `Parents’ PIN, to ${what} from this phone`}</span>
                <input type="password" inputMode="numeric" autoComplete="current-password" value={pin} onChange={(e) => setPin(e.target.value)} autoFocus />
            </label>
            <div className={styles.unlockButtons}>
                <button type="button" onClick={onCancel}>Cancel</button>
                <button type="submit" className={styles.primary}>Unlock</button>
            </div>
        </form>
    )
}

export const pinRejected = (serverSaysParent) => Boolean(parentKey()) && serverSaysParent === false
