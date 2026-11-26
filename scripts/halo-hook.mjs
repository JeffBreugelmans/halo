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
 * It runs on any machine that can reach the laptop's dev server, such as a
 * DGX Spark over the LAN or Tailscale. Node 18+, no dependencies.
 *
 *   node halo-hook.mjs --install [settings.json] [--no-stop]
 *        adds the hooks to ~/.claude/settings.json (or the file given), with
 *        the current HALO_URL baked into the command; keeps a .bak copy
 *   node halo-hook.mjs --test [stop]
 *        sends a fake permission prompt (or a fake "finished") and prints what
 *        Claude Code would get back; answer it on the laptop's tracker
 *
 * Environment: HALO_URL (default http://localhost:4173), HALO_SLOT (default
 * repo), HALO_WAIT_SEC (default 300; the server caps it at 590, under the
 * hook's 600 s timeout), HALO_FROM (card title, default "Claude Code · <folder>").
 * The laptop serves this file at /halo/hook.mjs, so a remote machine can fetch it.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, hostname } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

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
  const from = env.HALO_FROM || `Claude Code · ${basename(hook.cwd || process.cwd())}`
  const host = one(env.HALO_HOST_LABEL || hostname(), 24)
  const base = { slot: env.HALO_SLOT || 'repo', from, waitSec: Number(env.HALO_WAIT_SEC) || 300 }
  if (hook.hook_event_name === 'PermissionRequest') {
    return { ...base, text: `Allow ${describeTool(hook.tool_name, hook.tool_input)}?`, meta: `permission · ${host}`, choices: ['Allow', 'Deny'] }
  }
  if (hook.hook_event_name === 'Stop') {
    const said = one(lastAssistantText(hook), 380)
    return { ...base, text: said || 'Finished.', meta: `finished · ${host}`, choices: ['Done'] }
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

const haloUrl = (env = process.env) => (env.HALO_URL || 'http://localhost:4173').replace(/\/$/, '')

/** Ask on the glasses and wait. Never longer than the wait plus a margin, so the agent cannot hang. */
export async function askHalo(ask, env = process.env, http = fetch) {
  const url = `${haloUrl(env)}/halo/ask`
  try {
    const res = await http(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ask),
      signal: AbortSignal.timeout((Math.min(590, ask.waitSec) + 15) * 1000),
    })
    const j = await res.json()
    return { outcome: j.outcome ?? null, why: j.why }
  } catch (e) {
    return { outcome: null, why: `${url} unreachable (${e?.message ?? e})` }
  }
}

async function run(hook) {
  const ask = askFor(hook)
  if (!ask) return { out: null, why: 'not a hook event Halo answers' }
  const { outcome, why } = await askHalo(ask)
  if (!outcome) process.stderr.write(`halo-hook: no answer (${why}), using the normal prompt\n`)
  return { out: hookOutput(hook, outcome), outcome, why }
}

/** The hooks block for settings.json, pointing at this file with HALO_URL baked in. */
export function hooksBlock(scriptPath, url, withStop = true) {
  const q = s => `'${String(s).replace(/'/g, `'\\''`)}'`
  const entry = { type: 'command', command: `HALO_URL=${q(url)} node ${q(scriptPath)}`, timeout: 600 }
  const block = { PermissionRequest: [{ matcher: '*', hooks: [entry] }] }
  if (withStop) block.Stop = [{ hooks: [{ ...entry }] }]
  return block
}

/** Merge the halo hooks into a settings object, replacing earlier halo entries and keeping everything else. */
export function mergeHooks(settings, block) {
  const out = { ...settings, hooks: { ...(settings.hooks ?? {}) } }
  const isHalo = g => (g?.hooks ?? []).some(h => String(h?.command ?? '').includes('halo-hook.mjs'))
  for (const ev of ['PermissionRequest', 'Stop']) {
    const kept = (out.hooks[ev] ?? []).filter(g => !isHalo(g))
    const next = block[ev] ? [...kept, ...block[ev]] : kept
    if (next.length) out.hooks[ev] = next
    else delete out.hooks[ev]
  }
  return out
}

function install(args) {
  const target = resolve(args.find(a => !a.startsWith('--')) ?? join(homedir(), '.claude', 'settings.json'))
  const self = fileURLToPath(import.meta.url)
  const url = haloUrl()
  let settings = {}
  const backedUp = existsSync(target)
  if (backedUp) {
    settings = JSON.parse(readFileSync(target, 'utf8'))
    copyFileSync(target, `${target}.bak`)
  }
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, `${JSON.stringify(mergeHooks(settings, hooksBlock(self, url, !args.includes('--no-stop'))), null, 2)}\n`)
  console.log(`Halo hooks added to ${target}${backedUp ? ` (previous version in ${basename(target)}.bak)` : ''}.`)
  console.log(`They ask ${url}. Start a new Claude Code session for them to take effect.`)
  if (url.includes('localhost')) console.log('HALO_URL is localhost: on another machine, set HALO_URL=http://<laptop>:4173 and run --install again.')
}

async function test(args) {
  const stop = args.includes('stop')
  const hook = stop
    ? { hook_event_name: 'Stop', cwd: process.cwd(), last_assistant_message: 'Test from halo-hook: I finished the task. Anything else?' }
    : { hook_event_name: 'PermissionRequest', cwd: process.cwd(), tool_name: 'Bash', tool_input: { command: 'echo halo test', description: 'A test, nothing runs' } }
  console.log(`Asking ${haloUrl()} (slot ${process.env.HALO_SLOT || 'repo'}). Answer on the glasses or the tracker…`)
  const { out, outcome, why } = await run(hook)
  console.log(outcome ? `Your answer: ${JSON.stringify(outcome)}` : `No answer: ${why}`)
  console.log(out ? `Claude Code would get: ${JSON.stringify(out)}` : 'Claude Code would get nothing and show its normal prompt.')
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2)
  if (cmd === '--install') return install(args)
  if (cmd === '--test') return test(args)
  let raw = ''
  for await (const c of process.stdin) raw += c
  const { out } = await run(JSON.parse(raw || '{}'))
  if (out) process.stdout.write(JSON.stringify(out))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(e => { process.stderr.write(`halo-hook: ${e?.message ?? e}\n`) })
}
