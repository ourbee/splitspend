/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import { useState } from 'react'
import { billSummary, hasBill } from '../lib/expenseDetails'
import { PaymentFields } from './ExpenseDetailsFields'

/**
 * A photographed bill: its rows, then the taxes, fees, discounts and tip that
 * lead from what was ordered to what it cost.
 *
 * Editable inside the Add/Edit sheet, read-only (and collapsed) on a card. It
 * is deliberately a plain record: nothing here can change the expense amount
 * or anybody's share. When the rows and the total disagree the component says
 * so and stops: reconciling them is a person's judgement. The one shortcut is
 * a button, shown while editing, that counts a booking charge paid earlier.
 */
export default function LineItemsTable({
  items,
  details,
  symbol,
  amount,
  editable = false,
  onChange,
  onDetailsChange,
  onUseAmount,
  defaultOpen = false,
}) {
  const [open, setOpen] = useState(defaultOpen)

  if (!hasBill(items, details)) return null

  const { base, itemised, booking, bookingExtra, tip, total, check } = billSummary(items, details, amount)
  const charges = details?.charges || []
  const money = (n) => `${symbol}${Number(n).toLocaleString(undefined, { maximumFractionDigits: 2 })}`

  const setCharges = (next) => onDetailsChange?.({ ...details, charges: next })
  const editCharge = (index, value) =>
    setCharges(charges.map((c, i) => (i === index ? { ...c, amount: value } : c)))
  const addCharge = (type, label) => setCharges([...charges, { type, label, amount: '' }])

  const removeRow = (index) => onChange?.(items.filter((_, i) => i !== index))

  const editRow = (index, field, value) => {
    const next = items.map((item, i) => {
      if (i !== index) return item
      if (field === 'name' || field === 'qty') return { ...item, [field]: value || null }
      const n = Number(value)
      return { ...item, [field]: Number.isFinite(n) && n > 0 ? n : null }
    })
    onChange?.(next)
  }

  return (
    <div className="line-items">
      <button
        type="button"
        className="line-items-toggle"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        🧾 {items.length ? `Bill items (${items.length})` : 'Bill'} {open ? '▾' : '▸'}
        {!open && <span className="line-items-sum">{money(total)}</span>}
      </button>

      {open && (
        <>
          {items.length > 0 && <div className="line-items-scroll">
            <table className="line-items-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="num">Qty</th>
                  <th className="num">Rate</th>
                  <th className="num">Amount</th>
                  {editable && <th aria-label="Remove" />}
                </tr>
              </thead>
              <tbody>
                {items.map((item, i) => (
                  <tr key={i}>
                    {editable ? (
                      <>
                        <td>
                          <input
                            className="line-input"
                            value={item.name}
                            onChange={(e) => editRow(i, 'name', e.target.value)}
                            aria-label={`Item ${i + 1} name`}
                          />
                        </td>
                        <td className="num">
                          <input
                            className="line-input line-input-sm"
                            value={item.qty ?? ''}
                            onChange={(e) => editRow(i, 'qty', e.target.value)}
                            aria-label={`Item ${i + 1} quantity`}
                          />
                        </td>
                        <td className="num">
                          <input
                            className="line-input line-input-sm"
                            type="number"
                            inputMode="decimal"
                            step="0.01"
                            min="0"
                            value={item.unit_price ?? ''}
                            onChange={(e) => editRow(i, 'unit_price', e.target.value)}
                            aria-label={`Item ${i + 1} unit price`}
                          />
                        </td>
                        <td className="num">
                          <input
                            className="line-input line-input-sm"
                            type="number"
                            inputMode="decimal"
                            step="0.01"
                            min="0"
                            value={item.amount ?? ''}
                            onChange={(e) => editRow(i, 'amount', e.target.value)}
                            aria-label={`Item ${i + 1} amount`}
                          />
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn-ghost"
                            onClick={() => removeRow(i)}
                            title="Remove this row"
                            aria-label={`Remove ${item.name}`}
                            style={{ padding: '2px 6px', color: 'var(--color-text-muted)' }}
                          >
                            &times;
                          </button>
                        </td>
                      </>
                    ) : (
                      <>
                        <td>{item.name}</td>
                        <td className="num">{item.qty ?? ''}</td>
                        <td className="num">{item.unit_price != null ? money(item.unit_price) : ''}</td>
                        <td className="num">{item.amount != null ? money(item.amount) : ''}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>}

          {editable && !itemised && (
            <div className="line-items-foot">
              <label htmlFor="bill-total">Bill total</label>
              <input
                id="bill-total"
                className="line-input line-input-sm"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                value={details?.subtotal ?? ''}
                onChange={(e) => onDetailsChange?.({ ...details, subtotal: e.target.value })}
                style={{ width: 90 }}
              />
            </div>
          )}
          {base > 0 && (itemised || !editable) && (
            <div className="line-items-foot">
              <span>{itemised ? 'Items total' : 'Bill total'}</span>
              <strong>{money(base)}</strong>
            </div>
          )}

          {charges.map((c, i) => (
            <div key={i} className={`bill-line ${c.type === 'discount' ? 'discount' : ''}`}>
              <span>{c.label}</span>
              {editable ? (
                <span className="bill-line-edit">
                  {c.type === 'discount' && '−'}
                  <input
                    className="line-input line-input-sm"
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    value={c.amount}
                    onChange={(e) => editCharge(i, e.target.value)}
                    aria-label={`${c.label} amount`}
                  />
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => setCharges(charges.filter((_, n) => n !== i))}
                    aria-label={`Remove ${c.label}`}
                    style={{ padding: '2px 6px', color: 'var(--color-text-muted)' }}
                  >
                    &times;
                  </button>
                </span>
              ) : (
                <span>{c.type === 'discount' && '−'}{money(c.amount)}</span>
              )}
            </div>
          ))}

          {editable && (
            <div className="chip-row bill-add">
              <button type="button" className="option-chip" onClick={() => addCharge('tax', 'Tax')}>+ Tax</button>
              <button type="button" className="option-chip" onClick={() => addCharge('discount', 'Discount')}>+ Discount</button>
              <button type="button" className="option-chip" onClick={() => addCharge('fee', 'Fee')}>+ Fee</button>
            </div>
          )}

          {editable && <PaymentFields details={details} onChange={onDetailsChange} />}

          {!editable && tip > 0 && (
            <div className="bill-line"><span>Tip</span><span>{money(tip)}</span></div>
          )}

          {bookingExtra && !editable && (
            <div className="bill-line"><span>Booking charge</span><span>{money(booking)}</span></div>
          )}

          {total > 0 && total !== base && (
            <div className="line-items-foot">
              <span>Total cost</span>
              <strong>{money(total)}</strong>
            </div>
          )}

          {check?.kind === 'uncounted' && (
            <div className="line-items-hint">
              The {check.what} isn’t counted in this expense’s {money(amount)} yet.
              {editable && onUseAmount
                ? (
                  <button type="button" className="option-chip" onClick={() => onUseAmount(total)}>
                    Count it: make it {money(total)}
                  </button>
                )
                : ' Edit the expense to count it.'}
            </div>
          )}
          {!check && booking > 0 && !bookingExtra && total > 0 && Math.abs(amount - total) < 1 && (
            <p className="line-items-hint">
              Includes the {money(booking)} booking charge, which was taken off the final bill.
            </p>
          )}
          {check?.kind === 'gap' && (
            <p className="line-items-hint">
              The bill comes to {money(total)} but the expense is {money(amount)},
              {' '}{money(Math.abs(check.difference))} {check.difference > 0 ? 'more' : 'less'}.
              {editable && (check.difference > 0
                ? ' A tax, fee or tip may be missing above.'
                : ' If you paid something when booking, add it as the booking charge. Otherwise a discount may be missing.')}
            </p>
          )}
        </>
      )}
    </div>
  )
}
