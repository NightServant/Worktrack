'use client'

import * as React from 'react'
import { ClockIcon } from '@/components/icons'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { idleTimeLeft } from '@/lib/idleSession'

const secondsLeft = () => Math.max(0, Math.ceil(idleTimeLeft() / 1_000))

/**
 * The last minute before an idle sign-out, counted down (Gabe, 2026-12-30:
 * "Add logout warning").
 *
 * It names unsaved work because that is the one thing the sign-out costs: a
 * half-filled form is gone, and nothing on the screen after it can help.
 */
export function IdleWarningDialog({ open, onStay }: { open: boolean; onStay: () => void }) {
  const [seconds, setSeconds] = React.useState(secondsLeft)

  React.useEffect(() => {
    if (!open) return
    setSeconds(secondsLeft())
    const id = setInterval(() => setSeconds(secondsLeft()), 1_000)

    /*
      ESCAPE STAYS, AND GOES NO FURTHER. This opens over whatever was there,
      which may be a form in a dialog of its own. Both would hear the key, and
      the form would close with everything typed into it. Caught on `window`,
      before either dialog's listener on `document`.
    */
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      onStay()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      clearInterval(id)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [open, onStay])

  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onStay()}>
      <AlertDialogContent
        data-idle-warning
        className="gap-4 rounded-md border border-border-subtle bg-bg-canvas p-6 text-left ring-0 sm:max-w-[420px]"
      >
        <AlertDialogHeader className="grid-rows-none place-items-start gap-2 text-left">
          <div className="flex items-start gap-2.5">
            <ClockIcon size={18} aria-hidden className="mt-0.5 shrink-0 text-accent-default" />
            <AlertDialogTitle className="text-heading-m text-text-primary">
              still there?
            </AlertDialogTitle>
          </div>
          <AlertDialogDescription className="text-body-s text-text-muted">
            You will be logged out in{' '}
            <span className="font-bold tabular-nums text-text-primary">
              {seconds} {seconds === 1 ? 'second' : 'seconds'}
            </span>{' '}
            because there has been no activity. Anything you have not saved will be lost.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="-mx-0 -mb-0 border-t-0 bg-transparent p-0">
          <Button onClick={onStay}>stay signed in</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
