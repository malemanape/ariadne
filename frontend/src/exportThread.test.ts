import { afterEach, expect, it, vi } from 'vitest'
import { canRecord, download, filmThread, threadPicture, wrap, type Thread } from './exportThread'
import { fakeCanvas } from './test/canvas'

const THREAD: Thread = {
  repo: 'pallets/itsdangerous', question: 'How does signing work?',
  steps: [
    { node_id: 's', kind: 'function', name: 'Signer.sign', file_path: 'src/signer.py' },
    { node_id: 'w', kind: 'function', name: 'want_bytes', file_path: 'src/encoding.py' },
    { node_id: 'r', kind: 'file', name: 'README.md', file_path: 'README.md' },
  ],
}
const view = Object.assign(document.createElement('canvas'), { width: 401, height: 300 })
let fake: ReturnType<typeof fakeCanvas>
afterEach(() => fake.undo())

it('writes the title, repo, question and numbered steps on the picture', async () => {
  fake = fakeCanvas()
  const blob = await threadPicture(THREAD)
  expect(blob.type).toBe('image/png')
  expect(fake.written).toEqual(['1', '2', '3', 'Ariadne', 'pallets/itsdangerous', 'How does signing work?',
    'Signer.sign()', 'src/signer.py', 'want_bytes()', 'src/encoding.py', 'README.md'])  // a file at the root is named once
})

it('breaks long text at spaces and name marks, and anywhere if it must', () => {
  fake = fakeCanvas()
  const ctx = fake.ctx as unknown as CanvasRenderingContext2D
  expect(wrap(ctx, 'How does signing work?', 100)).toEqual(['How does', 'signing', 'work?'])
  expect(wrap(ctx, 'src/signer/timed_file.py', 100)).toEqual(['src/', 'signer/', 'timed_', 'file.py'])
  expect(wrap(ctx, 'abcdefghijklm', 100)).toEqual(['abcdefghij', 'klm'])
})

it('names the file after the repo and the question, in any script', () => {
  fake = fakeCanvas()
  download(new Blob(), THREAD, 'png')
  download(new Blob(), { ...THREAD, question: '署名は? <a>/..' }, 'webm')
  expect(fake.saved.map((s) => s.name)).toEqual(['ariadne-pallets-itsdangerous-how-does-signing-work.png', 'ariadne-pallets-itsdangerous-署名は-a.webm'])
})

it('records the thread step by step, longer where it changes folder, then stops by itself', async () => {
  fake = fakeCanvas()
  const onStep = vi.fn(), film = filmThread(THREAD, onStep), at: number[] = []
  for (let i = 0; i < 200; i++) {
    film.frame(view)
    while (at.length < onStep.mock.calls.length) at.push(i)
  }
  expect(onStep.mock.calls).toEqual([[2], [3]])
  expect(at[1] - at[0]).toBe(26)  // 2.6 s in the same folder
  const blob = await film.done
  expect(blob).toMatchObject({ type: 'video/webm', size: 4 })
  expect(fake.recorders).toHaveLength(1)
  expect(fake.recorders[0].options.mimeType).toBe('video/webm;codecs=vp8')
  expect(fake.recorders[0].calls).toEqual(['start', 'stop'])
  expect(fake.release).toHaveBeenCalled()
  // One frame each until the last step has had its 5 s (another folder) and a bit: 26 + 26 + 65.
  expect(fake.ctx.drawImage).toHaveBeenCalledTimes(117)
  expect(fake.written).toEqual(['Step 1 of 3 · Signer.sign() in signer.py', 'Step 2 of 3 · want_bytes() in encoding.py', 'Step 3 of 3 · README.md']
    .flatMap((step) => [step, 'Ariadne · pallets/itsdangerous · How does signing work?']))
})

it('waits while the tab is hidden, and saves nothing when cancelled', async () => {
  fake = fakeCanvas()
  const film = filmThread(THREAD, () => {})
  for (let i = 0; i < 5; i++) film.frame(view)
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  document.dispatchEvent(new Event('visibilitychange'))
  hidden.mockReturnValue(false)
  document.dispatchEvent(new Event('visibilitychange'))
  expect(fake.recorders[0].calls).toEqual(['start', 'pause', 'resume'])
  film.cancel()
  expect(await film.done).toBeNull()
  const drawn = fake.ctx.drawImage.mock.calls.length
  film.frame(view)
  expect(fake.ctx.drawImage).toHaveBeenCalledTimes(drawn)
})

it('fails in plain words when the view or the recorder breaks, without breaking the view', async () => {
  fake = fakeCanvas()
  const blind = filmThread(THREAD, () => {})
  blind.frame(null)
  await expect(blind.done).rejects.toThrow('needs the 3D view')
  const film = filmThread(THREAD, () => {})
  fake.ctx.drawImage.mockImplementation(() => { throw new Error('InvalidStateError') })
  for (let i = 0; i < 5; i++) film.frame(view)
  await expect(film.done).rejects.toThrow("couldn't record the clip")
})

it('knows where a canvas can be recorded as WebM', () => {
  fake = fakeCanvas({ records: null })
  expect(canRecord()).toBe(false)
  fake.undo()
  fake = fakeCanvas({ records: ['video/mp4'] })  // an older Safari
  expect(canRecord()).toBe(false)
  fake.undo()
  fake = fakeCanvas()
  expect(canRecord()).toBe(true)
})
