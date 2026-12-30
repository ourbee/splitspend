/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// Everything around an expense that is not its price: who was there, how it
// was paid, and the taxes, discounts, tip and booking charge on the bill.
//
// The same rule as lineItems.js governs this file: it is a record, never an
// input to the maths. expenses.amount alone decides what anybody owes. Typing a
// tip or a booking charge into the form does move the amount on screen, where
// the person can see it and change it; nothing here moves a saved one.

import { round2 } from './splits'
import { lineItemsTotal } from './lineItems'

export const PAYMENT_METHODS = ['UPI', 'Cash', 'Card', 'Wallet', 'Bank transfer']

const positive = (value) => {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? round2(n) : null
}

/** "Aishwarya, Priyanka and Sandipan" → three names. */
export function splitNames(text) {
  return String(text ?? '')
    .split(/[,;&\n]|\s+and\s+/i)
    .map((n) => n.trim().replace(/^and\s+/i, '').slice(0, 60))
    .filter(Boolean)
}

/** Add names to a list, ignoring anyone already on it. */
export function mergeNames(existing, added) {
  const out = [...existing]
  for (const name of added) {
    if (!out.some((n) => n.toLowerCase() === name.toLowerCase())) out.push(name)
  }
  return out.slice(0, 50)
}

/** Clean for storage. Null when there is nothing worth keeping. */
export function normaliseDetails(details) {
  const people = mergeNames([], details?.people || [])
  const charges = (details?.charges || [])
    .map((c) => ({ type: c.type, label: String(c.label || '').trim(), amount: positive(c.amount) }))
    .filter((c) => c.amount != null)
  const out = {}
  if (people.length) out.people = people
  if (people.length && details.treat) out.treat = true
  if (details?.payment) out.payment = details.payment
  for (const field of ['subtotal', 'booking', 'tip']) {
    const n = positive(details?.[field])
    if (n != null) out[field] = n
  }
  if (charges.length) out.charges = charges
  return Object.keys(out).length ? out : null
}

/** Is there a bill to show, itemised or not? A total being retyped counts. */
export function hasBill(items, details) {
  return !!(items?.length || details?.subtotal != null || details?.charges?.length)
}

/** Tip plus booking charge: what the form counts into the amount for you. */
export function addedOn(details) {
  return round2((positive(details?.tip) || 0) + (positive(details?.booking) || 0))
}

/**
 * The bill worked through from what was ordered to what it cost.
 *
 * `total` is the full cost, tip and booking charge included. A booking charge
 * comes in two kinds, and the amount tells them apart: usually the restaurant
 * takes it off the final bill, so it is already inside the total; sometimes it
 * was simply extra (`bookingExtra`).
 *
 * `check` is null when the expense amount fits the bill, otherwise
 *   { kind: 'uncounted', what }   the amount leaves out the tip, the booking
 *                                 charge or both; `total` has them in
 *   { kind: 'gap', difference }   the two disagree by this much
 */
export function billSummary(items, details, amount) {
  const itemsTotal = lineItemsTotal(items)
  const base = itemsTotal || positive(details?.subtotal) || 0
  const sum = (type) => round2((details?.charges || [])
    .filter((c) => c.type === type)
    .reduce((n, c) => n + (positive(c.amount) || 0), 0))

  const taxes = sum('tax')
  const booking = positive(details?.booking) || 0
  const tip = positive(details?.tip) || 0
  const cost = base ? round2(base + taxes + sum('fee') + tip - sum('discount')) : 0

  const result = (total, bookingExtra = false, check = null) => ({
    base, itemised: itemsTotal > 0, booking, bookingExtra, tip, total: round2(total), check,
  })

  const paid = Number(amount)
  if (!(cost > 0 && paid > 0)) return result(cost)
  const near = (n) => Math.abs(paid - n) < 1

  if (near(cost)) return result(cost)
  if (booking && near(cost + booking)) return result(cost + booking, true)
  // Prices that already had the tax in them.
  if (taxes && near(cost - taxes)) return result(cost - taxes)
  if (taxes && booking && near(cost - taxes + booking)) return result(cost - taxes + booking, true)

  const uncounted = (what) => ({ kind: 'uncounted', what })
  if (tip && near(cost - tip)) {
    return result(cost + booking, booking > 0, uncounted(booking ? 'tip and booking charge' : 'tip'))
  }
  if (booking && near(cost - booking)) return result(cost, false, uncounted('booking charge'))
  if (tip && booking && near(cost - tip - booking)) {
    return result(cost, false, uncounted('tip and booking charge'))
  }
  return result(cost, false, { kind: 'gap', difference: round2(paid - cost) })
}

/** Read-only bill lines for the card and both exports: { label, amount }. */
export function billLines(details) {
  const lines = (details?.charges || []).map((c) => ({
    label: c.label || { tax: 'Tax', fee: 'Fee', discount: 'Discount' }[c.type],
    amount: c.type === 'discount' ? -c.amount : c.amount,
  }))
  if (details?.tip) lines.push({ label: 'Tip', amount: details.tip })
  return lines
}

function joinNames(names) {
  return names.length < 2
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

/** "🎁 Treat for Aishwarya and Priyanka" / "With Munmun", or ''. */
export function peopleLine(details) {
  if (!details?.people?.length) return ''
  return `${details.treat ? '🎁 Treat for' : '👥 With'} ${joinNames(details.people)}`
}

/** Payment method, tip and booking charge, or ''. `money` formats an amount. */
export function paymentLine(details, money) {
  return [
    details?.payment && `Paid via ${details.payment}`,
    details?.tip && `Tip ${money(details.tip)}`,
    details?.booking && `Booking charge ${money(details.booking)}`,
  ].filter(Boolean).join(' · ')
}

/** Names used before in this group, most recent first, for one-tap reuse. */
export function knownPeople(expenses) {
  return mergeNames([], (expenses || []).flatMap((e) => e.details?.people || []))
}
