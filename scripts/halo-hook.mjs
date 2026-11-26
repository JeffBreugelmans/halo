#!/usr/bin/env node
/**
 * Claude Code hook → Halo. A Claude Code session on the laptop (or anywhere
 * that can reach the dev server) asks its questions on the glasses instead of
 * in the terminal:
 *
 *   PermissionRequest  "Bash: npm test" lands in the repo slot with
 *                      Allow / Deny. Tap, nod or shake to answer; or hold and
 *                      say what to do instead ("no, run the unit tests only"),
 *                      which denies and hands Claude your words.
 *   Stop               Claude's last message lands in the slot. Tap Done to
 *                      let it stop, or hold and say what to do next, and
 *                      Claude carries on with that.
 *
 * Skip, a timeout, or no tracker open → no output, so Claude Code falls back
 * to its normal prompt in the terminal. Nothing here can approve anything you
 * did not answer on the glasses.
 *
 * Environment: HALO_URL (default http://localhost:4173), HALO_SLOT (default
 * repo), HALO_WAIT_SEC (default 300, keep it under the hook's timeout).
 * Setup: docs/claude-code-hooks.example.json. No dependencies.
 */
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { pathToFileURL } from 'node:url'

const one = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

/** "Bash: npm test" / "Edit: src/app.ts" / "WebFetch: https://…", short enough for a card. */
export function describeTool(name, input = {}) {
  const i = input && typeof input === 'object' ? input : {}
  const main = i.command ?? i.file_path ?? i.path ?? i.url ?? i.pattern ?? i.query ?? i.description ?? i.prompt
  const extra = i.description && i.command ? ` (${one(i.description, 60)})` : ''
  return `${name}: ${one(main ?? JSON.stringify(i), 240)}${extra}`
}

/** Claude's last words: from the hook input if Claude Code gives them, else the transcript's tail. */
export function lastAssistantText(hook, readFile = readFileSync) {
  if (typeof hook.last_assistant_message === 'string' && hook.last_assistant_message.trim()) return hook.last_assistant_message
  if (!hook.transcript_path) return ''
  try {
    const lines = readFile(hook.transcript_path, 'utf8').trim().split('\n').reverse()
    for (const l of lines) {
      const e = JSON.parse(l)
      const msg = e.message ?? e
      if (e.type !== 'assistant' && msg.role !== 'assistant') continue
      const content = Array.isArray(msg.content) ? msg.content : [{ type: 'text', text: msg.content }]
      const text = content.filter(c => c && c.type === 'text').map(c => c.text).join(' ')
      if (text.trim()) return text
    }
  } catch { /* unreadable transcript: ask without it */ }
  return ''
}

/** What to put on the glasses for this hook event, or null to stay out of it. */
export function askFor(hook, env = process.env) {
  const from = `Claude Code · ${basename(hook.cwd || process.cwd())}`
  const base = { slot: env.HALO_SLOT || 'repo', from, waitSec: Number(env.HALO_WAIT_SEC) || 300 }
  if (hook.hook_event_name === 'PermissionRequest') {
    return { ...base, text: `Allow ${describeTool(hook.tool_name, hook.tool_input)}?`, meta: 'permission', choices: ['Allow', 'Deny'] }
  }
  if (hook.hook_event_name === 'Stop') {
    const said = one(lastAssistantText(hook), 380)
    return { ...base, text: said || 'Finished.', meta: 'done? say what is next', choices: ['Done'] }
  }
  return null
}

/** Jeff's answer → the hook's stdout JSON, or null for "no opinion" (normal prompt). */
export function hookOutput(hook, outcome) {
  if (!outcome || outcome.do === 'skip') return null
  const words = outcome.do === 'send' ? outcome.text.trim() : ''
  if (hook.hook_event_name === 'PermissionRequest') {
    const allow = outcome.do === 'approve' || /^allow$/i.test(words)
    const deny = /^deny$/i.test(words)
    if (allow) return { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } } }
    return {
      hookSpecificOutput: {
        hookEventName: 'PermissionRequest',
        decision: { behavior: 'deny', message: deny || !words ? 'Denied from the glasses.' : `Denied from the glasses. Jeff says: ${words}` },
      },
    }
  }
  if (hook.hook_event_name === 'Stop') {
    if (!words || /^done$/i.test(words) || outcome.do === 'approve') return null
    return { decision: 'block', reason: `From the glasses: ${words}` }
  }
  return null
}

async function main() {
  let raw = ''
  for await (const c of process.stdin) raw += c
  const hook = JSON.parse(raw || '{}')
  const ask = askFor(hook)
  if (!ask) return
  const url = `${(process.env.HALO_URL || 'http://localhost:4173').replace(/\/$/, '')}/halo/ask`
  let outcome = null
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ask) })
    outcome = (await res.json()).outcome ?? null
  } catch (e) {
    process.stderr.write(`halo-hook: ${url} unreachable (${e.message ?? e}), using the normal prompt\n`)
  }
  const out = hookOutput(hook, outcome)
  if (out) process.stdout.write(JSON.stringify(out))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(e => { process.stderr.write(`halo-hook: ${e?.message ?? e}\n`) })
}
