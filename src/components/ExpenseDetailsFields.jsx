/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import {
  PAYMENT_DETAIL_EXAMPLES, PAYMENT_DETAIL_MAX, PAYMENT_METHODS, mergeNames, splitNames,
} from '../lib/expenseDetails'

/**
 * Names that belong to an expense without taking part in its split: the
 * friends at a birthday treat, the colleague at lunch. Free text, because
 * these people need not be participants and usually are not.
 */
export function PeopleField({ people, treat, draft, suggestions, solo, onPeople, onTreat, onDraft }) {
  const commit = (text) => {
    const names = splitNames(text)
    if (names.length) onPeople(mergeNames(people, names))
    onDraft('')
  }
  const unused = suggestions
    .filter((s) => !people.some((p) => p.toLowerCase() === s.toLowerCase()))
    .slice(0, 8)

  return (
    <div>
      <label className="label" htmlFor="expense-people">With</label>
      {people.length > 0 && (
        <div className="chip-row" style={{ marginBottom: 8 }}>
          {people.map((name) => (
            <span key={name} className="chip">
              {name}
              <button
                type="button"
                className="chip-remove"
                onClick={() => onPeople(people.filter((n) => n !== name))}
                aria-label={`Remove ${name}`}
              >
                &times;
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="description-row">
        <input
          id="expense-people"
          className="input"
          placeholder="e.g. Aishwarya, Priyanka"
          value={draft}
          enterKeyHint="done"
          onChange={(e) => onDraft(e.target.value)}
          onKeyDown={(e) => {
            // Enter adds the name; it must not submit the whole form.
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              commit(draft)
            }
          }}
        />
        {draft.trim() && (
          <button type="button" className="btn btn-secondary btn-inline" onClick={() => commit(draft)}>
            Add
          </button>
        )}
      </div>
      {unused.length > 0 && (
        <div className="chip-row" style={{ marginTop: 8 }}>
          {unused.map((name) => (
            <button
              key={name}
              type="button"
              className="option-chip"
              onClick={() => onPeople(mergeNames(people, [name]))}
            >
              + {name}
            </button>
          ))}
        </div>
      )}
      {(people.length > 0 || draft.trim()) && (
        <label className="treat-toggle">
          <input type="checkbox" checked={treat} onChange={(e) => onTreat(e.target.checked)} />
          🎁 This was a treat for them
        </label>
      )}
      {!solo && (
        <p className="field-hint">Just for the record. It doesn’t change who owes what.</p>
      )}
    </div>
  )
}

/** Booking charge, tip, payment method and which app, card or account it was. */
export function PaymentFields({ details, onChange }) {
  const set = (field, value) => onChange({ ...details, [field]: value })
  const money = (field, label) => (
    <div style={{ flex: 1, minWidth: 0 }}>
      <label className="label" htmlFor={`expense-${field}`}>{label}</label>
      <input
        id={`expense-${field}`}
        className="input"
        type="number"
        inputMode="decimal"
        step="0.01"
        min="0"
        placeholder="0.00"
        value={details[field] ?? ''}
        onChange={(e) => set(field, e.target.value)}
      />
    </div>
  )

  return (
    <div className="payment-fields">
      <div style={{ display: 'flex', gap: 10 }}>
        {money('booking', 'Booking charge')}
        {money('tip', 'Tip')}
      </div>
      <div>
        <span className="label">Payment method</span>
        <div className="chip-row">
          {PAYMENT_METHODS.map((method) => {
            const on = details.payment === method
            return (
              <button
                key={method}
                type="button"
                className={`option-chip ${on ? 'on' : ''}`}
                aria-pressed={on}
                // The particulars belong to the method, so they go when it changes.
                onClick={() => onChange({ ...details, payment: on ? null : method, payment_detail: null })}
              >
                {method}
              </button>
            )
          })}
        </div>
        {PAYMENT_DETAIL_EXAMPLES[details.payment] && (
          <input
            className="input"
            style={{ marginTop: 8 }}
            placeholder={`${PAYMENT_DETAIL_EXAMPLES[details.payment]} (optional)`}
            aria-label={`${details.payment} particulars (optional)`}
            maxLength={PAYMENT_DETAIL_MAX}
            value={details.payment_detail ?? ''}
            onChange={(e) => set('payment_detail', e.target.value)}
          />
        )}
      </div>
    </div>
  )
}
