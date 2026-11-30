"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { Arcade } = require("../dist/arcade/arcade");
const { GAMES } = require("../dist/arcade/registry");
const { Snake } = require("../dist/arcade/games/snake");
const { Bricks } = require("../dist/arcade/games/bricks");
const { Stacker, pieceCells } = require("../dist/arcade/games/stacker");
const { Runner } = require("../dist/arcade/games/runner");
const { memoryProfileStore, emptyProfile, normalizeProfile, applyArcadeRun } = require("../dist/profile");
const { seededRng } = require("../dist/game/content");

const at = 1_000_000;
const KINDS = ["bug", "splitter", "scout", "diver", "probe", "carrier", "powerup", "damage", "ally", "supply", "wave_clear"];
const COMMANDS = ["left", "right", "up", "down", "fire", "confirm"];

function ctx(over = {}) {
  return {
    width: 40,
    height: 20,
    attached: true,
    store: memoryProfileStore(),
    rng: seededRng(11),
    today: () => new Date("2026-12-01T10:00:00Z"),
    ...over,
  };
}

const frameOpts = (columns, rows) => ({ columns, rows, ascii: false, mouse: true, sessionLabel: "abcd1234" });

test("the picker lists every game and starts the chosen one", () => {
  const arcade = new Arcade({ width: 40, height: 20, attached: false, store: memoryProfileStore(), rng: seededRng(1) });
  assert.equal(arcade.screen, "picker");
  assert.match(arcade.frame(frameOpts(90, 30)), /SNAKE/);
  arcade.handle("down");
  arcade.handle("confirm");
  assert.equal(arcade.screen, GAMES[1].id);
  assert.equal(arcade.profile.lastGame, GAMES[1].id);
});

test("M from a paused game goes back to the picker and saves the run", () => {
  const store = memoryProfileStore();
  const arcade = new Arcade({ width: 40, height: 20, attached: true, store, rng: seededRng(2), startGame: "runner" });
  for (let i = 0; i < 200; i++) arcade.step(0.05);
  arcade.handle("pause");
  arcade.handle("menu");
  assert.equal(arcade.screen, "picker");
  assert.ok(store.load().arcade.runner.length === 1);
});

test("TOOLSTORM's menu goes back to the picker inside the arcade", () => {
  const arcade = new Arcade({ width: 40, height: 20, attached: false, store: memoryProfileStore(), rng: seededRng(3), startGame: "toolstorm" });
  assert.equal(arcade.screen, "toolstorm");
  arcade.handle("menu");
  assert.equal(arcade.screen, "picker");
  assert.equal(arcade.quitRequested, false);
});

test("a TOOLSTORM mode on the command line skips the picker", () => {
  const arcade = new Arcade({ width: 40, height: 20, attached: false, store: memoryProfileStore(), rng: seededRng(3), startMode: "endless" });
  assert.equal(arcade.screen, "toolstorm");
});

for (const info of GAMES.filter((g) => g.id !== "toolstorm")) {
  test(`${info.name} survives a minute of random play, Claude events and resizes`, () => {
    const rng = seededRng(42);
    const game = info.create(ctx());
    for (let i = 0; i < 1800; i++) {
      if (i % 7 === 0) game.handle(COMMANDS[Math.floor(rng() * COMMANDS.length)]);
      if (i % 11 === 0) game.ingest({ kind: KINDS[Math.floor(rng() * KINDS.length)], at, tool: "Edit", label: "a.ts" });
      if (i % 13 === 0) game.point(2 + Math.floor(rng() * 40), 3 + Math.floor(rng() * 20));
      if (i === 600) game.resize(30, 14);
      if (i === 1200) game.resize(70, 28);
      game.step(1 / 30);
      if (game.status === "gameover") game.handle("restart");
    }
    for (const [c, r] of [[60, 20], [100, 34], [40, 18]]) {
      const frame = game.frame(frameOpts(c, r));
      assert.ok(frame.length > 0);
      assert.match(frame, new RegExp(info.name));
    }
    const state = game.snapshot("s", 1);
    assert.equal(state.game, info.name);
    assert.equal(state.waveLabel, "stage");
  });
}

