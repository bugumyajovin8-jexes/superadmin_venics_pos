import * as React from "react"
import { createPortal } from "react-dom"
import { X } from "lucide-react"

interface FullScreenProps {
  isOpen: boolean
  onClose: () => void
  title: string
  /** A line under the title. */
  description?: React.ReactNode
  children: React.ReactNode
}

/**
 * A page drawn over the whole screen, on a computer and on a phone: a bar with
 * the title and a close button, and the content below it, scrolling on its own.
 * Escape closes it. (For the phone's Back button, the opener adds a history
 * entry: see DashboardView.)
 */
export function FullScreen({ isOpen, onClose, title, description, children }: FullScreenProps) {
  const close = React.useRef(onClose)
  close.current = onClose
  const titleId = React.useId()

  React.useEffect(() => {
    if (!isOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close.current() }
    window.addEventListener("keydown", onKey)
    // The page behind does not scroll under it.
    const before = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = before }
  }, [isOpen])

  if (!isOpen) return null

  return createPortal(
    <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="fixed inset-0 z-50 flex flex-col bg-slate-50" data-testid="full-screen">
      <header className="shrink-0 border-b border-slate-200 bg-white" style={{ paddingTop: "env(safe-area-inset-top)" }}>
        <div className="mx-auto flex w-full max-w-5xl items-start justify-between gap-3 px-4 py-3 sm:px-6 sm:py-4">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-semibold text-slate-900 sm:text-xl">{title}</h2>
            {description && <p className="mt-0.5 text-sm text-slate-500">{description}</p>}
          </div>
          <button onClick={onClose} className="-mr-1 shrink-0 rounded-full p-2 transition-colors hover:bg-slate-100" aria-label="Close" title="Close (Esc)">
            <X className="h-5 w-5 text-slate-500" />
          </button>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
        <div className="mx-auto w-full max-w-5xl px-4 py-4 sm:px-6 sm:py-6">{children}</div>
      </div>
    </div>,
    document.body,
  )
}
