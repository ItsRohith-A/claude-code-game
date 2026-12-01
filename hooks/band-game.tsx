/**
 * The band game: a side-scrolling TOOLSTORM that fits in a few rows above the
 * prompt. Claude's tool calls fly in from the right as enemies; your ship sits
 * on the left, fires on its own, and follows the pointer (or the arrow keys,
 * once you click the game). A failed tool costs a heart; a finished turn
 * clears the wave.
 *
 * Runs as a `Client` surface module: on the drawing thread, with its own timer
 * and input. It reaches the hooks module only through `surface.post`.
 */
import type { ClientKeyEvent, ClientModule, ClientPointerEvent, ClientSurface } from 'claude-code'

// The data passed between register.tsx and band-game.tsx; the two files keep
// the same copy, so neither imports the other.
/** What one of Claude's tool calls becomes in the band game. */
type BandKind =
  | 'bug'
  | 'splitter'
  | 'scout'
  | 'diver'
  | 'probe'
  | 'carrier'
  | 'powerup'
  | 'damage'
  | 'ally'
  | 'supply'
  | 'wave_clear'

/** One event handed to the band game; `seq` only ever grows within a session. */
type BandEvent = { seq: number; kind: BandKind }

/** A run in progress, kept between turns so the game picks up where it left off. */
type BandRun = { score: number; lives: number; wave: number }

/** The props the hooks module hands the band game's `Client`. */
type BandProps = {
  events: BandEvent[]
  best: number
  resume: BandRun | null
}

/** What the band game posts back to the hooks module: the run so far. */
type BandPost = { type: 'run'; run: BandRun }

type EnemyKind = 'bug' | 'splitter' | 'scout' | 'diver' | 'probe' | 'carrier'

interface Enemy {
  kind: EnemyKind
  x: number
  y: number
  hp: number
  /** Seconds until a diver steers again, a carrier launches again. */
  timer: number
}

interface Shot {
  x: number
  y: number
}

interface Pickup {
  x: number
  y: number
}

interface Spark {
  x: number
  y: number
  ttl: number
}

interface Game {
  props: BandProps
  lastSeq: number
  score: number
  best: number
  lives: number
  wave: number
  shipY: number
  shots: Shot[]
  enemies: Enemy[]
  pickups: Pickup[]
  sparks: Spark[]
  fireIn: number
  idleIn: number
  spread: number
  shield: number
  invuln: number
  banner: string
  bannerTtl: number
  isOver: boolean
  hasFocus: boolean
  postIn: number
  posted: string
}

const SPECS: Record<EnemyKind, { glyph: string; color: string; hp: number; points: number; speed: number; width: number }> = {
  bug: { glyph: '◆', color: 'permission', hp: 2, points: 120, speed: 9, width: 1 },
  splitter: { glyph: '✚', color: 'claude', hp: 2, points: 150, speed: 8, width: 1 },
  scout: { glyph: '◂', color: 'suggestion', hp: 1, points: 50, speed: 15, width: 1 },
  diver: { glyph: '◣', color: 'warning', hp: 1, points: 90, speed: 11, width: 1 },
  probe: { glyph: '●', color: 'error', hp: 3, points: 240, speed: 6, width: 1 },
  carrier: { glyph: '<◉>', color: 'permission', hp: 8, points: 600, speed: 4, width: 3 },
}

const TICK_MS = 50
const SHOT_SPEED = 70
const FIRE_S = 0.22
const SHIP_X = 2
const MAX_LIVES = 3
const POST_S = 1

const games = new WeakMap<object, Game>()

function newGame(props: BandProps): Game {
  const resume: BandRun | null = props.resume && props.resume.lives > 0 ? props.resume : null
  return {
    props,
    // Start after whatever already happened: the game only sees new work.
    lastSeq: props.events.length ? (props.events[props.events.length - 1]?.seq ?? 0) : 0,
    score: resume?.score ?? 0,
    best: props.best,
    lives: resume?.lives ?? MAX_LIVES,
    wave: resume?.wave ?? 1,
    shipY: 1,
    shots: [],
    enemies: [],
    pickups: [],
    sparks: [],
    fireIn: 0,
    idleIn: 1.5,
    spread: 0,
    shield: 0,
    invuln: 0,
    banner: resume ? `WAVE ${resume.wave}` : 'WAVE 1',
    bannerTtl: 1.5,
    isOver: false,
    hasFocus: false,
    postIn: POST_S,
    posted: '',
  }
}

