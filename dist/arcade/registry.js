"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GAMES = void 0;
exports.gameInfo = gameInfo;
exports.isGameId = isGameId;
/**
 * Every game in the arcade, in picker order. Adding a game is one entry here
 * and one file under `games/`.
 */
const app_1 = require("../game/app");
const bricks_1 = require("./games/bricks");
const runner_1 = require("./games/runner");
const snake_1 = require("./games/snake");
const stacker_1 = require("./games/stacker");
exports.GAMES = [
    {
        id: "toolstorm",
        name: "TOOLSTORM",
        blurb: "shooter: bosses, modes, trophies",
        feed: "every tool call is an enemy to shoot",
        icon: "▲",
        asciiIcon: "A",
        color: "green",
        create: (ctx) => new app_1.App({
            width: ctx.width,
            height: ctx.height,
            attached: ctx.attached,
            store: ctx.store,
            rng: ctx.rng,
            today: ctx.today,
            startMode: ctx.startMode,
            difficulty: ctx.difficulty,
            inArcade: true,
        }),
    },
    {
        id: "snake",
        name: "SNAKE",
        blurb: "eat, grow, don't bite yourself",
        feed: "Claude's tool calls drop the food",
        icon: "◆",
        asciiIcon: "$",
        color: "magenta",
        create: (ctx) => new snake_1.Snake(ctx),
    },
    {
        id: "bricks",
        name: "BRICKS",
        blurb: "brick breaker against a growing wall",
        feed: "every edit pushes down a new row",
        icon: "▀",
        asciiIcon: "=",
        color: "yellow",
        create: (ctx) => new bricks_1.Bricks(ctx),
    },
    {
        id: "stacker",
        name: "STACKER",
        blurb: "falling-block puzzle, clear the lines",
        feed: "Claude deals the next pieces",
        icon: "█",
        asciiIcon: "#",
        color: "cyan",
        create: (ctx) => new stacker_1.Stacker(ctx),
    },
    {
        id: "runner",
        name: "RUNNER",
        blurb: "three-lane dodge, grab the coins",
        feed: "commands drop barriers, reads lay coins",
        icon: "◢",
        asciiIcon: "/",
        color: "red",
        create: (ctx) => new runner_1.Runner(ctx),
    },
];
function gameInfo(id) {
    return exports.GAMES.find((g) => g.id === id);
}
function isGameId(value) {
    return typeof value === "string" && exports.GAMES.some((g) => g.id === value);
}
