/**
 * TOOLSTORM in the session itself: while Claude works, the band above the
 * prompt runs a small side-scrolling shooter fed by Claude's tool calls, so
 * the game is there without a command, a split pane or a second terminal.
 * `/toolstorm` still opens the full arcade beside Claude.
 *
 * This module only turns Claude Code's events into game events and draws the
 * band; the game itself runs in `band-game.tsx` as a `Client`, on the
 * drawing thread, with its own timer and input.
 */
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { BandEvent, BandKind, BandProps, BandRun } from '../types'

const eventsAtom = atom({ plugin: 'toolstorm', key: 'events' } as const, [])
const hiddenAtom = atom({ plugin: 'toolstorm', key: 'hidden' } as const, false)
const needsYouAtom = atom({ plugin: 'toolstorm', key: 'needsYou' } as const, false)

/** Events kept for the game to read; it takes only those newer than it has seen. */
const EVENTS_KEPT = 24
/** Notifications that mean Claude is waiting on the person. */
const NEEDS_YOU = new Set(['permission_prompt', 'agent_needs_input', 'elicitation_dialog', 'elicitation_url_dialog'])
/** Commands that count as tests, builds or lints: a pass drops a power-up. */
const VERIFY = /^(npm|pnpm|yarn|bun)\s+(run\s+)?(test|build|lint|check|typecheck)\b|^(pytest|cargo\s+(test|build|check|clippy)|go\s+(test|build|vet)|tsc|make|gradle|mvn|dotnet\s+(test|build)|jest|vitest|eslint|ruff|mypy)\b/

const session = {
  isEnabled: true,
  seq: 0,
  best: 0,
  /** The run as the game last posted it, handed back when the band returns. */
  run: null as BandRun | null,
}

/** Tool name (and outcome) to what it becomes in the game, as in the full game. */
export function classify(tool: string, input: Readonly<Record<string, unknown>>, isError: boolean): BandKind | null {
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
      const command = typeof input['command'] === 'string' ? input['command'] : ''
      const steps = command.split(/&&|\|\||;/).map(s => s.trim())
      return steps.some(s => VERIFY.test(s)) ? 'powerup' : 'diver'
    }
    default:
      return tool.startsWith('mcp__') ? 'probe' : null
  }
}

/** A short, harmless label: a file's base name or the tool, never arguments. */
function labelFor(tool: string, input: Readonly<Record<string, unknown>>): string {
  const path = input['file_path'] ?? input['notebook_path']
  if (typeof path === 'string') return path.split(/[\\/]/).pop()?.slice(0, 24) ?? tool
  return tool.replace(/^mcp__/, '').slice(0, 24)
}

/**
 * The game is never worth a failed tool call: anything this module does on
 * the way through one of Claude's events is caught and dropped.
 */
async function quietly(work: () => Promise<void>): Promise<void> {
  try {
    await work()
  } catch {
    /* the game misses one event; Claude's work goes on */
  }
}

async function push($: EngineInterface, kind: BandKind, label: string): Promise<void> {
  session.seq += 1
  const event: BandEvent = { seq: session.seq, kind, label }
  await update($, eventsAtom, list => [...list, event].slice(-EVENTS_KEPT))
}

async function setNeedsYou($: EngineInterface, needsYou: boolean): Promise<void> {
  if ((await read($, needsYouAtom)) !== needsYou) await update($, needsYouAtom, () => needsYou)
}

/** Opens the full arcade beside Claude, as `/toolstorm` does. */
async function openArcade($: EngineInterface): Promise<void> {
  try {
    const id = await $.session.id()
    const result = await $.process.run(['node', `${$.plugin.root}/dist/cli.js`, 'launch', '--session', id], { timeoutMs: 15000 })
    if (result.exitCode !== 0) $.ui.toast('TOOLSTORM: no terminal to split here. Run /toolstorm for the command to use.')
  } catch {
    $.ui.toast('TOOLSTORM: could not open the arcade. Run /toolstorm instead.')
  }
}

async function remember($: EngineInterface, run: BandRun): Promise<void> {
  session.run = run.lives > 0 ? run : null
  if (run.score > session.best) {
    session.best = run.score
    await $.store.set('bandBest', run.score)
  }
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
  session.seq = 0
  session.run = null

  on('session.start', async ($, e, next) => {
    await quietly(async () => {
      const best = await $.store.get('bandBest')
      session.best = typeof best === 'number' ? best : 0
    })
    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    const started = await next(e)
    await quietly(() => setNeedsYou($, false))
    return started
  })

  on('tool.call', async ($, e, next) => {
    const ran = await next(e)
    if (!session.isEnabled || e.agentId) return ran
    await quietly(async () => {
      const input = e as unknown as Readonly<Record<string, unknown>>
      const isError = (ran as { isError?: boolean }).isError === true
      const kind = classify(e.tool, input, isError)
      await setNeedsYou($, false)
      if (kind) await push($, kind, labelFor(e.tool, input))
    })
    return ran
  })

  on('classic.PermissionRequest', async ($, e, next) => {
    await quietly(() => setNeedsYou($, true))
    return next(e)
  })

  on('classic.Notification', async ($, e, next) => {
    if (NEEDS_YOU.has(e.notification_type)) await quietly(() => setNeedsYou($, true))
    return next(e)
  })

  on('classic.SubagentStop', async ($, e, next) => {
    if (session.isEnabled) await quietly(() => push($, 'ally', 'subagent'))
    return next(e)
  })

  on('classic.PreCompact', async ($, e, next) => {
    if (session.isEnabled) await quietly(() => push($, 'supply', 'compact'))
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    if (!e.agentId && session.isEnabled) await quietly(() => push($, 'wave_clear', 'turn'))
    return done
  })

  on('ui.message', async ($, e, next) => {
    const d = e.data as Record<string, unknown> | null
    if (d && d['type'] === 'full') await openArcade($)
    const run = readRun(e.data)
    if (run) await quietly(() => remember($, run))
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    // Collapsed, the tree would draw nowhere while its timer kept running.
    if (!session.isEnabled || e.props.hasSurvey || e.props.isCollapsed || !e.props.isWorking || e.props.view.agentId) return next(e)
    if ((await read($, hiddenAtom)) || (await read($, needsYouAtom))) return next(e)
    if (e.props.maxRows < 5 || e.props.bodyColumns < 40) return next(e)

    const table = $.ui.resolve(e)
    // A surface with no Client (VS Code, the mobile apps) gets no game.
    if (!('Client' in table)) return next(e)
    const { Box, Button, Client, Text } = table

    const props: BandProps = { events: await read($, eventsAtom), best: session.best, resume: session.run }
    const rows = Math.min(7, e.props.maxRows - 1)
    return (
      <Box flexDirection="column">
        <Box flexDirection="row" columnGap={2}>
          <Text dimColor>TOOLSTORM · shoot what Claude is doing</Text>
          <Button key="full" label="Full arcade" plain onPress={() => openArcade($)} />
          <Button
            key="hide"
            label="Hide"
            plain
            dimColor
            onPress={async () => {
              await update($, hiddenAtom, () => true)
              $.ui.toast('TOOLSTORM: hidden for this session. Turn it off for good in /plugin, TOOLSTORM, Configure.')
            }}
          />
        </Box>
        <Client key="game" module="./band-game.tsx" props={props} width={Math.min(e.props.bodyColumns, 110)} height={rows} />
      </Box>
    )
  })
}
