/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import useTripStore from '../store/tripStore'

// Shown only when there is nothing on screen to keep. A dropped connection and
// a dead link are different problems, so they never share a message: telling
// someone their data "may have been deleted" because the signal went is wrong.
export default function LoadFailed({ tripId }) {
  const errorKind = useTripStore((s) => s.errorKind)
  const fetchTrip = useTripStore((s) => s.fetchTrip)
  const offline = errorKind === 'connection'

  return (
    <div className="container" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div className="error-message">
        <p style={{ fontSize: 20, marginBottom: 8 }}>
          {offline ? 'Couldn’t connect' : 'Not found'}
        </p>
        <p>
          {offline
            ? 'Your data is safe. Check your internet connection and try again.'
            : 'This link may be invalid or the data may have been deleted.'}
        </p>
        {offline && (
          <button
            type="button"
            className="btn btn-secondary"
            style={{ marginTop: 16 }}
            onClick={() => fetchTrip(tripId)}
          >
            Try again
          </button>
        )}
      </div>
    </div>
  )
}
