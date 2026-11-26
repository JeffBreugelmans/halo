import { describe, expect, it } from 'vitest'
// @ts-expect-error plain .mjs script without types
import { askFor, describeTool, hookOutput, lastAssistantText } from './halo-hook.mjs'

const perm = { hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'npm test', description: 'Run tests' }, cwd: '/home/j/myrepo' }
const stop = { hook_event_name: 'Stop', cwd: '/home/j/myrepo', last_assistant_message: 'Tests pass. Open a PR?' }

describe('Claude Code hook', () => {
  it('puts a permission request in the repo slot with Allow and Deny', () => {
    expect(describeTool('Edit', { file_path: 'src/a.ts' })).toBe('Edit: src/a.ts')
    expect(askFor(perm, {})).toEqual({
      slot: 'repo', from: 'Claude Code · myrepo', waitSec: 300, meta: 'permission',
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
})
