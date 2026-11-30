"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MiniGame = void 0;
exports.describe = describe;
const grid_1 = require("../game/grid");
const render_1 = require("../game/render");
const profile_1 = require("../profile");
const PANEL_WIDTH = 28;
const PANEL_MIN_TERMINAL = 76;
const LOG_KEPT = 40;
/** Claude's work that arrives while paused is kept for later, up to this many. */
const QUEUE_LIMIT = 40;
/** A run this short with no score is not worth a line in the profile. */
const MIN_RECORDED_S = 5;
const TOAST_S = 2.5;
class MiniGame {
    quitRequested = false;
    exitRequested = false;
    status = "playing";
    points = 0;
    lives = 3;
    maxLives = 3;
    stage = 1;
    elapsed = 0;
    toolEvents = 0;
    log = [];
    summary = null;
    cues = [];
    width;
    height;
    rng;
    attached;
    profile;
    best = 0;
    clock = 0;
    store;
    recorded = false;
    queued = [];
    toastText = "";
    toastTime = 0;
    triggerHeld = false;
    constructor(ctx) {
        this.width = ctx.width;
        this.height = ctx.height;
        this.rng = ctx.rng;
        this.attached = ctx.attached;
        this.store = ctx.store;
        this.profile = ctx.store.load();
    }
    /** The pointer moved over the field (0-based field cells). */
    aim(_x, _y) { }
    /** The left button went down while playing. */
    click() { }
    /** Called after the field has a new size. */
    fitted() { }
    /** Begin the first run. Subclasses call this at the end of their constructor. */
    begin() {
        this.best = (0, profile_1.arcadeBest)(this.profile, this.id);
        this.reset();
    }
    add(points) {
        this.points += Math.max(0, Math.round(points));
    }
    note(text, color = "dim") {
        this.log.push({ text, color });
        if (this.log.length > LOG_KEPT)
            this.log.splice(0, this.log.length - LOG_KEPT);
    }
    toast(text) {
        this.toastText = text;
        this.toastTime = TOAST_S;
    }
    /** Lose a life; at zero the run is over. */
    hurt() {
        if (this.status === "gameover")
            return;
        this.lives -= 1;
        this.cues.push("hit");
        if (this.lives <= 0)
            this.gameOver();
    }
    heal() {
        if (this.lives < this.maxLives)
            this.lives += 1;
        else
            this.add(500);
    }
    /** Claude finished a turn: the next stage, and a bonus for this one. */
    stageUp() {
        const bonus = 250 * this.stage;
        this.add(bonus);
        this.stage += 1;
        this.toast(`STAGE ${this.stage}  +${bonus}`);
    }
    gameOver() {
        this.status = "gameover";
        this.cues.push("gameover");
        this.finishRun();
    }
    chance(p) {
        return this.rng() < p;
    }
    randInt(lo, hi) {
        return lo + Math.floor(this.rng() * (hi - lo + 1));
    }
    // ------------------------------------------------------ ArcadeGame ---
    score() {
        return this.points;
    }
    restart() {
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
        this.best = (0, profile_1.arcadeBest)(this.profile, this.id);
        this.reset();
    }
    handle(command) {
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
                if (this.status === "gameover")
                    this.restart();
                return;
            case "pause":
                if (this.status === "playing")
                    this.status = "paused";
                else if (this.status === "paused" || this.status === "attention")
                    this.resume();
                return;
            default:
                if (this.status === "playing")
                    this.control(command);
        }
    }
    point(column, row) {
        // Field cell (0, 0) is terminal column 2, row 3 (1-based), past the title
        // row and the border.
        if (this.status === "playing")
            this.aim(column - 2, row - 3);
    }
    trigger(held) {
        const pressed = held && !this.triggerHeld;
        this.triggerHeld = held;
        if (pressed && this.status === "playing")
            this.click();
    }
    wheel(_down) { }
    ingest(event) {
        switch (event.kind) {
            case "session_start":
            case "session_end":
                return;
            case "attention":
                if (this.status === "playing" || this.status === "paused")
                    this.status = "attention";
                this.note("Claude needs you", "yellow");
                return;
            case "resume":
                if (this.status === "attention")
                    this.resume();
                return;
            case "turn_start":
                this.note("you asked Claude to work", "cyan");
                return;
            default:
                break;
        }
        if (this.status === "gameover")
            return;
        this.toolEvents += 1;
        if (this.status !== "playing") {
            if (this.queued.length < QUEUE_LIMIT)
                this.queued.push(event);
            return;
        }
        this.apply(event);
    }
    apply(event) {
        const effect = this.react(event);
        if (effect === null)
            return;
        const source = event.kind === "wave_clear" ? "Claude finished" : describe(event);
        this.note(`${source} -> ${effect}`, event.kind === "damage" ? "red" : event.kind === "powerup" ? "green" : "dim");
    }
    resume() {
        this.status = "playing";
        const queued = this.queued;
        this.queued = [];
        for (const event of queued) {
            if (this.status !== "playing")
                break;
            this.apply(event);
        }
    }
    step(dt) {
        this.clock += dt;
        if (this.toastTime > 0)
            this.toastTime = Math.max(0, this.toastTime - dt);
        if (this.status !== "playing")
            return;
        this.elapsed += dt;
        this.update(dt);
    }
    drainCues() {
        const out = this.cues;
        this.cues = [];
        return out;
    }
    resize(width, height) {
        this.width = width;
        this.height = height;
        this.fitted();
    }
    finishRun() {
        if (this.recorded)
            return;
        this.recorded = true;
        if (this.points === 0 && this.elapsed < MIN_RECORDED_S)
            return;
        const result = {};
        this.profile = this.store.update((p) => {
            result.outcome = (0, profile_1.applyArcadeRun)(p, {
                game: this.id,
                score: this.points,
                stage: this.stage,
                elapsed: this.elapsed,
                toolEvents: this.toolEvents,
            });
            return result.outcome.profile;
        });
        const o = result.outcome;
        if (!o)
            return;
        this.summary = {
            score: this.points,
            stage: this.stage,
            xpGained: o.xpGained,
            levelBefore: o.levelBefore,
            levelAfter: o.levelAfter,
            rank: o.rank,
        };
    }
    snapshot(sessionId, pid, now = Date.now()) {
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
            level: (0, profile_1.levelFor)(this.profile.xp).level,
            maxLives: this.maxLives,
        };
    }
    // ------------------------------------------------------------ drawing ---
    frame(opts) {
        const theme = (0, render_1.themeFor)(opts.ascii);
        const w = this.width;
        const h = this.height;
        const panel = opts.columns >= PANEL_MIN_TERMINAL;
        const grid = (0, grid_1.makeGrid)(Math.max(opts.columns, w + 2), Math.max(opts.rows, h + 6));
        // Title bar.
        const where = this.attached ? `live: ${opts.sessionLabel}` : "standalone (no Claude session attached)";
        (0, grid_1.putText)(grid, 0, 0, this.title, "bold");
        (0, grid_1.putText)(grid, (0, grid_1.textWidth)(this.title) + 1, 0, `│ ${where}`, this.attached ? "green" : "dim");
        const lvl = `LVL ${(0, profile_1.levelFor)(this.profile.xp).level}`;
        (0, grid_1.putText)(grid, Math.max(0, w + 2 - (0, grid_1.textWidth)(lvl)), 0, lvl, "cyan");
        // Border.
        (0, grid_1.put)(grid, 0, 1, theme.tl, "dim");
        (0, grid_1.put)(grid, w + 1, 1, theme.tr, "dim");
        (0, grid_1.put)(grid, 0, h + 2, theme.bl, "dim");
        (0, grid_1.put)(grid, w + 1, h + 2, theme.br, "dim");
        for (let x = 1; x <= w; x++) {
            (0, grid_1.put)(grid, x, 1, theme.hLine, "dim");
            (0, grid_1.put)(grid, x, h + 2, theme.hLine, "dim");
        }
        for (let y = 2; y <= h + 1; y++) {
            (0, grid_1.put)(grid, 0, y, theme.vLine, "dim");
            (0, grid_1.put)(grid, w + 1, y, theme.vLine, "dim");
        }
        this.draw(grid, 1, 2, theme, opts.ascii);
        if (this.toastTime > 0 && this.toastText) {
            (0, grid_1.putCentered)(grid, h + 2, ` ${this.toastText} `, "yellow", 1, w);
        }
        this.drawOverlay(grid, w, h);
        // Claude's work, beside the field.
        if (panel) {
            const px = w + 3;
            (0, grid_1.putText)(grid, px, 1, "CLAUDE'S WORK", "bold");
            const lines = Math.max(1, h);
            const shown = this.log.slice(-lines);
            shown.forEach((line, i) => (0, grid_1.putText)(grid, px, 2 + i, (0, grid_1.clip)(line.text, PANEL_WIDTH), line.color));
            if (shown.length === 0) {
                (0, grid_1.putText)(grid, px, 2, (0, grid_1.clip)(this.attached ? "waiting for Claude..." : "no session: plays on its own", PANEL_WIDTH), "dim");
            }
        }
        // HUD.
        const hearts = theme.heart.repeat(Math.max(0, this.lives)) + theme.emptyHeart.repeat(Math.max(0, this.maxLives - this.lives));
        const best = Math.max(this.best, this.points);
        const hud = `SCORE ${String(this.points).padStart(6, "0")}  BEST ${best}  STAGE ${this.stage}  `;
        (0, grid_1.putText)(grid, 0, h + 3, hud, "white");
        (0, grid_1.putText)(grid, (0, grid_1.textWidth)(hud), h + 3, `LIVES ${hearts}`, "red");
        (0, grid_1.putText)(grid, 0, h + 4, (0, grid_1.clip)(this.hudLine(theme), opts.columns), "cyan");
        (0, grid_1.putText)(grid, 0, h + 5, (0, grid_1.clip)(this.controls(opts.mouse), opts.columns), "dim");
        return (0, grid_1.serialize)(grid, opts.columns, opts.rows);
    }
    drawOverlay(grid, w, h) {
        const mid = 2 + Math.floor(h / 2);
        const box = (lines) => {
            const top = mid - Math.floor(lines.length / 2);
            const width = Math.min(w, Math.max(...lines.map(([t]) => (0, grid_1.textWidth)(t))) + 4);
            const left = 1 + Math.floor((w - width) / 2);
            lines.forEach(([text, color], i) => {
                for (let x = 0; x < width; x++)
                    (0, grid_1.put)(grid, left + x, top + i, " ", "");
                (0, grid_1.putCentered)(grid, top + i, (0, grid_1.clip)(text, width), color, left, width);
            });
        };
        if (this.status === "paused") {
            box([
                ["PAUSED", "yellow"],
                ["", ""],
                ["P resume   M games   Q quit", "white"],
            ]);
        }
        else if (this.status === "attention") {
            box([
                ["CLAUDE NEEDS YOU", "yellow"],
                ["", ""],
                ["answer Claude, then come back", "white"],
                ["P to dismiss", "dim"],
            ]);
        }
        else if (this.status === "gameover") {
            const s = this.summary;
            const lines = [
                ["GAME OVER", "red"],
                ["", ""],
                [`score ${this.points}   stage ${this.stage}`, "white"],
            ];
            if (s && s.rank === 1)
                lines.push(["NEW BEST!", "magenta"]);
            else if (s && s.rank > 0)
                lines.push([`#${s.rank} on the ${this.title} board`, "cyan"]);
            if (s) {
                lines.push([`+${s.xpGained} XP${s.levelAfter > s.levelBefore ? `   LEVEL UP: ${s.levelAfter}` : ""}`, "green"]);
            }
            lines.push(["", ""]);
            lines.push(["R play again   M games   Q quit", "white"]);
            box(lines);
        }
    }
}
exports.MiniGame = MiniGame;
/** Short words for what Claude did, for the work log. */
function describe(event) {
    const tool = event.tool ? event.tool.replace(/^mcp__/, "mcp ").toLowerCase() : event.kind;
    return event.label ? `${tool} ${event.label}` : tool;
}
