import { DurableObject } from 'cloudflare:workers'
import { HEARTBEAT_MS, TURN_MS, type Snapshot } from '../shared'

type Env = { ROOM: DurableObjectNamespace<HoldRoom> }
type Hold = { id: string; started: number; deadline: number; expires: number }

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
  private holds = new Map<WebSocket, Hold>()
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
      const hold = socket.deserializeAttachment()
      if (hold) this.holds.set(socket, hold)
    }
  }

  fetch() {
    const [client, server] = Object.values(new WebSocketPair())
    const now = Date.now()
    this.expire(now)
    this.ctx.acceptWebSocket(server)
    server.send(this.snapshot(now))
    return new Response(null, { status: 101, webSocket: client })
  }

  webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    const now = Date.now()
    this.expire(now)
    const hold = this.holds.get(socket)
    if (message === 'release') return this.release(socket, now)
    if (message === 'ping' && hold) {
      hold.expires = Math.min(hold.deadline, now + HEARTBEAT_MS * 3)
      socket.serializeAttachment(hold)
      return
    }
    if (hold || typeof message !== 'string' || !/^hold:[0-9a-f-]{36}$/.test(message)) return
    const id = message.slice(5)
    if ([...this.holds.values()].some(h => h.id === id)) {
      socket.send('busy')
      return
    }
    const started = this.currentStart() ?? now
    const next = { id, started, deadline: now + TURN_MS, expires: now + HEARTBEAT_MS * 3 }
    if (this.sql.exec('INSERT OR IGNORE INTO contributors VALUES (?)', id).rowsWritten) this.contributors++
    this.holds.set(socket, next)
    socket.serializeAttachment(next)
    if (this.holds.size === 1) this.ctx.storage.setAlarm(next.expires)
    this.broadcast(now)
  }

  webSocketClose(socket: WebSocket) {
    this.release(socket, Date.now())
  }

  webSocketError(socket: WebSocket) {
    this.release(socket, Date.now())
  }

  alarm() {
    this.expire(Date.now())
    if (this.holds.size) {
      this.ctx.storage.setAlarm(Math.min(...[...this.holds.values()].map(h => h.expires)))
    }
  }

  private currentStart(): number | null {
    return this.holds.values().next().value?.started ?? null
  }

  private release(socket: WebSocket, now: number) {
    this.expire(now)
    const hold = this.holds.get(socket)
    if (!hold) return
    this.holds.delete(socket)
    socket.serializeAttachment(null)
    if (!this.holds.size) this.finish(hold.started, now)
    this.broadcast(now)
  }

  private expire(now: number) {
    // A delayed alarm must never extend a streak across a gap between holders.
    const started = this.currentStart()
    if (started === null) return
    let ended = 0
    for (const [socket, hold] of this.holds) {
      if (hold.expires > now) continue
      ended = Math.max(ended, hold.expires)
      this.holds.delete(socket)
      socket.serializeAttachment(null)
      if (socket.readyState === WebSocket.OPEN) socket.send('expired')
    }
    if (!ended) return
    if (!this.holds.size) this.finish(started, ended)
    this.broadcast(now)
  }

  private finish(started: number, ended: number) {
    const duration = ended - started
    this.sql.exec('INSERT INTO streaks VALUES (?, ?)', ended, duration)
    this.best = Math.max(this.best, duration)
    this.recent = [{ ended, duration }, ...this.recent].slice(0, 5)
  }

  private snapshot(now: number) {
    return JSON.stringify({
      now, started: this.currentStart(), holding: this.holds.size,
      contributors: this.contributors, best: this.best, recent: this.recent,
    } satisfies Snapshot)
  }

  private broadcast(now: number) {
    const data = this.snapshot(now)
    for (const socket of this.ctx.getWebSockets()) {
      if (socket.readyState === WebSocket.OPEN) socket.send(data)
    }
  }
}