function fieldRows(surface: ClientSurface<number>): number {
  return Math.max(2, surface.rows - 1)
}

function spawn(g: Game, kind: EnemyKind, columns: number, rows: number, y?: number): void {
  g.enemies.push({
    kind,
    x: columns + Math.random() * 4,
    y: y ?? Math.floor(Math.random() * rows),
    hp: SPECS[kind].hp,
    timer: 0.6,
  })
}

function apply(g: Game, event: BandEvent, columns: number, rows: number): void {
  const kind: BandKind = event.kind
  switch (kind) {
    case 'bug':
      spawn(g, 'bug', columns, rows)
      spawn(g, 'bug', columns, rows)
      break
    case 'splitter':
    case 'scout':
    case 'diver':
    case 'probe':
    case 'carrier':
      spawn(g, kind, columns, rows)
      break
    case 'powerup':
      g.pickups.push({ x: columns - 1, y: Math.floor(Math.random() * rows) })
      break
    case 'damage':
      hurt(g, 'TOOL FAILED')
      break
    case 'ally':
      g.shield = 8
      flash(g, 'SUBAGENT SHIELD')
      break
    case 'supply':
      g.lives = Math.min(MAX_LIVES, g.lives + 1)
      flash(g, '+1 LIFE')
      break
    case 'wave_clear': {
      const bonus = 250 * g.wave
      g.score += bonus
      g.wave += 1
      flash(g, `WAVE ${g.wave}  +${bonus}`)
      break
    }
  }
}

function flash(g: Game, text: string): void {
  g.banner = text
  g.bannerTtl = 1.8
}

function hurt(g: Game, why: string): void {
  if (g.isOver || g.invuln > 0) return
  if (g.shield > 0) {
    g.shield = 0
    flash(g, 'SHIELD BROKE')
    return
  }
  g.lives -= 1
  g.invuln = 1.2
  flash(g, why)
  if (g.lives <= 0) {
    g.isOver = true
    g.best = Math.max(g.best, g.score)
    flash(g, 'GAME OVER')
  }
}

function restart(g: Game): void {
  const fresh = newGame({ ...g.props, resume: null })
  Object.assign(g, fresh, { best: Math.max(g.best, g.score), hasFocus: g.hasFocus, lastSeq: g.lastSeq })
}

