/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { buildHandoff, parsePasted, applyHandoff } from '../lib/handoff'
import { syncMyTrips } from '../lib/tripSync'

const muted = { fontSize: 13, color: 'var(--color-text-muted)', lineHeight: 1.5 }

// Copy this side's list so the other side can paste it. `inApp` says which
// side this is: the Home Screen app, or an ordinary browser tab.
export function CopyList({ inApp, browser }) {
  const [status, setStatus] = useState(null)

  const copy = async () => {
    const link = buildHandoff()
    try {
      await navigator.clipboard.writeText(link)
      setStatus('copied')
    } catch {
      // Older Safari without async clipboard: show the link to copy by hand.
      setStatus(link)
    }
  }

  return (
    <div style={{ marginTop: 20, textAlign: 'center' }}>
      <p style={muted}>
        {inApp
          ? `Can't see these in ${browser}? It keeps its own list.`
          : 'Added Splitspend to your Home Screen? That app keeps its own list.'}
      </p>
      <button type="button" className="btn btn-secondary" onClick={copy} style={{ marginTop: 8 }}>
        {inApp ? `Copy list for ${browser}` : 'Copy list for the Home Screen app'}
      </button>
      {status === 'copied' && (
        <p style={{ ...muted, marginTop: 8, color: 'var(--color-text)' }}>
          {inApp ? (
            <>Copied. Now open <strong>splitspend.vercel.app</strong> in {browser}, tap{' '}
              <strong>Bring them in</strong>, then <strong>Paste list</strong>.</>
          ) : (
            <>Copied. Now open Splitspend from your Home Screen and tap <strong>Paste list</strong>.</>
          )}
        </p>
      )}
      {status && status !== 'copied' && (
        <textarea
          readOnly
          value={status}
          onFocus={(e) => e.target.select()}
          className="input"
          rows={3}
          style={{ marginTop: 8, width: '100%', fontSize: 12 }}
        />
      )}
    </div>
  )
}

// Paste the other side's list, or any Splitspend group link. In a browser it
// starts folded to one line: most visitors there have nothing to bring in.
export function PasteList({ inApp, browser, hasGroups, onImported }) {
  const navigate = useNavigate()
  const from = inApp ? browser : 'the Home Screen app'
  const copyLabel = inApp ? 'Copy list for the Home Screen app' : `Copy list for ${browser}`
  const [open, setOpen] = useState(inApp && !hasGroups)
  const [manual, setManual] = useState(false)
  const [text, setText] = useState('')
  const [message, setMessage] = useState(null)

  const accept = (pasted) => {
    const parsed = parsePasted(pasted)
    if (!parsed) {
      setMessage(`That isn't a Splitspend link. In ${from}, tap "${copyLabel}" first.`)
      setManual(true)
      return
    }
    if (parsed.kind === 'trip') {
      navigate(`/trip/${parsed.tripId}`)
      return
    }
    const added = applyHandoff(parsed)
    setMessage(added > 0
      ? `Added ${added} Splitspend${added === 1 ? '' : 's'} from ${from}.`
      : `Already up to date — nothing new from ${from}.`)
    setManual(false)
    setText('')
    onImported()
    // The other side's id may be newly linked: pull anything only the server knows.
    syncMyTrips().then((changed) => changed && onImported())
  }

  const paste = async () => {
    setMessage(null)
    try {
      accept(await navigator.clipboard.readText())
    } catch {
      setManual(true)
    }
  }

  if (!open) {
    return (
      <p style={{ ...muted, textAlign: 'center', marginTop: 16 }}>
        Missing some from {from}?{' '}
        <button
          type="button"
          onClick={() => setOpen(true)}
          style={{ background: 'none', border: 0, padding: 0, color: 'var(--color-primary)', fontWeight: 600, fontSize: 13 }}
        >
          Bring them in
        </button>
      </p>
    )
  }

  return (
    <div className="card" style={{ marginTop: 24, padding: 16 }}>
      <p style={{ fontWeight: 600, fontSize: 15, marginBottom: 6 }}>Bring in your Splitspends</p>
      <p style={muted}>
        {inApp ? (
          <>The Home Screen app can't see what {browser} has saved. In {browser}, open{' '}
            <strong>splitspend.vercel.app</strong> and tap <strong>{copyLabel}</strong>,</>
        ) : (
          <>This browser can't see what the Home Screen app has saved. Open Splitspend from
            your Home Screen, scroll down on its first page and tap <strong>Copy list for {browser}</strong>,</>
        )}
        {' '}then come back here. A group link from WhatsApp works too.
      </p>
      <button type="button" className="btn btn-primary" onClick={paste} style={{ marginTop: 12, width: '100%' }}>
        Paste list
      </button>
      {manual && (
        <div style={{ marginTop: 10 }}>
          <textarea
            className="input"
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Paste the link here"
            style={{ width: '100%', fontSize: 13 }}
          />
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => accept(text)}
            disabled={!text.trim()}
            style={{ marginTop: 8, width: '100%' }}
          >
            Use this link
          </button>
        </div>
      )}
      {message && <p style={{ ...muted, marginTop: 10, color: 'var(--color-text)' }}>{message}</p>}
    </div>
  )
}
