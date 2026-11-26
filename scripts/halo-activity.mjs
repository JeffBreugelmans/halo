#!/usr/bin/env node
/**
 * npm run activity -- [--app blender] [--url http://localhost:4173] [--idle 1500]
 *
 * Focus mode's "Jeff is busy on the laptop" signal. Run it on the laptop next
 * to npm run dev. About once a second it asks the OS how long ago the last
 * key press or mouse move was (never which key), and while that is under
 * --idle ms it POSTs /halo/activity. Halo then holds non-urgent items until
 * input stops for a few seconds (PAUSE_MS in halo.ts).
 *
 *   --app blender   count input only while that app is in the foreground
 *                   (Windows and macOS; matched against the process name)
 *   --url           the dev server (default http://localhost:4173)
 *   --idle          ms of quiet that still counts as busy (default 1500)
 *   --once          print what it would read once and exit (for checking)
 *
 * Idle time comes from GetLastInputInfo (Windows, through one PowerShell
 * process), ioreg HIDIdleTime (macOS) or xprintidle (Linux, X11). Nothing is
 * recorded or sent anywhere else.
 *
 * UNVERIFIED: written in a Linux cloud session; the Windows and macOS readers
 * have not been run.
 */
import { spawn, spawnSync } from 'node:child_process'
import { createInterface } from 'node:readline'

const args = process.argv.slice(2)
const opt = (name, fallback) => {
  const i = args.indexOf(name)
  return i < 0 ? fallback : args[i + 1]
}
const url = (opt('--url', process.env.HALO_URL || 'http://localhost:4173')).replace(/\/$/, '')
const app = (opt('--app', '') || '').toLowerCase()
const idleMax = Number(opt('--idle', '1500'))
const once = args.includes('--once')

/** Calls back with { idleMs, app } about once a second. */
function windowsReader(cb) {
  const ps = `
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class HaloIdle {
  [StructLayout(LayoutKind.Sequential)] public struct LII { public uint cbSize; public uint dwTime; }
  [DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LII p);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
}
"@
while ($true) {
  $l = New-Object HaloIdle+LII; $l.cbSize = 8
  [void][HaloIdle]::GetLastInputInfo([ref]$l)
  $idle = [Environment]::TickCount - $l.dwTime
  $fg = [uint32]0; [void][HaloIdle]::GetWindowThreadProcessId([HaloIdle]::GetForegroundWindow(), [ref]$fg)
  $name = (Get-Process -Id $fg -ErrorAction SilentlyContinue).ProcessName
  [Console]::Out.WriteLine("$idle,$name"); [Console]::Out.Flush()
  Start-Sleep -Milliseconds 1000
}`
  const p = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { stdio: ['ignore', 'pipe', 'inherit'] })
  createInterface({ input: p.stdout }).on('line', line => {
    const [idle, name = ''] = line.trim().split(',')
    if (idle) cb({ idleMs: Number(idle), app: name.toLowerCase() })
  })
  p.on('exit', code => { console.error(`activity: PowerShell exited (${code})`); process.exit(1) })
}

function pollReader(read) {
  return cb => {
    const tick = () => { const r = read(); if (r) cb(r) }
    tick()
    setInterval(tick, 1000)
  }
}

function macRead() {
  const r = spawnSync('ioreg', ['-c', 'IOHIDSystem', '-d', '4'], { encoding: 'utf8' })
  const m = /"HIDIdleTime" = (\d+)/.exec(r.stdout ?? '')
  if (!m) { console.error('activity: could not read HIDIdleTime from ioreg'); return null }
  let name = ''
  if (app) {
    const a = spawnSync('osascript', ['-e', 'tell application "System Events" to get name of first process whose frontmost is true'], { encoding: 'utf8' })
    name = (a.stdout ?? '').trim().toLowerCase()
  }
  return { idleMs: Number(m[1]) / 1e6, app: name }
}

function linuxRead() {
  const r = spawnSync('xprintidle', { encoding: 'utf8' })
  if (r.error || r.status !== 0) { console.error('activity: needs xprintidle (X11), e.g. apt install xprintidle'); process.exit(1) }
  return { idleMs: Number(r.stdout.trim()), app: '' }
}

const reader = process.platform === 'win32' ? windowsReader
  : process.platform === 'darwin' ? pollReader(macRead)
    : pollReader(linuxRead)
if (app && process.platform === 'linux') console.error('activity: --app is ignored on Linux; any input counts')

let lastPost = 0, busy = false, warned = false
reader(async ({ idleMs, app: fg }) => {
  const inApp = !app || process.platform === 'linux' || fg.includes(app)
  const now = idleMs < idleMax && inApp
  if (once) { console.log(`idle ${Math.round(idleMs)} ms, foreground "${fg}", busy ${now}`); process.exit(0) }
  if (now !== busy) console.log(now ? `busy${app ? ` in ${app}` : ''}` : 'paused')
  busy = now
  if (!now || Date.now() - lastPost < 900) return
  lastPost = Date.now()
  try {
    const r = await fetch(`${url}/halo/activity`, { method: 'POST' })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    warned = false
  } catch (e) {
    if (!warned) console.error(`activity: can't reach ${url} (${e.message}); is npm run dev running?`)
    warned = true
  }
})
console.log(`activity: watching input${app ? ` in ${app}` : ''}, pinging ${url}/halo/activity`)
