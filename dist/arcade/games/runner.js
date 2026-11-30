"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Runner = void 0;
const grid_1 = require("../../game/grid");
const minigame_1 = require("../minigame");
const LANES = 3;
const SHIELD_S = 10;
const INVULN_S = 1.5;
const DRIFT_S = 0.9;
/** Rows above the screen that queued spawns may stack into. */
const QUEUE_DEPTH = 45;
class Runner extends minigame_1.MiniGame {
    id = "runner";
    title = "RUNNER";
    lane = 1;
    things = [];
    shield = 0;
    invuln = 0;
    coins = 0;
    distance = 0;
    spawnTimer = 1.5;
    coinTimer = 4;
    travelled = 0;
    constructor(ctx) {
        super(ctx);
        this.begin();
    }
    get laneWidth() {
        return Math.max(6, Math.min(12, Math.floor(this.width / LANES)));
    }
    get roadLeft() {
        return Math.max(0, Math.floor((this.width - this.laneWidth * LANES) / 2));
    }
    get playerY() {
        return this.height - 2;
    }
    /** Rows per second. */
    get speed() {
        return Math.min(32, 9 + (this.stage - 1) * 1.2 + this.distance / 400);
    }
    reset() {
        this.lane = 1;
        this.things = [];
        this.shield = 0;
        this.invuln = 0;
        this.coins = 0;
        this.distance = 0;
        this.travelled = 0;
        this.spawnTimer = 1.5;
        this.coinTimer = 4;
    }
    /** Where a new thing enters: above the screen, behind anything already queued. */
    entryY() {
        const top = Math.min(0, ...this.things.map((t) => t.y));
        const y = Math.min(-1, top - 3);
        return y < -QUEUE_DEPTH ? null : y;
    }
    /** Lanes with a barrier near `y`, so a spawn never walls off the whole road. */
    blockedNear(y) {
        const out = new Set();
        for (const t of this.things) {
            if ((t.type === "barrier" || t.type === "drifter") && Math.abs(t.y - y) < 3)
                out.add(t.lane);
        }
        return out;
    }
    spawn(type, lane, y) {
        const at = y ?? this.entryY();
        if (at === null)
            return false;
        let l = lane ?? this.randInt(0, LANES - 1);
        if (type === "barrier" || type === "drifter") {
            const blocked = this.blockedNear(at);
            if (blocked.size >= LANES - 1 && !blocked.has(l))
                return false;
            if (blocked.has(l)) {
                const free = [0, 1, 2].filter((x) => !blocked.has(x));
                if (free.length <= 1)
                    return false;
                l = free[this.randInt(0, free.length - 1)] ?? l;
            }
        }
        this.things.push({ type, lane: l, y: at, drift: DRIFT_S, done: false });
        return true;
    }
    coinTrail(lane, length = 3) {
        const start = this.entryY();
        if (start === null)
            return;
        const l = lane ?? this.randInt(0, LANES - 1);
        for (let i = 0; i < length; i++)
            this.things.push({ type: "coin", lane: l, y: start - i * 2, drift: 0, done: false });
    }
    react(event) {
        switch (event.kind) {
            case "bug":
            case "diver":
                return this.spawn("barrier") ? "a barrier" : "the road was full";
            case "splitter": {
                const y = this.entryY();
                if (y === null)
                    return "the road was full";
                const first = this.randInt(0, LANES - 1);
                this.spawn("barrier", first, y);
                this.spawn("barrier", (first + 1 + this.randInt(0, 1)) % LANES, y);
                return "a double barrier";
            }
            case "scout":
                this.coinTrail();
                return "coins";
            case "probe":
                return this.spawn("drifter") ? "a drifting barrier" : "the road was full";
            case "carrier":
                for (let l = 0; l < LANES; l++)
                    this.coinTrail(l, 4);
                return "a coin rain";
            case "powerup":
                this.spawn("shield");
                return "a shield pickup";
            case "ally":
                this.shield = SHIELD_S;
                return "a shield";
            case "damage":
                this.crash();
                return "you take a hit";
            case "supply":
                this.heal();
                return "+1 life";
            case "wave_clear":
                this.stageUp();
                return `stage ${this.stage}`;
            default:
                return null;
        }
    }
    control(command) {
        if (command === "left")
            this.lane = Math.max(0, this.lane - 1);
        else if (command === "right")
            this.lane = Math.min(LANES - 1, this.lane + 1);
    }
    aim(x) {
        const lane = Math.floor((x - this.roadLeft) / this.laneWidth);
        this.lane = Math.max(0, Math.min(LANES - 1, lane));
    }
    crash() {
        if (this.invuln > 0)
            return;
        this.hurt();
        this.invuln = INVULN_S;
        if (this.status === "playing")
            this.toast("CRASH");
    }
    update(dt) {
        this.shield = Math.max(0, this.shield - dt);
        this.invuln = Math.max(0, this.invuln - dt);
        const rows = this.speed * dt;
        this.distance += rows;
        this.travelled += rows;
        // A point for every row of road.
        while (this.travelled >= 1) {
            this.travelled -= 1;
            this.add(1);
        }
        // The road has traffic of its own, so it is never empty without Claude.
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0) {
            this.spawnTimer = Math.max(0.5, 1.6 - (this.stage - 1) * 0.1) * (0.7 + this.rng() * 0.6);
            this.spawn("barrier", undefined, -1);
        }
        this.coinTimer -= dt;
        if (this.coinTimer <= 0) {
            this.coinTimer = 3 + this.rng() * 4;
            this.coinTrail();
        }
        const py = this.playerY;
        for (const t of this.things) {
            const before = t.y;
            t.y += rows;
            if (t.type === "drifter" && t.y > 0) {
                t.drift -= dt;
                if (t.drift <= 0) {
                    t.drift = DRIFT_S;
                    t.lane = Math.max(0, Math.min(LANES - 1, t.lane + (this.chance(0.5) ? -1 : 1)));
                }
            }
            // Fast scrolling can skip a row in one frame, so test the crossing.
            if (!t.done && t.lane === this.lane && before < py + 1 && t.y >= py)
                this.touch(t);
        }
        this.things = this.things.filter((t) => !t.done && t.y < this.height + 1);
    }
    touch(t) {
        t.done = true;
        switch (t.type) {
            case "coin":
                this.coins += 1;
                this.add(25 * this.stage);
                break;
            case "shield":
                this.shield = SHIELD_S;
                this.note("picked up a shield", "green");
                break;
            default:
                if (this.shield > 0) {
                    this.add(50);
                    this.toast("SMASH +50");
                }
                else {
                    this.crash();
                }
        }
    }
    draw(grid, x0, y0, _theme, ascii) {
        const lw = this.laneWidth;
        const left = x0 + this.roadLeft;
        const scroll = Math.floor(this.distance);
        for (let y = 0; y < this.height; y++) {
            (0, grid_1.put)(grid, left - 1, y0 + y, ascii ? "|" : "▌", "dim");
            (0, grid_1.put)(grid, left + lw * LANES, y0 + y, ascii ? "|" : "▐", "dim");
            if ((y - scroll) % 3 === 0) {
                for (let l = 1; l < LANES; l++)
                    (0, grid_1.put)(grid, left + l * lw, y0 + y, ascii ? ":" : "╎", "dim");
            }
        }
        for (const t of this.things) {
            const y = Math.floor(t.y);
            if (y < 0 || y >= this.height)
                continue;
            const lx = left + t.lane * lw;
            switch (t.type) {
                case "coin":
                    (0, grid_1.put)(grid, lx + Math.floor(lw / 2), y0 + y, ascii ? "o" : "◎", "yellow");
                    break;
                case "shield":
                    (0, grid_1.putText)(grid, lx + Math.floor(lw / 2) - 1, y0 + y, "(S)", "cyan");
                    break;
                default: {
                    const g = (ascii ? "#" : "█").repeat(Math.max(1, lw - 2));
                    (0, grid_1.putText)(grid, lx + 1, y0 + y, g, t.type === "drifter" ? "magenta" : "red");
                }
            }
        }
        const blink = this.invuln > 0 && Math.floor(this.clock * 10) % 2 === 0;
        if (!blink) {
            const car = ascii ? "/#\\" : "◢█◣";
            const color = this.shield > 0 ? "cyan" : "green";
            (0, grid_1.putText)(grid, left + this.lane * lw + Math.floor(lw / 2) - 1, y0 + this.playerY, car, color);
            if (this.shield > 0)
                (0, grid_1.putText)(grid, left + this.lane * lw + Math.floor(lw / 2) - 2, y0 + this.playerY + 1, ascii ? "(___)" : "╰───╯", "cyan");
        }
    }
    hudLine() {
        const parts = [`DISTANCE ${Math.floor(this.distance)}`, `COINS ${this.coins}`, `SPEED ${Math.round(this.speed)}`];
        if (this.shield > 0)
            parts.push(`SHIELD ${Math.ceil(this.shield)}s`);
        return parts.join("   ");
    }
    controls(mouse) {
        return `change lane ←/→${mouse ? "/mouse" : ""}   pause P   games M   quit Q`;
    }
}
exports.Runner = Runner;