function step(g: Game, dt: number, columns: number, rows: number): void {
  for (const event of g.props.events) {
    if (event.seq <= g.lastSeq) continue
    g.lastSeq = event.seq
    if (!g.isOver) apply(g, event, columns, rows)
  }
  g.bannerTtl = Math.max(0, g.bannerTtl - dt)
  for (const s of g.sparks) s.ttl -= dt
  g.sparks = g.sparks.filter(s => s.ttl > 0)
  if (g.isOver) return

  g.spread = Math.max(0, g.spread - dt)
  g.shield = Math.max(0, g.shield - dt)
  g.invuln = Math.max(0, g.invuln - dt)
  g.shipY = Math.max(0, Math.min(rows - 1, g.shipY))

  // Something to shoot even while Claude is thinking.
  g.idleIn -= dt
  if (g.idleIn <= 0) {
    g.idleIn = 2 + Math.random() * 2
    if (g.enemies.length < 3) spawn(g, 'scout', columns, rows)
  }

  g.fireIn -= dt
  if (g.fireIn <= 0) {
    g.fireIn = FIRE_S
    g.shots.push({ x: SHIP_X + 1, y: g.shipY })
    if (g.spread > 0) {
      if (g.shipY > 0) g.shots.push({ x: SHIP_X + 1, y: g.shipY - 1 })
      if (g.shipY < rows - 1) g.shots.push({ x: SHIP_X + 1, y: g.shipY + 1 })
    }
  }

  const speedUp = 1 + (g.wave - 1) * 0.08
  for (const e of g.enemies) {
    const spec = SPECS[e.kind]
    e.x -= spec.speed * speedUp * dt
    e.timer -= dt
    if (e.kind === 'diver' && e.timer <= 0) {
      e.timer = 0.5
      e.y += Math.sign(g.shipY - e.y)
    }
    if (e.kind === 'carrier' && e.timer <= 0) {
      e.timer = 2.2
      g.enemies.push({ kind: 'scout', x: e.x - 1, y: Math.max(0, Math.min(rows - 1, e.y + (Math.random() < 0.5 ? -1 : 1))), hp: 1, timer: 0 })
    }
  }

  for (const s of g.shots) s.x += SHOT_SPEED * dt
  for (const s of g.shots) {
    const hit = g.enemies.find(e => e.hp > 0 && e.y === s.y && s.x >= e.x - 1 && s.x < e.x + SPECS[e.kind].width + 1)
    if (!hit) continue
    s.x = columns + 10
    hit.hp -= 1
    if (hit.hp <= 0) {
      g.score += SPECS[hit.kind].points * g.wave
      g.sparks.push({ x: Math.round(hit.x), y: hit.y, ttl: 0.25 })
      if (hit.kind === 'splitter') {
        for (const dy of [-1, 1]) {
          const y = hit.y + dy
          if (y >= 0 && y < rows) g.enemies.push({ kind: 'scout', x: hit.x + 1, y, hp: 1, timer: 0 })
        }
      }
    }
  }
  g.shots = g.shots.filter(s => s.x < columns)

  for (const e of g.enemies) {
    if (e.hp > 0 && e.y === g.shipY && e.x <= SHIP_X + 0.5 && e.x + SPECS[e.kind].width > SHIP_X - 0.5) {
      e.hp = 0
      hurt(g, 'RAMMED')
    }
  }
  g.enemies = g.enemies.filter(e => e.hp > 0 && e.x > -3)

  for (const p of g.pickups) p.x -= 7 * dt
  g.pickups = g.pickups.filter(p => {
    if (p.y === g.shipY && Math.abs(p.x - SHIP_X) < 1) {
      g.spread = 8
      g.score += 50
      flash(g, 'SPREAD SHOT')
      return false
    }
    return p.x > -1
  })
  g.best = Math.max(g.best, g.score)
}

/** One run of characters in one colour. */
type Run = { text: string; color: string }

function draw(g: Game, columns: number, rows: number, blink: boolean): Run[][] {
  const chars: string[][] = []
  const colors: string[][] = []
  for (let y = 0; y < rows; y++) {
    chars.push(new Array<string>(columns).fill(' '))
    colors.push(new Array<string>(columns).fill('subtle'))
  }
  const put = (x: number, y: number, ch: string, color: string): void => {
    const xi = Math.round(x)
    const row = chars[y]
    const crow = colors[y]
    if (!row || !crow || xi < 0 || xi >= columns) return
    row[xi] = ch
    crow[xi] = color
  }
  const text = (x: number, y: number, s: string, color: string): void => {
    let i = 0
    for (const ch of s) put(x + i++, y, ch, color)
  }

  for (const p of g.pickups) text(p.x - 1, p.y, '(W)', 'success')
  for (const s of g.shots) put(s.x, s.y, '─', 'warning')
  for (const e of g.enemies) text(e.x, e.y, SPECS[e.kind].glyph, SPECS[e.kind].color)
  for (const s of g.sparks) put(s.x, s.y, '✶', 'warning')
  if (!(g.invuln > 0 && blink)) {
    put(SHIP_X, g.shipY, '▶', g.shield > 0 ? 'suggestion' : 'success')
    if (g.shield > 0) put(SHIP_X - 1, g.shipY, '(', 'suggestion')
  }

  if (g.isOver) {
    const lines = [`GAME OVER  ·  score ${g.score}  ·  best ${g.best}`, 'click or SPACE to play again']
    lines.forEach((l, i) => text(Math.max(0, Math.floor((columns - [...l].length) / 2)), Math.floor(rows / 2) - 1 + i, l, i === 0 ? 'error' : 'text'))
  } else if (g.bannerTtl > 0) {
    text(Math.max(0, Math.floor((columns - [...g.banner].length) / 2)), 0, g.banner, 'warning')
  }

  return chars.map((row, y) => {
    const runs: Run[] = []
    row.forEach((ch, x) => {
      const color = colors[y]?.[x] ?? 'subtle'
      const last = runs[runs.length - 1]
      if (last && last.color === color) last.text += ch
      else runs.push({ text: ch, color })
    })
    return runs
  })
}

