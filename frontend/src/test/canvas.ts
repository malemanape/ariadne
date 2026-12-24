import { vi } from 'vitest'

// jsdom draws nothing and records nothing: stand-ins that note what was written, recorded and saved. Letters are 10 wide.
export function fakeCanvas({ records = ['video/webm;codecs=vp8', 'video/webm'] as string[] | null } = {}) {
  const written: string[] = [], saved: { name: string; type: string }[] = [], recorders: Recorder[] = [], blobs: Blob[] = []
  const ctx = { measureText: (t: string) => ({ width: t.length * 10 }), fillText: (t: string) => { written.push(t) }, fillRect() {}, beginPath() {}, arc() {}, fill() {}, drawImage: vi.fn() }
  class Recorder {
    static isTypeSupported = (t: string) => !!records?.includes(t)
    calls: string[] = []
    ondataavailable: (e: { data: Blob }) => void = () => {}
    onstop = () => {}
    onerror = () => {}
    stream: unknown
    options: { mimeType: string }
    constructor(stream: unknown, options: { mimeType: string }) {
      this.stream = stream
      this.options = options
      recorders.push(this)
    }
    start() { this.calls.push('start') }
    pause() { this.calls.push('pause') }
    resume() { this.calls.push('resume') }
    stop() {
      this.calls.push('stop')
      this.ondataavailable({ data: new Blob(['film']) })
      this.onstop()
    }
  }
  const release = vi.fn()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ctx) as never)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done, type) => done(new Blob(['picture'], { type })))
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push({ name: this.download, type: blobs.at(-1)!.type }) })
  Object.assign(URL, { createObjectURL: (b: Blob) => { blobs.push(b); return 'blob:x' }, revokeObjectURL: () => {} })
  if (records) {
    Object.assign(HTMLCanvasElement.prototype, { captureStream: () => ({ getTracks: () => [{ stop: release }] }) })
    vi.stubGlobal('MediaRecorder', Recorder)
  }
  // Each look at the clock is a tenth of a second later.
  let now = 0
  vi.spyOn(performance, 'now').mockImplementation(() => (now += 100))
  const undo = () => {
    vi.restoreAllMocks()
    delete (HTMLCanvasElement.prototype as { captureStream?: unknown }).captureStream
    delete (globalThis as { MediaRecorder?: unknown }).MediaRecorder
  }
  return { ctx, written, saved, recorders, release, undo }
}
