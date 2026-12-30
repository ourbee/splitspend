/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

import { useLayoutEffect } from 'react'
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom'
import HomePage from './pages/HomePage'
import TripPage from './pages/TripPage'
import JoinPage from './pages/JoinPage'

// Every page opens at its top. Without this a group opened from the bottom of
// the home page's list starts out scrolled to its own bottom.
function OpenAtTop() {
  const { pathname } = useLocation()
  useLayoutEffect(() => {
    window.history.scrollRestoration = 'manual'
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

function App() {
  return (
    <BrowserRouter>
      <OpenAtTop />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/trip/:tripId" element={<TripPage />} />
        <Route path="/trip/:tripId/join" element={<JoinPage />} />
      </Routes>
      <footer className="app-footer">
        <p>
          Created by{' '}
          <a
            className="credit-link"
            href="https://github.com/ourbee"
            target="_blank"
            rel="noopener noreferrer"
          >
            Ritwik Balo
          </a>
        </p>
        <p className="app-footer-copyright">© 2026 Ritwik Balo. All rights reserved.</p>
        <p className="app-footer-copyright">Version {__APP_VERSION__}</p>
      </footer>
    </BrowserRouter>
  )
}

export default App
