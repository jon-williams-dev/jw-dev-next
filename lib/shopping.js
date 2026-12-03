// The family shopping list (/stauperle13/should/shopping): the categories, how names are matched,
// and how the list is grouped and suggested. Used by the page and by pages/api/shopping.js.

export const CATEGORIES = ['Fruit', 'Vegetables', 'Meat & Fish', 'Dairy & Eggs', 'Bakery', 'Pantry', 'Frozen', 'Treats', 'Drinks', 'Household', 'Cosmetics', 'Other']
export const OTHER = 'Other'
export const MAX_NAME = 80
export const MAX_QTY = 99

// Each category's colour on the dark kiosk, for its heading and the dot by each item.
export const CATEGORY_COLOURS = {
    Fruit: '#ff7a90',
    Vegetables: '#3ddc97',
    'Meat & Fish': '#ff8a5c',
    'Dairy & Eggs': '#f2f5f8',
    Bakery: '#e0b36a',
    Pantry: '#ffb020',
    Frozen: '#7ad7ff',
    Treats: '#ff9ad5',
    Drinks: '#4fa3ff',
    Household: '#b18cff',
    Cosmetics: '#4dd4e6',
    Other: '#8fa3b8',
}

// What goes where: a few typical things in each, so everyone files things the same way.
export const CATEGORY_EXAMPLES = {
    Fruit: ['apples', 'bananas', 'berries', 'grapes', 'lemons', 'avocados'],
    Vegetables: ['potatoes', 'tomatoes', 'cucumber', 'onions', 'peppers', 'salad', 'fresh herbs'],
    'Meat & Fish': ['chicken', 'mince', 'sausages', 'ham', 'salami', 'salmon', 'prawns'],
    'Dairy & Eggs': ['milk', 'butter', 'cheese', 'yoghurt', 'cream', 'quark', 'eggs'],
    Bakery: ['bread', 'rolls', 'pretzels', 'toast', 'croissants', 'cake'],
    Pantry: ['pasta', 'rice', 'flour', 'tins', 'sauces', 'spices', 'oil', 'coffee', 'cereal'],
    Frozen: ['pizza', 'ice cream', 'frozen veg', 'fish fingers', 'chips'],
    Treats: ['chocolate', 'crisps', 'sweets', 'biscuits', 'gummy bears'],
    Drinks: ['water', 'juice', 'soft drinks', 'beer', 'wine'],
    Household: ['toilet paper', 'kitchen roll', 'washing-up liquid', 'detergent', 'bin bags', 'batteries'],
    Cosmetics: ['shampoo', 'shower gel', 'toothpaste', 'deodorant', 'plasters'],
    Other: ['cards', 'gifts', 'flowers', 'pet food', 'anything else'],
}
export const examplesOf = (category, max = 4) => (CATEGORY_EXAMPLES[category] || []).slice(0, max).join(', ')

// The same item whatever the case or spaces around it: " Milk " and "milk" are one.
export const keyOf = (name) => String(name || '').trim().replace(/\s+/g, ' ').toLowerCase()
export const cleanName = (name) => String(name || '').trim().replace(/\s+/g, ' ').slice(0, MAX_NAME)
export const cleanCategory = (category) => (CATEGORIES.includes(category) ? category : OTHER)
// How many of it: a whole number from 1 to 99, 1 when not given.
export const cleanQty = (qty) => Math.min(MAX_QTY, Math.max(1, Math.round(Number(qty)) || 1))
// "6× Milk", or just "Milk" for one.
export const withQty = (item) => (cleanQty(item.qty) > 1 ? `${cleanQty(item.qty)}× ${item.name}` : item.name)

