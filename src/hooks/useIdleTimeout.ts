'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { IDLE_WARNING_MS, idleTimeLeft, isIdleExpired, markActivity } from '@/lib/idleSession'

/**
 * What counts as somebody being there.
 *
 * NOT `scroll` or `focusin`: the app scrolls and moves focus by itself, and
 * that would keep an empty chair signed in. Wheel, touch and keys cover the
 * scrolling a person does.
 */
const ACTIVITY = [
  'pointerdown',
  'pointermove',
  'keydown',
  'input',
  'click',
  'wheel',
  'touchstart',
  'touchmove',
] as const

/** Pointer moves arrive by the hundred; one write a second is plenty. */
const WRITE_EVERY_MS = 1_000

/**
 * Calls `onIdle` once nobody has touched any tab for the idle limit.
 *
 * `warning` is true for the last minute of it, and ONLY `stay` ENDS IT in this
 * tab (or somebody using another one). If a mouse move did, the dialog would
 * vanish as the hand reached for its button, and the click meant for the
 * button would land on whatever is underneath.
 */
export function useIdleTimeout(
  active: boolean,
  onIdle: () => void
): { warning: boolean; stay: () => void } {
  const [warning, setWarning] = useState(false)
  const checkRef = useRef<() => void>(() => {})
  const onIdleRef = useRef(onIdle)
  useEffect(() => {
    onIdleRef.current = onIdle
  })

  useEffect(() => {
    if (!active) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let done = false
    let warned = false
    let lastWrite = Date.now()
    markActivity(lastWrite)

    const warn = (next: boolean) => {
      warned = next
      setWarning(next)
    }

    const check = () => {
      if (done) return
      clearTimeout(timer)
      const left = idleTimeLeft()
      if (left <= 0) {
        done = true
        warn(false)
        onIdleRef.current()
        return
      }
      // Re-read when it fires: another tab may have been used since. Every
      // second during the warning, so staying in one tab clears them all.
      const warnIn = left - IDLE_WARNING_MS
      warn(warnIn <= 0)
      timer = setTimeout(check, warnIn > 0 ? warnIn : Math.min(left, 1_000))
    }
    checkRef.current = check

    const onActivity = () => {
      const now = Date.now()
      if (done || Math.abs(now - lastWrite) < WRITE_EVERY_MS) return
      // EXPIRY FIRST. After a sleep, the mouse move that wakes the screen can
      // arrive before the timer does, and must not renew what already ended.
      if (isIdleExpired(now)) return check()
      if (warned) return
      lastWrite = now
      markActivity(now)
    }

    check()
    const options = { capture: true, passive: true } as const
    for (const type of ACTIVITY) window.addEventListener(type, onActivity, options)
    // Background tabs have their timers slowed, so ask again on return.
    document.addEventListener('visibilitychange', check)
    window.addEventListener('focus', check)
    window.addEventListener('pageshow', check)

    return () => {
      done = true
      setWarning(false)
      clearTimeout(timer)
      for (const type of ACTIVITY) window.removeEventListener(type, onActivity, options)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('focus', check)
      window.removeEventListener('pageshow', check)
    }
  }, [active])

  const stay = useCallback(() => {
    // Too late: the limit passed while the dialog was up, on a machine that
    // slept. `check` ends the session rather than renewing it.
    if (!isIdleExpired()) markActivity()
    checkRef.current()
  }, [])

  return { warning, stay }
}
