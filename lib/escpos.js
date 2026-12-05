// The shopping list as ESC/POS: the commands receipt printers understand (Epson's, and the many that
// copy them, like the hallway's MUNBYN). Sent straight to the printer by /api/print, no driver.
// Server only.

import { cleanQty, receiptSections } from './shopping'

const ESC = 0x1b
const GS = 0x1d
const ZONE = 'Europe/Berlin'

// Code page 850 (Western European), for the letters a German shopping list needs. Anything else
// becomes '?'; typographic quotes and dashes become plain ones first.
const CP850 = {
    Ç: 0x80, ü: 0x81, é: 0x82, â: 0x83, ä: 0x84, à: 0x85, å: 0x86, ç: 0x87, ê: 0x88, ë: 0x89, è: 0x8a, ï: 0x8b, î: 0x8c, ì: 0x8d,
    Ä: 0x8e, Å: 0x8f, É: 0x90, æ: 0x91, Æ: 0x92, ô: 0x93, ö: 0x94, ò: 0x95, û: 0x96, ù: 0x97, ÿ: 0x98, Ö: 0x99, Ü: 0x9a, ø: 0x9b,
    '£': 0x9c, Ø: 0x9d, '×': 0x9e, á: 0xa0, í: 0xa1, ó: 0xa2, ú: 0xa3, ñ: 0xa4, Ñ: 0xa5, '°': 0xf8, ß: 0xe1, '½': 0xab, '¼': 0xac,
}
const PLAIN = { '‘': "'", '’': "'", '‚': "'", '“': '"', '”': '"', '„': '"', '–': '-', '—': '-', '…': '...', '€': 'EUR', ' ': ' ' }

function encode(text) {
    const bytes = []
    for (const ch of String(text).replace(/[‘’‚“”„–—…€ ]/g, (c) => PLAIN[c])) {
        const code = ch.codePointAt(0)
        bytes.push(code >= 0x20 && code < 0x7f ? code : CP850[ch] ?? 0x3f)
    }
    return bytes
}

// Breaks text into lines `width` characters wide; the lines after the first start `indent` in.
function wrap(text, width, indent = 0) {
    const lines = []
    let line = ''
    for (const word of text.split(' ')) {
        const room = width - (lines.length ? indent : 0)
        if (line && `${line} ${word}`.length > room) { lines.push(line); line = word } else line = line ? `${line} ${word}` : word
        while (line.length > width - (lines.length ? indent : 0)) {
            const cut = width - (lines.length ? indent : 0)
            lines.push(line.slice(0, cut)); line = line.slice(cut)
        }
    }
    return [...lines, line].map((l, i) => (i ? ' '.repeat(indent) : '') + l)
}

export function receiptBytes(items, order, { byAisle = true, columns = 48, now = new Date() } = {}) {
    const out = [ESC, 0x40, ESC, 0x74, 2] // reset; code page 850
    const text = (s) => out.push(...encode(s), 0x0a)
    const bold = (on) => out.push(ESC, 0x45, on ? 1 : 0)
    const align = (n) => out.push(ESC, 0x61, n) // 0 left, 1 centre
    const size = (n) => out.push(GS, 0x21, n) // 0x00 normal, 0x11 double width and height
    const rule = () => text('-'.repeat(columns))

    align(1); bold(true); size(0x11); text('Shopping list'); size(0); bold(false)
    text(now.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: ZONE }))
    align(0); rule()
    for (const section of receiptSections(items, order, byAisle)) {
        if (section.title) { out.push(0x0a); bold(true); text(section.title.toUpperCase()); bold(false) }
        for (const item of section.items) {
            const qty = cleanQty(item.qty)
            for (const line of wrap(`[ ] ${qty > 1 ? `${qty}x ` : ''}${item.name}`, columns, 4)) text(line)
        }
    }
    rule()
    text(`${items.length} item${items.length === 1 ? '' : 's'}`)
    out.push(GS, 0x56, 0x41, 0x03) // feed to the cutter and cut
    return Buffer.from(out)
}

// The kids' to-do lists, one slip each (cut between): their name big, the day, each job with a tick
// box and its screen time, and what the day can earn.
export function todoBytes(lists, { day, maxMinutes = 30, columns = 48 } = {}) {
    const out = [ESC, 0x40, ESC, 0x74, 2]
    const text = (s) => out.push(...encode(s), 0x0a)
    const bold = (on) => out.push(ESC, 0x45, on ? 1 : 0)
    const align = (n) => out.push(ESC, 0x61, n)
    const size = (n) => out.push(GS, 0x21, n)
    const rule = () => text('-'.repeat(columns))

    for (const list of lists) {
        align(1); bold(true); size(0x11); text(list.name); size(0); bold(false)
        text(day)
        align(0); rule()
        if (!list.items.length) text('Nothing to do. Lucky!')
        for (const item of list.items) {
            const tag = item.minutes > 0 ? `+${item.minutes} min` : ''
            const lines = wrap(`[${item.done ? 'x' : ' '}] ${item.name}`, columns - (tag ? tag.length + 2 : 0), 4)
            lines.forEach((line, i) => {
                text(i === 0 && tag ? line.padEnd(columns - tag.length) + tag : line)
            })
            out.push(0x0a)
        }
        rule()
        const offered = list.items.reduce((sum, i) => sum + i.minutes, 0)
        if (offered > 0) {
            bold(true); text(`Up to ${Math.min(maxMinutes, offered)} min screen time`); bold(false)
            if (offered > maxMinutes) text(`and ${offered - maxMinutes} more for the bank`)
        }
        if (list.streak > 0) text(`Streak: ${list.streak} day${list.streak === 1 ? '' : 's'} in a row. Keep it going!`)
        text('Tick them off on the hallway screen.')
        out.push(GS, 0x56, 0x41, 0x03)
    }
    return Buffer.from(out)
}
