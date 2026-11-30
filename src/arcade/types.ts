/**
 * What every game in the arcade looks like from the outside. The game loop in
 * `game/main.ts` only talks to the `Arcade`, and the arcade only talks to games
 * through this interface, so a new game never touches the loop, the hooks or
 * the status line.
 */
import type { GameEvent, GameState } from "../events";
import type { Command, Cue } from "../game/engine";
import type { DifficultyId, ModeId } from "../game/content";
import type { ProfileStore } from "../profile";

export interface FrameOptions {
  columns: number;
  rows: number;
  ascii: boolean;
  mouse: boolean;
  sessionLabel: string;
}

export interface ArcadeGame {
  readonly id: string;
  /** The player asked to close the whole arcade. */
  quitRequested: boolean;
  /** The player asked to go back to the game picker. */
  exitRequested: boolean;
  handle(command: Command): void;
  /** The mouse pointer moved to a 1-based terminal cell. */
  point(column: number, row: number): void;
  /** The left mouse button's state this frame. */
  trigger(held: boolean): void;
  wheel(down: boolean): void;
  /** One of Claude's tool calls, turns or prompts, from the hooks. */
  ingest(event: GameEvent): void;
  step(dt: number): void;
  drainCues(): Cue[];
  frame(opts: FrameOptions): string;
  snapshot(sessionId: string, pid: number, now?: number): GameState;
  /** Save the run in progress into the profile, once. Safe to call any time. */
  finishRun(): void;
  resize(width: number, height: number): void;
  /** Score of the run in progress, or 0. */
  score(): number;
}

/** Everything a game is handed when the picker starts it. */
export interface GameContext {
  width: number;
  height: number;
  attached: boolean;
  store: ProfileStore;
  rng: () => number;
  today: () => Date;
  /** TOOLSTORM only: skip its title menu and start this mode. */
  startMode?: ModeId;
  /** TOOLSTORM only: set and save this difficulty. */
  difficulty?: DifficultyId;
}

/** One row of the game picker. */
export interface GameInfo {
  id: string;
  name: string;
  /** One line on what the game is. */
  blurb: string;
  /** One line on how Claude's work feeds it. */
  feed: string;
  icon: string;
  asciiIcon: string;
  color: string;
  create(ctx: GameContext): ArcadeGame;
}
