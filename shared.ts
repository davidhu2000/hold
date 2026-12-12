export const TURN_MS = 60_000
export const HEARTBEAT_MS = 3_000
export const PRESENCE_MS = 15_000
export const MAX_FIGURES = 60

export type Holder = { slot: number; avatar: number }

export type Snapshot = {
  now: number
  started: number | null
  online: number
  holding: number
  holders: Holder[]
  yourSlot?: number
  contributors: number
  best: number
  recent: { ended: number; duration: number }[]
}
