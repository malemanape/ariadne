import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { motion } from './test/setup'
import ThreadPlayer from './ThreadPlayer'

const steps = (n: number) => Array.from({ length: n }, (_, i) => ({ node_id: `n${i}`, file_path: `pkg/f${i}.py`, kind: 'function', name: `Signer.f${i}` }))

describe('ThreadPlayer (the yarn ribbon)', () => {
  afterEach(() => {
    motion.reduced = false
    vi.useRealTimers()
  })

  it('shows the whole thread until a step is picked', () => {
    render(<ThreadPlayer steps={steps(5)} step={undefined} onStep={() => {}} />)
    expect(screen.getByText('All 5 steps')).toBeTruthy()
    expect(screen.queryByText('Show all')).toBeNull()
  })

  it('names the step and its file, steps with the buttons and knots, and shows all again', () => {
    const onStep = vi.fn()
    render(<ThreadPlayer steps={steps(5)} step={2} onStep={onStep} />)
    expect(screen.getByText('Step 2 of 5 · Signer.f1() in f1.py')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Next step'))
    fireEvent.click(screen.getByLabelText('Previous step'))
    fireEvent.click(screen.getByLabelText('Step 5: Signer.f4() in f4.py'))
    fireEvent.click(screen.getByText('Show all'))
    expect(onStep.mock.calls).toEqual([[3], [1], [5], [undefined]])
  })

  it('numbers its knots like the thread, and names the focus button with its F shortcut', () => {
    const onFocus = vi.fn()
    render(<ThreadPlayer steps={steps(4)} step={2} onStep={() => {}} onFocus={onFocus} />)
    expect(screen.getAllByRole('button', { name: /^Step \d/ }).map((b) => b.textContent)).toEqual(['1', '2', '3', '4'])
    fireEvent.click(screen.getByRole('button', { name: 'Only the thread' }))
    fireEvent.keyDown(window, { key: 'f' })
    expect(onFocus.mock.calls).toEqual([[true], [true]])
  })

  it('steps with , . and the page keys, and with the arrows only when the camera does not use them', () => {
    const onStep = vi.fn()
    const { rerender } = render(<ThreadPlayer steps={steps(5)} step={2} onStep={onStep} arrows={false} />)
    for (const key of [',', '.', 'PageUp', 'PageDown', 'ArrowRight']) fireEvent.keyDown(window, { key })
    expect(onStep.mock.calls).toEqual([[1], [3], [1], [3]])
    rerender(<ThreadPlayer steps={steps(5)} step={2} onStep={onStep} />)
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(onStep).toHaveBeenCalledTimes(5)
  })

  it('plays from the start and advances on a timer', () => {
    vi.useFakeTimers()
    const onStep = vi.fn()
    const { rerender } = render(<ThreadPlayer steps={steps(3)} step={undefined} onStep={onStep} />)
    fireEvent.click(screen.getByText('Play'))
    expect(onStep).toHaveBeenLastCalledWith(1)  // at the end, Play replays from step 1
    rerender(<ThreadPlayer steps={steps(3)} step={1} onStep={onStep} />)
    act(() => { vi.advanceTimersByTime(2600) })
    expect(onStep).toHaveBeenLastCalledWith(2)
  })

  it('offers no autoplay when reduced motion is preferred', () => {
    motion.reduced = true
    render(<ThreadPlayer steps={steps(3)} step={undefined} onStep={() => {}} />)
    expect(screen.queryByText('Play')).toBeNull()
    expect(screen.getByLabelText('Previous step')).toBeTruthy()
  })
})
