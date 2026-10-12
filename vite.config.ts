import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'
import { relayPlugin } from './server/relay.ts'

const page = (name: string) => fileURLToPath(new URL(`./${name}.html`, import.meta.url))

export default defineConfig({
  // 0.0.0.0 so the phone can reach the dev server over the LAN for QR sideload.
  // Open the tracker at http://localhost:4173 — the webcam needs a secure
  // context, and localhost counts as one while a LAN IP does not.
  server: { host: '0.0.0.0', port: 4173 },
  preview: { host: '0.0.0.0', port: 4173 },
  plugins: [relayPlugin()],
  build: {
    rollupOptions: {
      input: {
        index: page('index'),
        tracker: page('tracker'),
        glasses: page('glasses'),
      },
    },
  },
})
