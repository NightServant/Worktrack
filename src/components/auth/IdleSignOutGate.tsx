'use client'

import * as React from 'react'
import { usePathname } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { StatusState } from '@/components/ui/status-state'
import { IdleWarningDialog } from '@/components/auth/IdleWarningDialog'
import { isPrivatePath } from '@/lib/authRoutes'
import { clearStoredSession } from '@/lib/supabaseSession'
import { currentEnvSource, readSupabaseConfig } from '@/lib/env'

/**
 * Replaces whatever is on screen once inactivity has ended the session.
 *
 * REPLACES, NOT COVERS. The point of the timeout is that somebody walking up
 * to an unattended machine cannot read what is on it, and a dialog leaves the
 * page underneath, in view and in the document.
 *
 * AROUND THE WHOLE APP, not in `(app)/layout`, because a signed-in person can
 * also be idle on /privacy or halfway through a password reset.
 */
export function IdleSignOutGate({ children }: { children: React.ReactNode }) {
  const { idleSignedOut, idleWarning, stayActive } = useAuth()
  if (idleSignedOut) return <IdleSignedOutScreen />
  return (
    <>
      {children}
      <IdleWarningDialog open={idleWarning} onStay={stayActive} />
    </>
  )
}

function IdleSignedOutScreen() {
  const pathname = usePathname()
  const queryClient = useQueryClient()

  // The cached rows of the person who left, dropped with the screen.
  React.useEffect(() => queryClient.clear(), [queryClient])

  const href =
    pathname && isPrivatePath(pathname) ? `/login?next=${encodeURIComponent(pathname)}` : '/login'

  return (
    <main
      data-idle-signed-out
      className="grid min-h-screen place-items-center bg-bg-canvas px-gutter"
    >
      <StatusState
        kind="expired"
        titleAs="h1"
        title="you've been logged out"
        message="There was no activity for 5 minutes, so Worktrack logged you out to protect your account. Everything you saved is still there."
        action={
          <Button
            onClick={() => {
              // The server may still be answering the sign-out. Without this
              // the cookie goes along and /login bounces to the dashboard.
              clearStoredSession(readSupabaseConfig(currentEnvSource()).url)
              // A document load, so nothing in memory outlives the session.
              window.location.assign(href)
            }}
          >
            sign in again
          </Button>
        }
      />
    </main>
  )
}
