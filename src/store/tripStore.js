/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import { create } from 'zustand'
import { supabase } from '../lib/supabase'
import { getDeviceId } from '../lib/deviceId'
import { broadcastRefresh } from '../lib/realtime'
import { rememberTrip } from '../lib/recentTrips'
import { failureKind } from '../lib/connection'
import { sortExpenses } from '../lib/expenseOrder'
import { sortParticipants } from '../lib/personColors'

// All reads and writes go through SECURITY DEFINER RPCs keyed by the trip
// UUID — the anon key has no direct table access (see supabase-schema.sql).

const identityKey = (tripId) => `splitspend_identity_${tripId}`

const useTripStore = create((set, get) => ({
  trip: null,
  participants: [],
  expenses: [],
  events: [],
  settlementRecords: [],
  myIdentity: null,
  loading: true,
  error: null,
  // 'notfound' | 'connection' — which message a failed first load deserves.
  errorKind: null,
  // The group on screen could not be refreshed. It stays on screen.
  stale: false,
  // While a card is being dragged, incoming realtime refreshes are parked —
  // swapping the whole expense array mid-drag yanks the card out from under
  // the user's thumb. The parked refresh runs on drop.
  reordering: false,
  pendingRefresh: false,

  setReordering: (active) => {
    if (active) {
      set({ reordering: true })
      return
    }
    const { pendingRefresh, trip } = get()
    set({ reordering: false, pendingRefresh: false })
    if (pendingRefresh && trip) get().fetchTrip(trip.id)
  },

  fetchTrip: async (tripId, { fromRealtime = false } = {}) => {
    if (!supabase) {
      set({ error: 'Supabase not configured', errorKind: 'connection', loading: false })
      return
    }
    if (fromRealtime && get().reordering) {
      set({ pendingRefresh: true })
      return
    }
    // Only show the full-page spinner on first load, not on realtime refreshes
    if (get().trip?.id !== tripId || get().error) {
      set({ loading: true, error: null, errorKind: null, stale: false })
    }
    try {
      const { data, error } = await supabase.rpc('get_trip_data', {
        p_trip_id: tripId,
        p_device_id: getDeviceId(),
      })
      if (error) throw error
      if (!data) throw Object.assign(new Error('Not found'), { code: 'NOT_FOUND' })

      // Pinned client-side: the server's ORDER BY is a tie for every group,
      // and unstable order means unstable automatic colours.
      const participants = sortParticipants(data.participants || [])

      // Identity: the server's device match is authoritative; localStorage
      // is the fast path when it survives.
      let myIdentity = null
      const mine = participants.find((p) => p.is_me)
      if (mine) {
        myIdentity = mine.id
        localStorage.setItem(identityKey(tripId), mine.id)
      } else {
        const saved = localStorage.getItem(identityKey(tripId))
        if (saved && participants.some((p) => p.id === saved)) {
          myIdentity = saved
          // Known locally (handoff or server sync) but not to the server:
          // register this device too, as "Continue as …" would. Best-effort.
          supabase.rpc('claim_identity_v4', {
            p_trip_id: tripId,
            p_participant_id: saved,
            p_device_id: getDeviceId(),
            p_expect_unclaimed: false,
            p_emoji: null,
          }).then(() => {}, () => {})
        } else {
          localStorage.removeItem(identityKey(tripId))
        }
      }

      rememberTrip(tripId, data.trip.name)

      set({
        trip: data.trip,
        participants,
        expenses: sortExpenses(data.expenses || []),
        // _type marks diary events apart from expenses once the two lists are
        // merged into one day timeline. Older servers return no 'events' key.
        events: sortExpenses((data.events || []).map((ev) => ({ ...ev, _type: 'event' }))),
        settlementRecords: data.settlement_records || [],
        myIdentity,
        loading: false,
        error: null,
        errorKind: null,
        stale: false,
      })
    } catch (error) {
      const kind = failureKind(error)
      // A failed REFRESH must never take away a group that is already on
      // screen, or the half-typed expense in the form above it.
      if (kind === 'connection' && get().trip?.id === tripId) {
        set({ stale: true, loading: false, error: null, errorKind: null })
        return
      }
      set({ error: error.message, errorKind: kind, loading: false })
    }
  },

  createTrip: async (name, currency, participantData, creatorIndex) => {
    if (!supabase) throw new Error('Supabase not configured. Add your credentials to .env')

    const { data: tripId, error } = await supabase.rpc('create_trip_v4', {
      p_name: name,
      p_currency: currency,
      p_participants: participantData.map((p) => ({ name: p.name, emoji: p.emoji || '' })),
      p_creator_index: creatorIndex,
      p_device_id: getDeviceId(),
    })
    if (error) throw error

    localStorage.setItem(`splitspend_creator_${tripId}`, 'true')
    rememberTrip(tripId, name)

    await get().fetchTrip(tripId)
    return tripId
  },

  // `extras` carries { lineItems, category, subcategory, details }.
  // It is an options object rather than three more positional arguments
  // because the signature was already nine deep.
  addExpense: async (tripId, description, amount, paidBy, splits, expenseDate, note, emoji, extras = {}) => {
    if (!supabase) throw new Error('Supabase not configured')

    const { error } = await supabase.rpc('add_expense_v11', {
      p_trip_id: tripId,
      p_description: description,
      p_amount: amount,
      p_paid_by: paidBy,
      p_splits: splits,
      p_created_by: get().myIdentity,
      p_expense_date: expenseDate || null,
      p_note: note || null,
      p_emoji: emoji || null,
      p_line_items: extras.lineItems || null,
      p_category: extras.category || null,
      p_subcategory: extras.subcategory || null,
      p_details: extras.details || null,
    })
    if (error) throw error

    broadcastRefresh(tripId)
    await get().fetchTrip(tripId)
  },

  updateExpense: async (expenseId, tripId, description, amount, paidBy, splits, expenseDate, note, emoji, extras = {}) => {
    if (!supabase) throw new Error('Supabase not configured')

    const { error } = await supabase.rpc('update_expense_v11', {
      p_trip_id: tripId,
      p_expense_id: expenseId,
      p_description: description,
      p_amount: amount,
      p_paid_by: paidBy,
      p_splits: splits,
      p_expense_date: expenseDate || null,
      p_note: note || null,
      p_emoji: emoji || null,
      p_line_items: extras.lineItems || null,
      p_category: extras.category || null,
      p_subcategory: extras.subcategory || null,
      p_details: extras.details || null,
    })
    if (error) throw error

    broadcastRefresh(tripId)
    await get().fetchTrip(tripId)
  },

  /**
   * Write category/subcategory for many expenses at once.
   *
   * The Reports tab uses this twice: to backfill a trip whose expenses predate
   * v7, and to save a single hand correction. Labels only — no amount, split
   * or date can be reached through this path, so a mislabelled expense is
   * always a cosmetic problem and never a financial one.
   */
  setExpenseLabels: async (tripId, labels) => {
    if (!supabase) throw new Error('Supabase not configured')
    if (!labels.length) return 0

    const { data, error } = await supabase.rpc('set_expense_labels_v7', {
      p_trip_id: tripId,
      p_labels: labels,
    })
    if (error) throw error

    // Applied locally so the donut redraws immediately rather than waiting on
    // a refetch, then broadcast so other phones pick the labels up too.
    const byId = new Map(labels.map((l) => [l.id, l]))
    set((state) => ({
      expenses: state.expenses.map((e) => {
        const label = byId.get(e.id)
        return label
          ? { ...e, category: label.category, subcategory: label.subcategory }
          : e
      }),
    }))
    broadcastRefresh(tripId)
    return data ?? 0
  },

  /**
   * Save (or clear) the trip's written summary.
   *
   * Applied to local state FIRST and on purpose: the paragraph has already
   * been written and the person is looking at it. If the write fails — an old
   * server without the v8 RPC, a dropped connection — the diary still shows
   * what was written, and the caller reports that it wasn't stored. Losing the
   * text as well would be the worse trade.
   */
  setTripSummary: async (tripId, summary, hash = null) => {
    if (!supabase) throw new Error('Supabase not configured')

    const text = summary?.trim() ? summary.trim() : null
    set((state) => (state.trip?.id === tripId
      ? {
          trip: {
            ...state.trip,
            summary: text,
            summary_hash: text ? hash : null,
            summary_at: text ? new Date().toISOString() : null,
          },
        }
      : {}))

    const { error } = await supabase.rpc('set_trip_summary_v8', {
      p_trip_id: tripId,
      p_summary: text,
      p_hash: hash,
    })
    if (error) throw error

    broadcastRefresh(tripId)
  },

  // Applied locally first so the card stays where it was dropped; the server
  // rebalances the day's spacing if the midpoints ever get too tight, and the
  // refetch picks that up.
  reorderExpense: async (tripId, expenseId, sortOrder) => {
    if (!supabase) throw new Error('Supabase not configured')

    const previous = get().expenses
    set({
      expenses: sortExpenses(
        previous.map((e) => (e.id === expenseId ? { ...e, sort_order: sortOrder } : e))
      ),
    })

    const { error } = await supabase.rpc('reorder_expense_v5', {
      p_trip_id: tripId,
      p_expense_id: expenseId,
      p_sort_order: sortOrder,
    })
    if (error) {
      set({ expenses: previous })
      throw error
    }

    broadcastRefresh(tripId)
    await get().fetchTrip(tripId)
  },

  addEvent: async (tripId, title, eventDate, note, emoji) => {
    if (!supabase) throw new Error('Supabase not configured')

    const { error } = await supabase.rpc('add_event_v6', {
      p_trip_id: tripId,
      p_title: title,
      p_created_by: get().myIdentity,
      p_event_date: eventDate || null,
      p_note: note || null,
      p_emoji: emoji || null,
    })
    if (error) throw error

    broadcastRefresh(tripId)
    await get().fetchTrip(tripId)
  },

  updateEvent: async (eventId, tripId, title, eventDate, note, emoji) => {
    if (!supabase) throw new Error('Supabase not configured')

    const { error } = await supabase.rpc('update_event_v6', {
      p_trip_id: tripId,
      p_event_id: eventId,
      p_title: title,
      p_event_date: eventDate || null,
      p_note: note || null,
      p_emoji: emoji || null,
    })
    if (error) throw error

    broadcastRefresh(tripId)
    await get().fetchTrip(tripId)
  },

  deleteEvent: async (eventId, tripId) => {
    if (!supabase) throw new Error('Supabase not configured')

    const { error } = await supabase.rpc('delete_event_v6', {
      p_trip_id: tripId,
      p_event_id: eventId,
    })
    if (error) throw error

    broadcastRefresh(tripId)
    await get().fetchTrip(tripId)
  },

  reorderEvent: async (tripId, eventId, sortOrder) => {
    if (!supabase) throw new Error('Supabase not configured')

    const previous = get().events
    set({
      events: sortExpenses(
        previous.map((e) => (e.id === eventId ? { ...e, sort_order: sortOrder } : e))
      ),
    })

    const { error } = await supabase.rpc('reorder_event_v6', {
      p_trip_id: tripId,
      p_event_id: eventId,
      p_sort_order: sortOrder,
    })
    if (error) {
      set({ events: previous })
      throw error
    }

    broadcastRefresh(tripId)
    await get().fetchTrip(tripId)
  },

  deleteExpense: async (expenseId, tripId) => {
    if (!supabase) throw new Error('Supabase not configured')

    const { error } = await supabase.rpc('delete_expense_v4', {
      p_trip_id: tripId,
      p_expense_id: expenseId,
    })
    if (error) throw error

    broadcastRefresh(tripId)
    await get().fetchTrip(tripId)
  },

  recordSettlement: async (tripId, fromId, toId, amount) => {
    if (!supabase) throw new Error('Supabase not configured')

    const { error } = await supabase.rpc('record_settlement_v4', {
      p_trip_id: tripId,
      p_from: fromId,
      p_to: toId,
      p_amount: amount,
    })
    if (error) throw error

    broadcastRefresh(tripId)
    await get().fetchTrip(tripId)
  },

  undoSettlement: async (settlementId, tripId) => {
    if (!supabase) throw new Error('Supabase not configured')

    const { error } = await supabase.rpc('undo_settlement_v4', {
      p_trip_id: tripId,
      p_settlement_id: settlementId,
    })
    if (error) throw error

    broadcastRefresh(tripId)
    await get().fetchTrip(tripId)
  },

  addParticipant: async (tripId, name, emoji) => {
    if (!supabase) throw new Error('Supabase not configured')

    const { data, error } = await supabase.rpc('add_participant_v4', {
      p_trip_id: tripId,
      p_name: name,
      p_emoji: emoji || '',
    })
    if (error) throw error

    broadcastRefresh(tripId)
    await get().fetchTrip(tripId)
    return data
  },

  // "Join as X" (expectUnclaimed: fails with error.code TAKEN if someone
  // else grabbed X first) or "Continue as X" welcome-back (expectUnclaimed
  // false: registers this device as another device of X).
  claimIdentity: async (tripId, participantId, { expectUnclaimed = false, emoji = null } = {}) => {
    if (!supabase) throw new Error('Supabase not configured')

    const { data, error } = await supabase.rpc('claim_identity_v4', {
      p_trip_id: tripId,
      p_participant_id: participantId,
      p_device_id: getDeviceId(),
      p_expect_unclaimed: expectUnclaimed,
      p_emoji: emoji,
    })
    if (error) throw error
    if (!data?.ok) {
      const err = new Error('This identity was just taken by someone else')
      err.code = 'TAKEN'
      throw err
    }

    localStorage.setItem(identityKey(tripId), participantId)
    set({ myIdentity: participantId })
    broadcastRefresh(tripId)
    await get().fetchTrip(tripId)
  },

  // Detach this device from its identity so the join page is shown again
  switchIdentity: async (tripId) => {
    if (!supabase) throw new Error('Supabase not configured')

    const myIdentity = get().myIdentity
    if (myIdentity) {
      const { error } = await supabase.rpc('release_identity_v4', {
        p_trip_id: tripId,
        p_participant_id: myIdentity,
        p_device_id: getDeviceId(),
      })
      if (error) throw error
    }
    localStorage.removeItem(identityKey(tripId))
    set({ myIdentity: null })
    broadcastRefresh(tripId)
  },

  updateParticipantEmoji: async (tripId, participantId, emoji) => {
    if (!supabase) throw new Error('Supabase not configured')

    const { error } = await supabase.rpc('update_participant_emoji_v4', {
      p_trip_id: tripId,
      p_participant_id: participantId,
      p_emoji: emoji,
    })
    if (error) throw error

    set((state) => ({
      participants: state.participants.map((p) =>
        p.id === participantId ? { ...p, emoji } : p
      ),
    }))
    broadcastRefresh(tripId)
  },

  // Colours are unique per group, enforced by a unique index. Two devices
  // picking the same swatch at once means one of them loses — same shape as
  // claimIdentity's TAKEN race.
  updateParticipantColor: async (tripId, participantId, slot) => {
    if (!supabase) throw new Error('Supabase not configured')

    const { data, error } = await supabase.rpc('update_participant_color_v5', {
      p_trip_id: tripId,
      p_participant_id: participantId,
      p_color: slot,
    })
    if (error) throw error
    if (!data?.ok) {
      const err = new Error('That colour was just taken by someone else')
      err.code = 'TAKEN'
      await get().fetchTrip(tripId)
      throw err
    }

    set((state) => ({
      participants: state.participants.map((p) =>
        p.id === participantId ? { ...p, color: slot } : p
      ),
    }))
    broadcastRefresh(tripId)
  },

  isCreator: () => {
    const { trip, myIdentity } = get()
    return trip?.creator_id === myIdentity
  },

  reset: () => {
    set({
      trip: null,
      participants: [],
      expenses: [],
      events: [],
      settlementRecords: [],
      myIdentity: null,
      loading: true,
      error: null,
      errorKind: null,
      stale: false,
      reordering: false,
      pendingRefresh: false,
    })
  },
}))

export default useTripStore
