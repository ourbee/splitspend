/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import { useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { subscribeTripChannel, unsubscribeTripChannel } from '../lib/realtime'
import useTripStore from '../store/tripStore'

export default function useRealtime(tripId) {
  const fetchTrip = useTripStore((s) => s.fetchTrip)
  const stale = useTripStore((s) => s.stale)

  useEffect(() => {
    if (!tripId || !supabase) return

    // Flagged as realtime so the store can park it while a card is mid-drag.
    subscribeTripChannel(tripId, () => fetchTrip(tripId, { fromRealtime: true }))

    // Broadcast events can be missed while the tab is backgrounded or the
    // connection drops — refetch whenever the tab becomes visible again.
    const onVisible = () => {
      if (document.visibilityState === 'visible') fetchTrip(tripId, { fromRealtime: true })
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onVisible)

    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onVisible)
      unsubscribeTripChannel()
    }
  }, [tripId, fetchTrip])

  // 'online' only fires when the device itself loses its network, not when a
  // weak signal or the server drops a request, so keep trying while stale.
  useEffect(() => {
    if (!tripId || !stale) return
    const timer = setInterval(() => fetchTrip(tripId, { fromRealtime: true }), 10000)
    return () => clearInterval(timer)
  }, [tripId, stale, fetchTrip])
}
