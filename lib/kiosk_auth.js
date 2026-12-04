// The Stauperle family key (STAUPERLE_KEY), sent by paired devices as x-kiosk-key.
// Without a key configured, only development is open.
export function kioskPaired(req) {
  const key = process.env.STAUPERLE_KEY
  return key ? req.headers['x-kiosk-key'] === key : process.env.NODE_ENV !== 'production'
}

// The parents' PIN (STAUPERLE_PARENT_KEY), sent as x-parent-key by a parent's phone, for what only
// parents may change (the kids' to-do lists). Without one configured, only development is open.
export function parentUnlocked(req) {
  const key = process.env.STAUPERLE_PARENT_KEY
  return key ? req.headers['x-parent-key'] === key : process.env.NODE_ENV !== 'production'
}
