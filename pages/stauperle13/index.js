import Link from 'next/link'
import { useEffect, useState } from 'react'
import KioskLayout, { kioskFetch } from '../../components/kiosk_layout'
import WeatherWidget from '../../components/weather_widget'
import TakeToday from '../../components/take_today'
import { useSolarNudge } from '../../components/solar_nudge'
import { CalendarIcon, CartIcon, ChecklistIcon, HourglassIcon, NoteIcon, OverlapIcon, QuestionIcon, SchoolIcon, SunbankIcon, VacuumIcon } from '../../components/kiosk_icons'
import { schoolSummary } from '../../lib/stauperle_timetables'
import { isCleaning, isOut, lastRunLabel, needsRun, problems, stateLabel } from '../../lib/hoover'
import styles from '../../styles/stauperle.module.scss'

// The hoover's state for its tile, and anything that needs a person: every minute while it's out,
// every three otherwise (each reading wakes Python on the Pi).
function useHoover() {
  const [status, setStatus] = useState(null)
  const out = isOut(status)
  useEffect(() => {
    const update = async () => {
      try {
        const res = await kioskFetch('/api/roborock', { cache: 'no-store' })
        setStatus(await res.json().catch(() => null))
      } catch { }
    }
    update()
    const id = setInterval(update, out ? 60 * 1000 : 3 * 60 * 1000)
    return () => clearInterval(id)
  }, [out])
  return status
}

// "4 jobs left today", refreshed every minute.
function useTodoSummary() {
  const [summary, setSummary] = useState('The kids’ jobs for today')

  useEffect(() => {
    const update = async () => {
      try {
        const res = await kioskFetch('/api/todo?summary=1', { cache: 'no-store' })
        if (!res.ok) return
        const { left, total } = await res.json()
        setSummary(!total ? 'Nothing on today' : left ? `${left} job${left === 1 ? '' : 's'} left today` : 'All done today 🎉')
      } catch { }
    }
    update()
    const id = setInterval(update, 60 * 1000)
    return () => clearInterval(id)
  }, [])
  return summary
}

// The next countdown: "16 days" to the Christmas holidays, refreshed every half hour.
function useNextCountdown() {
  const [next, setNext] = useState({ title: 'Countdowns', sub: 'Birthdays & holidays' })

  useEffect(() => {
    const update = async () => {
      try {
        const res = await kioskFetch('/api/countdowns', { cache: 'no-store' })
        if (!res.ok) return
        const item = (await res.json()).items?.[0]
        if (!item) return
        const what = item.kind === 'birthday' ? `${item.name}’s birthday` : item.name
        setNext(item.on
          ? { title: 'Holidays!', sub: `${item.left} day${item.left === 1 ? '' : 's'} left` }
          : item.days === 0
            ? { title: 'Today!', sub: what }
            : { title: `${item.days} day${item.days === 1 ? '' : 's'}`, sub: `to ${what}` })
      } catch { }
    }
    update()
    const id = setInterval(update, 30 * 60 * 1000)
    return () => clearInterval(id)
  }, [])
  return next
}

// How many things are on the shopping list, refreshed every two minutes.
function useShoppingCount() {
  const [count, setCount] = useState(0)
  useEffect(() => {
    const update = async () => {
      try {
        const res = await kioskFetch('/api/shopping', { cache: 'no-store' })
        if (res.ok) setCount(((await res.json()).items || []).length)
      } catch { }
    }
    update()
    const id = setInterval(update, 2 * 60 * 1000)
    return () => clearInterval(id)
  }, [])
  return count
}

// The message board's notes, without their drawings, refreshed every minute.
function useNoteSummary() {
  const [notes, setNotes] = useState([])
  useEffect(() => {
    const update = async () => {
      try {
        const res = await kioskFetch('/api/notes?summary=1', { cache: 'no-store' })
        if (res.ok) setNotes((await res.json()).notes || [])
      } catch { }
    }
    update()
    const id = setInterval(update, 60 * 1000)
    return () => clearInterval(id)
  }, [])
  return notes
}

export default function Stauperle13() {
  // Client-only so the time-dependent summary never mismatches the server render.
  const [school, setSchool] = useState('Timetables')

  const todo = useTodoSummary()
  const countdown = useNextCountdown()
  const solar = useSolarNudge()
  const notes = useNoteSummary()
  const shopping = useShoppingCount()
  const hoover = useHoover()
  const hooverTodo = [...problems(hoover), ...(needsRun(hoover) ? ['The hoover hasn’t run today'] : [])]

  useEffect(() => {
    const update = () => setSchool(schoolSummary(new Date()))
    update()
    const id = setInterval(update, 60 * 1000)
    return () => clearInterval(id)
  }, [])

  const tiles = [
    { href: '/stauperle13/calendar', title: 'Family Calendar', sub: 'What’s on today & this week', Icon: CalendarIcon, accent: styles.calendar },
    { href: '/stauperle13/school', title: 'School', sub: school, Icon: SchoolIcon, accent: styles.school },
    { href: '/stauperle13/todo', title: 'To-dos', sub: todo, Icon: ChecklistIcon, accent: styles.todo },
    { href: '/stauperle13/countdowns', title: countdown.title, sub: countdown.sub, Icon: HourglassIcon, accent: styles.countdown },
    { href: '/stauperle13/sunbank', title: 'Sunbank', sub: solar?.nudge?.short || (solar ? `Battery ${solar.charge}%` : 'Solar & battery'), Icon: SunbankIcon, accent: styles.sun },
    { href: '/stauperle13/hoover', title: 'Hoover', Icon: VacuumIcon, accent: styles.vacuum,
      sub: !hoover?.ok ? 'Tap to clean' : hoover.error || hoover.state === 'error' ? 'Needs help!' : isOut(hoover) ? `${stateLabel(hoover)}${hoover.cleanPercent != null && isCleaning(hoover) ? ` · ${hoover.cleanPercent}%` : ''}` : lastRunLabel(hoover) || `${stateLabel(hoover)} · ${hoover.battery}%` },
  ]

  return (
    <KioskLayout home actions={<>
      <Link href="/stauperle13/notes" className={styles.notesButton} aria-label={notes.length ? `Notes (${notes.length})` : 'Notes'}>
        <NoteIcon />{notes.length > 0 && <span className={styles.notesBadge}>{notes.length}</span>}
      </Link>
      <Link href="/stauperle13/should/shopping" className={styles.shoppingButton} aria-label={shopping ? `Shopping list (${shopping})` : 'Shopping list'}>
        <CartIcon />{shopping > 0 && <span className={styles.notesBadge}>{shopping}</span>}
      </Link>
      <Link href="/stauperle13/should" className={styles.shouldButton} aria-label="Should I…?"><QuestionIcon /></Link>
      <Link href="/stauperle13/overlap" className={styles.overlapButton} aria-label="Projects"><OverlapIcon /></Link>
    </>}>
      <div className={styles.home}>
        <WeatherWidget />
        <nav className={styles.tiles}>
          {tiles.map(({ href, title, sub, Icon, accent }) => (
            <Link key={href} href={href} className={`${styles.tile} ${accent}`}>
              <Icon className={styles.tileIcon} />
              <span className={styles.tileTitle}>{title}</span>
              <span className={styles.tileSub}>{sub}</span>
            </Link>
          ))}
        </nav>
        <TakeToday solar={solar?.nudge} notes={notes} hoover={hooverTodo} />
      </div>
    </KioskLayout>
  )
}
