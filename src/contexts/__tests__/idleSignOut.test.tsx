import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

/**
 * Five minutes without activity ends the session and says so (Gabe,
 * 2026-12-30), driven through the real provider and the real screen.
 */

const getSession = vi.hoisted(() => vi.fn())
const signOutFn = vi.hoisted(() => vi.fn())
const signInFn = vi.hoisted(() => vi.fn())
const pathname = vi.hoisted(() => ({ value: '/applications/42' }))
let emit: (event: string, session: unknown) => void = () => {}

vi.mock('next/navigation', () => ({ usePathname: () => pathname.value }))
vi.mock('@/lib/supabase', () => ({
  hasValidSupabaseConfig: true,
  supabaseConfigError: null,
  supabase: {
    auth: {
      getSession,
      signOut: signOutFn,
      signInWithPassword: signInFn,
      onAuthStateChange: (cb: typeof emit) => {
        emit = cb
        return { data: { subscription: { unsubscribe: () => {} } } }
      },
    },
  },
}))
vi.mock('@/lib/env', () => ({
  currentEnvSource: () => ({}),
  readSupabaseConfig: () => ({ isConfigured: true, url: 'https://abc.supabase.co', anonKey: 'k' }),
}))

import { AuthProvider, useAuth } from '../AuthContext'
import { IdleSignOutGate } from '@/components/auth/IdleSignOutGate'
import { IDLE_LIMIT_MS } from '@/lib/idleSession'

const STAMP = 'worktrack:last-activity'
const STORED = 'sb-abc-auth-token'
const SESSION = { user: { id: 'u1' } }
const MINUTE = 60_000

let queryClient: QueryClient
let auth: ReturnType<typeof useAuth>

function Page() {
  auth = useAuth()
  return <p>{auth.user ? 'PRIVATE ROWS' : `no user, expired=${auth.sessionExpired}`}</p>
}

async function open() {
  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <IdleSignOutGate>
          <Page />
        </IdleSignOutGate>
      </AuthProvider>
    </QueryClientProvider>
  )
  await act(() => vi.advanceTimersByTimeAsync(0))
}

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
/** The clock moves and no timer runs: a closed lid. */
const sleep = (ms: number) => vi.setSystemTime(Date.now() + ms)
const loggedOut = () => screen.queryByRole('heading', { name: "you've been logged out" })

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  localStorage.clear()
  // The module keeps a copy for browsers with storage blocked; start it fresh.
  localStorage.setItem(STAMP, String(Date.now()))
  pathname.value = '/applications/42'
  queryClient = new QueryClient()
  getSession.mockResolvedValue({ data: { session: SESSION } })
  signOutFn.mockImplementation(async () => {
    emit('SIGNED_OUT', null)
    return { error: null }
  })
  signInFn.mockImplementation(async () => {
    emit('SIGNED_IN', SESSION)
    return { error: null }
  })
})
afterEach(() => vi.useRealTimers())

describe('signing out an idle session', () => {
  it('is five minutes', () => expect(IDLE_LIMIT_MS).toBe(5 * MINUTE))

  it('replaces the page with a screen that says so, and not a moment early', async () => {
    await open()
    await wait(5 * MINUTE - 1)
    expect(screen.getByText('PRIVATE ROWS')).toBeInTheDocument()

    await wait(1)
    expect(loggedOut()).toBeInTheDocument()
    expect(screen.getByText(/no activity for 5 minutes/)).toBeInTheDocument()
    // Replaced, not covered: a dialog would leave it readable underneath.
    expect(screen.queryByText('PRIVATE ROWS')).not.toBeInTheDocument()
  })

  it('ends this browser only, and drops the cached rows', async () => {
    await open()
    queryClient.setQueryData(['applications'], ['a row'])
    localStorage.setItem(STORED, 'x')
    await wait(5 * MINUTE)
    expect(signOutFn).toHaveBeenCalledTimes(1)
    expect(signOutFn).toHaveBeenCalledWith({ scope: 'local' })
    expect(localStorage.getItem(STORED)).toBeNull()
    expect(queryClient.getQueryData(['applications'])).toBeUndefined()
  })

  it('works with the network down', async () => {
    signOutFn.mockRejectedValue(new Error('Failed to fetch'))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await open()
    localStorage.setItem(STORED, 'x')
    await wait(5 * MINUTE)
    expect(loggedOut()).toBeInTheDocument()
    expect(localStorage.getItem(STORED)).toBeNull()
  })

  it.each(['pointerMove', 'keyDown', 'wheel', 'touchStart'] as const)(
    'starts the five minutes again on %s',
    async (event) => {
      await open()
      await wait(3 * MINUTE)
      fireEvent[event](document.body)
      await wait(4 * MINUTE)
      expect(screen.getByText('PRIVATE ROWS')).toBeInTheDocument()
      await wait(MINUTE)
      expect(loggedOut()).toBeInTheDocument()
    }
  )

  it('does not count the app scrolling itself', async () => {
    await open()
    await wait(3 * MINUTE)
    fireEvent.scroll(document.body)
    await wait(2 * MINUTE)
    expect(loggedOut()).toBeInTheDocument()
  })

  it('leaves somebody who is not signed in alone', async () => {
    getSession.mockResolvedValue({ data: { session: null } })
    await open()
    await wait(10 * MINUTE)
    expect(loggedOut()).not.toBeInTheDocument()
    expect(signOutFn).not.toHaveBeenCalled()
  })
})

