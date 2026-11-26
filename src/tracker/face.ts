/**
 * MediaPipe Face Landmarker wrapper: webcam frame → raw 4x4 face transform.
 *
 * Runtime files come from public/mediapipe/ (scripts/setup-mediapipe.mjs, run
 * on npm install) so the tracker works offline; the model falls back to
 * Google's URL if the download step failed.
 */
import { FaceLandmarker, FilesetResolver, type NormalizedLandmark } from '@mediapipe/tasks-vision'

// BASE_URL keeps these working when the tracker is hosted under a path (npm run build:web).
const LOCAL_MODEL = `${import.meta.env.BASE_URL}mediapipe/face_landmarker.task`
const REMOTE_MODEL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'

export interface FaceResult {
  /** facialTransformationMatrixes[0].data, or null when no face. */
  matrix: number[] | null
  landmarks: NormalizedLandmark[] | null
  inferMs: number
}

export class FaceTracker {
  private constructor(private lm: FaceLandmarker, readonly delegate: 'GPU' | 'CPU') {}

  static async create(): Promise<FaceTracker> {
    const fileset = await FilesetResolver.forVisionTasks(`${import.meta.env.BASE_URL}mediapipe/wasm`)
    const local = await fetch(LOCAL_MODEL, { method: 'HEAD' }).then(r => r.ok).catch(() => false)
    const modelAssetPath = local ? LOCAL_MODEL : REMOTE_MODEL
    const make = (delegate: 'GPU' | 'CPU') =>
      FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath, delegate },
        runningMode: 'VIDEO',
        numFaces: 1,
        outputFacialTransformationMatrixes: true,
        outputFaceBlendshapes: false,
      })
    try {
      return new FaceTracker(await make('GPU'), 'GPU')
    } catch (e) {
      console.warn('[face] GPU delegate failed, using CPU', e)
      return new FaceTracker(await make('CPU'), 'CPU')
    }
  }

  /**
   * timestampMs must increase on every call (VIDEO mode). `source` is the
   * <video> element, or a camera VideoFrame while the page is hidden.
   */
  detect(source: HTMLVideoElement | VideoFrame, timestampMs: number): FaceResult {
    const t0 = performance.now()
    const r = this.lm.detectForVideo(source, timestampMs)
    return {
      matrix: r.facialTransformationMatrixes?.[0]?.data ?? null,
      landmarks: r.faceLandmarks?.[0] ?? null,
      inferMs: performance.now() - t0,
    }
  }
}
