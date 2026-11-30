/**
 * The shared half of every arcade game except TOOLSTORM (which predates the
 * arcade and keeps its own screens): run status, pausing when Claude needs
 * you, the log of Claude's work, scoring, the profile, and the frame around
 * the playfield. A game only fills in its rules and draws its field.
 */
import type { GameEvent, GameState } from "../events";
import type { Command, Cue } from "../game/engine";
import { clip, makeGrid, put, putCentered, putText, serialize, textWidth, type Grid } from "../game/grid";
import { themeFor, type Theme } from "../game/render";
import { applyArcadeRun, arcadeBest, levelFor, type Profile, type RunOutcome } from "../profile";
import type { ArcadeGame, FrameOptions, GameContext } from "./types";

export type MiniStatus = "playing" | "paused" | "attention" | "gameover";

export interface LogLine {
  text: string;
  color: string;
}

export interface MiniSummary {
  score: number;
  stage: number;
  xpGained: number;
  levelBefore: number;
  levelAfter: number;
  /** 1-based place on the game's board, or 0. */
  rank: number;
}

const PANEL_WIDTH = 28;
const PANEL_MIN_TERMINAL = 76;
const LOG_KEPT = 40;
/** Claude's work that arrives while paused is kept for later, up to this many. */
const QUEUE_LIMIT = 40;
/** A run this short with no score is not worth a line in the profile. */
const MIN_RECORDED_S = 5;
const TOAST_S = 2.5;

export abstract class MiniGame implements ArcadeGame {
  abstract readonly id: string;
  /** Upper-case name for the title bar and status line. */
  abstract readonly title: string;

  quitRequested = false;
  exitRequested = false;

  status: MiniStatus = "playing";
  points = 0;
  lives = 3;
  maxLives = 3;
  stage = 1;
  elapsed = 0;
  toolEvents = 0;
  log: LogLine[] = [];
  summary: MiniSummary | null = null;
  cues: Cue[] = [];

  protected width: number;
  protected height: number;
  protected readonly rng: () => number;
  protected readonly attached: boolean;
  protected profile: Profile;
  protected best = 0;
  protected clock = 0;
  private readonly store: GameContext["store"];
  private recorded = false;
  private queued: GameEvent[] = [];
  private toastText = "";
  private toastTime = 0;
  private triggerHeld = false;

  constructor(ctx: GameContext) {
    this.width = ctx.width;
    this.height = ctx.height;
    this.rng = ctx.rng;
    this.attached = ctx.attached;
    this.store = ctx.store;
    this.profile = ctx.store.load();
  }

  // ------------------------------------------------------ for the games ---

  /** Set up a fresh run. Called on start and on every restart. */
  protected abstract reset(): void;
  /** Advance the run by `dt` seconds while it is being played. */
  protected abstract update(dt: number): void;
  /** A key or button while playing. */
  protected abstract control(command: Command): void;
  /**
   * One of Claude's events while playing. Returns what it became, for the
   * work log ("food", "a brick row"), or null to leave it out of the log.
   */
  protected abstract react(event: GameEvent): string | null;
  /** Draw the playfield; (x0, y0) is its top-left cell in the grid. */
  protected abstract draw(grid: Grid, x0: number, y0: number, theme: Theme, ascii: boolean): void;
  /** The game's own HUD line under the score. */
  protected abstract hudLine(theme: Theme): string;
  /** The controls line at the bottom of the screen. */
  protected abstract controls(mouse: boolean): string;
  /** The pointer moved over the field (0-based field cells). */
  protected aim(_x: number, _y: number): void {}
  /** The left button went down while playing. */
  protected click(): void {}
  /** Called after the field has a new size. */
  protected fitted(): void {}

  /** Begin the first run. Subclasses call this at the end of their constructor. */
  protected begin(): void {
    this.best = arcadeBest(this.profile, this.id);
    this.reset();
  }

  protected add(points: number): void {
    this.points += Math.max(0, Math.round(points));
  }

  protected note(text: string, color = "dim"): void {
    this.log.push({ text, color });
    if (this.log.length > LOG_KEPT) this.log.splice(0, this.log.length - LOG_KEPT);
  }

  protected toast(text: string): void {
    this.toastText = text;
    this.toastTime = TOAST_S;
  }

  /** Lose a life; at zero the run is over. */
  protected hurt(): void {
    if (this.status === "gameover") return;
    this.lives -= 1;
    this.cues.push("hit");
    if (this.lives <= 0) this.gameOver();
  }

  protected heal(): void {
    if (this.lives < this.maxLives) this.lives += 1;
    else this.add(500);
  }

  /** Claude finished a turn: the next stage, and a bonus for this one. */
  protected stageUp(): void {
    const bonus = 250 * this.stage;
    this.add(bonus);
    this.stage += 1;
    this.toast(`STAGE ${this.stage}  +${bonus}`);
  }