describe('the warning in the last minute', () => {
  const warning = () => screen.queryByRole('alertdialog', { name: 'still there?' })

  it('appears at four minutes and counts down to the sign-out', async () => {
    await open()
    await wait(4 * MINUTE - 1)
    expect(warning()).not.toBeInTheDocument()
    await wait(1)
    expect(warning()).toHaveTextContent('60 seconds')
    await wait(59_000)
    expect(warning()).toHaveTextContent('1 second ')
    await wait(1_000)
    expect(warning()).not.toBeInTheDocument()
    expect(loggedOut()).toBeInTheDocument()
  })

  it('gives a full five minutes to somebody who stays', async () => {
    await open()
    await wait(4.5 * MINUTE)
    fireEvent.click(screen.getByRole('button', { name: 'stay signed in' }))
    await wait(0)
    expect(warning()).not.toBeInTheDocument()
    await wait(4 * MINUTE - 1)
    expect(warning()).not.toBeInTheDocument()
    await wait(MINUTE + 1)
    expect(loggedOut()).toBeInTheDocument()
  })

  it('stays on Escape, without the dialog underneath hearing it', async () => {
    // That dialog may be a half-filled form, and Escape would close it.
    const underneath = vi.fn()
    document.addEventListener('keydown', underneath)
    await open()
    await wait(4 * MINUTE)
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    await wait(0)
    document.removeEventListener('keydown', underneath)
    expect(warning()).not.toBeInTheDocument()
    expect(underneath).not.toHaveBeenCalled()
    expect(screen.getByText('PRIVATE ROWS')).toBeInTheDocument()
  })

  it('does not vanish under a hand reaching for the button', async () => {
    await open()
    await wait(4 * MINUTE)
    fireEvent.pointerMove(document.body)
    await wait(1_000)
    expect(warning()).toBeInTheDocument()
  })

  it('goes away when another tab is used', async () => {
    await open()
    await wait(4 * MINUTE)
    localStorage.setItem(STAMP, String(Date.now()))
    await wait(1_000)
    expect(warning()).not.toBeInTheDocument()
  })

  it('cannot renew a session that ran out while it was up', async () => {
    await open()
    await wait(4 * MINUTE)
    sleep(30 * MINUTE)
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'stay signed in' })))
    expect(loggedOut()).toBeInTheDocument()
  })
})

describe('a machine that was asleep or closed', () => {
  it('does not let the mouse move that wakes it renew the session', async () => {
    await open()
    sleep(30 * MINUTE)
    await act(async () => void fireEvent.pointerMove(document.body))
    expect(loggedOut()).toBeInTheDocument()
  })

  it('checks on return to the tab without waiting for the timer', async () => {
    await open()
    sleep(30 * MINUTE)
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
    expect(loggedOut()).toBeInTheDocument()
  })

  it('is not undone by the token refresh that waking triggers', async () => {
    await open()
    sleep(30 * MINUTE)
    act(() => emit('TOKEN_REFRESHED', SESSION))
    await wait(0)
    expect(loggedOut()).toBeInTheDocument()
  })

  it('never shows the page when it is opened again later', async () => {
    localStorage.setItem(STAMP, String(Date.now() - 6 * MINUTE))
    await open()
    expect(loggedOut()).toBeInTheDocument()
    expect(signOutFn).toHaveBeenCalled()
  })

  it('keeps somebody who reloads within the limit', async () => {
    localStorage.setItem(STAMP, String(Date.now() - 4 * MINUTE))
    await open()
    expect(screen.getByText('PRIVATE ROWS')).toBeInTheDocument()
  })
})

describe('several tabs', () => {
  it('stays signed in while another tab is being used', async () => {
    await open()
    await wait(4 * MINUTE)
    localStorage.setItem(STAMP, String(Date.now()))
    await wait(4 * MINUTE)
    expect(screen.getByText('PRIVATE ROWS')).toBeInTheDocument()
  })

  it('gives the same reason when another tab timed out first', async () => {
    await open()
    sleep(5 * MINUTE)
    act(() => emit('SIGNED_OUT', null))
    expect(loggedOut()).toBeInTheDocument()
  })

  it('still calls a session the server ended an expiry', async () => {
    await open()
    await wait(MINUTE)
    act(() => emit('SIGNED_OUT', null))
    expect(screen.getByText('no user, expired=true')).toBeInTheDocument()
  })
})

describe('coming back', () => {
  it('signs in after a long absence without being thrown out again', async () => {
    getSession.mockResolvedValue({ data: { session: null } })
    localStorage.setItem(STAMP, String(Date.now() - 60 * MINUTE))
    await open()
    await act(() => auth.signIn('a@b.co', 'pw'))
    await wait(0)
    expect(screen.getByText('PRIVATE ROWS')).toBeInTheDocument()
    expect(signOutFn).not.toHaveBeenCalled()
  })

  it.each([
    ['/applications/42', '/login?next=%2Fapplications%2F42'],
    ['/privacy', '/login'],
  ])('offers a way back from %s', async (from, to) => {
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    pathname.value = from
    await open()
    await wait(5 * MINUTE)
    fireEvent.click(screen.getByRole('button', { name: 'sign in again' }))
    expect(assign).toHaveBeenCalledWith(to)
    vi.unstubAllGlobals()
  })
})
