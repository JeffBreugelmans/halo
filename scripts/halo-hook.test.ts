import { describe, expect, it } from 'vitest'
// @ts-expect-error plain .mjs script without types
import { askFor, askHalo, describeTool, hookOutput, hooksBlock, lastAssistantText, mergeHooks } from './halo-hook.mjs'

const perm = { hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'npm test', description: 'Run tests' }, cwd: '/home/j/myrepo' }
const stop = { hook_event_name: 'Stop', cwd: '/home/j/myrepo', last_assistant_message: 'Tests pass. Open a PR?' }

describe('Claude Code hook', () => {
  it('puts a permission request in the repo slot with Allow and Deny', () => {
    expect(describeTool('Edit', { file_path: 'src/a.ts' })).toBe('Edit: src/a.ts')
    expect(askFor(perm, { HALO_HOST_LABEL: 'spark' })).toEqual({
      slot: 'repo', from: 'Claude Code · myrepo', waitSec: 300, meta: 'permission · spark',
      text: 'Allow Bash: npm test (Run tests)?', choices: ['Allow', 'Deny'],
    })
    expect(askFor(stop, { HALO_SLOT: 'spark', HALO_WAIT_SEC: '60' })).toMatchObject({ slot: 'spark', waitSec: 60, text: 'Tests pass. Open a PR?', choices: ['Done'] })
    expect(askFor({ hook_event_name: 'PreToolUse' }, {})).toBeNull()
  })

  it('maps answers on the glasses to the hook decision', () => {
    const allow = { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } } }
    expect(hookOutput(perm, { do: 'send', text: 'Allow' })).toEqual(allow)
    expect(hookOutput(perm, { do: 'approve' })).toEqual(allow)
    expect(hookOutput(perm, { do: 'send', text: 'Deny' })).toMatchObject({ hookSpecificOutput: { decision: { behavior: 'deny', message: 'Denied from the glasses.' } } })
    expect(hookOutput(perm, { do: 'send', text: 'run only the unit tests' }).hookSpecificOutput.decision)
      .toEqual({ behavior: 'deny', message: 'Denied from the glasses. Jeff says: run only the unit tests' })
    // Skip, timeout or no tracker: no opinion, Claude Code asks in the terminal.
    expect(hookOutput(perm, { do: 'skip' })).toBeNull()
    expect(hookOutput(perm, null)).toBeNull()
    expect(hookOutput(stop, { do: 'send', text: 'Done' })).toBeNull()
    expect(hookOutput(stop, { do: 'send', text: 'yes, open the PR' })).toEqual({ decision: 'block', reason: 'From the glasses: yes, open the PR' })
  })

  it('finds the last assistant text in a transcript when the hook does not carry it', () => {
    const lines = [
      { type: 'user', message: { role: 'user', content: 'hi' } },
      { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Done with the refactor.' }] } },
      { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash' }] } },
    ].map(l => JSON.stringify(l)).join('\n')
    expect(lastAssistantText({ transcript_path: '/t.jsonl' }, () => lines)).toBe('Done with the refactor.')
    expect(lastAssistantText({}, () => '')).toBe('')
  })

  it('installs into settings without touching other hooks, and reinstalls cleanly', () => {
    const block = hooksBlock("/home/j/it's/halo-hook.mjs", 'http://100.64.0.10:4173')
    expect(block.PermissionRequest[0].hooks[0]).toEqual({
      type: 'command', timeout: 600,
      command: `HALO_URL='http://100.64.0.10:4173' node '/home/j/it'\\''s/halo-hook.mjs'`,
    })
    const mine = { hooks: { PermissionRequest: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'audit.sh' }] }] }, model: 'x' }
    const once = mergeHooks(mine, block)
    const twice = mergeHooks(once, hooksBlock('/x/halo-hook.mjs', 'http://spark:4173', false))
    expect(twice.model).toBe('x')
    expect(twice.hooks.PermissionRequest).toHaveLength(2)
    expect(twice.hooks.PermissionRequest[0].hooks[0].command).toBe('audit.sh')
    expect(twice.hooks.PermissionRequest[1].hooks[0].command).toContain('http://spark:4173')
    expect(twice.hooks.Stop).toBeUndefined()
  })

  it('gives the request a deadline, and reports an unreachable laptop', async () => {
    let signal: AbortSignal | undefined
    const down = (async (_: string, init: RequestInit) => { signal = init.signal ?? undefined; throw new Error('connect ECONNREFUSED') }) as unknown as typeof fetch
    const r = await askHalo({ ...askFor(perm, {}), waitSec: 1 }, { HALO_URL: 'http://laptop:4173/' }, down)
    expect(signal).toBeInstanceOf(AbortSignal)
    expect(r).toEqual({ outcome: null, why: 'http://laptop:4173/halo/ask unreachable (connect ECONNREFUSED)' })
  })
})
