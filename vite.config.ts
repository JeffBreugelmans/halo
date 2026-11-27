import { defineConfig, loadEnv, type UserConfig } from 'vite'
import { fileURLToPath } from 'node:url'
import { relayPlugin } from './server/relay.ts'

const page = (name: string) => fileURLToPath(new URL(`./${name}.html`, import.meta.url))

// Halo keys (server/halo.ts) come from the shell or from .env.local, which
// *.local keeps out of git. Only these names are copied into process.env, and
// none of them has a VITE_ prefix, so none can reach the browser bundle.
const HALO_ENV = [
  'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'OPENAI_API_KEY', 'HALO_MODEL', 'HALO_STT_MODEL', 'HALO_STT_LANG', 'HALO_STT_URL', 'HALO_STT_TOKEN',
  'HALO_LIVE_SLOTS', 'DISCORD_BOT_TOKEN', 'DISCORD_EVENTS_CHANNEL_ID', 'DISCORD_FROM_USER_IDS', 'DISCORD_SLOT', 'DISCORD_KEEP_EMOJI', 'DISCORD_SKIP_EMOJI', 'DISCORD_POLL_SEC', 'DISCORD_LOOKBACK_HOURS',
  'TELEGRAM_BOT_TOKEN', 'TELEGRAM_ALLOWED_CHAT_IDS', 'TELEGRAM_SLOT', 'TELEGRAM_LOOKBACK_MIN', 'TELEGRAM_OWNER_CHAT_ID', 'HALO_CONFERENCES_REPO', 'HALO_PAIRING', 'HALO_WEB_ORIGINS',
]

export default defineConfig(({ mode }): UserConfig => {
  const env = loadEnv(mode, process.cwd(), '')
  // Not for `npm run smoke` (HALO_SMOKE) or vitest (mode 'test'): tests must not
  // see real keys, and HALO_PAIRING=on would make the relay tests pair.
  if (!process.env.HALO_SMOKE && mode !== 'test') for (const k of HALO_ENV) if (env[k] && !process.env[k]) process.env[k] = env[k]
  // `npm run ehpk`: only the glasses thin client, with relative paths so it
  // loads from inside the package, and the laptop's address baked in as its
  // default (scripts/pack-ehpk.mjs).
  if (mode === 'ehpk') {
    return {
      base: './',
      publicDir: false,
      define: { 'import.meta.env.VITE_HALO_SERVER': JSON.stringify(process.env.HALO_SERVER ?? env.HALO_SERVER ?? '') },
      build: { outDir: 'dist-ehpk', emptyOutDir: true, rollupOptions: { input: { glasses: page('glasses') } } },
    }
  }
  // `npm run build:web`: the laptop page on its own, for hosting (e.g. at
  // jeffxr.com/halo/app/). Relative paths; it talks to the relay named by ?relay=,
  // the address saved on the page, or HALO_RELAY at build time (default the
  // laptop's own dev server). Offers ?preview when no relay answers.
  if (mode === 'web') {
    return {
      base: './',
      define: { 'import.meta.env.VITE_HALO_RELAY': JSON.stringify(process.env.HALO_RELAY ?? env.HALO_RELAY ?? 'http://localhost:4173') },
      build: { outDir: 'dist-web', emptyOutDir: true, rollupOptions: { input: { tracker: page('tracker') } } },
    }
  }
  return {
    // 0.0.0.0 so the phone can reach the dev server over the LAN for QR sideload.
    // Open the tracker at http://localhost:4173 — the webcam needs a secure
    // context, and localhost counts as one while a LAN IP does not.
    // allowedHosts: '.ts.net' lets `tailscale serve` give the phone an https
    // address for capture.html (the phone camera needs a secure context).
    server: { host: '0.0.0.0', port: 4173, allowedHosts: ['.ts.net'] },
    preview: { host: '0.0.0.0', port: 4173, allowedHosts: ['.ts.net'] },
    plugins: [relayPlugin()],
    build: {
      rollupOptions: {
        input: {
          index: page('index'),
          tracker: page('tracker'),
          glasses: page('glasses'),
          capture: page('capture'),
          imu: page('imu'),
        },
      },
    },
  }
})
