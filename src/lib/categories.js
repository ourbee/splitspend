/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// Best-effort category guess from the expense description, matched against the
// fixed taxonomy. Free, offline, instant and — unlike a model — deterministic,
// so two phones looking at the same trip always draw the same donut.
//
// This runs FIRST for every expense. Only descriptions it can't place fall
// through to the batched Gemini call in autoCategorise.js, which keeps the
// network out of the common path entirely.
//
// The emoji shown on a card comes from the SUBcategory, not the head, so the
// icons stay as specific as they were before the taxonomy existed: a beer is
// still 🍻 rather than a generic 🍽️.

import { TAXONOMY, DEFAULT_SUB, OTHER_CATEGORY, resolveLabel } from './taxonomy'

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// One word-boundary regex per subcategory, allowing an optional plural "s".
// Flattened in taxonomy order, so the first match wins and the ordering
// decisions documented in taxonomy.js (nightlife above entry, long travel
// above tickets) are what actually resolves ambiguous words like "ticket".
const MATCHERS = []
for (const category of TAXONOMY) {
  for (const sub of category.subs) {
    if (!sub.words.length) continue
    MATCHERS.push({
      category,
      sub,
      re: new RegExp(`\\b(${sub.words.map(escapeRegex).join('|')})s?\\b`, 'i'),
    })
  }
}

/**
 * Guess a description's place in the taxonomy.
 *
 * @returns {{ category, sub, matched }} matched is false when nothing hit and
 *   the result is the Other/Miscellaneous fallback — that flag is what marks an
 *   expense as worth asking Gemini about.
 */
export function guessLabel(description) {
  if (description) {
    // "Bar-B-Q" is a grill, not a bar.
    const text = String(description).replace(/\bbar[-\s]b[-\s]?q(ue)?\b/gi, 'barbeque')
    const hit = MATCHERS.find((m) => m.re.test(text))
    if (hit) return { category: hit.category, sub: hit.sub, matched: true }
  }
  return { category: OTHER_CATEGORY, sub: DEFAULT_SUB, matched: false }
}

/**
 * The stored-label pair for a description, ready for the database.
 * @returns {{ category: string, subcategory: string, matched: boolean }}
 */
export function guessLabelStrings(description) {
  const { category, sub, matched } = guessLabel(description)
  return { category: category.label, subcategory: sub.label, matched }
}

// What the bill scanner says was bought → the taxonomy's subcategory keys.
// "other" is absent on purpose: it tells us nothing, so the usual keyword and
// Reports passes still get their turn.
const KIND_SUBS = {
  restaurant: 'eatingout', cafe: 'cafe', bar: 'drinks', groceries: 'groceries',
  taxi: 'taxi', bus: 'busmetro', fuel: 'fuel', rental: 'rentals',
  flight: 'flights', train: 'trains', ferry: 'ferries',
  hotel: 'hotel', homestay: 'homestay',
  show: 'nightlife', activity: 'activities', entry: 'entry',
  clothing: 'clothing', shopping: 'essentials',
  medical: 'health', recharge: 'connectivity',
}

/** The stored-label pair for a scanned bill's kind, or null. */
export function labelForKind(kind) {
  const key = KIND_SUBS[kind]
  if (!key) return null
  for (const category of TAXONOMY) {
    const sub = category.subs.find((s) => s.key === key)
    if (sub) return { category: category.label, subcategory: sub.label }
  }
  return null
}

/** Back-compat: the emoji a card falls back to when nobody picked one. */
export function categoryEmoji(description) {
  return guessLabel(description).sub.emoji
}

/**
 * Where an expense currently sits — a stored label if it has one, the offline
 * guess if it doesn't.
 *
 * `stored` is the difference between "this is where it belongs" and "this is
 * where it landed": the chip on a card draws the second one dashed, so a
 * guess never poses as a decision. Note that this deliberately does NOT ask
 * Gemini. A card shows a category the instant it renders, offline, on every
 * expense in the trip; the batched model pass still happens once, when the
 * Reports tab is opened, and firms up whatever the keywords couldn't place.
 */
export function labelFor(expense) {
  if (expense?.category) {
    const { category, sub } = resolveLabel(expense.category, expense.subcategory)
    return { category, sub, stored: true }
  }
  const { category, sub } = guessLabel(expense?.description)
  return { category, sub, stored: false }
}

/** The icon an expense wears: hand-picked, else its category's. */
export function expenseIcon(expense) {
  return expense.emoji || labelFor(expense).sub.emoji
}
