/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import useTripStore from '../store/tripStore'

// A refresh failed but the group is still on screen: say so, and keep it there.
export default function OfflineBanner({ tripId }) {
  const stale = useTripStore((s) => s.stale)
  const fetchTrip = useTripStore((s) => s.fetchTrip)
  if (!stale) return null

  return (
    <div className="offline-banner" role="status">
      <span>No connection. Showing the last copy, and trying again…</span>
      <button type="button" onClick={() => fetchTrip(tripId)}>Try now</button>
    </div>
  )
}
