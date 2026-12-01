import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

const BAND = {
  plugin: 'toolstorm',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: true, maxRows: 12, bodyColumns: 100, scroll: { offset: 0, bodyRows: 12 }, view: {} },
} as const

/** The engine's own answers beneath the plugin, for the events a turn raises. */
function engine(on: On, store: Record<string, unknown> = {}): void {
  mock.store(on, store)
  mock.clock(on, { now: Date.parse('2026-12-01T10:00:00Z') })
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_$, e) => ({ text: e.answer }))
  on('classic.PostToolUse', () => ({}))
  on('classic.PostToolUseFailure', () => ({}))
  on('classic.Notification', () => ({}))
  on('ui.toast', () => ({ value: undefined }) as never)
  on('ui.render', () => ({ type: 'engine', ref: 0 }) as never)
}

/** Every text the game drew, in one string. */
async function screen(ui: { drawn: (s?: { in: string }) => Promise<unknown> }): Promise<string> {
  const texts: string[] = []
  const walk = (node: unknown): void => {
    if (typeof node === 'string') texts.push(node)
    else if (Array.isArray(node)) node.forEach(walk)
    else if (node && typeof node === 'object') {
      const n = node as { props?: { children?: unknown }; children?: unknown }
      walk(n.props?.children ?? n.children)
    }
  }
  walk(await ui.drawn({ in: 'game' }))
  return texts.join('')
}

test('while Claude works, the band runs the game', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as never)
  await $.turn.start({ text: 'fix the login bug', turnId: 't1' } as never)

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await ui.find({ key: 'hide' })).toBeDefined()
  await ui.resize({ columns: 80, rows: 7, in: 'game' })
  await ui.advance(500)
  expect(await screen(ui)).toMatch(/SCORE/)
  expect(await screen(ui)).toMatch(/▶/)
  await ui.unmount()
})

test('an edit Claude makes flies in as enemies', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as never)
  await $.turn.start({ text: 'go', turnId: 't1' } as never)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.resize({ columns: 80, rows: 7, in: 'game' })
  await ui.advance(100)

  await $.classic.PostToolUse({ tool_name: 'Edit', tool_input: { file_path: '/src/auth.ts' }, tool_response: {}, tool_use_id: 'u1' } as never)
  // Enemies enter just past the right edge and fly left.
  await ui.advance(800)
  expect(await screen(ui)).toMatch(/◆/)
  await ui.unmount()
})

test('nothing is drawn when Claude is idle, collapsed, or after Hide', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as never)

  const idle = await $.ui.mount({ ...BAND, surface: 'terminal', props: { ...BAND.props, isWorking: false } })
  expect(await idle.find({ key: 'hide' })).toBeUndefined()
  await idle.unmount()

  const collapsed = await $.ui.mount({ ...BAND, surface: 'terminal', props: { ...BAND.props, isCollapsed: true } })
  expect(await collapsed.find({ key: 'hide' })).toBeUndefined()
  await collapsed.unmount()

  await $.turn.start({ text: 'go', turnId: 't1' } as never)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.press({ key: 'hide' })
  expect(await ui.find({ key: 'hide' })).toBeUndefined()
  await ui.unmount()
})

test('Hide is only for this session; the option turns it off for good', { options: { in_session_game: false } }, async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as never)
  await $.turn.start({ text: 'go', turnId: 't1' } as never)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await ui.find({ key: 'hide' })).toBeUndefined()
  await ui.unmount()
})

test('a run is kept across turns and the best score is saved', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as never)
  await $.turn.start({ text: 'go', turnId: 't1' } as never)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.post({ type: 'run', run: { score: 4200, lives: 2, wave: 3 } }, { in: 'game' })
  await ui.unmount()

  // The next turn picks the run up where it was.
  await $.turn.start({ text: 'next', turnId: 't2' } as never)
  const next = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await next.resize({ columns: 80, rows: 7, in: 'game' })
  await next.advance(100)
  expect(await screen(next)).toMatch(/SCORE 004200/)
  expect(await screen(next)).toMatch(/WAVE 3/)
  await next.unmount()

  // A new session reads the best score back from the store.
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as never)
  await $.turn.start({ text: 'again', turnId: 't3' } as never)
  const fresh = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await fresh.resize({ columns: 80, rows: 7, in: 'game' })
  await fresh.advance(100)
  expect(await screen(fresh)).toMatch(/BEST 4200/)
  await fresh.unmount()
})

test('when Claude asks the person something, the game steps aside until the next tool call', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as never)
  await $.turn.start({ text: 'go', turnId: 't1' } as never)
  await $.classic.Notification({ message: 'Claude needs your permission', notification_type: 'permission_prompt' } as never)
  const waiting = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await waiting.find({ key: 'hide' })).toBeUndefined()
  await waiting.unmount()

  await $.classic.PostToolUse({ tool_name: 'Bash', tool_input: { command: 'npm test' }, tool_response: {}, tool_use_id: 'u2' } as never)
  const back = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await back.find({ key: 'hide' })).toBeDefined()
  await back.unmount()
})

test('VS Code and the mobile apps, which draw no Client, get no game', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as never)
  await $.turn.start({ text: 'go', turnId: 't1' } as never)
  for (const surface of ['vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect(await ui.find({ key: 'hide' })).toBeUndefined()
    await ui.unmount()
  }
})
