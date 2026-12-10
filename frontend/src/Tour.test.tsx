import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import Tour, { type TourStop } from './Tour'

const STOPS: TourStop[] = [
  { node_id: 'a', file_path: 'pkg/__init__.py', start_line: 1, blurb: 'The public API.' },
  { node_id: 'b', file_path: 'pkg/core.py', start_line: 1, blurb: null },
]

describe('Tour', () => {
  it('shows the current stop with its blurb and moves between stops', () => {
    const onStep = vi.fn(), onSelect = vi.fn()
    render(<Tour stops={STOPS} step={1} onStep={onStep} onEnd={() => {}} onSelect={onSelect} />)
    expect(screen.getByText(/stop 1 of 2/)).toBeTruthy()
    expect(screen.getByText('The public API.')).toBeTruthy()
    expect((screen.getByText('‹ Back') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByText('Next ›'))
    fireEvent.click(screen.getByText('pkg/__init__.py'))
    expect(onStep).toHaveBeenCalledWith(2)
    expect(onSelect).toHaveBeenCalledWith('a')
  })

  it('says so when a stop has no blurb, and can end', () => {
    const onEnd = vi.fn()
    render(<Tour stops={STOPS} step={2} onStep={() => {}} onEnd={onEnd} onSelect={() => {}} />)
    expect(screen.getByText('No description for this stop.')).toBeTruthy()
    expect((screen.getByText('Next ›') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByText('End tour'))
    expect(onEnd).toHaveBeenCalled()
  })
})
