import { defineConfig, loadEnv } from 'vite'
import { fileURLToPath } from 'node:url'
import { relayPlugin } from './server/relay.ts'

const page = (name: string) => fileURLToPath(new URL(`./${name}.html`, import.meta.url))

// Halo keys (server/halo.ts) come from the shell or from .env.local, which
// *.local keeps out of git. Only these names are copied into process.env, and
// none of them has a VITE_ prefix, so none can reach the browser bundle.
const HALO_ENV = [
  'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'OPENAI_API_KEY', 'HALO_MODEL', 'HALO_STT_MODEL', 'HALO_STT_LANG',
  'HALO_LIVE_SLOTS', 'DISCORD_BOT_TOKEN', 'DISCORD_EVENTS_CHANNEL_ID', 'DISCORD_SLOT', 'DISCORD_KEEP_EMOJI', 'DISCORD_SKIP_EMOJI', 'DISCORD_POLL_SEC', 'DISCORD_LOOKBACK_HOURS',
  'TELEGRAM_BOT_TOKEN', 'TELEGRAM_ALLOWED_CHAT_IDS', 'TELEGRAM_SLOT', 'TELEGRAM_LOOKBACK_MIN',
]

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  for (const k of HALO_ENV) if (env[k] && !process.env[k]) process.env[k] = env[k]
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
        },
      },
    },
  }
})
