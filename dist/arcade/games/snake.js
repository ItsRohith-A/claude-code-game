"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Snake = void 0;
const grid_1 = require("../../game/grid");
const minigame_1 = require("../minigame");
const FOOD = {
    crumb: { points: 10, grow: 1, glyph: "·", ascii: ".", color: "white" },
    small: { points: 25, grow: 1, glyph: "●", ascii: "o", color: "cyan" },
    big: { points: 60, grow: 3, glyph: "◆", ascii: "$", color: "magenta" },
    star: { points: 150, grow: 2, glyph: "★", ascii: "*", color: "yellow" },
};
const STEP = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };
const OPPOSITE = { up: "down", down: "up", left: "right", right: "left" };
const START_LENGTH = 4;
const MIN_LENGTH = 3;
const WALL_S = 12;
const STAR_S = 8;
const GHOST_S = 8;
const RESPAWN_S = 1.2;
const MAX_FOOD = 30;
class Snake extends minigame_1.MiniGame {
    id = "snake";
    title = "SNAKE";
    body = [];
    dir = "right";
    turns = [];
    foods = [];
    walls = [];
    grow = 0;
    ghost = 0;
    eaten = 0;
    moveTimer = 0;
    respawn = 0;
    constructor(ctx) {
        super(ctx);
        this.begin();
    }
    /** Board size in snake cells: each cell is two terminal columns wide, so it looks square. */
    get cols() {
        return Math.max(8, Math.floor(this.width / 2));
    }
    get rows() {
        return Math.max(6, this.height);
    }
    /** Moves per second. */
    get speed() {
        return Math.min(16, 6 + this.stage * 0.7);
    }
    reset() {
        this.foods = [];
        this.walls = [];
        this.ghost = 0;
        this.eaten = 0;
        this.spawnSnake();
        this.dropFood("crumb");
    }
    spawnSnake() {
        const y = Math.floor(this.rows / 2);
        const x = Math.floor(this.cols / 2);
        this.body = [];
        for (let i = 0; i < START_LENGTH; i++)
            this.body.push({ x: x - i, y });
        this.dir = "right";
        this.turns = [];
        this.grow = 0;
        this.moveTimer = 0;
        // Clear walls right in front of a fresh snake.
        this.walls = this.walls.filter((w) => !(w.y === y && w.x > x - START_LENGTH && w.x < x + 6));
    }
    fitted() {
        const inside = (c) => c.x >= 0 && c.y >= 0 && c.x < this.cols && c.y < this.rows;
        this.foods = this.foods.filter(inside);
        this.walls = this.walls.filter(inside);
        if (!this.body.every(inside))
            this.spawnSnake();
    }
    occupied(x, y) {
        return (this.body.some((c) => c.x === x && c.y === y) ||
            this.walls.some((c) => c.x === x && c.y === y) ||
            this.foods.some((c) => c.x === x && c.y === y));
    }
    /** A free cell, kept a little away from the head so nothing lands in your mouth. */
    freeCell() {
        const head = this.body[0];
        for (let i = 0; i < 60; i++) {
            const x = this.randInt(0, this.cols - 1);
            const y = this.randInt(0, this.rows - 1);
            if (this.occupied(x, y))
                continue;
            if (head && Math.abs(head.x - x) + Math.abs(head.y - y) < 3)
                continue;
            return { x, y };
        }
        return null;
    }
    dropFood(kind) {
        if (this.foods.length >= MAX_FOOD)
            return false;
        const cell = this.freeCell();
        if (!cell)
            return false;
        this.foods.push({ ...cell, kind, ttl: kind === "star" ? STAR_S : Infinity });
        return true;
    }
    buildWall(length) {
        const start = this.freeCell();
        if (!start)
            return;
        const horizontal = this.chance(0.5);
        for (let i = 0; i < length; i++) {
            const x = start.x + (horizontal ? i : 0);
            const y = start.y + (horizontal ? 0 : i);
            if (x >= this.cols || y >= this.rows || this.occupied(x, y))
                break;
            this.walls.push({ x, y, ttl: WALL_S });
        }
    }
    cutTail(n) {
        const cut = Math.max(0, Math.min(n, this.body.length - MIN_LENGTH));
        this.body.splice(this.body.length - cut, cut);
        return cut;
    }
    react(event) {
        switch (event.kind) {
            case "bug":
                this.dropFood("big");
                return "big food";
            case "splitter":
                this.dropFood("small");
                this.dropFood("small");
                return "2 food";
            case "scout":
                this.dropFood("small");
                return "food";
            case "probe":
                this.dropFood("star");
                return "a star, hurry";
            case "diver":
                this.buildWall(3);
                return "a wall";
            case "carrier":
                for (let i = 0; i < 5; i++)
                    this.dropFood("small");
                return "a feast";
            case "powerup": {
                const cut = this.cutTail(3);
                this.add(100);
                return cut > 0 ? "tail trimmed +100" : "+100";
            }
            case "damage": {
                const cut = this.cutTail(3);
                this.buildWall(2);
                return cut > 0 ? `lost ${cut} segments` : "a wall";
            }
            case "ally":
                this.ghost = GHOST_S;
                return "ghost mode";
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
        if (command === "up" || command === "down" || command === "left" || command === "right")
            this.turn(command);
    }
    turn(dir) {
        const last = this.turns[this.turns.length - 1] ?? this.dir;
        if (dir === last || dir === OPPOSITE[last])
            return;
        if (this.turns.length < 2)
            this.turns.push(dir);
    }
    aim(x, y) {
        const head = this.body[0];
        if (!head)
            return;
        const cx = Math.floor(x / 2);
        const dx = cx - head.x;
        const dy = y - head.y;
        const horizontal = this.dir === "left" || this.dir === "right";
        if (horizontal && dy !== 0)
            this.turn(dy < 0 ? "up" : "down");
        else if (!horizontal && dx !== 0)
            this.turn(dx < 0 ? "left" : "right");
    }
    update(dt) {
        if (this.ghost > 0)
            this.ghost = Math.max(0, this.ghost - dt);
        for (const w of this.walls)
            w.ttl -= dt;
        this.walls = this.walls.filter((w) => w.ttl > 0);
        for (const f of this.foods)
            f.ttl -= dt;
        this.foods = this.foods.filter((f) => f.ttl > 0);
        // Never an empty board: there is always a crumb to chase.
        if (!this.foods.some((f) => f.kind === "crumb"))
            this.dropFood("crumb");
        if (this.respawn > 0) {
            this.respawn = Math.max(0, this.respawn - dt);
            return;
        }
        this.moveTimer += dt;
        const interval = 1 / this.speed;
        while (this.moveTimer >= interval && this.status === "playing" && this.respawn === 0) {
            this.moveTimer -= interval;
            this.move();
        }
    }
    move() {
        const next = this.turns.shift();
        if (next)
            this.dir = next;
        const head = this.body[0];
        if (!head)
            return;
        const step = STEP[this.dir];
        const to = { x: head.x + step.x, y: head.y + step.y };
        const outside = to.x < 0 || to.y < 0 || to.x >= this.cols || to.y >= this.rows;
        // The tail moves out of the way this step, unless the snake is growing.
        const body = this.grow > 0 ? this.body : this.body.slice(0, -1);
        const bitten = body.some((c) => c.x === to.x && c.y === to.y);
        const walled = this.walls.some((c) => c.x === to.x && c.y === to.y);
        if (outside || ((bitten || walled) && this.ghost === 0)) {
            this.crash();
            return;
        }
        this.body.unshift(to);
        if (this.grow > 0)
            this.grow -= 1;
        else
            this.body.pop();
        const index = this.foods.findIndex((f) => f.x === to.x && f.y === to.y);
        const food = this.foods[index];
        if (food) {
            this.foods.splice(index, 1);
            const spec = FOOD[food.kind];
            this.add(spec.points * (1 + (this.stage - 1) * 0.25));
            this.grow += spec.grow;
            this.eaten += 1;
        }
    }
    crash() {
        this.hurt();
        if (this.status !== "playing")
            return;
        this.toast("OUCH");
        this.spawnSnake();
        this.respawn = RESPAWN_S;
    }
    draw(grid, x0, y0, _theme, ascii) {
        // Walls blink in their last two seconds.
        for (const w of this.walls) {
            if (w.ttl < 2 && Math.floor(this.clock * 6) % 2 === 0)
                continue;
            const g = ascii ? "##" : "▓▓";
            (0, grid_1.putText)(grid, x0 + w.x * 2, y0 + w.y, g, "red");
        }
        for (const f of this.foods) {
            if (f.kind === "star" && f.ttl < 2 && Math.floor(this.clock * 6) % 2 === 0)
                continue;
            const spec = FOOD[f.kind];
            (0, grid_1.put)(grid, x0 + f.x * 2, y0 + f.y, ascii ? spec.ascii : spec.glyph, spec.color);
        }
        const blinking = this.respawn > 0 && Math.floor(this.clock * 8) % 2 === 0;
        if (blinking)
            return;
        const color = this.ghost > 0 ? "cyan" : "green";
        this.body.forEach((c, i) => {
            const g = i === 0 ? (ascii ? "@@" : "██") : ascii ? "[]" : "▓▓";
            (0, grid_1.putText)(grid, x0 + c.x * 2, y0 + c.y, g, i === 0 ? "yellow" : color);
        });
    }
    hudLine() {
        const parts = [`LENGTH ${this.body.length}`, `EATEN ${this.eaten}`, `SPEED ${this.speed.toFixed(1)}`];
        if (this.ghost > 0)
            parts.push(`GHOST ${Math.ceil(this.ghost)}s`);
        return parts.join("   ");
    }
    controls(mouse) {
        return `steer ←↑↓→/WASD${mouse ? "/mouse" : ""}   pause P   games M   quit Q`;
    }
}
exports.Snake = Snake;
