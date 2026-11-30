/**
 * The arcade: a game picker in front of every game. The game loop talks only
 * to this class; it shows the picker, or hands each frame, key and Claude event
 * to the game that is running.
 */
import type { GameEvent, GameState } from "../events";
import type { Command, Cue, Star } from "../game/engine";
import { RAINBOW, type DifficultyId, type ModeId } from "../game/content";
import { clip, makeGrid, put, putCentered, putText, serialize, type Grid } from "../game/grid";
import { themeFor } from "../game/render";
import { arcadeBest, bestScore, levelFor, type Profile, type ProfileStore } from "../profile";
import { GAMES, gameInfo } from "./registry";
import type { ArcadeGame, FrameOptions } from "./types";

export interface ArcadeOptions {
  width: number;
  height: number;
  attached: boolean;
  store: ProfileStore;
  /** Skip the picker and start this game. */
  startGame?: string;
  /** TOOLSTORM only: start straight in this mode (implies TOOLSTORM). */
  startMode?: ModeId;
  difficulty?: DifficultyId;
  today?: () => Date;
  rng?: () => number;
}

/** The terminal row (0-based) of the first game in the picker. */
export const PICKER_TOP = 5;
/** Each game takes two rows in the picker: name, then how Claude feeds it. */
const ROW_HEIGHT = 2;

export class Arcade {
  cursor = 0;
  current: ArcadeGame | null = null;
  quitRequested = false;
  profile: Profile;

  private width: number;
  private height: number;
  private readonly attached: boolean;
  private readonly store: ProfileStore;
  private readonly today: () => Date;
  private readonly rng: () => number;
  private readonly difficulty?: DifficultyId;
  private readonly stars: Star[] = [];
  private clock = 0;
  private triggerHeld = false;
  private pointerRow: number | null = null;

  constructor(options: ArcadeOptions) {
    this.width = options.width;
    this.height = options.height;
    this.attached = options.attached;
    this.store = options.store;
    this.today = options.today ?? (() => new Date());
    this.rng = options.rng ?? Math.random;
    this.difficulty = options.difficulty;
    this.profile = this.store.load();
    for (let i = 0; i < 60; i++) this.stars.push({ x: this.rng() * 160, y: this.rng() * 60, speed: 1 + this.rng() * 5 });
    this.cursor = Math.max(0, GAMES.findIndex((g) => g.id === this.profile.lastGame));

    const start = options.startMode ? "toolstorm" : options.startGame;
    if (start && gameInfo(start)) this.start(start, options.startMode);
  }

  /** The screen the player is on: "picker" or a game id. */
  get screen(): string {
    return this.current?.id ?? "picker";
  }

  start(id: string, mode?: ModeId): void {
    const info = gameInfo(id);
    if (!info) return;
    this.cursor = Math.max(0, GAMES.indexOf(info));
    if (this.profile.lastGame !== id) this.profile = this.store.update((p) => ({ ...p, lastGame: id }));
    this.current = info.create({
      width: this.width,
      height: this.height,
      attached: this.attached,
      store: this.store,
      rng: this.rng,
      today: this.today,
      startMode: mode,
      difficulty: this.difficulty,
    });
  }

  /** Close the game in progress, saving its run, and show the picker. */
  toPicker(): void {
    this.current?.finishRun();
    this.current = null;
    this.profile = this.store.load();
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.current?.resize(width, height);
  }

  score(): number {
    return this.current?.score() ?? 0;
  }

  // ---------------------------------------------------------------- input ---

  handle(command: Command): void {
    if (this.current) {
      this.current.handle(command);
      this.afterGameInput();
      return;
    }
    if (command === "up" || command === "left") this.cursor = (this.cursor + GAMES.length - 1) % GAMES.length;
    else if (command === "down" || command === "right") this.cursor = (this.cursor + 1) % GAMES.length;
    else if (command === "confirm" || command === "fire") {
      const info = GAMES[this.cursor];
      if (info) this.start(info.id);
    }
  }

  private afterGameInput(): void {
    const game = this.current;
    if (!game) return;
    if (game.quitRequested) this.quitRequested = true;
    else if (game.exitRequested) this.toPicker();
  }

  point(column: number, row: number): void {
    if (this.current) {
      this.current.point(column, row);
      return;
    }
    this.pointerRow = null;
    const index = Math.floor((row - 1 - PICKER_TOP) / ROW_HEIGHT);
    if (row - 1 >= PICKER_TOP && index >= 0 && index < GAMES.length) {
      this.cursor = index;
      this.pointerRow = index;
    }
  }

  trigger(held: boolean): void {
    const pressed = held && !this.triggerHeld;
    this.triggerHeld = held;
    if (this.current) {
      this.current.trigger(held);
      this.afterGameInput();
    } else if (pressed && this.pointerRow !== null) {
      // Only a click on a game starts it, never the click that focuses the pane.
      this.handle("confirm");
    }
  }

