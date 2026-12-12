import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState } from 'react'
import { Check, ChevronRight, CircleHelp, Hand, History, Link2, Moon, Sun, Trophy, Users, X } from 'lucide-react'
import { TURN_MS } from '../shared'
import { Crowd } from './Crowd'
import { lifetime, Memorial } from './Obituary'
import { useRoom } from './useRoom'
import './style.css'

function clock(ms: number) {
  const seconds = Math.floor(ms / 1000)
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(n => String(n).padStart(2, '0')).join(':')
}

const systemDark = matchMedia('(prefers-color-scheme: dark)')

function ThemeToggle() {
  const root = document.documentElement
  const [theme, setTheme] = useState(root.dataset.theme)
  const [dark, setDark] = useState(systemDark.matches)
  const next = (theme || (dark ? 'dark' : 'light')) === 'dark' ? 'light' : 'dark'
  const label = `Switch to ${next} mode`

  useEffect(() => {
    const update = () => setDark(systemDark.matches)
    systemDark.addEventListener('change', update)
    return () => systemDark.removeEventListener('change', update)
  }, [])

  function toggle() {
    root.dataset.theme = next
    setTheme(next)
    try {
      localStorage.setItem('hold-theme', next)
    } catch { /* Keep this choice for the current page. */ }
  }

  return <button className="theme" aria-label={label} title={label} onClick={toggle}>
    {next === 'light' ? <Sun /> : <Moon />}
  </button>
}

function sharedStreak() {
  const match = location.hash.match(/^#rip-([1-9][0-9]{0,14})$/)
  return match ? Number(match[1]) : undefined
}

function App() {
  const [panel, setPanel] = useState<'help' | 'recent' | number | undefined>(sharedStreak)
  const streakId = typeof panel === 'number' ? panel : undefined
  const { room, status, pressed, notice, button, press, release, input, elapsed, remaining, obituary } = useRoom(streakId)
  const dialog = useRef<HTMLDialogElement>(null)
  const latest = room?.recent[0]
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    const followLink = () => setPanel(sharedStreak())
    window.addEventListener('hashchange', followLink)
    return () => window.removeEventListener('hashchange', followLink)
  }, [])

  useEffect(() => {
    if (panel === undefined) dialog.current?.close()
    else {
      release()
      dialog.current?.showModal()
    }
  }, [panel])

  function closePanel() {
    if (sharedStreak()) history.replaceState(history.state, '', location.pathname + location.search)
    setPanel(undefined)
  }

  async function share() {
    try {
      await navigator.clipboard.writeText(location.href)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      window.prompt('Copy this link', location.href)
    }
  }

  const hint = !room ? status + '…' : notice ||
    (room.holding ? 'Press and hold to join the streak' : 'Press and hold to start a streak')

  return <>
    <header>
      <h1><img src="/hold/button.svg" alt="" />Hold</h1>
      <nav>
        <span className={room ? 'live connected' : 'live'} role="status">{status}</span>
        <button className="help" aria-label="How to play" onClick={() => setPanel('help')}><CircleHelp /><span>How to play</span></button>
        <ThemeToggle />
      </nav>
    </header>
    <main>
      <div className="timer">
        <h2>Global streak</h2>
        <div className="digits" role="timer" aria-label={clock(elapsed)}>
          {clock(elapsed).split(':').map((value, i) => <span key={i}>{value}</span>)}
        </div>
      </div>
      <div className="control">
        <button className="hold" ref={button} disabled={!room} aria-pressed={pressed}
          aria-label="Hold the button" aria-describedby="hint"
          onPointerDown={event => {
            if (event.button !== 0 || !event.isPrimary) return
            event.currentTarget.setPointerCapture(event.pointerId)
            press(event.pointerId)
          }}
          onLostPointerCapture={event => { if (input.current === event.pointerId) release() }}
          onPointerUp={event => { if (input.current === event.pointerId) release() }}
          onPointerCancel={event => { if (input.current === event.pointerId) release() }}
          onContextMenu={event => event.preventDefault()}>
          <span className="base" />
          <span className="cap"><span className="face">HOLD</span></span>
        </button>
        <Crowd holders={room?.holders} yourSlot={room?.yourSlot} />
      </div>
      <div id="hint">
        {pressed ? <>
          <strong>{room?.holding === 1 ? 'You’re the only one holding' : 'You’re holding'}</strong>
          <span className="countdown">{Math.ceil(remaining / 1000)}s left</span>
          <div className="track"><div style={{ transform: 'scaleX(' + remaining / TURN_MS + ')' }} /></div>
        </> : <>{hint}
          {latest?.id && !room?.holding
            ? <button className="rip" onClick={() => setPanel(latest.id)}>
                <span aria-hidden="true">🪦</span> RIP #{latest.id} · {lifetime(latest.duration)} · Obituary <ChevronRight />
              </button>
            : room && !notice && <small>or hold <kbd>Space</kbd></small>}
        </>}
      </div>
      <dl>
        <div><dt><Hand />Holding now</dt><dd>{room?.holding.toLocaleString() ?? '—'}</dd></div>
        <div><dt><Users />Contributors</dt><dd>{room?.contributors.toLocaleString() ?? '—'}</dd></div>
        <div><dt><Trophy />Best streak</dt><dd>{room ? clock(Math.max(room.best, elapsed)) : '—'}</dd></div>
      </dl>
    </main>
    <footer>
      <button onClick={() => setPanel('recent')}><History />Recent streaks</button>
      <button onClick={share}>{copied ? <Check /> : <Link2 />}{copied ? 'Link copied' : 'Copy link'}</button>
    </footer>
    <dialog ref={dialog} onClose={closePanel} aria-labelledby="title" onClick={e => {
      if (e.target === dialog.current) dialog.current.close()
    }}>
      <article>
        <button className="close" aria-label="Close" onClick={() => dialog.current?.close()}><X /></button>
        {streakId ? obituary
          ? <Memorial streak={obituary} key={streakId} />
          : <h2 id="title">{obituary === null ? 'Streak not found' : room ? 'Loading obituary…' : 'Connecting…'}</h2>
        : panel === 'help' ? <>
          <h2 id="title">How to play</h2>
          <p>Everyone shares one button. Keep it pressed for as long as you can, together.</p>
          <ol>
            <li>Hold the red button or your space bar.</li>
            <li>Each turn lasts up to 60 seconds. Get someone else to hold before you let go.</li>
            <li>When nobody’s holding, the streak ends. Press again to start another.</li>
          </ol>
          <p className="note">The arrow marks your character. Switching tabs releases your hold. Each browser counts as one contributor.</p>
        </> : <>
          <h2 id="title">Recent streaks</h2>
          {room?.recent.length ? room.recent.map(({ id, ended, duration }) =>
            <button className="row" key={id ?? ended} disabled={!id} onClick={() => setPanel(id)}>
              <span>#{id}</span><time>{new Date(ended).toLocaleTimeString()}</time>
              <b>{lifetime(duration)}</b><ChevronRight />
            </button>
          ) : <p>{room ? 'No streaks have ended yet.' : 'Waiting for a connection…'}</p>}
        </>}
      </article>
    </dialog>
  </>
}

createRoot(document.getElementById('root')!).render(<App />)
