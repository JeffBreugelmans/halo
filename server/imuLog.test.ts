import { mkdtempSync, readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { imuRecordingHandler, parseRecording } from './imuLog'

let http: Server | null = null
afterEach(() => { http?.close(); http = null })

describe('IMU probe recordings', () => {
  it('keeps only the probe shape', () => {
    expect(parseRecording({ takes: [{ label: 'nod-down', pace: 500, at: 'x', samples: [[0, 1, 2, 3], [20, 1, 'a', 3], [40, 1, 2]] }] }))
      .toEqual({ takes: [{ label: 'nod-down', pace: 500, at: 'x', samples: [[0, 1, 2, 3]] }], note: '' })
    expect(parseRecording({ takes: [{ label: '../etc', samples: [] }] })).toBeNull()
    expect(parseRecording({ nope: 1 })).toBeNull()
  })

  it('writes the JSON and a CSV beside it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'imu-'))
    http = createServer(imuRecordingHandler(dir) as never)
    await new Promise<void>(r => http!.listen(0, '127.0.0.1', r))
    const url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`
    const body = { takes: [{ label: 'chin-up', pace: 500, at: 't', samples: [[0, -1, 0, 1], [20, -5, 0, 1]] }] }
    const res = await fetch(url, { method: 'POST', body: JSON.stringify(body) })
    const j = (await res.json()) as { saved: string; takes: number }
    expect(j.takes).toBe(1)
    expect(JSON.parse(readFileSync(j.saved, 'utf8')).takes[0].samples).toHaveLength(2)
    expect(readFileSync(j.saved.replace(/\.json$/, '.csv'), 'utf8')).toBe('take,label,pace,t_ms,x,y,z\n1,chin-up,500,0,-1,0,1\n1,chin-up,500,20,-5,0,1\n')
    expect((await fetch(url, { method: 'POST', body: '{bad' })).status).toBe(400)
    expect((await fetch(url)).status).toBe(405)
  })
})