  wheel(down: boolean): void {
    if (this.current) this.current.wheel(down);
    else this.handle(down ? "down" : "up");
  }

  ingest(event: GameEvent): void {
    this.current?.ingest(event);
  }

  // ------------------------------------------------------------- stepping ---

  step(dt: number): void {
    this.clock += dt;
    for (const s of this.stars) {
      s.y += s.speed * dt;
      if (s.y >= 60) {
        s.y = 0;
        s.x = this.rng() * 160;
      }
    }
    const game = this.current;
    if (!game) return;
    game.step(dt);
    this.afterGameInput();
  }

  drainCues(): Cue[] {
    return this.current?.drainCues() ?? [];
  }

  finishRun(): void {
    this.current?.finishRun();
  }

  // -------------------------------------------------------------- drawing ---

  frame(opts: FrameOptions): string {
    if (this.current) return this.current.frame(opts);
    return this.picker(opts);
  }

  private picker(opts: FrameOptions): string {
    const grid = makeGrid(opts.columns, opts.rows);
    const theme = themeFor(opts.ascii);
    for (const s of this.stars) put(grid, Math.round(s.x), Math.round(s.y), s.speed > 4 ? "." : theme.star, "dim");

    const title = "T O O L S T O R M   A R C A D E";
    const letters = [...title];
    const tx = Math.max(0, Math.floor((opts.columns - letters.length) / 2));
    letters.forEach((ch, i) => {
      if (ch === " ") return;
      const color = RAINBOW[Math.floor(this.clock * 4 + i * 0.3) % RAINBOW.length] ?? "cyan";
      put(grid, tx + i, 1, ch, color);
    });
    putCentered(grid, 2, "games fueled by Claude's tool calls", "dim");
    putCentered(
      grid,
      3,
      this.attached ? `live: session ${opts.sessionLabel}` : "no session attached: games run on their own",
      this.attached ? "green" : "dim",
    );

    const width = Math.min(opts.columns - 2, 66);
    const left = Math.max(1, Math.floor((opts.columns - width) / 2));
    GAMES.forEach((g, i) => {
      const y = PICKER_TOP + i * ROW_HEIGHT;
      const selected = i === this.cursor;
      putText(grid, left, y, selected ? (opts.ascii ? ">" : "▸") : " ", "yellow");
      putText(grid, left + 2, y, opts.ascii ? g.asciiIcon : g.icon, g.color);
      putText(grid, left + 4, y, g.name.padEnd(10), selected ? "yellow" : "white");
      putText(grid, left + 15, y, clip(g.blurb, width - 30), selected ? "white" : "dim");
      const best = g.id === "toolstorm" ? bestScore(this.profile) : arcadeBest(this.profile, g.id);
      if (best > 0) putText(grid, left + width - 13, y, `best ${best}`.padStart(13), "cyan");
      putText(grid, left + 15, y + 1, clip(g.feed, width - 17), selected ? "cyan" : "dim");
    });

    const lvl = levelFor(this.profile.xp);
    const y = PICKER_TOP + GAMES.length * ROW_HEIGHT + 1;
    if (y < opts.rows - 1) {
      this.drawLevel(grid, left + 2, y, lvl, theme.barFull, theme.barEmpty);
    }
    putCentered(
      grid,
      opts.rows - 1,
      opts.mouse ? "↑/↓ or mouse choose   ENTER/SPACE/click play   Q quit" : "↑/↓ choose   ENTER/SPACE play   Q quit",
      "dim",
    );
    return serialize(grid, opts.columns, opts.rows);
  }

  private drawLevel(grid: Grid, x: number, y: number, lvl: { level: number; into: number; needed: number }, full: string, empty: string): void {
    const label = `LVL ${lvl.level}`;
    putText(grid, x, y, label, "cyan");
    const bar = 12;
    const filled = Math.round((lvl.into / lvl.needed) * bar);
    for (let i = 0; i < bar; i++) put(grid, x + label.length + 1 + i, y, i < filled ? full : empty, i < filled ? "cyan" : "dim");
    putText(grid, x + label.length + bar + 2, y, `${lvl.into}/${lvl.needed} XP   runs ${this.profile.totals.runs}`, "dim");
  }

  /** What the status line shows. */
  snapshot(sessionId: string, pid: number, now = Date.now()): GameState {
    if (this.current) return this.current.snapshot(sessionId, pid, now);
    return {
      sessionId,
      score: 0,
      highScore: bestScore(this.profile),
      lives: 0,
      wave: 0,
      combo: 0,
      enemies: 0,
      status: "menu",
      heartbeat: now,
      pid,
      level: levelFor(this.profile.xp).level,
    };
  }
}
