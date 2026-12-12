import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState } from 'react'
import { Check, CircleHelp, Hand, History, Link2, Moon, Sun, Trophy, Users, X } from 'lucide-react'
import { TURN_MS } from '../shared'
import { Crowd } from './Crowd'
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

function App() {
  const { room, status, pressed, notice, button, press, release, input, elapsed, remaining } = useRoom()
  const dialog = useRef<HTMLDialogElement>(null)
  const [help, setHelp] = useState(true)
  const [copied, setCopied] = useState(false)

  function open(showHelp: boolean) {
    release()
    setHelp(showHelp)
    dialog.current?.showModal()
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
        <button className="help" aria-label="How to play" onClick={() => open(true)}><CircleHelp /><span>How to play</span></button>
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
        </> : <>{hint}{room && !notice && <small>or hold <kbd>Space</kbd></small>}</>}
      </div>
      <dl>
        <div><dt><Hand />Holding now</dt><dd>{room?.holding.toLocaleString() ?? '—'}</dd></div>
        <div><dt><Users />Contributors</dt><dd>{room?.contributors.toLocaleString() ?? '—'}</dd></div>
        <div><dt><Trophy />Best streak</dt><dd>{room ? clock(Math.max(room.best, elapsed)) : '—'}</dd></div>
      </dl>
    </main>
    <footer>
      <button onClick={() => open(false)}><History />Recent streaks</button>
      <button onClick={share}>{copied ? <Check /> : <Link2 />}{copied ? 'Link copied' : 'Copy link'}</button>
    </footer>
    <dialog ref={dialog} aria-labelledby="title" onClick={e => {
      if (e.target === dialog.current) dialog.current.close()
    }}>
      <article>
        <button className="close" aria-label="Close" onClick={() => dialog.current?.close()}><X /></button>
        <h2 id="title">{help ? 'How to play' : 'Recent streaks'}</h2>
        {help ? <>
          <p>Everyone shares one button. Keep it pressed for as long as you can, together.</p>
          <ol>
            <li>Hold the red button or your space bar.</li>
            <li>Each turn lasts up to 60 seconds. Get someone else to hold before you let go.</li>
            <li>When nobody’s holding, the streak ends. Press again to start another.</li>
          </ol>
          <p className="note">The arrow marks your character. Switching tabs releases your hold. Each browser counts as one contributor.</p>
        </> : room?.recent.length ? room.recent.map(({ ended, duration }, i) =>
          <div className="row" key={i}><time>{new Date(ended).toLocaleString()}</time>
            <b>{duration < 1000 ? '< 1s' : clock(duration)}</b></div>
        ) : <p>{room ? 'No streaks have ended yet.' : 'Waiting for a connection…'}</p>}
      </article>
    </dialog>
  </>
}

createRoot(document.getElementById('root')!).render(<App />)
