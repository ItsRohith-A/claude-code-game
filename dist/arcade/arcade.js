"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Arcade = exports.PICKER_TOP = void 0;
const content_1 = require("../game/content");
const grid_1 = require("../game/grid");
const render_1 = require("../game/render");
const profile_1 = require("../profile");
const registry_1 = require("./registry");
/** The terminal row (0-based) of the first game in the picker. */
exports.PICKER_TOP = 5;
/** Each game takes two rows in the picker: name, then how Claude feeds it. */
const ROW_HEIGHT = 2;
class Arcade {
    cursor = 0;
    current = null;
    quitRequested = false;
    profile;
    width;
    height;
    attached;
    store;
    today;
    rng;
    difficulty;
    stars = [];
    clock = 0;
    triggerHeld = false;
    pointerRow = null;
    constructor(options) {
        this.width = options.width;
        this.height = options.height;
        this.attached = options.attached;
        this.store = options.store;
        this.today = options.today ?? (() => new Date());
        this.rng = options.rng ?? Math.random;
        this.difficulty = options.difficulty;
        this.profile = this.store.load();
        for (let i = 0; i < 60; i++)
            this.stars.push({ x: this.rng() * 160, y: this.rng() * 60, speed: 1 + this.rng() * 5 });
        this.cursor = Math.max(0, registry_1.GAMES.findIndex((g) => g.id === this.profile.lastGame));
        const start = options.startMode ? "toolstorm" : options.startGame;
        if (start && (0, registry_1.gameInfo)(start))
            this.start(start, options.startMode);
    }
    /** The screen the player is on: "picker" or a game id. */
    get screen() {
        return this.current?.id ?? "picker";
    }
    start(id, mode) {
        const info = (0, registry_1.gameInfo)(id);
        if (!info)
            return;
        this.cursor = Math.max(0, registry_1.GAMES.indexOf(info));
        if (this.profile.lastGame !== id)
            this.profile = this.store.update((p) => ({ ...p, lastGame: id }));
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
    toPicker() {
        this.current?.finishRun();
        this.current = null;
        this.profile = this.store.load();
    }
    resize(width, height) {
        this.width = width;
        this.height = height;
        this.current?.resize(width, height);
    }
    score() {
        return this.current?.score() ?? 0;
    }
    // ---------------------------------------------------------------- input ---
    handle(command) {
        if (this.current) {
            this.current.handle(command);
            this.afterGameInput();
            return;
        }
        if (command === "up" || command === "left")
            this.cursor = (this.cursor + registry_1.GAMES.length - 1) % registry_1.GAMES.length;
        else if (command === "down" || command === "right")
            this.cursor = (this.cursor + 1) % registry_1.GAMES.length;
        else if (command === "confirm" || command === "fire") {
            const info = registry_1.GAMES[this.cursor];
            if (info)
                this.start(info.id);
        }
    }
    afterGameInput() {
        const game = this.current;
        if (!game)
            return;
        if (game.quitRequested)
            this.quitRequested = true;
        else if (game.exitRequested)
            this.toPicker();
    }
    point(column, row) {
        if (this.current) {
            this.current.point(column, row);
            return;
        }
        this.pointerRow = null;
        const index = Math.floor((row - 1 - exports.PICKER_TOP) / ROW_HEIGHT);
        if (row - 1 >= exports.PICKER_TOP && index >= 0 && index < registry_1.GAMES.length) {
            this.cursor = index;
            this.pointerRow = index;
        }
    }
    trigger(held) {
        const pressed = held && !this.triggerHeld;
        this.triggerHeld = held;
        if (this.current) {
            this.current.trigger(held);
            this.afterGameInput();
        }
        else if (pressed && this.pointerRow !== null) {
            // Only a click on a game starts it, never the click that focuses the pane.
            this.handle("confirm");
        }
    }
    wheel(down) {
        if (this.current)
            this.current.wheel(down);
        else
            this.handle(down ? "down" : "up");
    }
    ingest(event) {
        this.current?.ingest(event);
    }
    // ------------------------------------------------------------- stepping ---
    step(dt) {
        this.clock += dt;
        for (const s of this.stars) {
            s.y += s.speed * dt;
            if (s.y >= 60) {
                s.y = 0;
                s.x = this.rng() * 160;
            }
        }
        const game = this.current;
        if (!game)
            return;
        game.step(dt);
        this.afterGameInput();
    }
    drainCues() {
        return this.current?.drainCues() ?? [];
    }
    finishRun() {
        this.current?.finishRun();
    }
    // -------------------------------------------------------------- drawing ---
    frame(opts) {
        if (this.current)
            return this.current.frame(opts);
        return this.picker(opts);
    }
    picker(opts) {
        const grid = (0, grid_1.makeGrid)(opts.columns, opts.rows);
        const theme = (0, render_1.themeFor)(opts.ascii);
        for (const s of this.stars)
            (0, grid_1.put)(grid, Math.round(s.x), Math.round(s.y), s.speed > 4 ? "." : theme.star, "dim");
        const title = "T O O L S T O R M   A R C A D E";
        const letters = [...title];
        const tx = Math.max(0, Math.floor((opts.columns - letters.length) / 2));
        letters.forEach((ch, i) => {
            if (ch === " ")
                return;
            const color = content_1.RAINBOW[Math.floor(this.clock * 4 + i * 0.3) % content_1.RAINBOW.length] ?? "cyan";
            (0, grid_1.put)(grid, tx + i, 1, ch, color);
        });
        (0, grid_1.putCentered)(grid, 2, "games fueled by Claude's tool calls", "dim");
        (0, grid_1.putCentered)(grid, 3, this.attached ? `live: session ${opts.sessionLabel}` : "no session attached: games run on their own", this.attached ? "green" : "dim");
        const width = Math.min(opts.columns - 2, 66);
        const left = Math.max(1, Math.floor((opts.columns - width) / 2));
        registry_1.GAMES.forEach((g, i) => {
            const y = exports.PICKER_TOP + i * ROW_HEIGHT;
            const selected = i === this.cursor;
            (0, grid_1.putText)(grid, left, y, selected ? (opts.ascii ? ">" : "▸") : " ", "yellow");
            (0, grid_1.putText)(grid, left + 2, y, opts.ascii ? g.asciiIcon : g.icon, g.color);
            (0, grid_1.putText)(grid, left + 4, y, g.name.padEnd(10), selected ? "yellow" : "white");
            (0, grid_1.putText)(grid, left + 15, y, (0, grid_1.clip)(g.blurb, width - 30), selected ? "white" : "dim");
            const best = g.id === "toolstorm" ? (0, profile_1.bestScore)(this.profile) : (0, profile_1.arcadeBest)(this.profile, g.id);
            if (best > 0)
                (0, grid_1.putText)(grid, left + width - 13, y, `best ${best}`.padStart(13), "cyan");
            (0, grid_1.putText)(grid, left + 15, y + 1, (0, grid_1.clip)(g.feed, width - 17), selected ? "cyan" : "dim");
        });
        const lvl = (0, profile_1.levelFor)(this.profile.xp);
        const y = exports.PICKER_TOP + registry_1.GAMES.length * ROW_HEIGHT + 1;
        if (y < opts.rows - 1) {
            this.drawLevel(grid, left + 2, y, lvl, theme.barFull, theme.barEmpty);
        }
        (0, grid_1.putCentered)(grid, opts.rows - 1, opts.mouse ? "↑/↓ or mouse choose   ENTER/SPACE/click play   Q quit" : "↑/↓ choose   ENTER/SPACE play   Q quit", "dim");
        return (0, grid_1.serialize)(grid, opts.columns, opts.rows);
    }
    drawLevel(grid, x, y, lvl, full, empty) {
        const label = `LVL ${lvl.level}`;
        (0, grid_1.putText)(grid, x, y, label, "cyan");
        const bar = 12;
        const filled = Math.round((lvl.into / lvl.needed) * bar);
        for (let i = 0; i < bar; i++)
            (0, grid_1.put)(grid, x + label.length + 1 + i, y, i < filled ? full : empty, i < filled ? "cyan" : "dim");
        (0, grid_1.putText)(grid, x + label.length + bar + 2, y, `${lvl.into}/${lvl.needed} XP   runs ${this.profile.totals.runs}`, "dim");
    }
    /** What the status line shows. */
    snapshot(sessionId, pid, now = Date.now()) {
        if (this.current)
            return this.current.snapshot(sessionId, pid, now);
        return {
            sessionId,
            score: 0,
            highScore: (0, profile_1.bestScore)(this.profile),
            lives: 0,
            wave: 0,
            combo: 0,
            enemies: 0,
            status: "menu",
            heartbeat: now,
            pid,
            level: (0, profile_1.levelFor)(this.profile.xp).level,
        };
    }
}
exports.Arcade = Arcade;