  protected gameOver(): void {
    this.status = "gameover";
    this.cues.push("gameover");
    this.finishRun();
  }

  protected chance(p: number): boolean {
    return this.rng() < p;
  }

  protected randInt(lo: number, hi: number): number {
    return lo + Math.floor(this.rng() * (hi - lo + 1));
  }

  // ------------------------------------------------------ ArcadeGame ---

  score(): number {
    return this.points;
  }

  restart(): void {
    this.finishRun();
    this.status = "playing";
    this.points = 0;
    this.lives = this.maxLives;
    this.stage = 1;
    this.elapsed = 0;
    this.toolEvents = 0;
    this.summary = null;
    this.recorded = false;
    this.queued = [];
    this.toastTime = 0;
    this.best = arcadeBest(this.profile, this.id);
    this.reset();
  }

  handle(command: Command): void {
    switch (command) {
      case "menu":
        if (this.status !== "playing") {
          this.finishRun();
          this.exitRequested = true;
        }
        return;
      case "back":
        if (this.status === "gameover") {
          this.exitRequested = true;
        }
        return;
      case "restart":
        if (this.status === "gameover") this.restart();
        return;
      case "pause":
        if (this.status === "playing") this.status = "paused";
        else if (this.status === "paused" || this.status === "attention") this.resume();
        return;
      default:
        if (this.status === "playing") this.control(command);
    }
  }

  point(column: number, row: number): void {
    // Field cell (0, 0) is terminal column 2, row 3 (1-based), past the title
    // row and the border.
    if (this.status === "playing") this.aim(column - 2, row - 3);
  }

  trigger(held: boolean): void {
    const pressed = held && !this.triggerHeld;
    this.triggerHeld = held;
    if (pressed && this.status === "playing") this.click();
  }

  wheel(_down: boolean): void {}

  ingest(event: GameEvent): void {
    switch (event.kind) {
      case "session_start":
      case "session_end":
        return;
      case "attention":
        if (this.status === "playing" || this.status === "paused") this.status = "attention";
        this.note("Claude needs you", "yellow");
        return;
      case "resume":
        if (this.status === "attention") this.resume();
        return;
      case "turn_start":
        this.note("you asked Claude to work", "cyan");
        return;
      default:
        break;
    }
    if (this.status === "gameover") return;
    this.toolEvents += 1;
    if (this.status !== "playing") {
      if (this.queued.length < QUEUE_LIMIT) this.queued.push(event);
      return;
    }
    this.apply(event);
  }

  private apply(event: GameEvent): void {
    const effect = this.react(event);
    if (effect === null) return;
    const source = event.kind === "wave_clear" ? "Claude finished" : describe(event);
    this.note(`${source} -> ${effect}`, event.kind === "damage" ? "red" : event.kind === "powerup" ? "green" : "dim");
  }

  private resume(): void {
    this.status = "playing";
    const queued = this.queued;
    this.queued = [];
    for (const event of queued) {
      if (this.status !== "playing") break;
      this.apply(event);
    }
  }

  step(dt: number): void {
    this.clock += dt;
    if (this.toastTime > 0) this.toastTime = Math.max(0, this.toastTime - dt);
    if (this.status !== "playing") return;
    this.elapsed += dt;
    this.update(dt);
  }

  drainCues(): Cue[] {
    const out = this.cues;
    this.cues = [];
    return out;
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.fitted();
  }

  finishRun(): void {
    if (this.recorded) return;
    this.recorded = true;
    if (this.points === 0 && this.elapsed < MIN_RECORDED_S) return;
    const result: { outcome?: RunOutcome } = {};
    this.profile = this.store.update((p) => {
      result.outcome = applyArcadeRun(p, {
        game: this.id,
        score: this.points,
        stage: this.stage,
        elapsed: this.elapsed,
        toolEvents: this.toolEvents,
      });
      return result.outcome.profile;
    });
    const o = result.outcome;
    if (!o) return;
    this.summary = {
      score: this.points,
      stage: this.stage,
      xpGained: o.xpGained,
      levelBefore: o.levelBefore,
      levelAfter: o.levelAfter,
      rank: o.rank,
    };
  }

  snapshot(sessionId: string, pid: number, now = Date.now()): GameState {
    return {
      sessionId,
      score: this.points,
      highScore: Math.max(this.best, this.points),
      lives: this.lives,
      wave: this.stage,
      combo: 0,
      enemies: 0,
      status: this.status,
      heartbeat: now,
      pid,
      mode: this.title,
      game: this.title,
      waveLabel: "stage",
      level: levelFor(this.profile.xp).level,
      maxLives: this.maxLives,
    };
  }

  // ------------------------------------------------------------ drawing ---

