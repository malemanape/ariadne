// Save an answer's thread as a PNG, or as a WebM clip of the 3D view playing it. Both are made here in the browser;
// nothing is uploaded.
import type { ThreadStep } from './Graph'
import { stepMs, stepName, stepPlace } from './steps'
import { C } from './three/palette'

export type Thread = { repo: string; question: string; steps: ThreadStep[] }  // repo: "owner/name"

const DISPLAY = '"Space Grotesk", sans-serif', TEXT = 'Inter, sans-serif', MONO = '"JetBrains Mono", monospace', PIXEL = 'Silkscreen, monospace'

export function download(blob: Blob, { repo, question }: Thread, ending: string) {
  const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 60).replace(/^-|-$/g, '')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${['ariadne', plain(repo), plain(question)].filter(Boolean).join('-')}.${ending}`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000)  // not at once: some browsers are still reading it
}

// `text` in lines no wider than `width`: broken after a space or a mark that joins names, or anywhere if it must.
export function wrap(ctx: CanvasRenderingContext2D, text: string, width: number) {
  const lines: string[] = [], fits = (s: string) => ctx.measureText(s.trimEnd()).width <= width
  let line = ''
  const next = () => { lines.push(line.trimEnd()); line = '' }
  for (const piece of text.match(/[^\s/._-]*[\s/._-]?/g) ?? []) {
    if (line && !fits(line + piece)) next()
    for (const letter of piece) {
      if (line && !fits(line + letter)) next()
      line += letter
    }
  }
  next()
  return lines
}

// `text` cut to fit `width`, with an ellipsis where it was cut.
function cut(ctx: CanvasRenderingContext2D, text: string, width: number) {
  if (ctx.measureText(text).width <= width) return text
  const letters = [...text]
  while (letters.length && ctx.measureText(`${letters.join('')}…`).width > width) letters.pop()
  return `${letters.join('')}…`
}

function canvas2D() {
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')
  if (!ctx) throw new Error("This browser can't draw the picture.")
  return { canvas, ctx }
}

// The page's fonts load when first used, and a canvas doesn't wait for them. Without them the picture uses the fallbacks.
const fonts = () => Promise.all([`700 20px ${DISPLAY}`, `20px ${TEXT}`, `20px ${MONO}`, `20px ${PIXEL}`].map((f) => document.fonts?.load(f))).catch(() => {})

const WIDTH = 1200, PAD = 64, STEP_X = PAD + 72  // a step's text starts right of its number

// The picture: Ariadne, the repo, the question, and the numbered steps joined by the thread.
export async function threadPicture({ repo, question, steps }: Thread): Promise<Blob> {
  await fonts()
  const { canvas, ctx } = canvas2D()
  type Line = { text: string; x: number; y: number; font: string; color: string }
  const lines: Line[] = [], knots: number[] = []
  let y = PAD
  const write = (text: string, x: number, size: number, font: string, color: string) => {
    ctx.font = font
    for (const t of wrap(ctx, text, WIDTH - PAD - x)) {
      y += size * 1.3
      lines.push({ text: t, x, y: y - size * 0.3, font, color })
    }
  }
  write('Ariadne', PAD, 44, `44px ${PIXEL}`, C.ink)
  write(repo, PAD, 24, `24px ${MONO}`, C.light)
  y += 28
  write(question, PAD, 46, `700 46px ${DISPLAY}`, C.ink)
  y += 20
  for (const s of steps) {
    y += 24
    knots.push(y + 22)
    const name = stepName(s)
    write(name, STEP_X, 30, `30px ${MONO}`, C.ink)
    if (name !== s.file_path) write(s.file_path, STEP_X, 22, `22px ${TEXT}`, C.light)
  }
  canvas.width = WIDTH
  canvas.height = Math.ceil(y + PAD)  // known only now; setting it also resets the context

  ctx.fillStyle = C.bg
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const x = PAD + 24
  ctx.fillStyle = C.thread
  if (knots.length) ctx.fillRect(x - 4, knots[0], 8, knots[knots.length - 1] - knots[0])
  ctx.textAlign = 'center'
  ctx.font = `700 24px ${DISPLAY}`
  knots.forEach((at, i) => {
    ctx.fillStyle = C.thread
    ctx.beginPath()
    ctx.arc(x, at, 24, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = C.bg
    ctx.fillText(String(i + 1), x, at + 8)
  })
  ctx.textAlign = 'left'
  for (const l of lines) {
    ctx.font = l.font
    ctx.fillStyle = l.color
    ctx.fillText(l.text, l.x, l.y)
  }
  return new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error("This browser couldn't make the picture."))), 'image/png'))
}

// The WebM kind this browser can record a canvas as; undefined where it can't.
const clipType = () => (typeof MediaRecorder === 'undefined' || !('captureStream' in HTMLCanvasElement.prototype) ? undefined
  : ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t)))
export const canRecord = () => !!clipType()

const SETTLE = 3  // frames to wait for the view to take its final size
const FRAME_MS = 100  // the most one frame counts for: a page that hangs or is hidden doesn't use up a step's time
const LAST_MS = 1500  // the last step stays this much longer

export type Film = {
  frame: (view: HTMLCanvasElement | null) => void  // every frame the 3D view draws; null: it can't be drawn at all
  cancel: () => void
  done: Promise<Blob | null>  // null: cancelled
}

// Record the 3D view while the thread plays from step 1. The caller shows step 1 and passes on the view's frames; `onStep`
// asks for each next step. The view's names are HTML over its canvas, so the clip gets a caption of its own.
export function filmThread({ repo, question, steps }: Thread, onStep: (step: number) => void): Film {
  let finish: (blob: Blob | null) => void, fail: (e: Error) => void
  const done = new Promise<Blob | null>((yes, no) => { finish = yes; fail = no })
  let recorder: MediaRecorder | null = null, out: ReturnType<typeof canvas2D> | null = null
  let over = false, seen = 0, step = 1, spent = 0, last = 0, sceneH = 0

  const onHide = () => { if (document.hidden) recorder?.pause(); else recorder?.resume() }
  function stop(how: () => void) {
    if (over) return
    over = true
    document.removeEventListener('visibilitychange', onHide)
    how()
  }
  const release = () => { for (const t of recorder?.stream.getTracks() ?? []) t.stop() }
  const cancel = () => stop(() => { release(); finish(null) })
  const broken = (why: string) => stop(() => { release(); fail(new Error(why)) })

  function start(view: HTMLCanvasElement) {
    out = canvas2D()
    const { canvas } = out, grow = view.width > 960 ? 1 : 2, even = (n: number) => Math.max(2, n - (n % 2))  // video sizes are even
    canvas.width = even(view.width * grow)
    sceneH = even(view.height * grow)
    canvas.height = sceneH + 4 * textSize(canvas.width)
    recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: clipType(), videoBitsPerSecond: 6_000_000 })
    const parts: Blob[] = []
    recorder.ondataavailable = (e) => { if (e.data.size) parts.push(e.data) }
    recorder.onerror = () => broken("This browser couldn't record the clip.")
    recorder.onstop = () => { release(); if (parts.length) finish(new Blob(parts, { type: 'video/webm' })); else fail(new Error("This browser couldn't record the clip.")) }
    caption()
    recorder.start()
    document.addEventListener('visibilitychange', onHide)
  }
  const textSize = (width: number) => Math.max(16, Math.round(width / 55))
  function caption() {
    const { canvas, ctx } = out!, size = textSize(canvas.width), room = canvas.width - size * 2
    ctx.fillStyle = C.navy
    ctx.fillRect(0, sceneH, canvas.width, canvas.height - sceneH)
    ctx.fillStyle = C.thread  // how far along the thread this is
    ctx.fillRect(0, sceneH, (canvas.width * step) / steps.length, size / 4)
    ctx.fillStyle = C.ink
    ctx.font = `700 ${size}px ${DISPLAY}`
    ctx.fillText(cut(ctx, `Step ${step} of ${steps.length} · ${stepPlace(steps[step - 1])}`, room), size, sceneH + size * 1.7)
    ctx.fillStyle = C.light
    ctx.font = `${size}px ${TEXT}`
    ctx.fillText(cut(ctx, `Ariadne · ${repo} · ${question}`, room), size, sceneH + size * 3.2)
  }
  function draw(view: HTMLCanvasElement) {
    const { canvas, ctx } = out!, k = Math.min(canvas.width / view.width, sceneH / view.height), w = view.width * k, h = view.height * k
    ctx.fillStyle = C.bg
    ctx.fillRect(0, 0, canvas.width, sceneH)
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(view, (canvas.width - w) / 2, (sceneH - h) / 2, w, h)
  }
  function frame(view: HTMLCanvasElement | null) {
    if (over) return
    if (!view) return broken("The clip needs the 3D view, and this browser can't draw it.")
    if (++seen < SETTLE) return
    try {
      const now = performance.now()
      if (!recorder) start(view)
      else spent += Math.min(FRAME_MS, now - last)
      last = now
      if (spent >= stepMs(steps, step, true) + (step === steps.length ? LAST_MS : 0)) {
        if (step === steps.length) return stop(() => recorder!.stop())
        spent = 0
        step++
        caption()
        onStep(step)
      }
      draw(view)
    } catch {  // thrown on into the 3D view's loop, it would stop that too
      broken("This browser couldn't record the clip.")
    }
  }
  return { frame, cancel, done }
}
