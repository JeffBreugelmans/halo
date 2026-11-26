#!/usr/bin/env node
/**
 * npm run ehpk — package the glasses thin client as an Even Hub app (.ehpk),
 * the optional extra in the hackathon submission. The demo itself runs by QR
 * sideload (`npm run glasses`); this is the same page, installable.
 *
 *   HALO_SERVER=http://<laptop>:4173 npm run ehpk      → halo.ehpk
 *
 * HALO_SERVER (or the same line in .env.local) is the laptop's dev server as
 * the phone reaches it, e.g. its Tailscale address. It becomes the app's
 * default (the phone screen can change it) and its network whitelist entry.
 *
 * Packing uses the Even Hub CLI (`evenhub`, already needed for `npm run
 * glasses`). `pack` works offline and without an account. Uploading is a
 * separate, deliberate step (`evenhub login`, then `evenhub create`) and this
 * script never does it.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
function fromEnvFile(name) {
  const f = join(root, '.env.local')
  if (!existsSync(f)) return undefined
  const line = readFileSync(f, 'utf8').split(/\r?\n/).find(l => l.trim().startsWith(`${name}=`))
  return line?.slice(line.indexOf('=') + 1).trim().replace(/^(['"])(.*)\1$/, '$2')
}

const raw = process.env.HALO_SERVER || fromEnvFile('HALO_SERVER') || ''
let server = ''
try {
  const u = new URL(/^https?:\/\//.test(raw) ? raw : `http://${raw}`)
  if (raw) server = `${u.protocol}//${u.host}`
} catch { /* reported below */ }
if (!server) {
  console.log('Set HALO_SERVER to the laptop as the phone reaches it, e.g.')
  console.log('  HALO_SERVER=http://<laptop tailscale ip>:4173 npm run ehpk')
  process.exit(1)
}

const run = (cmd, args, env = {}) => {
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, ...env } })
  return r.status ?? 1
}

if (run('npx', ['vite', 'build', '--mode', 'ehpk'], { HALO_SERVER: server }) !== 0) process.exit(1)

// The manifest with this laptop in the whitelist; app.json on disk stays as it is.
const app = JSON.parse(readFileSync(join(root, 'app.json'), 'utf8'))
for (const p of app.permissions) if (p.name === 'network') p.whitelist = [server]
const manifest = join(root, 'dist-ehpk', 'app.json')
writeFileSync(manifest, `${JSON.stringify(app, null, 2)}\n`)

const sdk = JSON.parse(readFileSync(join(root, 'node_modules/@evenrealities/even_hub_sdk/package.json'), 'utf8')).version
const args = ['pack', manifest, join(root, 'dist-ehpk'), '-o', join(root, 'halo.ehpk'), '--sdk-ver', sdk]
console.log(`\nevenhub ${args.join(' ')}`)
const status = run('evenhub', args)
if (status !== 0) {
  console.log('\nevenhub pack failed or the CLI is missing. Install it with:')
  console.log('  npm install -g @evenrealities/evenhub-cli')
  process.exit(status)
}
console.log(`\nhalo.ehpk built. Default laptop address: ${server}`)
console.log('To list it on Even Hub (needs `evenhub login`), with the Halo icon:')
console.log('  evenhub create halo.ehpk --name Halo --tagline "A taskbar around your laptop" --icon assets/halo-icon.png')
