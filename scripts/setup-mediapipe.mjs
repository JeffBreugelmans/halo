// Makes the face tracker work offline (handy for filming somewhere without
// Wi-Fi): copies the MediaPipe WASM runtime out of node_modules and downloads
// the Face Landmarker model once, both into public/mediapipe/ (git-ignored).
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = `${root}public/mediapipe`
const wasmSrc = `${root}node_modules/@mediapipe/tasks-vision/wasm`
const modelUrl = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'
const modelPath = `${out}/face_landmarker.task`

if (!existsSync(wasmSrc)) {
  console.log('[setup-mediapipe] @mediapipe/tasks-vision not installed yet, skipping')
  process.exit(0)
}
mkdirSync(out, { recursive: true })
cpSync(wasmSrc, `${out}/wasm`, { recursive: true })
console.log('[setup-mediapipe] wasm -> public/mediapipe/wasm')

if (existsSync(modelPath)) {
  console.log('[setup-mediapipe] model already present')
} else {
  try {
    const res = await fetch(modelUrl)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    writeFileSync(modelPath, Buffer.from(await res.arrayBuffer()))
    console.log('[setup-mediapipe] model -> public/mediapipe/face_landmarker.task')
  } catch (e) {
    // Not fatal: the tracker falls back to loading the model from the URL.
    console.warn(`[setup-mediapipe] model download failed (${e}); tracker will use the remote URL`)
  }
}
