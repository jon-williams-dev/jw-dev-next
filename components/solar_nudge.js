import { useEffect, useState } from 'react'
import { kioskFetch } from './kiosk_layout'
import { NUDGE, nudgeFor, sampleOf } from '../lib/solar_nudge'

const POLL_MS = 60 * 1000

// The battery's charge and whether it's a good time to run the washing machine (lib/solar_nudge),
// from a reading a minute. { charge, nudge } once there's a reading; null where there's no battery.
export function useSolarNudge() {
    const [state, setState] = useState(null)
    useEffect(() => {
        let samples = []
        let live = true
        const read = async () => {
            try {
                const res = await kioskFetch('/api/varta/status', { cache: 'no-store', signal: AbortSignal.timeout(10000) })
                if (!res.ok) return
                const status = await res.json()
                if (!status.battery || Date.now() - Date.parse(status.timestamp) > 10 * 60 * 1000) return // too old to go by
                samples = [...samples, sampleOf(status)].slice(-NUDGE.samples)
                if (live) setState({ charge: status.battery.charge, nudge: nudgeFor(samples) })
            } catch { }
        }
        read()
        const id = setInterval(read, POLL_MS)
        return () => { live = false; clearInterval(id) }
    }, [])
    return state
}
