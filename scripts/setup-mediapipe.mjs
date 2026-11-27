// Makes the face tracker work offline (handy for filming somewhere without
// Wi-Fi): copies the MediaPipe WASM runtime out of node_modules and downloads
// the Face Landmarker and Gesture Recognizer models once, all into
// public/mediapipe/ (git-ignored).
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = `${root}public/mediapipe`
const wasmSrc = `${root}node_modules/@mediapipe/tasks-vision/wasm`
const models = [
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  // Halo's hand gestures (thumbs-up, point and swipe): src/tracker/handTracker.ts
  'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task',
]

if (!existsSync(wasmSrc)) {
  console.log('[setup-mediapipe] @mediapipe/tasks-vision not installed yet, skipping')
  process.exit(0)
}
mkdirSync(out, { recursive: true })
cpSync(wasmSrc, `${out}/wasm`, { recursive: true })
console.log('[setup-mediapipe] wasm -> public/mediapipe/wasm')

for (const url of models) {
  const name = url.slice(url.lastIndexOf('/') + 1)
  const path = `${out}/${name}`
  if (existsSync(path)) {
    console.log(`[setup-mediapipe] ${name} already present`)
    continue
  }
  try {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    writeFileSync(path, Buffer.from(await res.arrayBuffer()))
    console.log(`[setup-mediapipe] model -> public/mediapipe/${name}`)
  } catch (e) {
    // Not fatal: the tracker falls back to loading the model from the URL.
    console.warn(`[setup-mediapipe] ${name} download failed (${e}); tracker will use the remote URL`)
  }
}
