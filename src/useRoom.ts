import { useEffect, useRef, useState } from 'react'
import { HEARTBEAT_MS, PRESENCE_MS, TURN_MS, type Obituary, type Snapshot } from '../shared'

const endpoint = import.meta.env.VITE_SOCKET_URL || new URL('/hold/socket', location.href).href.replace(/^http/, 'ws')

function contributorId() {
  const fallback = crypto.randomUUID()
  try {
    const id = localStorage.getItem('hold-id') || fallback
    localStorage.setItem('hold-id', id)
    return id
  } catch {
    return fallback
  }
}

const id = contributorId()
const socketUrl = new URL(endpoint)
socketUrl.searchParams.set('visitor', id)

type ObituaryReply = { id: number; obituary: Obituary | null }

export function useRoom(streakId?: number) {
  const [record, setRecord] = useState<ObituaryReply>()
  const [room, setRoom] = useState<Snapshot>()
  const [status, setStatus] = useState('Connecting')
  const [pressed, setPressed] = useState(false)
  const [notice, setNotice] = useState('')
  const [now, setNow] = useState(0)
  const button = useRef<HTMLButtonElement>(null)
  const input = useRef<string | number | null>(null)
  const socket = useRef<WebSocket | null>(null)
  const deadline = useRef(0)
  const offset = useRef(0)

  const connected = !!room
  useEffect(() => {
    if (connected && streakId && socket.current?.readyState === WebSocket.OPEN) {
      socket.current.send('obituary:' + streakId)
    }
  }, [streakId, connected])

  function release() {
    if (input.current === null) return
    input.current = null
    setPressed(false)
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send('release')
  }

  function press(source: string | number) {
    if (input.current !== null || socket.current?.readyState !== WebSocket.OPEN) return
    input.current = source
    deadline.current = performance.now() + TURN_MS
    setNotice('')
    setPressed(true)
    socket.current.send('hold:' + id)
  }

  useEffect(() => {
    let stopped = false
    let retry: number
    let delay = 1000
    function connect() {
      const ws = new WebSocket(socketUrl)
      socket.current = ws
      ws.onopen = visibility
      ws.onmessage = ({ data }) => {
        if (data === 'expired' || data === 'busy') {
          release()
          setNotice(data === 'busy' ? 'Already holding in another tab' : 'Time’s up! Press again to rejoin.')
          return
        }
        const snapshot: Snapshot | ObituaryReply = JSON.parse(data)
        if ('obituary' in snapshot) {
          setRecord(snapshot)
          return
        }
        delay = 1000
        offset.current = snapshot.now - performance.now()
        setNow(snapshot.now)
        setRoom(snapshot)
        setStatus(snapshot.online == null ? 'Live' : snapshot.online.toLocaleString() + ' online')
      }
      ws.onclose = () => {
        if (stopped) return
        release()
        setStatus('Reconnecting')
        setNotice('')
        setRoom(undefined)
        retry = window.setTimeout(connect, delay)
        delay = Math.min(15_000, delay * 2)
      }
    }
    function keyDown(event: KeyboardEvent) {
      if (event.code !== 'Space' || event.altKey || event.ctrlKey || event.metaKey) return
      if (document.querySelector('dialog[open]')) return
      if (event.target !== document.body && event.target !== button.current) return
      event.preventDefault()
      if (!event.repeat) press('space')
    }
    function keyUp(event: KeyboardEvent) {
      if (event.code === 'Space' && input.current === 'space') release()
    }
    function visibility() {
      if (document.hidden) release()
      if (socket.current?.readyState === WebSocket.OPEN) {
        socket.current.send(document.hidden ? 'away' : 'ping')
      }
    }
    connect()
    window.addEventListener('keydown', keyDown)
    window.addEventListener('keyup', keyUp)
    window.addEventListener('blur', release)
    document.addEventListener('visibilitychange', visibility)
    const tick = setInterval(() => {
      setNow(performance.now() + offset.current)
      if (input.current !== null && performance.now() >= deadline.current) {
        release()
        setNotice('Time’s up! Press again to rejoin.')
      }
    }, 100)
    const presence = setInterval(() => {
      if (!document.hidden && input.current === null) visibility()
    }, PRESENCE_MS)
    const heartbeat = setInterval(() => {
      if (input.current !== null && socket.current?.readyState === WebSocket.OPEN) {
        socket.current.send('ping')
      }
    }, HEARTBEAT_MS)
    return () => {
      stopped = true
      clearTimeout(retry)
      clearInterval(tick)
      clearInterval(heartbeat)
      clearInterval(presence)
      socket.current?.close()
      window.removeEventListener('keydown', keyDown)
      window.removeEventListener('keyup', keyUp)
      window.removeEventListener('blur', release)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [])

  return {
    room, status, pressed, notice, button, press, release, input,
    obituary: record && record.id === streakId ? record.obituary : undefined,
    elapsed: room?.started ? Math.max(0, now - room.started) : 0,
    remaining: pressed ? Math.max(0, deadline.current - performance.now()) : 0,
  }
}
