import { useEffect, useState } from 'react'
import { useNavigation } from 'react-router-dom'

/** Navigations faster than this never show the bar (no flicker on instant pages). */
const SHOW_DELAY_MS = 150
const TRICKLE_MS = 200
const HIDE_AFTER_MS = 400

/**
 * Thin progress bar at the top of the window while the router is navigating: loading a
 * lazy page's code and running route loaders. Must render inside the data router.
 */
export function TopLoader() {
  const isNavigating = useNavigation().state !== 'idle'
  // null = hidden; otherwise 0–1 progress.
  const [progress, setProgress] = useState<number | null>(null)

  useEffect(() => {
    if (isNavigating) {
      const start = window.setTimeout(() => setProgress(0.1), SHOW_DELAY_MS)
      // Creep towards 90% — the real end is unknown until the navigation settles.
      const trickle = window.setInterval(
        () => setProgress((p) => (p === null ? p : p + (0.9 - p) * 0.1)),
        TRICKLE_MS,
      )
      return () => {
        window.clearTimeout(start)
        window.clearInterval(trickle)
      }
    }

    // Done: jump to 100% (only if the bar is showing), fade out, then unmount.
    const finish = window.setTimeout(() => setProgress((p) => (p === null ? p : 1)), 0)
    const hide = window.setTimeout(() => setProgress(null), HIDE_AFTER_MS)
    return () => {
      window.clearTimeout(finish)
      window.clearTimeout(hide)
    }
  }, [isNavigating])

  if (progress === null) return null

  return (
    <div
      role="progressbar"
      aria-label="Loading page"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress * 100)}
      className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-0.5"
    >
      <div
        className="h-full bg-primary shadow-[0_0_8px] shadow-primary/60"
        style={{
          width: `${progress * 100}%`,
          opacity: progress >= 1 ? 0 : 1,
          transition: 'width 200ms ease-out, opacity 200ms ease-out 150ms',
        }}
      />
    </div>
  )
}
