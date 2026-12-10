import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { motion } from './test/setup'
import ThreadPlayer from './ThreadPlayer'

describe('ThreadPlayer', () => {
  afterEach(() => {
    motion.reduced = false
    vi.useRealTimers()
  })

  it('shows the whole thread until a step is picked', () => {
    render(<ThreadPlayer total={5} step={undefined} onStep={() => {}} />)
    expect(screen.getByText('All 5 steps')).toBeTruthy()
    expect(screen.queryByText('Show all')).toBeNull()
  })

  it('steps back and forward, and shows all again', () => {
    const onStep = vi.fn()
    render(<ThreadPlayer total={5} step={2} onStep={onStep} />)
    expect(screen.getByText('Step 2 of 5')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Next step'))
    fireEvent.click(screen.getByLabelText('Previous step'))
    fireEvent.click(screen.getByText('Show all'))
    expect(onStep.mock.calls).toEqual([[3], [1], [undefined]])
  })

  it('plays from the start and advances on a timer', () => {
    vi.useFakeTimers()
    const onStep = vi.fn()
    const { rerender } = render(<ThreadPlayer total={3} step={undefined} onStep={onStep} />)
    fireEvent.click(screen.getByText('Play'))
    expect(onStep).toHaveBeenLastCalledWith(1)  // at the end, Play replays from step 1
    rerender(<ThreadPlayer total={3} step={1} onStep={onStep} />)
    act(() => { vi.advanceTimersByTime(1200) })
    expect(onStep).toHaveBeenLastCalledWith(2)
  })

  it('offers no autoplay when reduced motion is preferred', () => {
    motion.reduced = true
    render(<ThreadPlayer total={3} step={undefined} onStep={() => {}} />)
    expect(screen.queryByText('Play')).toBeNull()
    expect(screen.getByLabelText('Previous step')).toBeTruthy()
  })
})
