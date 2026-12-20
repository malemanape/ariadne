import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { KnotGroup } from './Knot'
import { stepRuns } from './steps'

const at = (name: string) => ({ node_id: name, file_path: 'src/signer.py', kind: 'function', name })

it('writes several steps as runs, with the current one standing alone', () => {
  expect(stepRuns([1, 3, 4, 5, 6])).toEqual(['1', '3–6'])
  expect(stepRuns([1, 3, 4, 5, 6], 4)).toEqual(['1', '3', '4', '5', '6'])
  expect(stepRuns([2, 3, 7, 8, 9, 10], 10)).toEqual(['2', '3', '7–9', '10'])
})

it('collapses steps on one card into a badge like 1·3–6 that opens a list of them', () => {
  const onGo = vi.fn()
  const steps = [1, 3, 4, 5, 6].map((n) => ({ n, step: at(`s${n}`), state: 'next' as const }))
  render(<KnotGroup steps={steps} onGo={onGo} />)
  const badge = screen.getByRole('button', { name: 'Steps 1, 3–6: signer.py' })
  expect(badge.textContent).toBe('1·3–6')
  fireEvent.click(badge)
  expect(badge.getAttribute('aria-expanded')).toBe('true')
  fireEvent.click(screen.getByRole('button', { name: /s5\(\)/ }))
  expect(onGo).toHaveBeenCalledWith(5)
  expect(screen.queryByRole('list')).toBeNull()
})

it('highlights the current step within the badge and closes its list with Esc', () => {
  const steps = [1, 3, 4].map((n) => ({ n, step: at(`s${n}`), state: n < 3 ? 'done' as const : n === 3 ? 'current' as const : 'next' as const }))
  render(<KnotGroup steps={steps} onGo={() => {}} />)
  const badge = screen.getByRole('button', { current: 'step' })
  expect(badge.getAttribute('aria-label')).toBe('Steps 1, 3, 4: signer.py (step 3 current)')
  expect(screen.getByText('3').className).toMatch(/text-impact/)
  fireEvent.click(badge)
  fireEvent.keyDown(badge, { key: 'Escape' })
  expect(screen.queryByRole('list')).toBeNull()
})