  frame(opts: FrameOptions): string {
    const theme = themeFor(opts.ascii);
    const w = this.width;
    const h = this.height;
    const panel = opts.columns >= PANEL_MIN_TERMINAL;
    const grid = makeGrid(Math.max(opts.columns, w + 2), Math.max(opts.rows, h + 6));

    // Title bar.
    const where = this.attached ? `live: ${opts.sessionLabel}` : "standalone (no Claude session attached)";
    putText(grid, 0, 0, this.title, "bold");
    putText(grid, textWidth(this.title) + 1, 0, `│ ${where}`, this.attached ? "green" : "dim");
    const lvl = `LVL ${levelFor(this.profile.xp).level}`;
    putText(grid, Math.max(0, w + 2 - textWidth(lvl)), 0, lvl, "cyan");

    // Border.
    put(grid, 0, 1, theme.tl, "dim");
    put(grid, w + 1, 1, theme.tr, "dim");
    put(grid, 0, h + 2, theme.bl, "dim");
    put(grid, w + 1, h + 2, theme.br, "dim");
    for (let x = 1; x <= w; x++) {
      put(grid, x, 1, theme.hLine, "dim");
      put(grid, x, h + 2, theme.hLine, "dim");
    }
    for (let y = 2; y <= h + 1; y++) {
      put(grid, 0, y, theme.vLine, "dim");
      put(grid, w + 1, y, theme.vLine, "dim");
    }

    this.draw(grid, 1, 2, theme, opts.ascii);

    if (this.toastTime > 0 && this.toastText) {
      putCentered(grid, h + 2, ` ${this.toastText} `, "yellow", 1, w);
    }

    this.drawOverlay(grid, w, h);

    // Claude's work, beside the field.
    if (panel) {
      const px = w + 3;
      putText(grid, px, 1, "CLAUDE'S WORK", "bold");
      const lines = Math.max(1, h);
      const shown = this.log.slice(-lines);
      shown.forEach((line, i) => putText(grid, px, 2 + i, clip(line.text, PANEL_WIDTH), line.color));
      if (shown.length === 0) {
        putText(grid, px, 2, clip(this.attached ? "waiting for Claude..." : "no session: plays on its own", PANEL_WIDTH), "dim");
      }
    }

    // HUD.
    const hearts = theme.heart.repeat(Math.max(0, this.lives)) + theme.emptyHeart.repeat(Math.max(0, this.maxLives - this.lives));
    const best = Math.max(this.best, this.points);
    const hud = `SCORE ${String(this.points).padStart(6, "0")}  BEST ${best}  STAGE ${this.stage}  `;
    putText(grid, 0, h + 3, hud, "white");
    putText(grid, textWidth(hud), h + 3, `LIVES ${hearts}`, "red");
    putText(grid, 0, h + 4, clip(this.hudLine(theme), opts.columns), "cyan");
    putText(grid, 0, h + 5, clip(this.controls(opts.mouse), opts.columns), "dim");

    return serialize(grid, opts.columns, opts.rows);
  }

  private drawOverlay(grid: Grid, w: number, h: number): void {
    const mid = 2 + Math.floor(h / 2);
    const box = (lines: Array<[string, string]>): void => {
      const top = mid - Math.floor(lines.length / 2);
      const width = Math.min(w, Math.max(...lines.map(([t]) => textWidth(t))) + 4);
      const left = 1 + Math.floor((w - width) / 2);
      lines.forEach(([text, color], i) => {
        for (let x = 0; x < width; x++) put(grid, left + x, top + i, " ", "");
        putCentered(grid, top + i, clip(text, width), color, left, width);
      });
    };
    if (this.status === "paused") {
      box([
        ["PAUSED", "yellow"],
        ["", ""],
        ["P resume   M games   Q quit", "white"],
      ]);
    } else if (this.status === "attention") {
      box([
        ["CLAUDE NEEDS YOU", "yellow"],
        ["", ""],
        ["answer Claude, then come back", "white"],
        ["P to dismiss", "dim"],
      ]);
    } else if (this.status === "gameover") {
      const s = this.summary;
      const lines: Array<[string, string]> = [
        ["GAME OVER", "red"],
        ["", ""],
        [`score ${this.points}   stage ${this.stage}`, "white"],
      ];
      if (s && s.rank === 1) lines.push(["NEW BEST!", "magenta"]);
      else if (s && s.rank > 0) lines.push([`#${s.rank} on the ${this.title} board`, "cyan"]);
      if (s) {
        lines.push([`+${s.xpGained} XP${s.levelAfter > s.levelBefore ? `   LEVEL UP: ${s.levelAfter}` : ""}`, "green"]);
      }
      lines.push(["", ""]);
      lines.push(["R play again   M games   Q quit", "white"]);
      box(lines);
    }
  }
}

/** Short words for what Claude did, for the work log. */
export function describe(event: GameEvent): string {
  const tool = event.tool ? event.tool.replace(/^mcp__/, "mcp ").toLowerCase() : event.kind;
  return event.label ? `${tool} ${event.label}` : tool;
}
