/**
 * The data the in-session game passes between its hooks module
 * (register.tsx) and the game itself (band-game.tsx). Types only.
 */

/** What one of Claude's tool calls becomes in the band game. */
export type BandKind =
  | 'bug'
  | 'splitter'
  | 'scout'
  | 'diver'
  | 'probe'
  | 'carrier'
  | 'powerup'
  | 'damage'
  | 'ally'
  | 'supply'
  | 'wave_clear'

/** One event handed to the band game; `seq` only ever grows within a session. */
export type BandEvent = { seq: number; kind: BandKind }

/** A run in progress, kept between turns so the game picks up where it left off. */
export type BandRun = { score: number; lives: number; wave: number }

/** The props the hooks module hands the band game's `Client`. */
export type BandProps = {
  events: BandEvent[]
  best: number
  resume: BandRun | null
}

/** What the band game posts back to the hooks module: the run so far. */
export type BandPost = { type: 'run'; run: BandRun }
