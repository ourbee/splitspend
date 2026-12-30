/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// What a scanned bill is allowed to say. Underscore-prefixed, so it is a
// module rather than a route.
//
// The model is told the shape but is not bound by it, so nothing it returns is
// trusted: rows without a readable name are dropped, numbers are coerced, and
// a total or a tax that was filed as an item is moved to where it belongs.

const MAX_ITEMS = 200
const MAX_CHARGES = 20

/** What was bought. The client maps these onto its own taxonomy. */
export const KINDS = [
  'restaurant', 'cafe', 'bar', 'groceries',
  'taxi', 'bus', 'train', 'flight', 'ferry', 'fuel', 'rental',
  'hotel', 'homestay', 'show', 'activity', 'entry',
  'clothing', 'shopping', 'medical', 'recharge', 'other',
]

// The only purchases that have ticket particulars. An order number on a
// restaurant bill is not a PNR, and the minute it was paid is not a departure.
const TRANSPORT = new Set(['taxi', 'bus', 'train', 'flight', 'ferry'])
const BOOKED = new Set(['hotel', 'homestay', 'show', 'activity', 'entry', 'rental'])

export const PAYMENT_METHODS = ['UPI', 'Cash', 'Card', 'Wallet', 'Bank transfer']

export function cleanKind(kind) {
  const value = String(kind ?? '').trim().toLowerCase()
  return KINDS.includes(value) ? value : null
}

/** Keep a travel block only where the purchase could actually have one. */
export function travelForKind(travel, kind) {
  if (!travel) return null
  if (TRANSPORT.has(kind)) return { ...travel, kind }
  if (BOOKED.has(kind)) {
    const kept = {
      ...travel, kind,
      boarding_time: null, departure_time: null,
      gate: null, platform: null, coach: null,
    }
    const { kind: _, ...fields } = kept
    return Object.values(fields).some(Boolean) ? kept : null
  }
  // No usable kind at all: a printed route is the one thing only a ticket has.
  return !kind && travel.from && travel.to ? travel : null
}

export function num(value) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null
}

function signed(value) {
  if (value == null || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) && n !== 0 ? Math.round(n * 100) / 100 : null
}

const TOTAL_ROW = /^((sub|grand|bill|net|items?|gross)[\s-]*)?total(\s+(bill|amount|paid|payable))?$|^(bill|net|gross) amount$/i
const TAX_ROW = /^((c|s|i|ut)?gst|vat|cess|service tax|taxes)\b/i
const FEE_ROW = /^(service charge|convenience fee|packing charges?|packaging charges?|delivery (fee|charges?)|platform fee|handling (fee|charges?))\b/i
const DISCOUNT_ROW = /\bdiscount\b/i
const PREPAID_ROW = /\b(cover|booking|reservation|advance|deposit|pre-?paid)\b/i

function rowType(name) {
  if (TOTAL_ROW.test(name)) return 'total'
  if (TAX_ROW.test(name)) return 'tax'
  if (FEE_ROW.test(name)) return 'fee'
  return null
}

const TYPES = new Set(['tax', 'fee', 'discount', 'tip', 'advance'])

/**
 * Turn the model's reply into { items, subtotal, booking, tip, charges }.
 * `charges` holds taxes, fees and discounts, always as positive amounts — the
 * type carries the direction.
 */
export function cleanBill(parsed) {
  const charges = []
  let subtotal = num(parsed?.subtotal)
  let booking = 0
  let tip = 0
  const seen = new Set()

  const addCharge = (type, label, amount) => {
    const value = Math.abs(amount)
    const key = `${type}|${label.toLowerCase()}|${value}`
    if (seen.has(key)) return
    seen.add(key)
    if (type === 'advance') booking += value
    else if (type === 'tip') tip += value
    else if (charges.length < MAX_CHARGES) charges.push({ type, label, amount: value })
  }

  for (const row of Array.isArray(parsed?.charges) ? parsed.charges : []) {
    const amount = signed(row?.amount)
    if (amount == null) continue
    const label = typeof row?.label === 'string' ? row.label.trim().slice(0, 60) : ''
    let type = TYPES.has(row?.type) ? row.type : null
    // A line taken OFF the bill is either a discount or money already paid,
    // whatever it was called; the printed name says which.
    if (amount < 0) {
      type = PREPAID_ROW.test(label) && !DISCOUNT_ROW.test(label) ? 'advance'
        : type === 'advance' ? 'advance' : 'discount'
    }
    if (!type) continue
    addCharge(type, label || { tax: 'Tax', fee: 'Fee', discount: 'Discount' }[type] || type, amount)
  }

  const items = []
  for (const item of Array.isArray(parsed?.items) ? parsed.items : []) {
    const name = typeof item?.name === 'string' ? item.name.trim().slice(0, 120) : ''
    if (!name) continue
    const amount = num(item?.amount)
    const type = rowType(name)
    if (type === 'total') {
      if (subtotal == null) subtotal = amount
      continue
    }
    if (type) {
      const known = charges.some((c) => c.type === type && c.amount === amount)
      if (amount != null && !known) addCharge(type, name.slice(0, 60), amount)
      continue
    }
    items.push({
      name,
      qty: item?.qty == null ? null : String(item.qty).trim().slice(0, 24) || null,
      unit_price: num(item?.unit_price),
      amount,
    })
    if (items.length >= MAX_ITEMS) break
  }

  const payment = PAYMENT_METHODS.find(
    (m) => m.toLowerCase() === String(parsed?.payment_method ?? '').trim().toLowerCase()
  ) || null

  return { items, subtotal, booking: num(booking), tip: num(tip), charges, payment }
}
