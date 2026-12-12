export const TURN_MS = 60_000
export const HEARTBEAT_MS = 3_000

export type Snapshot = {
  now: number
  started: number | null
  online: number
  holding: number
  contributors: number
  best: number
  recent: { ended: number; duration: number }[]
}
