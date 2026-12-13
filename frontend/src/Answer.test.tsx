import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import Answer from './Answer'

it('renders markdown, and citation badges that jump to their step', () => {
  const onStep = vi.fn()
  const text = '## How\n\nIt **signs** with `hmac` [1], then checks [2, 3].\n\n- one [9]\n- two\n  more\n\n```py\nx = 1 [1]\n```\n\n<b>no html</b>'
  const { container } = render(<Answer text={text} steps={3} onStep={onStep} />)
  expect(screen.getByRole('heading', { name: 'How' })).toBeTruthy()
  expect(container.querySelector('strong')!.textContent).toBe('signs')
  expect(container.querySelector('code')!.textContent).toBe('hmac')
  expect([...container.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['•one [9]', '•two more'])  // 9 isn't a step
  expect(container.querySelector('pre')!.textContent).toBe('x = 1 [1]')  // code stays as written
  expect(container.querySelector('b')).toBeNull()
  fireEvent.click(screen.getByLabelText('Go to step 3'))
  fireEvent.click(screen.getByLabelText('Go to step 1'))
  expect(onStep.mock.calls).toEqual([[3], [1]])
})
