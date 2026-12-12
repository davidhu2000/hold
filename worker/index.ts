import { DurableObject } from 'cloudflare:workers'
import { HEARTBEAT_MS, MAX_FIGURES, PRESENCE_MS, TURN_MS, type Holder, type Snapshot } from '../shared'

type Env = { ROOM: DurableObjectNamespace<HoldRoom> }
type Hold = { avatar: number; slot?: number; started: number; deadline: number; expires: number }
type Session = { id: string; onlineUntil: number; hold?: Hold }

export default {
  fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname !== '/hold/socket') return new Response('Not found', { status: 404 })
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket', { status: 426 })
    }
    const origin = request.headers.get('Origin')
    if (origin !== 'https://www.davidhu.io' && origin !== url.origin) {
      return new Response('Forbidden', { status: 403 })
    }
    return env.ROOM.getByName('global').fetch(request)
  },
} satisfies ExportedHandler<Env>

export class HoldRoom extends DurableObject {
  private sessions = new Map<WebSocket, Session>()
  private nextAlarm = Infinity
  private sql = this.ctx.storage.sql
  private contributors: number
  private best: number
  private recent: Snapshot['recent']

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    this.sql.exec('CREATE TABLE IF NOT EXISTS contributors (id TEXT PRIMARY KEY)')
    this.sql.exec('CREATE TABLE IF NOT EXISTS streaks (ended INTEGER, duration INTEGER)')
    this.sql.exec('CREATE INDEX IF NOT EXISTS longest ON streaks(duration)')
    this.contributors = this.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM contributors').one().n
    this.best = this.sql.exec<{ n: number }>('SELECT COALESCE(MAX(duration), 0) AS n FROM streaks').one().n
    this.recent = this.sql.exec<Snapshot['recent'][number]>(
      'SELECT ended, duration FROM streaks ORDER BY rowid DESC LIMIT 5',
    ).toArray()
    // WebSocket attachments survive Durable Object hibernation.
    for (const socket of ctx.getWebSockets()) {
      const session: Session = socket.deserializeAttachment()
      if (session) this.sessions.set(socket, session)
    }
    // The alarm itself survives hibernation. Restore its deadline without rescheduling it.
    this.nextAlarm = this.nextDeadline()
  }

  fetch(request: Request) {
    const [client, server] = Object.values(new WebSocketPair())
    const now = Date.now()
    this.expire(now)
    const visitor = new URL(request.url).searchParams.get('visitor') ?? ''
    const id = /^[0-9a-f-]{36}$/.test(visitor) ? visitor : crypto.randomUUID()
    const session = { id, onlineUntil: now + PRESENCE_MS * 3 }
    this.ctx.acceptWebSocket(server)
    this.sessions.set(server, session)
    server.serializeAttachment(session)
    this.broadcast(now)
    return new Response(null, { status: 101, webSocket: client })
  }

  webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    const session = this.sessions.get(socket)
    if (!session) return
    const now = Date.now()
    if (message === 'away' || message === 'release') {
      if (message === 'away') session.onlineUntil = 0
      return this.release(socket, now)
    }
    if (message !== 'ping' && message !== 'hold:' + session.id) return
    if (now >= this.nextAlarm) this.expire(now)
    const returning = !session.onlineUntil
    session.onlineUntil = now + PRESENCE_MS * 3
    if (message === 'ping' || session.hold) {
      if (session.hold) session.hold.expires = Math.min(session.hold.deadline, now + HEARTBEAT_MS * 3)
      socket.serializeAttachment(session)
      if (returning) this.broadcast(now)
      return
    }
    const active = this.active()
    if (active.some(s => s.id === session.id)) {
      socket.send('busy')
      return
    }
    if (this.sql.exec('INSERT OR IGNORE INTO contributors VALUES (?)', session.id).rowsWritten) this.contributors++
    const { avatar } = this.sql.exec<{ avatar: number }>(
      'SELECT rowid AS avatar FROM contributors WHERE id = ?', session.id,
    ).one()
    const started = active[0]?.hold.started ?? now
    session.hold = { avatar, started, deadline: now + TURN_MS, expires: now + HEARTBEAT_MS * 3 }
    socket.serializeAttachment(session)
    this.broadcast(now)
  }

  webSocketClose(socket: WebSocket) {
    this.release(socket, Date.now(), true)
  }

  webSocketError(socket: WebSocket) {
    this.webSocketClose(socket)
  }

  private active() {
    return [...this.sessions.values()].filter((s): s is Session & { hold: Hold } => !!s.hold)
  }

  private nextDeadline() {
    let next = Infinity
    for (const { hold, onlineUntil } of this.sessions.values()) {
      if (onlineUntil) next = Math.min(next, onlineUntil)
      if (hold) next = Math.min(next, hold.expires)
    }
    return next
  }

  private scheduleAlarm() {
    const next = this.nextDeadline()
    if (next < this.nextAlarm) {
      this.nextAlarm = next
      this.ctx.storage.setAlarm(next)
    }
  }

  alarm() {
    this.nextAlarm = Infinity
    this.expire(Date.now())
    this.scheduleAlarm()
  }

  private release(socket: WebSocket, now: number, disconnected = false) {
    this.expire(now)
    const session = this.sessions.get(socket)
    if (!session) return
    const hold = session.hold
    delete session.hold
    if (disconnected) this.sessions.delete(socket)
    else socket.serializeAttachment(session)
    if (hold && !this.active().length) this.finish(hold.started, now)
    if (hold || disconnected || !session.onlineUntil) this.broadcast(now)
  }

  private expire(now: number) {
    // A delayed alarm must never extend a streak across a gap between holders.
    let ended = 0
    let started = 0
    let changed = false
    for (const [socket, session] of this.sessions) {
      const { hold, onlineUntil } = session
      if (hold && hold.expires <= now) {
        started = hold.started
        ended = Math.max(ended, hold.expires)
        delete session.hold
        if (socket.readyState === WebSocket.OPEN) socket.send('expired')
      } else if (!onlineUntil || onlineUntil > now) continue
      if (onlineUntil <= now) session.onlineUntil = 0
      socket.serializeAttachment(session)
      changed = true
    }
    if (ended && !this.active().length) this.finish(started, ended)
    if (changed) this.broadcast(now)
  }

  private finish(started: number, ended: number) {
    const duration = ended - started
    this.sql.exec('INSERT INTO streaks VALUES (?, ?)', ended, duration)
    this.best = Math.max(this.best, duration)
    this.recent = [{ ended, duration }, ...this.recent].slice(0, 5)
  }

  private broadcast(now: number) {
    const active = this.active()
    const used = new Set(active.map(s => s.hold.slot))
    const holders: Holder[] = []
    const online = new Set<string>()
    let slot = 0
    for (const [socket, session] of this.sessions) {
      if (session.onlineUntil > now) online.add(session.id)
      const { hold } = session
      if (!hold) continue
      // Fill vacant spots without moving anyone still holding.
      if (hold.slot === undefined) {
        while (used.has(slot)) slot++
        if (slot >= MAX_FIGURES) continue
        hold.slot = slot++
        socket.serializeAttachment(session)
      }
      holders.push({ slot: hold.slot, avatar: hold.avatar })
    }
    const snapshot: Snapshot = {
      now, started: active[0]?.hold.started ?? null, online: online.size, holding: active.length,
      holders, contributors: this.contributors, best: this.best, recent: this.recent,
    }
    const data = JSON.stringify(snapshot)
    for (const [socket, session] of this.sessions) {
      if (socket.readyState !== WebSocket.OPEN) continue
      const yourSlot = session.hold?.slot
      socket.send(yourSlot === undefined ? data : JSON.stringify({ ...snapshot, yourSlot }))
    }
    this.scheduleAlarm()
  }
}
