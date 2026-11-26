#!/usr/bin/env node
/**
 * npm run telegram:check — is the Telegram bot set up? Reads TELEGRAM_BOT_TOKEN
 * from the environment or .env.local, asks Telegram who the bot is, and lists
 * the chats that have messaged it recently with their ids (for
 * TELEGRAM_ALLOWED_CHAT_IDS). Reads only: it sends nothing and doesn't mark
 * messages as read, so the dev server still sees them.
 *
 * Run it with the dev server stopped: Telegram lets one program read a bot at
 * a time (a 409 here means the dev server, or a webhook, is reading it).
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

function fromEnvFile(name) {
  const f = join(process.cwd(), '.env.local')
  if (!existsSync(f)) return undefined
  const line = readFileSync(f, 'utf8').split(/\r?\n/).find(l => l.trim().startsWith(`${name}=`))
  return line?.slice(line.indexOf('=') + 1).trim().replace(/^(['"])(.*)\1$/, '$2')
}

const token = process.env.TELEGRAM_BOT_TOKEN || fromEnvFile('TELEGRAM_BOT_TOKEN')
if (!token) {
  console.log('No TELEGRAM_BOT_TOKEN in the environment or .env.local. Get it from @BotFather and add the line TELEGRAM_BOT_TOKEN=… to .env.local.')
  process.exit(1)
}

async function call(method, body = {}) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }).catch(e => { throw new Error(`Can't reach api.telegram.org (${e.cause?.code ?? e.message}). Check the network.`) })
  const j = await res.json().catch(() => ({}))
  if (res.status === 401 || res.status === 404) throw new Error('Telegram refused the token. Check TELEGRAM_BOT_TOKEN (copy it again from @BotFather).')
  if (res.status === 409) throw new Error('Another program is reading this bot. Stop the dev server (or delete the webhook) and run this again.')
  if (!j.ok) throw new Error(j.description ?? `Telegram ${res.status}`)
  return j.result
}

try {
  const me = await call('getMe')
  console.log(`Token works: the bot is @${me.username} ("${me.first_name}").`)
  const updates = await call('getUpdates', { timeout: 0, allowed_updates: ['message'] })
  const chats = new Map()
  for (const u of updates) {
    const m = u.message
    if (!m) continue
    const who = [m.from?.first_name, m.from?.last_name].filter(Boolean).join(' ') || m.chat.title || m.chat.first_name || '?'
    chats.set(m.chat.id, { who, type: m.chat.type, last: (m.text || m.caption || '').slice(0, 50), when: new Date(m.date * 1000) })
  }
  if (!chats.size) {
    console.log(`No messages waiting. Open t.me/${me.username}, press Start, send it a message, and run this again.`)
  } else {
    console.log('Chats that messaged it (unread by the dev server):')
    for (const [id, c] of chats) console.log(`  ${String(id).padEnd(16)} ${c.who} (${c.type}), ${c.when.toLocaleString()}: ${c.last}`)
    console.log(`To let only these onto the glasses: TELEGRAM_ALLOWED_CHAT_IDS=${[...chats.keys()].join(',')}`)
  }
  const allowed = process.env.TELEGRAM_ALLOWED_CHAT_IDS || fromEnvFile('TELEGRAM_ALLOWED_CHAT_IDS')
  console.log(allowed ? `TELEGRAM_ALLOWED_CHAT_IDS is set: ${allowed}` : 'TELEGRAM_ALLOWED_CHAT_IDS is not set: anyone who finds the bot can reach the glasses.')
  console.log('Messages sent within the last 10 minutes show up when the dev server starts (TELEGRAM_LOOKBACK_MIN).')
} catch (e) {
  console.log(e.message)
  process.exit(1)
}
