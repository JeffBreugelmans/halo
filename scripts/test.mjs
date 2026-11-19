/**
 * Runs vitest from the real-cased project path.
 *
 * On Windows, VS Code (and Git Bash) may hand us a cwd with a lowercase drive
 * letter (c:\git\spatialG2). Vitest then loads twice, once as c:\… and once as
 * C:\…, and every suite fails with "Vitest failed to find the current suite" /
 * "Cannot read properties of undefined (reading 'config')". Setting test.root
 * does not help, because the runner itself was already loaded under the wrong
 * case. So we start a fresh vitest process with the cwd normalized.
 *
 * Usage: npm test [-- vitest args]   (defaults to `vitest run`)
 */
import { spawnSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = realpathSync.native(fileURLToPath(new URL('..', import.meta.url)))
const args = process.argv.slice(2)
const r = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', ...(args.length ? args : ['run'])], {
  cwd: root,
  stdio: 'inherit',
})
process.exit(r.status ?? 1)
