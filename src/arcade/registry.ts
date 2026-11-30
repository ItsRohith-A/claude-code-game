/**
 * Every game in the arcade, in picker order. Adding a game is one entry here
 * and one file under `games/`.
 */
import { App } from "../game/app";
import { Bricks } from "./games/bricks";
import { Runner } from "./games/runner";
import { Snake } from "./games/snake";
import { Stacker } from "./games/stacker";
import type { GameInfo } from "./types";

export const GAMES: GameInfo[] = [
  {
    id: "toolstorm",
    name: "TOOLSTORM",
    blurb: "shooter: bosses, modes, trophies",
    feed: "every tool call is an enemy to shoot",
    icon: "▲",
    asciiIcon: "A",
    color: "green",
    create: (ctx) =>
      new App({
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
    create: (ctx) => new Snake(ctx),
  },
  {
    id: "bricks",
    name: "BRICKS",
    blurb: "brick breaker against a growing wall",
    feed: "every edit pushes down a new row",
    icon: "▀",
    asciiIcon: "=",
    color: "yellow",
    create: (ctx) => new Bricks(ctx),
  },
  {
    id: "stacker",
    name: "STACKER",
    blurb: "falling-block puzzle, clear the lines",
    feed: "Claude deals the next pieces",
    icon: "█",
    asciiIcon: "#",
    color: "cyan",
    create: (ctx) => new Stacker(ctx),
  },
  {
    id: "runner",
    name: "RUNNER",
    blurb: "three-lane dodge, grab the coins",
    feed: "commands drop barriers, reads lay coins",
    icon: "◢",
    asciiIcon: "/",
    color: "red",
    create: (ctx) => new Runner(ctx),
  },
];

export function gameInfo(id: string | undefined): GameInfo | undefined {
  return GAMES.find((g) => g.id === id);
}

export function isGameId(value: unknown): value is string {
  return typeof value === "string" && GAMES.some((g) => g.id === value);
}