test("Claude needing you pauses a game, and its work waits until you are back", () => {
  const game = new Snake(ctx());
  game.ingest({ kind: "attention", at });
  assert.equal(game.status, "attention");
  const foods = game.foods.length;
  game.ingest({ kind: "carrier", at, tool: "Agent" });
  assert.equal(game.foods.length, foods);
  game.ingest({ kind: "resume", at });
  assert.equal(game.status, "playing");
  assert.ok(game.foods.length > foods);
});

test("a turn finished by Claude moves every game to the next stage", () => {
  for (const Game of [Snake, Bricks, Stacker, Runner]) {
    const game = new Game(ctx());
    game.ingest({ kind: "wave_clear", at });
    assert.equal(game.stage, 2, Game.name);
    assert.ok(game.score() >= 250, Game.name);
  }
});

test("snake grows when it eats", () => {
  const game = new Snake(ctx());
  const head = game.body[0];
  game.foods = [{ x: head.x + 1, y: head.y, kind: "big", ttl: Infinity }];
  const length = game.body.length;
  game.step(1 / game.speed + 0.001);
  assert.ok(game.score() > 0);
  for (let i = 0; i < 5; i++) game.step(1 / game.speed + 0.001);
  assert.ok(game.body.length > length);
});

test("an edit pushes a brick row; a failure speeds the ball up", () => {
  const game = new Bricks(ctx());
  const rows = game.rows.length;
  game.ingest({ kind: "bug", at, tool: "Edit" });
  assert.equal(game.rows.length, rows + 1);
  const speed = game.speed;
  game.ingest({ kind: "damage", at, tool: "Bash" });
  assert.ok(game.speed > speed);
});

test("stacker deals Claude's pieces first, and a failure adds a garbage row", () => {
  const game = new Stacker(ctx());
  game.ingest({ kind: "probe", at, tool: "WebFetch" });
  assert.equal(game.next, "I");
  game.ingest({ kind: "damage", at, tool: "Bash" });
  const bottom = game.board[game.board.length - 1];
  assert.equal(bottom.filter((c) => c).length, 9);
  assert.equal(pieceCells("O", 1).length, 4);
});

test("stacker clears a full line", () => {
  const game = new Stacker(ctx());
  const last = game.board.length - 1;
  game.board[last] = new Array(10).fill("red");
  game.board[last][0] = "";
  game.board[last][1] = "";
  game.board[last][2] = "";
  game.board[last][3] = "";
  game.piece = { id: "I", x: 0, y: 0, rot: 0 };
  game.handle("fire");
  assert.equal(game.lines, 1);
});

test("runner: a failed tool costs a heart, a subagent gives a shield", () => {
  const game = new Runner(ctx());
  game.ingest({ kind: "damage", at, tool: "Bash" });
  assert.equal(game.lives, 2);
  game.ingest({ kind: "ally", at });
  assert.ok(game.shield > 0);
});

test("arcade runs land on their own board and add XP", () => {
  const outcome = applyArcadeRun(emptyProfile(), { game: "snake", score: 900, stage: 3, elapsed: 60, toolEvents: 12 });
  assert.equal(outcome.rank, 1);
  assert.equal(outcome.profile.arcade.snake[0].score, 900);
  assert.equal(outcome.profile.totals.runs, 1);
  assert.ok(outcome.xpGained > 0);
  const clean = normalizeProfile({ arcade: { snake: [{ score: 5 }], "../bad": [{ score: 1 }] }, lastGame: "bricks" });
  assert.deepEqual(Object.keys(clean.arcade), ["snake"]);
  assert.equal(clean.lastGame, "bricks");
});
