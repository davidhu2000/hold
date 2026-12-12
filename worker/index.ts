import { DurableObject } from 'cloudflare:workers'
import { HEARTBEAT_MS, MAX_FIGURES, PRESENCE_MS, TURN_MS, type Holder, type Obituary, type Snapshot } from '../shared'

type Env = { ROOM: DurableObjectNamespace<HoldRoom> }
type Hold = {
  since: number
  saveAt?: number
  avatar: number
  slot?: number
  started: number
  deadline: number
  expires: number
}
type Session = { id: string; country?: string; onlineUntil: number; hold?: Hold }

export default {
  fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname !== '/hold/socket') return new Response('Not found', { status: 404 })
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket', { status: 426 })
    }
    const origin = request.headers.get('Origin')
    if (origin !== 'https://davidhu.io' && origin !== 'https://www.davidhu.io' && origin !== url.origin) {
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
    this.sql.exec(`CREATE TABLE IF NOT EXISTS obituaries (
      streak INTEGER PRIMARY KEY, people INTEGER, countries INTEGER, saves INTEGER, cause TEXT
    )`)
    this.sql.exec(`CREATE TABLE IF NOT EXISTS contributions (
      streak INTEGER, avatar INTEGER, held INTEGER, saves INTEGER, PRIMARY KEY (streak, avatar)
    )`)
    this.sql.exec('CREATE TABLE IF NOT EXISTS locations (country TEXT PRIMARY KEY)')
    this.contributors = this.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM contributors').one().n
    this.best = this.sql.exec<{ n: number }>('SELECT COALESCE(MAX(duration), 0) AS n FROM streaks').one().n
    this.recent = this.sql.exec<Snapshot['recent'][number]>(
      'SELECT rowid AS id, ended, duration FROM streaks ORDER BY rowid DESC LIMIT 5',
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
    const country = typeof request.cf?.country === 'string' ? request.cf.country : undefined
    const session = { id, country, onlineUntil: now + PRESENCE_MS * 3 }
    this.ctx.acceptWebSocket(server)
    this.sessions.set(server, session)
    server.serializeAttachment(session)
    this.broadcast(now)
    return new Response(null, { status: 101, webSocket: client })
  }

  webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    const session = this.sessions.get(socket)
    if (!session) return
    if (typeof message === 'string' && /^obituary:[1-9][0-9]{0,14}$/.test(message)) {
      const id = Number(message.slice(9))
      const [obituary] = this.sql.exec<Obituary>(
        `SELECT s.rowid AS id, s.ended, s.duration, o.people, o.countries, o.saves, o.cause, c.held AS yours
         FROM streaks s LEFT JOIN obituaries o ON s.rowid = o.streak
         LEFT JOIN contributions c ON c.streak = s.rowid AND c.avatar = (SELECT rowid FROM contributors WHERE id = ?)
         WHERE s.rowid = ?`, session.id, id,
      ).toArray()
      socket.send(JSON.stringify({ obituary: obituary ?? null, id }))
      return
    }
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
    // The incoming holder must outlast the other player's final second.
    const deadline = active[0]?.hold.deadline
    const saveAt = active.length === 1 && deadline - now <= 1000 ? deadline : undefined
    if (!active.length) {
      this.sql.exec('DELETE FROM locations')
      this.sql.exec('DELETE FROM contributions WHERE streak = ?', this.nextStreak())
    }
    if (session.country && /^[A-Z]{2}$/.test(session.country) && session.country !== 'XX') {
      this.sql.exec('INSERT OR IGNORE INTO locations VALUES (?)', session.country)
    }
    session.hold = { since: now, saveAt, avatar, started, deadline: now + TURN_MS, expires: now + HEARTBEAT_MS * 3 }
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
    if (hold) {
      this.record(hold, now)
      if (!this.active().length) this.finish(hold.started, now, disconnected ? 'disconnect' : 'release')
    }
    if (hold || disconnected || !session.onlineUntil) this.broadcast(now)
  }

  private expire(now: number) {
    // A delayed alarm must never extend a streak across a gap between holders.
    let last: Hold | undefined
    let changed = false
    for (const [socket, session] of this.sessions) {
      const { hold, onlineUntil } = session
      if (hold && hold.expires <= now) {
        this.record(hold, hold.expires)
        if (!last || hold.expires > last.expires) last = hold
        delete session.hold
        if (socket.readyState === WebSocket.OPEN) socket.send('expired')
      } else if (!onlineUntil || onlineUntil > now) continue
      if (onlineUntil <= now) session.onlineUntil = 0
      socket.serializeAttachment(session)
      changed = true
    }
    if (last && !this.active().length) {
      this.finish(last.started, last.expires, last.expires === last.deadline ? 'timeout' : 'disconnect')
    }
    if (changed) this.broadcast(now)
  }

  private nextStreak() {
    return (this.recent[0]?.id ?? 0) + 1
  }

  private record(hold: Hold, ended: number) {
    this.sql.exec(
      `INSERT INTO contributions VALUES (?, ?, ?, ?)
       ON CONFLICT(streak, avatar) DO UPDATE SET held = held + excluded.held, saves = saves + excluded.saves`,
      this.nextStreak(), hold.avatar, ended - hold.since, Number(hold.saveAt !== undefined && ended >= hold.saveAt),
    )
  }

  private finish(started: number, ended: number, cause: Obituary['cause']) {
    const id = this.nextStreak()
    const duration = ended - started
    this.sql.exec('INSERT INTO streaks (rowid, ended, duration) VALUES (?, ?, ?)', id, ended, duration)
    this.sql.exec(
      `INSERT INTO obituaries SELECT ?, COUNT(*), (SELECT NULLIF(COUNT(*), 0) FROM locations),
       SUM(saves), ? FROM contributions WHERE streak = ?`, id, cause, id,
    )
    this.sql.exec('DELETE FROM contributions WHERE streak <= ?', id - 5)
    this.sql.exec('DELETE FROM locations')
    this.best = Math.max(this.best, duration)
    this.recent = [{ id, ended, duration }, ...this.recent].slice(0, 5)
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
