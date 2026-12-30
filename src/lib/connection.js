/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// Why a load failed. Only an explicit "no such group" from the server counts
// as not-found; everything else (no signal, timeout, server trouble) is a
// connection problem, because the group may well still be there.
// 22P02 is Postgres refusing a trip id that is not a valid UUID — a bad link.
export function failureKind(error) {
  if (error?.code === 'NOT_FOUND' || error?.code === '22P02') return 'notfound'
  return 'connection'
}

// Browsers word a dropped request differently: "Failed to fetch" (Chrome),
// "Load failed" (Safari), "NetworkError when attempting…" (Firefox).
export function isNetworkError(error) {
  return /failed to fetch|load failed|networkerror|network request failed/i.test(error?.message || '')
}

export function saveErrorMessage(error) {
  return isNetworkError(error)
    ? 'No connection, so this may not have been saved. What you typed is still here. Check the list when you are back online, then try again if it is missing.'
    : error.message
}
