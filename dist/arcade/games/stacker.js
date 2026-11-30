"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Stacker = exports.BOARD_COLS = void 0;
exports.pieceCells = pieceCells;
const grid_1 = require("../../game/grid");
const minigame_1 = require("../minigame");
const SHAPES = {
    I: { size: 4, cells: [[0, 1], [1, 1], [2, 1], [3, 1]], color: "cyan" },
    O: { size: 2, cells: [[0, 0], [1, 0], [0, 1], [1, 1]], color: "yellow" },
    T: { size: 3, cells: [[1, 0], [0, 1], [1, 1], [2, 1]], color: "magenta" },
    S: { size: 3, cells: [[1, 0], [2, 0], [0, 1], [1, 1]], color: "green" },
    Z: { size: 3, cells: [[0, 0], [1, 0], [1, 1], [2, 1]], color: "red" },
    J: { size: 3, cells: [[0, 0], [0, 1], [1, 1], [2, 1]], color: "blue" },
    L: { size: 3, cells: [[2, 0], [0, 1], [1, 1], [2, 1]], color: "white" },
};
const ALL = ["I", "O", "T", "S", "Z", "J", "L"];
const LINE_POINTS = [0, 100, 300, 500, 800];
const GARBAGE = "dim";
exports.BOARD_COLS = 10;
const QUEUE_MAX = 5;
const LOCK_S = 0.5;
const SLOW_S = 10;
const LINES_PER_STAGE = 10;
/** The cells of a piece at a rotation, relative to its box. */
function pieceCells(id, rot) {
    const shape = SHAPES[id];
    let cells = shape.cells;
    for (let r = 0; r < ((rot % 4) + 4) % 4; r++) {
        cells = cells.map(([x, y]) => [shape.size - 1 - y, x]);
    }
    return cells;
}
class Stacker extends minigame_1.MiniGame {
    id = "stacker";
    title = "STACKER";
    /** board[y][x] is a colour name, or "" for empty. Row 0 is the top. */
    board = [];
    piece = null;
    /** Pieces Claude's work has dealt, played before the random ones. */
    dealt = [];
    lines = 0;
    slow = 0;
    bag = [];
    nextRandom = "T";
    fall = 0;
    lock = 0;
    constructor(ctx) {
        super(ctx);
        this.maxLives = 1;
        this.lives = 1;
        this.begin();
    }
    get boardRows() {
        return Math.max(10, Math.min(20, this.height - 2));
    }
    /** Seconds per row of fall. */
    get gravity() {
        const g = Math.max(0.08, 0.8 - (this.stage - 1) * 0.07);
        return this.slow > 0 ? g * 2 : g;
    }
    reset() {
        this.board = [];
        for (let y = 0; y < this.boardRows; y++)
            this.board.push(new Array(exports.BOARD_COLS).fill(""));
        this.dealt = [];
        this.bag = [];
        this.lines = 0;
        this.slow = 0;
        this.nextRandom = this.fromBag();
        this.piece = null;
        this.spawn();
    }
    fitted() {
        // The board keeps its rows; a taller or shorter pane adds or drops empty
        // rows at the top so the stack stays on the floor.
        const want = this.boardRows;
        while (this.board.length < want)
            this.board.unshift(new Array(exports.BOARD_COLS).fill(""));
        while (this.board.length > want) {
            const top = this.board[0];
            if (top && top.some((c) => c))
                break;
            this.board.shift();
            if (this.piece)
                this.piece.y -= 1;
        }
        if (this.piece && !this.fits(this.piece.id, this.piece.x, this.piece.y, this.piece.rot))
            this.piece.y = 0;
    }
    fromBag() {
        if (this.bag.length === 0) {
            this.bag = [...ALL];
            for (let i = this.bag.length - 1; i > 0; i--) {
                const j = Math.floor(this.rng() * (i + 1));
                const a = this.bag[i];
                this.bag[i] = this.bag[j];
                this.bag[j] = a;
            }
        }
        return this.bag.pop() ?? "T";
    }
    /** The piece that comes next: Claude's first, then the random one. */
    get next() {
        return this.dealt[0] ?? this.nextRandom;
    }
    spawn() {
        let id;
        if (this.dealt.length > 0)
            id = this.dealt.shift();
        else {
            id = this.nextRandom;
            this.nextRandom = this.fromBag();
        }
        const size = SHAPES[id].size;
        const piece = { id, x: Math.floor((exports.BOARD_COLS - size) / 2), y: 0, rot: 0 };
        this.fall = 0;
        this.lock = 0;
        if (!this.fits(piece.id, piece.x, piece.y, piece.rot)) {
            this.piece = null;
            this.gameOver();
            return;
        }
        this.piece = piece;
    }
    fits(id, x, y, rot) {
        return pieceCells(id, rot).every(([cx, cy]) => {
            const bx = x + cx;
            const by = y + cy;
            if (bx < 0 || bx >= exports.BOARD_COLS || by >= this.board.length)
                return false;
            if (by < 0)
                return true;
            return !this.board[by]?.[bx];
        });
    }
    shift(dx, dy) {
        const p = this.piece;
        if (!p || !this.fits(p.id, p.x + dx, p.y + dy, p.rot))
            return false;
        p.x += dx;
        p.y += dy;
        if (dx !== 0)
            this.lock = 0;
        return true;
    }
    rotate() {
        const p = this.piece;
        if (!p)
            return;
        const rot = (p.rot + 1) % 4;
        // Try in place, then nudged sideways or up, so a piece by a wall still turns.
        for (const [dx, dy] of [[0, 0], [-1, 0], [1, 0], [-2, 0], [2, 0], [0, -1]]) {
            if (this.fits(p.id, p.x + dx, p.y + dy, rot)) {
                p.x += dx;
                p.y += dy;
                p.rot = rot;
                this.lock = 0;
                return;
            }
        }
    }
    hardDrop() {
        let rows = 0;
        while (this.shift(0, 1))
            rows += 1;
        this.add(rows * 2);
        this.settle();
    }
    /** Fix the piece into the board, clear full rows and deal the next one. */
    settle() {
        const p = this.piece;
        if (!p)
            return;
        const color = SHAPES[p.id].color;
        for (const [cx, cy] of pieceCells(p.id, p.rot)) {
            const row = this.board[p.y + cy];
            if (row)
                row[p.x + cx] = color;
        }
        this.piece = null;
        const cleared = this.clearLines();
        if (cleared > 0) {
            this.add((LINE_POINTS[cleared] ?? 800) * this.stage);
            if (cleared >= 4)
                this.toast(`FOUR LINES +${800 * this.stage}`);
        }
        this.spawn();
    }
    clearLines() {
        const kept = this.board.filter((row) => !row.every((c) => c));
        const cleared = this.board.length - kept.length;
        while (kept.length < this.board.length)
            kept.unshift(new Array(exports.BOARD_COLS).fill(""));
        this.board = kept;
        if (cleared > 0) {
            const before = Math.floor(this.lines / LINES_PER_STAGE);
            this.lines += cleared;
            if (Math.floor(this.lines / LINES_PER_STAGE) > before)
                this.stageUp();
        }
        return cleared;
    }
    /** Remove the bottom row outright, scored like a line. */
    clearBottom() {
        const bottom = this.board[this.board.length - 1];
        if (!bottom || !bottom.some((c) => c))
            return false;
        this.board.pop();
        this.board.unshift(new Array(exports.BOARD_COLS).fill(""));
        this.add(LINE_POINTS[1] ?? 100);
        return true;
    }
    /** Push a garbage row with one hole up from the floor. */
    addGarbage() {
        const hole = this.randInt(0, exports.BOARD_COLS - 1);
        const row = new Array(exports.BOARD_COLS).fill(GARBAGE);
        row[hole] = "";
        const top = this.board.shift();
        this.board.push(row);
        if (top?.some((c) => c)) {
            this.gameOver();
            return;
        }
        const p = this.piece;
        if (p && !this.fits(p.id, p.x, p.y, p.rot)) {
            if (this.fits(p.id, p.x, p.y - 1, p.rot))
                p.y -= 1;
            else
                this.gameOver();
        }
    }
    deal(...choices) {
        const id = choices[Math.floor(this.rng() * choices.length)] ?? "T";
        if (this.dealt.length >= QUEUE_MAX)
            return "queue full";
        this.dealt.push(id);
        return `${id} piece`;
    }
    react(event) {
        switch (event.kind) {
            case "scout":
                return this.deal("T");
            case "diver":
                return this.deal("O");
            case "bug":
                return this.deal("S", "Z");
            case "splitter":
                return this.deal("J", "L");
            case "probe":
                return this.deal("I");
            case "carrier":
                this.deal("I");
                this.deal("I");
                return "two I pieces";
            case "powerup":
            case "supply":
                return this.clearBottom() ? "bottom row cleared" : "+0, the floor is clear";
            case "damage":
                this.addGarbage();
                return "a garbage row";
            case "ally":
                this.slow = SLOW_S;
                return "slow fall";
            case "wave_clear":
                this.stageUp();
                return `stage ${this.stage}`;
            default:
                return null;
        }
    }
    control(command) {
        if (!this.piece)
            return;
        switch (command) {
            case "left":
                this.shift(-1, 0);
                break;
            case "right":
                this.shift(1, 0);
                break;
            case "down":
                if (this.shift(0, 1))
                    this.add(1);
                break;
            case "up":
            case "confirm":
                this.rotate();
                break;
            case "fire":
            case "bomb":
                this.hardDrop();
                break;
            default:
                break;
        }
    }
    /** The board's left edge inside the field, in field columns. */
    boardLeft() {
        const total = exports.BOARD_COLS * 2 + 2 + (this.width >= 36 ? 12 : 0);
        return Math.max(0, Math.floor((this.width - total) / 2));
    }
    aim(x) {
        const p = this.piece;
        if (!p)
            return;
        const target = Math.floor((x - this.boardLeft() - 1) / 2);
        const want = Math.max(-2, Math.min(exports.BOARD_COLS, target)) - Math.floor(SHAPES[p.id].size / 2);
        const dir = Math.sign(want - p.x);
        while (p.x !== want && this.shift(dir, 0)) {
            /* slide until there or blocked */
        }
    }
    click() {
        this.rotate();
    }
    update(dt) {
        this.slow = Math.max(0, this.slow - dt);
        const p = this.piece;
        if (!p)
            return;
        if (this.fits(p.id, p.x, p.y + 1, p.rot)) {
            this.lock = 0;
            this.fall += dt;
            while (this.fall >= this.gravity) {
                this.fall -= this.gravity;
                if (!this.shift(0, 1))
                    break;
            }
        }
        else {
            this.lock += dt;
            if (this.lock >= LOCK_S)
                this.settle();
        }
    }
    draw(grid, x0, y0, _theme, ascii) {
        const block = ascii ? "[]" : "██";
        const left = x0 + this.boardLeft();
        const top = y0 + Math.max(0, Math.floor((this.height - this.board.length - 2) / 2));
        const inner = exports.BOARD_COLS * 2;
        // The well.
        for (let y = 0; y <= this.board.length; y++) {
            (0, grid_1.put)(grid, left, top + y, ascii ? "|" : "│", "dim");
            (0, grid_1.put)(grid, left + inner + 1, top + y, ascii ? "|" : "│", "dim");
        }
        for (let x = 0; x < inner; x++)
            (0, grid_1.put)(grid, left + 1 + x, top + this.board.length, ascii ? "-" : "─", "dim");
        (0, grid_1.put)(grid, left, top + this.board.length, ascii ? "+" : "└", "dim");
        (0, grid_1.put)(grid, left + inner + 1, top + this.board.length, ascii ? "+" : "┘", "dim");
        this.board.forEach((row, y) => row.forEach((color, x) => {
            if (color)
                (0, grid_1.putText)(grid, left + 1 + x * 2, top + y, color === GARBAGE ? (ascii ? "::" : "▒▒") : block, color);
        }));
        const p = this.piece;
        if (p) {
            // Where the piece would land.
            let ghost = p.y;
            while (this.fits(p.id, p.x, ghost + 1, p.rot))
                ghost += 1;
            for (const [cx, cy] of pieceCells(p.id, p.rot)) {
                if (ghost + cy >= 0)
                    (0, grid_1.putText)(grid, left + 1 + (p.x + cx) * 2, top + ghost + cy, ascii ? ".." : "░░", "dim");
            }
            for (const [cx, cy] of pieceCells(p.id, p.rot)) {
                if (p.y + cy >= 0)
                    (0, grid_1.putText)(grid, left + 1 + (p.x + cx) * 2, top + p.y + cy, block, SHAPES[p.id].color);
            }
        }
        // NEXT, and the pieces Claude has dealt.
        if (this.width >= 36) {
            const nx = left + inner + 4;
            (0, grid_1.putText)(grid, nx, top, "NEXT", "bold");
            const id = this.next;
            for (const [cx, cy] of pieceCells(id, 0))
                (0, grid_1.putText)(grid, nx + cx * 2, top + 2 + cy, block, SHAPES[id].color);
            (0, grid_1.putText)(grid, nx, top + 7, "DEALT", "bold");
            (0, grid_1.putText)(grid, nx, top + 8, this.dealt.length ? this.dealt.join(" ") : "-", "cyan");
        }
    }
    hudLine() {
        const parts = [`LINES ${this.lines}`, `NEXT ${this.next}`, `DEALT BY CLAUDE ${this.dealt.length ? this.dealt.join("") : "-"}`];
        if (this.slow > 0)
            parts.push(`SLOW ${Math.ceil(this.slow)}s`);
        return parts.join("   ");
    }
    controls(mouse) {
        return mouse
            ? "move ←/→/mouse   rotate ↑/click   soft drop ↓   drop SPACE   pause P   games M"
            : "move ←/→   rotate ↑   soft drop ↓   drop SPACE   pause P   games M   quit Q";
    }
}
exports.Stacker = Stacker;
