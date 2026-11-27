/**
 * MediaPipe Gesture Recognizer wrapper: webcam frame → hands (top gesture +
 * 21 landmarks each), for hands.ts. Runs on the laptop like the face model;
 * no video leaves it. Created lazily the first time a Halo card wants hand
 * gestures, so the face-only setup pays nothing.
 *
 * The model comes from public/mediapipe/ (scripts/setup-mediapipe.mjs) and
 * falls back to Google's URL, like face.ts.
 */
import { FilesetResolver, GestureRecognizer } from '@mediapipe/tasks-vision'
import type { HandObs } from './hands'

const LOCAL_MODEL = `${import.meta.env.BASE_URL}mediapipe/gesture_recognizer.task`
export const REMOTE_HAND_MODEL =
  'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task'

export class HandTracker {
  private constructor(private gr: GestureRecognizer, readonly delegate: 'GPU' | 'CPU') {}

  static async create(): Promise<HandTracker> {
    const fileset = await FilesetResolver.forVisionTasks(`${import.meta.env.BASE_URL}mediapipe/wasm`)
    const local = await fetch(LOCAL_MODEL, { method: 'HEAD' }).then(r => r.ok).catch(() => false)
    const modelAssetPath = local ? LOCAL_MODEL : REMOTE_HAND_MODEL
    const make = (delegate: 'GPU' | 'CPU') =>
      GestureRecognizer.createFromOptions(fileset, {
        baseOptions: { modelAssetPath, delegate },
        runningMode: 'VIDEO',
        numHands: 2,
      })
    try {
      return new HandTracker(await make('GPU'), 'GPU')
    } catch (e) {
      console.warn('[hands] GPU delegate failed, using CPU', e)
      return new HandTracker(await make('CPU'), 'CPU')
    }
  }

  /** timestampMs must increase on every call (VIDEO mode). */
  detect(source: HTMLVideoElement | VideoFrame, timestampMs: number): { hands: HandObs[]; inferMs: number } {
    const t0 = performance.now()
    const r = this.gr.recognizeForVideo(source, timestampMs)
    const hands: HandObs[] = (r.landmarks ?? []).map((lm, i) => {
      const g = r.gestures?.[i]?.[0]
      return { gesture: g?.categoryName ?? 'None', score: g?.score ?? 0, landmarks: lm.map(p => ({ x: p.x, y: p.y })) }
    })
    return { hands, inferMs: performance.now() - t0 }
  }
}