// A saved route through the shop: every category once, in the order given. One the route doesn't
// have yet (a category added since it was saved) goes in after the one before it in CATEGORIES.
export function routeOrder(saved) {
    const order = (Array.isArray(saved) ? saved : []).filter((c, i, all) => CATEGORIES.includes(c) && all.indexOf(c) === i)
    CATEGORIES.forEach((c, i) => {
        if (order.includes(c)) return
        const after = CATEGORIES.slice(0, i).reverse().find((x) => order.includes(x))
        order.splice(after ? order.indexOf(after) + 1 : 0, 0, c)
    })
    return order
}

// The list as the shop is walked: only categories with something in them, in the route's order,
// each in the order its items were added.
export function grouped(items, order) {
    return routeOrder(order)
        .map((category) => ({ category, items: byAdded(items.filter((i) => cleanCategory(i.category) === category)) }))
        .filter((g) => g.items.length)
}

export const byAdded = (items) => [...items].sort((a, b) => a.addedAt.localeCompare(b.addedAt) || a.name.localeCompare(b.name))

// The item on the list that `name` would duplicate, if any.
export const onList = (items, name) => items.find((i) => keyOf(i.name) === keyOf(name)) || null

// Earlier items matching what's being typed: names starting with it first, then words starting
// with it, then anywhere; the most added first within each. Those already on the list come along
// marked, so the field can say so.
export function suggestions(history, items, typed, max = 6) {
    const q = keyOf(typed)
    if (!q) return []
    const rank = (h) => (h.key.startsWith(q) ? 0 : h.key.split(' ').some((w) => w.startsWith(q)) ? 1 : h.key.includes(q) ? 2 : -1)
    return history
        .map((h) => ({ ...h, rank: rank(h), listed: Boolean(onList(items, h.name)) }))
        .filter((h) => h.rank >= 0)
        .sort((a, b) => a.rank - b.rank || b.count - a.count || a.name.localeCompare(b.name))
        .slice(0, max)
}

// The most added items that aren't on the list now, for one tap.
export function frequent(history, items, max = 10) {
    return history
        .filter((h) => !onList(items, h.name))
        .sort((a, b) => b.count - a.count || b.lastAdded.localeCompare(a.lastAdded))
        .slice(0, max)
}

// ── printing ────────────────────────────────────────────────────────────────

// Receipt paper: how wide the print is, and how many characters fit across it in a printer's
// normal font (for printers that take plain text, like most cheap thermal ones over Bluetooth).
export const PAPERS = {
    58: { label: '58 mm', printWidth: '48mm', columns: 32 },
    80: { label: '80 mm', printWidth: '72mm', columns: 48 },
}

// What goes on the printout: a heading per category in the shop's order (or one list, as added).
export function receiptSections(items, order, byAisle) {
    return byAisle ? grouped(items, order).map((g) => ({ title: g.category, items: g.items })) : [{ title: null, items: byAdded(items) }]
}

// The list as plain text, `columns` characters wide: long names wrap under themselves.
export function receiptText(items, order, { byAisle = true, columns = 32, now = new Date() } = {}) {
    const rule = '-'.repeat(columns)
    const wrap = (text, indent) => {
        const lines = []
        let line = ''
        for (const word of text.split(' ')) {
            if (line && (line + ' ' + word).length > columns - indent) { lines.push(line); line = word }
            else line = line ? `${line} ${word}` : word
            while (line.length > columns - indent) { lines.push(line.slice(0, columns - indent)); line = line.slice(columns - indent) }
        }
        return [...lines, line].map((l, i) => (i ? ' '.repeat(indent) : '') + l)
    }
    const when = now.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    const out = ['SHOPPING LIST', when, rule]
    for (const section of receiptSections(items, order, byAisle)) {
        if (section.title) out.push('', section.title.toUpperCase())
        for (const item of section.items) out.push(...wrap(`[ ] ${cleanQty(item.qty) > 1 ? `${cleanQty(item.qty)}x ` : ''}${item.name}`, 4))
    }
    out.push(rule, `${items.length} item${items.length === 1 ? '' : 's'}`, '', '')
    return out.join('\n')
}
