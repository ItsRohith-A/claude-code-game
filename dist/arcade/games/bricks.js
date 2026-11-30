"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Bricks = void 0;
const grid_1 = require("../../game/grid");
const minigame_1 = require("../minigame");
const CAPSULES = {
    wide: { letter: "W", color: "cyan", name: "wide paddle" },
    multi: { letter: "M", color: "magenta", name: "multi-ball" },
    slow: { letter: "S", color: "green", name: "slow ball" },
    life: { letter: "+", color: "red", name: "extra life" },
};
const CAPSULE_TYPES = ["wide", "multi", "slow", "wide", "multi", "slow", "life"];
/** Brick width in columns, gap included. */
const BW = 4;
/** First field row bricks may sit on. */
const TOP = 1;
const PADDLE = 9;
const WIDE_PADDLE = 15;
const WIDE_S = 12;
const SLOW_S = 8;
const FAST_S = 8;
const NET_S = 10;
const CAPSULE_FALL = 7;
const DROP_CHANCE = 0.08;
const AUTO_ROW_S = 30;
const MAX_BALLS = 6;
class Bricks extends minigame_1.MiniGame {
    id = "bricks";
    title = "BRICKS";
    /** rows[i] is field row TOP + i; each entry is a brick's hit points, 0 for none. */
    rows = [];
    balls = [];
    capsules = [];
    paddleX = 0;
    wide = 0;
    slow = 0;
    fast = 0;
    net = 0;
    broken = 0;
    autoRow = AUTO_ROW_S;
    constructor(ctx) {
        super(ctx);
        this.begin();
    }
    get columns() {
        return Math.max(4, Math.floor(this.width / BW));
    }
    get offset() {
        return Math.floor((this.width - this.columns * BW) / 2);
    }
    get paddleY() {
        return this.height - 2;
    }
    get paddleWidth() {
        return this.wide > 0 ? WIDE_PADDLE : PADDLE;
    }
    /** Bricks may stack this deep before the wall reaches the paddle. */
    get maxRows() {
        return Math.max(3, this.paddleY - TOP - 2);
    }
    /** Ball speed in columns per second. */
    get speed() {
        let s = Math.min(34, 18 + (this.stage - 1) * 1.5);
        if (this.slow > 0)
            s *= 0.6;
        if (this.fast > 0)
            s *= 1.35;
        return s;
    }
    reset() {
        this.capsules = [];
        this.wide = this.slow = this.fast = this.net = 0;
        this.broken = 0;
        this.autoRow = AUTO_ROW_S;
        this.layout();
        this.paddleX = Math.floor((this.width - this.paddleWidth) / 2);
        this.balls = [];
        this.serve();
    }
    layout() {
        this.rows = [];
        for (let i = 0; i < 4; i++)
            this.rows.push(new Array(this.columns).fill(i === 0 ? 2 : 1));
    }
    serve() {
        this.balls.push({ x: this.paddleX + this.paddleWidth / 2, y: this.paddleY - 1, dx: 0, dy: -1, stuck: true });
    }
    fitted() {
        const cols = this.columns;
        this.rows = this.rows.map((r) => {
            const row = r.slice(0, cols);
            while (row.length < cols)
                row.push(0);
            return row;
        });
        while (this.rows.length > this.maxRows)
            this.rows.pop();
        this.paddleX = Math.max(0, Math.min(this.width - this.paddleWidth, this.paddleX));
        for (const b of this.balls) {
            b.x = Math.max(0, Math.min(this.width - 0.01, b.x));
            b.y = Math.max(0, Math.min(this.paddleY - 1, b.y));
        }
    }
    bricksLeft() {
        return this.rows.reduce((n, r) => n + r.filter((hp) => hp > 0).length, 0);
    }
    /** Push a new row in from the top; a row pushed past the limit lands on you. */
    pushRow(hp) {
        const row = new Array(this.columns).fill(0).map(() => (this.chance(0.85) ? hp : 0));
        this.rows.unshift(row);
        while (this.rows.length > this.maxRows) {
            const landed = this.rows.pop();
            if (landed?.some((h) => h > 0)) {
                this.note("the wall reached you", "red");
                this.hurt();
            }
        }
    }
    /** One brick in a free slot among the rows already there. */
    addBrick(hp) {
        const free = [];
        const depth = Math.max(1, Math.min(this.rows.length, 6));
        while (this.rows.length < depth)
            this.rows.push(new Array(this.columns).fill(0));
        for (let r = 0; r < depth; r++) {
            this.rows[r]?.forEach((h, c) => {
                if (h === 0)
                    free.push([r, c]);
            });
        }
        const slot = free[Math.floor(this.rng() * free.length)];
        if (slot) {
            const row = this.rows[slot[0]];
            if (row)
                row[slot[1]] = hp;
        }
        else {
            this.pushRow(hp);
        }
    }
    dropCapsule(x, y, type) {
        const t = type ?? CAPSULE_TYPES[Math.floor(this.rng() * CAPSULE_TYPES.length)] ?? "wide";
        this.capsules.push({ x, y, type: t });
    }
    react(event) {
        switch (event.kind) {
            case "bug":
                this.pushRow(1);
                return "a brick row";
            case "splitter":
                this.pushRow(2);
                return "a tough row";
            case "carrier":
                this.pushRow(3);
                return "an armoured row";
            case "scout":
            case "diver":
                this.addBrick(1);
                return "a brick";
            case "probe":
                this.addBrick(3);
                return "an armoured brick";
            case "powerup":
                this.dropCapsule(this.randInt(2, Math.max(2, this.width - 3)), 0);
                return "a power-up";
            case "damage":
                this.fast = FAST_S;
                return "the ball speeds up";
            case "ally":
                this.net = NET_S;
                return "a safety net";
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
            this.movePaddle(this.paddleX - 3);
        else if (command === "right")
            this.movePaddle(this.paddleX + 3);
        else if (command === "fire" || command === "up" || command === "confirm")
            this.launch();
    }
    movePaddle(x) {
        const before = this.paddleX;
        this.paddleX = Math.max(0, Math.min(this.width - this.paddleWidth, x));
        for (const b of this.balls)
            if (b.stuck)
                b.x += this.paddleX - before;
    }
    aim(x) {
        this.movePaddle(Math.round(x - this.paddleWidth / 2));
    }
    click() {
        this.launch();
    }
    launch() {
        for (const b of this.balls) {
            if (!b.stuck)
                continue;
            const angle = (this.rng() - 0.5) * 1.0;
            b.dx = Math.sin(angle);
            b.dy = -Math.cos(angle);
            b.stuck = false;
        }
    }
    update(dt) {
        this.wide = Math.max(0, this.wide - dt);
        this.slow = Math.max(0, this.slow - dt);
        this.fast = Math.max(0, this.fast - dt);
        this.net = Math.max(0, this.net - dt);
        if (this.paddleX + this.paddleWidth > this.width)
            this.movePaddle(this.width - this.paddleWidth);
        // With no Claude feeding it, the wall still creeps down now and then.
        this.autoRow -= dt;
        if (this.autoRow <= 0) {
            this.autoRow = Math.max(12, AUTO_ROW_S - this.stage * 2);
            this.pushRow(1);
        }
        for (const ball of this.balls)
            this.moveBall(ball, dt);
        this.balls = this.balls.filter((b) => b.y < this.height);
        if (this.balls.length === 0 && this.status === "playing") {
            this.hurt();
            if (this.status === "playing") {
                this.toast("BALL LOST");
                this.serve();
            }
        }
        for (const c of this.capsules)
            c.y += CAPSULE_FALL * dt;
        this.capsules = this.capsules.filter((c) => {
            if (c.y >= this.paddleY && c.y < this.paddleY + 1 && c.x >= this.paddleX - 0.5 && c.x < this.paddleX + this.paddleWidth + 0.5) {
                this.catchCapsule(c.type);
                return false;
            }
            return c.y < this.height;
        });
        if (this.bricksLeft() === 0) {
            this.add(1000);
            this.toast("WALL CLEARED +1000");
            this.stageUp();
            this.layout();
        }
    }
    catchCapsule(type) {
        this.add(50);
        this.note(`caught ${CAPSULES[type].name}`, "green");
        switch (type) {
            case "wide":
                this.wide = WIDE_S;
                break;
            case "slow":
                this.slow = SLOW_S;
                break;
            case "life":
                this.heal();
                break;
            case "multi": {
                const source = this.balls.find((b) => !b.stuck) ?? this.balls[0];
                if (!source)
                    break;
                for (const turn of [-0.5, 0.5]) {
                    if (this.balls.length >= MAX_BALLS)
                        break;
                    const angle = Math.atan2(source.dx, -source.dy) + turn;
                    this.balls.push({ x: source.x, y: source.y, dx: Math.sin(angle), dy: -Math.cos(angle), stuck: false });
                }
                break;
            }
        }
    }
    brickAt(x, y) {
        const r = Math.floor(y) - TOP;
        const c = Math.floor((x - this.offset) / BW);
        if (r < 0 || c < 0 || c >= this.columns)
            return null;
        const row = this.rows[r];
        if (!row || (row[c] ?? 0) <= 0)
            return null;
        return [r, c];
    }
    hitBrick([r, c]) {
        const row = this.rows[r];
        if (!row)
            return;
        const hp = (row[c] ?? 0) - 1;
        row[c] = hp;
        this.add(10 * this.stage);
        if (hp <= 0) {
            this.broken += 1;
            this.add(40 * this.stage);
            if (this.chance(DROP_CHANCE))
                this.dropCapsule(this.offset + c * BW + 1, TOP + r);
        }
    }
    moveBall(ball, dt) {
        if (ball.stuck) {
            ball.x = Math.max(0, Math.min(this.width - 0.01, ball.x));
            ball.y = this.paddleY - 1;
            return;
        }
        const mx = ball.dx * this.speed * dt;
        // One column is half a row, so rows move at half the rate.
        const my = ball.dy * this.speed * dt * 0.5;
        const steps = Math.max(1, Math.ceil(Math.max(Math.abs(mx), Math.abs(my)) / 0.4));
        for (let i = 0; i < steps; i++) {
            const sx = (ball.dx * this.speed * dt) / steps;
            const sy = (ball.dy * this.speed * dt * 0.5) / steps;
            let nx = ball.x + sx;
            let ny = ball.y + sy;
            if (nx < 0) {
                nx = -nx;
                ball.dx = Math.abs(ball.dx);
            }
            else if (nx >= this.width) {
                nx = 2 * this.width - nx - 0.02;
                ball.dx = -Math.abs(ball.dx);
            }
            if (ny < 0) {
                ny = -ny;
                ball.dy = Math.abs(ball.dy);
            }
            const sideHit = this.brickAt(nx, ball.y);
            const topHit = this.brickAt(ball.x, ny);
            if (sideHit || topHit) {
                if (sideHit) {
                    this.hitBrick(sideHit);
                    ball.dx = -ball.dx;
                }
                if (topHit && !(sideHit && sideHit[0] === topHit[0] && sideHit[1] === topHit[1]))
                    this.hitBrick(topHit);
                if (topHit)
                    ball.dy = -ball.dy;
                continue;
            }
            const cornerHit = this.brickAt(nx, ny);
            if (cornerHit) {
                this.hitBrick(cornerHit);
                ball.dx = -ball.dx;
                ball.dy = -ball.dy;
                continue;
            }
            // The paddle: where it lands on the paddle sets the angle back up.
            if (ball.dy > 0 && ball.y < this.paddleY && ny >= this.paddleY) {
                const w = this.paddleWidth;
                if (nx >= this.paddleX - 0.5 && nx <= this.paddleX + w + 0.5) {
                    const offset = Math.max(-1, Math.min(1, (nx - (this.paddleX + w / 2)) / (w / 2)));
                    const angle = offset * 1.05;
                    ball.dx = Math.sin(angle);
                    ball.dy = -Math.cos(angle);
                    ny = this.paddleY - 0.01;
                }
            }
            // The safety net, one row under the paddle.
            if (this.net > 0 && ball.dy > 0 && ny >= this.height - 1) {
                ball.dy = -Math.abs(ball.dy);
                ny = this.height - 1.01;
            }
            ball.x = nx;
            ball.y = ny;
        }
    }
    draw(grid, x0, y0, _theme, ascii) {
        const colors = ["", "green", "yellow", "magenta"];
        this.rows.forEach((row, r) => {
            row.forEach((hp, c) => {
                if (hp <= 0)
                    return;
                const g = ascii ? "[#]" : hp >= 3 ? "▓▓▓" : "███";
                (0, grid_1.putText)(grid, x0 + this.offset + c * BW, y0 + TOP + r, g, colors[Math.min(3, hp)] ?? "white");
            });
        });
        // The danger line: a row of bricks past it lands on the paddle.
        for (let x = 0; x < this.width; x += 2)
            (0, grid_1.put)(grid, x0 + x, y0 + TOP + this.maxRows, ascii ? "." : "·", "dim");
        for (const c of this.capsules) {
            const spec = CAPSULES[c.type];
            (0, grid_1.putText)(grid, x0 + Math.round(c.x) - 1, y0 + Math.floor(c.y), `(${spec.letter})`, spec.color);
        }
        const paddle = (ascii ? "=" : "▀").repeat(this.paddleWidth);
        (0, grid_1.putText)(grid, x0 + this.paddleX, y0 + this.paddleY, paddle, this.wide > 0 ? "cyan" : "white");
        if (this.net > 0) {
            for (let x = 0; x < this.width; x++)
                (0, grid_1.put)(grid, x0 + x, y0 + this.height - 1, ascii ? "_" : "▁", "green");
        }
        for (const b of this.balls) {
            (0, grid_1.put)(grid, x0 + Math.floor(b.x), y0 + Math.floor(b.y), ascii ? "o" : "●", this.fast > 0 ? "red" : "yellow");
        }
    }
    hudLine() {
        const parts = [`BRICKS ${this.bricksLeft()}`, `BROKEN ${this.broken}`, `BALLS ${this.balls.length}`];
        if (this.wide > 0)
            parts.push(`WIDE ${Math.ceil(this.wide)}s`);
        if (this.slow > 0)
            parts.push(`SLOW ${Math.ceil(this.slow)}s`);
        if (this.fast > 0)
            parts.push(`FAST ${Math.ceil(this.fast)}s`);
        if (this.net > 0)
            parts.push(`NET ${Math.ceil(this.net)}s`);
        if (this.balls.some((b) => b.stuck))
            parts.push("SPACE to launch");
        return parts.join("   ");
    }
    controls(mouse) {
        return mouse
            ? "move ←/→/mouse   launch SPACE/click   pause P   games M   quit Q"
            : "move ←/→   launch SPACE   pause P   games M   quit Q";
    }
}
exports.Bricks = Bricks;
