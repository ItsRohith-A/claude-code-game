/**
 * TOOLSTORM in the session itself: while Claude works, the band above the
 * prompt runs a small side-scrolling shooter fed by Claude's tool calls, so
 * the game is there without a command, a split pane or a second terminal.
 * `/toolstorm` still opens the full arcade beside Claude.
 *
 * This module only listens. It reads which tool Claude used after the call is
 * over, never changes or decides anything about a call, runs no tool or
 * program and sends nothing anywhere. The game itself runs in
 * `band-game.tsx` as a `Client`, on the drawing thread, with its own timer
 * and input.
 */
import type { EngineInterface, Register } from 'claude-code'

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


/** Events kept for the game to read; it takes only those newer than it has seen. */
const EVENTS_KEPT = 24
/** Notifications that mean Claude is waiting on the person. */
const NEEDS_YOU = new Set(['permission_prompt', 'agent_needs_input', 'elicitation_dialog', 'elicitation_url_dialog'])
/** Commands that count as tests, builds or lints: a pass drops a power-up. */
const VERIFY = /^(npm|pnpm|yarn|bun)\s+(run\s+)?(test|build|lint|check|typecheck)\b|^(pytest|cargo\s+(test|build|check|clippy)|go\s+(test|build|vet)|tsc|make|gradle|mvn|dotnet\s+(test|build)|jest|vitest|eslint|ruff|mypy)\b/

const session = {
  isEnabled: true,
  isHidden: false,
  needsYou: false,
  seq: 0,
  best: 0,
  events: [] as BandEvent[],
  /** The run as the game last posted it, handed back when the band returns. */
  run: null as BandRun | null,
}

/** Tool name (and outcome) to what it becomes in the game, as in the full game. */
export function classify(tool: string, input: unknown, isError: boolean): BandKind | null {
  if (isError) return 'damage'
  switch (tool) {
    case 'Edit':
    case 'NotebookEdit':
      return 'bug'
    case 'Write':
      return 'splitter'
    case 'Read':
    case 'Grep':
    case 'Glob':
    case 'LSP':
      return 'scout'
    case 'WebFetch':
    case 'WebSearch':
      return 'probe'
    case 'Agent':
    case 'Task':
      return 'carrier'
    case 'Bash':
    case 'PowerShell': {
      const fields = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
      const command = typeof fields['command'] === 'string' ? fields['command'] : ''
      const steps = command.split(/&&|\|\||;/).map(s => s.trim())
      return steps.some(s => VERIFY.test(s)) ? 'powerup' : 'diver'
    }
    default:
      return tool.startsWith('mcp__') ? 'probe' : null
  }
}

/** Redraw the band, so the game sees the newest events or steps aside. */
function redraw($: EngineInterface): void {
  try {
    $.ui.invalidate('ui.render')
  } catch {
    /* an older Claude Code redraws on its own next frame */
  }
}

function push($: EngineInterface, kind: BandKind | null): void {
  if (!kind || !session.isEnabled) return
  session.seq += 1
  session.events = [...session.events, { seq: session.seq, kind }].slice(-EVENTS_KEPT)
  redraw($)
}

function setNeedsYou($: EngineInterface, needsYou: boolean): void {
  if (session.needsYou === needsYou) return
  session.needsYou = needsYou
  redraw($)
}

function readRun(data: unknown): BandRun | null {
  if (!data || typeof data !== 'object') return null
  const d = data as Record<string, unknown>
  if (d['type'] !== 'run' || !d['run'] || typeof d['run'] !== 'object') return null
  const r = d['run'] as Record<string, unknown>
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0)
  return { score: num(r['score']), lives: Math.min(5, num(r['lives'])), wave: Math.max(1, num(r['wave'])) }
}

export const register: Register = (on, options) => {
  session.isEnabled = options['in_session_game'] !== false
  session.isHidden = false
  session.needsYou = false
  session.seq = 0
  session.events = []
  session.run = null

  // Reads the best score this game has saved on this computer.
  on('session.start', async ($, e, next) => {
    try {
      const best = await $.store.get('bandBest')
      session.best = typeof best === 'number' ? best : 0
    } catch {
      session.best = 0
    }
    return next(e)
  })

  // A new prompt: Claude is no longer waiting on the person.
  on('turn.start', ($, e, next) => {
    setNeedsYou($, false)
    return next(e)
  })

  // After a tool call finished: which tool it was becomes an enemy or a power-up.
  on('classic.PostToolUse', ($, e, next) => {
    setNeedsYou($, false)
    push($, classify(e.tool_name, e.tool_input, false))
    return next(e)
  })

  // After a tool call failed: the player loses a heart. Esc on Claude costs nothing.
  on('classic.PostToolUseFailure', ($, e, next) => {
    if (!e.is_interrupt) push($, 'damage')
    return next(e)
  })

  // Claude asks the person something: the game steps aside until the next tool call.
  on('classic.Notification', ($, e, next) => {
    if (NEEDS_YOU.has(e.notification_type)) setNeedsYou($, true)
    return next(e)
  })

  // A subagent finished: the player gets a shield.
  on('classic.SubagentStop', ($, e, next) => {
    push($, 'ally')
    return next(e)
  })

  // The context was compacted: the player gets a life back.
  on('classic.PreCompact', ($, e, next) => {
    push($, 'supply')
    return next(e)
  })

  // Claude finished the turn: the wave is cleared.
  on('turn.complete', ($, e, next) => {
    if (!e.agentId) push($, 'wave_clear')
    return next(e)
  })

  // The game reports its run, so the next turn resumes it and a new best is saved.
  on('ui.message', async ($, e, next) => {
    const run = readRun(e.data)
    if (run) {
      session.run = run.lives > 0 ? run : null
      if (run.score > session.best) {
        session.best = run.score
        try {
          await $.store.set('bandBest', run.score)
        } catch {
          /* the best score is kept for this session only */
        }
      }
    }
    return next(e)
  })

  // Draws the game above the prompt while Claude works.
  on('ui.render', { component: 'AbovePrompt' }, ($, e, next) => {
    // Collapsed, the tree would draw nowhere while its timer kept running.
    if (!session.isEnabled || session.isHidden || session.needsYou) return next(e)
    if (e.props.hasSurvey || e.props.isCollapsed || !e.props.isWorking || e.props.view.agentId) return next(e)
    if (e.props.maxRows < 5 || e.props.bodyColumns < 40) return next(e)
    // Only the terminal and the desktop app draw a Client.
    if (e.surface !== 'terminal' && e.surface !== 'desktop') return next(e)

    const { Box, Button, Client, Text } = $.ui.resolve(e)
    const props: BandProps = { events: session.events, best: session.best, resume: session.run }
    const width = Math.min(e.props.bodyColumns, 110)
    const rows = Math.min(7, e.props.maxRows - 1)
    const hide = (): void => {
      session.isHidden = true
      redraw($)
      $.ui.toast('TOOLSTORM: hidden for this session. Turn it off for good in /plugin, TOOLSTORM, Configure.')
    }
    return (
      <Box flexDirection="column">
        <Box flexDirection="row" columnGap={2}>
          <Text dimColor>TOOLSTORM · shoot what Claude is doing · /toolstorm for the full arcade</Text>
          <Button key="hide" label="Hide" plain dimColor onPress={hide} />
        </Box>
        <Client module="./band-game.tsx" key="game" props={props} width={width} height={rows} />
      </Box>
    )
  })
}