function hud(g: Game): string {
  const hearts = '♥'.repeat(Math.max(0, g.lives)) + '♡'.repeat(Math.max(0, MAX_LIVES - g.lives))
  const extra = [g.spread > 0 ? `SPREAD ${Math.ceil(g.spread)}s` : '', g.shield > 0 ? `SHIELD ${Math.ceil(g.shield)}s` : ''].filter(Boolean)
  const help = g.hasFocus ? '↑/↓ steer · Esc to type' : 'hover to steer · click for keys'
  return [`SCORE ${String(g.score).padStart(6, '0')}`, `BEST ${g.best}`, `WAVE ${g.wave}`, hearts, ...extra, help].join('   ')
}

function post(surface: ClientSurface<number>, g: Game): void {
  const run: BandRun = { score: g.score, lives: g.isOver ? 0 : g.lives, wave: g.wave }
  const key = JSON.stringify(run)
  if (key === g.posted) return
  g.posted = key
  const data: BandPost = { type: 'run', run }
  surface.post(data)
}

const BandGame: ClientModule<BandProps, number> = (props, surface) => {
  const { Box, Text } = surface.elements
  let g = games.get(surface)

  if (!g) {
    g = newGame(props)
    games.set(surface, g)
    const game = g
    surface.every(TICK_MS, () => {
      // Rest with nobody looking: no frames, no score lost.
      if (!surface.isWindowFocused || surface.isMotionReduced) return
      const columns = surface.columns
      if (columns <= 0) return
      step(game, TICK_MS / 1000, columns, fieldRows(surface))
      game.postIn -= TICK_MS / 1000
      if (game.postIn <= 0 || game.isOver) {
        game.postIn = POST_S
        post(surface, game)
      }
      surface.setState((surface.state ?? 0) + 1)
    })
    surface.onPointer((e: ClientPointerEvent) => {
      if (e.type === 'move' || e.type === 'down') game.shipY = Math.max(0, Math.min(fieldRows(surface) - 1, e.y))
      if (e.type === 'down') {
        game.hasFocus = true
        if (game.isOver) restart(game)
      }
      if (e.type === 'leave') game.hasFocus = false
    })
    surface.onKey((e: ClientKeyEvent) => {
      game.hasFocus = true
      const k = e.key.toLowerCase()
      if (k === 'up' || k === 'w' || k === 'k') game.shipY -= 1
      else if (k === 'down' || k === 's' || k === 'j') game.shipY += 1
      else if ((k === ' ' || k === 'return') && game.isOver) restart(game)
      game.shipY = Math.max(0, Math.min(fieldRows(surface) - 1, game.shipY))
    })
  }
  // New props carry new events; the game reads them on its next tick.
  g.props = props

  if (surface.isMotionReduced) {
    return <Text dimColor>TOOLSTORM rests while reduced motion is on. Run /toolstorm to play in its own pane.</Text>
  }
  const columns = surface.columns
  if (columns <= 0) return <Text dimColor>TOOLSTORM loading...</Text>

  const rows = fieldRows(surface)
  const blink = Math.floor((surface.state ?? 0) / 3) % 2 === 0
  const field = draw(g, columns, rows, blink)
  return (
    <Box flexDirection="column">
      {field.map((runs, y) => (
        <Text key={`r${y}`} wrap="truncate">
          {runs.map((r, i) => (
            <Text key={`c${i}`} color={r.color}>
              {r.text}
            </Text>
          ))}
        </Text>
      ))}
      <Text wrap="truncate" dimColor>
        {hud(g)}
      </Text>
    </Box>
  )
}

export default BandGame
