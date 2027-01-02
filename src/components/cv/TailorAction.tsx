'use client'

import * as React from 'react'
import { Button } from '@/components/ui/button'
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion'

export type TailorPhase = 'writing' | 'saving' | 'done'

/**
 * How quickly the bar slows down while the model writes.
 *
 * THE PERCENTAGE IS AN ESTIMATE, because the provider reports nothing until it
 * answers. So the bar follows a curve instead of a clock: about half way at
 * twenty seconds, 92% at the ninety-second limit, always moving and never at
 * 100. `saving` and `done` are real events and are the only way past 95.
 */
const PACE_MS = 25_000
const WRITING_CEILING = 95
/** Long enough to see the bar complete before the button returns. */
const DONE_HOLD_MS = 900

function percentAt(phase: TailorPhase, elapsedMs: number): number {
  if (phase === 'done') return 100
  if (phase === 'saving') return 97
  return Math.round(WRITING_CEILING * (1 - Math.exp(-elapsedMs / PACE_MS)))
}

function stepAt(phase: TailorPhase, percent: number, document: string): string {
  if (phase === 'done') return 'done'
  if (phase === 'saving') return `saving your ${document}`
  if (percent < 20) return 'reading the posting'
  if (percent < 45) return `comparing it with your ${document}`
  if (percent < 70) return 'rewriting your lines'
  if (percent < 88) return 'polishing the wording'
  return 'almost there'
}

function TailorProgress({
  ref,
  phase,
  noun,
  buttonWidth,
}: {
  ref: React.Ref<HTMLDivElement>
  phase: TailorPhase
  noun: string
  buttonWidth: number
}) {
  const [elapsed, setElapsed] = React.useState(0)
  const reducedMotion = usePrefersReducedMotion()
  const wordsRef = React.useRef<HTMLDivElement>(null)
  const barRef = React.useRef<HTMLDivElement>(null)
  const fillRef = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    const started = Date.now()
    const timer = setInterval(() => setElapsed(Date.now() - started), 500)
    return () => clearInterval(timer)
  }, [])

  // THE BUTTON BECOMES THE BAR: the orange block flattens into the thin line,
  // widens to the column, and drains back to the start. The words fade in above.
  React.useLayoutEffect(() => {
    const bar = barRef.current
    if (reducedMotion || !buttonWidth || !bar?.animate) return
    const timing = { duration: 450, easing: 'cubic-bezier(0.2, 0, 0, 1)' }
    bar.animate(
      [
        { width: `${buttonWidth}px`, height: '32px' },
        // The resting size as written in the classes, not as measured: a
        // measurement taken while an earlier run is playing reads the button.
        { width: '100%', height: '6px' },
      ],
      timing
    )
    fillRef.current?.animate(
      { clipPath: ['inset(0 0 0 0)', 'inset(0 0 0 0)', 'inset(0 100% 0 0)'] },
      timing
    )
    wordsRef.current?.animate({ opacity: [0, 1] }, { duration: 200, delay: 200, fill: 'backwards' })
  }, [buttonWidth, reducedMotion])

  const percent = percentAt(phase, elapsed)
  const step = stepAt(phase, percent, noun === 'CV' ? 'CV' : 'letter')

  return (
    // AS TALL AS THE BUTTON IT REPLACES (`h-8`): one line of words over a 6px
    // bar, so nothing below it moves when a run starts or ends.
    <div
      ref={ref}
      tabIndex={-1}
      role="progressbar"
      aria-label={`tailoring this ${noun}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={`${step}, ${percent}%`}
      className="relative h-8 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-default focus-visible:ring-offset-2 focus-visible:ring-offset-bg-canvas"
    >
      <div
        ref={wordsRef}
        className="flex items-baseline justify-between gap-3 text-body-s font-medium text-text-primary"
      >
        <span className="truncate">{step}</span>
        <span className="tabular-nums">{percent}%</span>
      </div>
      <div
        ref={barRef}
        className="absolute bottom-0 left-0 h-1.5 w-full overflow-hidden rounded-md bg-bg-inset"
      >
        <div
          ref={fillRef}
          data-tailor-fill
          style={{ clipPath: `inset(0 ${100 - percent}% 0 0)` }}
          className="h-full bg-accent-default transition-[clip-path] duration-500 ease-linear motion-reduce:transition-none"
        />
      </div>
    </div>
  )
}

/** The tailoring button, which turns into its own progress bar while it runs. */
export function TailorAction({
  noun,
  running,
  phase,
  succeeded,
  disabled,
  onStart,
}: {
  noun: string
  running: boolean
  phase: TailorPhase
  /** Whether the model answered. A failure skips `done` and shows its error. */
  succeeded: boolean
  disabled: boolean
  onStart: () => void
}) {
  const [wasRunning, setWasRunning] = React.useState(running)
  const [holding, setHolding] = React.useState(false)
  const [buttonWidth, setButtonWidth] = React.useState(0)
  if (wasRunning !== running) {
    setWasRunning(running)
    setHolding(!running && succeeded)
  }

  React.useEffect(() => {
    if (!holding) return
    const timer = setTimeout(() => setHolding(false), DONE_HOLD_MS)
    return () => clearTimeout(timer)
  }, [holding])

  const busy = running || holding
  const buttonRef = React.useRef<HTMLButtonElement>(null)
  const progressRef = React.useRef<HTMLDivElement>(null)
  const pressed = React.useRef(false)

  // One control replaces the other, so keyboard focus is carried across both
  // ways -- unless the reader has moved it somewhere else in the meantime.
  React.useLayoutEffect(() => {
    if (!pressed.current) return
    if (busy) {
      progressRef.current?.focus({ preventScroll: true })
      return
    }
    pressed.current = false
    if (document.activeElement === document.body) buttonRef.current?.focus({ preventScroll: true })
  }, [busy])

  if (busy) {
    return (
      <div className="flex flex-col gap-2">
        <TailorProgress
          ref={progressRef}
          phase={running ? phase : 'done'}
          noun={noun}
          buttonWidth={buttonWidth}
        />
        <p className="text-body-s text-text-muted">
          this can take up to 90 seconds. keep this page open.
        </p>
      </div>
    )
  }

  return (
    <Button
      ref={buttonRef}
      size="s"
      className="w-fit"
      disabled={disabled}
      onClick={(event) => {
        pressed.current = true
        setButtonWidth(event.currentTarget.offsetWidth)
        onStart()
      }}
    >
      {`tailor this ${noun}`}
    </Button>
  )
}
