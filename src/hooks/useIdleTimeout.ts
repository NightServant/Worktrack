'use client'

import { useEffect, useRef } from 'react'
import { idleTimeLeft, isIdleExpired, markActivity } from '@/lib/idleSession'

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

/** Calls `onIdle` once nobody has touched any tab for the idle limit. */
export function useIdleTimeout(active: boolean, onIdle: () => void): void {
  const onIdleRef = useRef(onIdle)
  useEffect(() => {
    onIdleRef.current = onIdle
  })

  useEffect(() => {
    if (!active) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let done = false
    let lastWrite = Date.now()
    markActivity(lastWrite)

    const check = () => {
      if (done) return
      clearTimeout(timer)
      const left = idleTimeLeft()
      if (left <= 0) {
        done = true
        onIdleRef.current()
        return
      }
      // Re-read when it fires: another tab may have been used since.
      timer = setTimeout(check, left)
    }

    const onActivity = () => {
      const now = Date.now()
      if (done || Math.abs(now - lastWrite) < WRITE_EVERY_MS) return
      // EXPIRY FIRST. After a sleep, the mouse move that wakes the screen can
      // arrive before the timer does, and must not renew what already ended.
      if (isIdleExpired(now)) return check()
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
      clearTimeout(timer)
      for (const type of ACTIVITY) window.removeEventListener(type, onActivity, options)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('focus', check)
      window.removeEventListener('pageshow', check)
    }
  }, [active])
}
