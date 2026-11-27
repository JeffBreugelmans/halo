// Writes the Halo card icons (the ART table of src/shared/icons.ts) as JSON for demo.html.
// Usage: node scripts/demo-video/icons-json.mjs out.json
import { readFileSync, writeFileSync } from 'node:fs'
const src = readFileSync(new URL('../../src/shared/icons.ts', import.meta.url), 'utf8')
const start = src.indexOf('const ART')
const body = src.slice(src.indexOf('{', start), src.indexOf('\n}\n', start) + 2)
const art = Function(`return (${body})`)()
writeFileSync(process.argv[2], JSON.stringify(art))
console.log('icons:', Object.keys(art).join(', '))
