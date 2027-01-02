import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TailorAction, type TailorPhase } from '../TailorAction'

const view = (over: { running?: boolean; phase?: TailorPhase; succeeded?: boolean; noun?: string } = {}) => (
  <TailorAction
    noun="CV"
    running={false}
    phase="writing"
    succeeded={false}
    disabled={false}
    onStart={() => {}}
    {...over}
  />
)
const bar = () => screen.getByRole('progressbar', { name: /tailoring this/i })
const percent = () => Number(bar().getAttribute('aria-valuenow'))
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms))

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('the tailoring button turns into its progress', () => {
  it('names each step and never claims to be finished while the model writes', () => {
    render(view({ running: true }))
    expect(screen.queryByRole('button')).toBeNull()

    const seen: string[] = []
    let last = -1
    for (let second = 0; second < 90; second += 1) {
      const step = bar().getAttribute('aria-valuetext')!.split(',')[0]
      if (seen.at(-1) !== step) seen.push(step)
      expect(percent()).toBeGreaterThanOrEqual(last)
      last = percent()
      wait(1000)
    }
    expect(seen).toEqual([
      'reading the posting',
      'comparing it with your CV',
      'rewriting your lines',
      'polishing the wording',
      'almost there',
    ])
    expect(percent()).toBeLessThanOrEqual(95)
    // Seen as well as announced, with the fill cut at the same number, and the
    // words beside the bar rather than on it.
    const fill = document.querySelector<HTMLElement>('[data-tailor-fill]')!
    expect(screen.getByText(`${percent()}%`)).toBeInTheDocument()
    expect(fill.style.clipPath).toBe(`inset(0 ${100 - percent()}% 0 0)`)
    expect(fill.parentElement).toHaveTextContent('')
  })

  it('says when it is saving, shows 100% for a moment, then gives the button back', () => {
    const { rerender } = render(view({ running: true }))
    rerender(view({ running: true, phase: 'saving', succeeded: true }))
    expect(bar()).toHaveAttribute('aria-valuetext', 'saving your CV, 97%')

    rerender(view({ phase: 'done', succeeded: true }))
    expect(bar()).toHaveAttribute('aria-valuetext', 'done, 100%')
    wait(1000)
    expect(screen.getByRole('button', { name: 'tailor this CV' })).toBeEnabled()
  })

  it('drops the bar at once when the run failed, so it never reads as done', () => {
    const { rerender } = render(view({ running: true }))
    rerender(view({ phase: 'saving' }))
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(screen.getByRole('button')).toBeEnabled()
  })

  it('carries keyboard focus to the bar and back, and does not steal it', () => {
    const { rerender } = render(view())
    const press = () => {
      screen.getByRole('button').focus()
      fireEvent.click(screen.getByRole('button'))
      rerender(view({ running: true }))
    }
    press()
    expect(bar()).toHaveFocus()
    rerender(view())
    expect(screen.getByRole('button')).toHaveFocus()

    press()
    const elsewhere = document.body.appendChild(document.createElement('input'))
    elsewhere.focus()
    rerender(view())
    expect(elsewhere).toHaveFocus()
    elsewhere.remove()
  })

  it('calls a cover letter a letter', () => {
    render(view({ running: true, phase: 'saving', noun: 'cover letter' }))
    expect(bar()).toHaveAttribute('aria-valuetext', 'saving your letter, 97%')
  })
})
