/**
 * When somebody last did something, shared by every tab.
 *
 * WALL CLOCK, NOT A COUNTDOWN. A laptop that sleeps stops its timers, so a
 * timer alone would give a stranger who opens the lid the rest of the five
 * minutes. Comparing timestamps is right however long the machine was away.
 *
 * IN localStorage, because the session is shared by every tab and activity
 * has to be too: otherwise a forgotten tab would sign out the one being used.
 * The value is a time and nothing else.
 */

export const IDLE_LIMIT_MS = 5 * 60_000
/** How long before the limit the "still there?" dialog appears. */
export const IDLE_WARNING_MS = 60_000

const KEY = 'worktrack:last-activity'

/** The fallback where storage is blocked. That tab then keeps its own time. */
let inMemory: number | null = null

export function readLastActivity(): number | null {
  try {
    const stored = Number(window.localStorage.getItem(KEY))
    if (stored > 0) return stored
  } catch {
    // Storage disabled. The in-memory copy below still works for this tab.
  }
  return inMemory
}

export function markActivity(now = Date.now()): void {
  inMemory = now
  try {
    window.localStorage.setItem(KEY, String(now))
  } catch {
    // As above.
  }
}

/** Milliseconds left before the limit. Zero or less means it has passed. */
export function idleTimeLeft(now = Date.now()): number {
  const last = readLastActivity()
  // Never recorded: the first visit since this shipped. Start the clock now
  // rather than signing everybody out on the first load.
  if (last === null) return IDLE_LIMIT_MS
  // Capped, so a clock that was corrected backwards cannot buy extra time.
  return Math.min(IDLE_LIMIT_MS, IDLE_LIMIT_MS - (now - last))
}

export function isIdleExpired(now = Date.now()): boolean {
  return idleTimeLeft(now) <= 0
}
