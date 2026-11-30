/**
 * TOOLSTORM's in-session game: the band above the prompt shows a small
 * side-scrolling version of the shooter while Claude works, fed by the same
 * tool calls as the full game in its own pane.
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
export type BandEvent = { seq: number; kind: BandKind; label: string }

/** A run in progress, kept between turns so the game picks up where it left off. */
export type BandRun = { score: number; lives: number; wave: number }

/** The props the hooks module hands the band game's `Client`. */
export type BandProps = {
  events: BandEvent[]
  best: number
  resume: BandRun | null
}

/** What the band game posts back to the hooks module. */
export type BandPost = { type: 'run'; run: BandRun } | { type: 'full' }

declare module 'claude-code' {
  interface PluginState {
    toolstorm: {
      events: BandEvent[]
      hidden: boolean
      needsYou: boolean
    }
  }
}
