/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// Keep-alive endpoint, hit six times a day by the Vercel crons (see
// vercel.json; the Hobby plan allows each cron to run only once a day, hence
// six entries; the ?utc= only tells them apart in `vercel crons ls` and the
// logs). Supabase pauses free-tier projects that see too little
// database activity over 7 days, which would make every shared Splitspend
// link show "Not found". Its guidance is "a few requests each day": a single
// daily ping still drew a pause warning in December 2026.
const REQUESTS_PER_RUN = 3

export default async function handler(req, res) {
  const url = process.env.VITE_SUPABASE_URL
  const key = process.env.VITE_SUPABASE_ANON_KEY

  if (!url || !key) {
    res.status(500).json({ ok: false, error: 'Supabase env vars not configured' })
    return
  }

  try {
    let succeeded = 0
    let body = ''
    for (let i = 0; i < REQUESTS_PER_RUN; i++) {
      const r = await fetch(`${url}/rest/v1/rpc/ping`, {
        method: 'POST',
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
        },
        body: '{}',
      })
      body = await r.text()
      if (r.ok) succeeded++
    }
    const ok = succeeded === REQUESTS_PER_RUN
    res.status(ok ? 200 : 502).json({ ok, succeeded, supabase: body, at: new Date().toISOString() })
  } catch (err) {
    res.status(502).json({ ok: false, error: String(err) })
  }
}
