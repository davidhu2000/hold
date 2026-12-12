export const TURN_MS = 60_000
export const HEARTBEAT_MS = 3_000
export const PRESENCE_MS = 15_000
export const MAX_FIGURES = 60

export type Holder = { slot: number; avatar: number }

export type Streak = { id: number; ended: number; duration: number }
export type Obituary = Streak & {
  people: number | null
  countries: number | null
  saves: number | null
  cause: 'release' | 'timeout' | 'disconnect' | null
  yours: number | null
}

export type Snapshot = {
  now: number
  started: number | null
  online: number
  holding: number
  holders: Holder[]
  yourSlot?: number
  contributors: number
  best: number
  recent: Streak[]
}
