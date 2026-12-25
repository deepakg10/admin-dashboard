import { useEffect, useRef, useState, type ReactNode } from 'react'

/** The browser's own dialog keeps the keyboard focus inside and closes with Escape. */
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog ref={ref} aria-labelledby="dialog-title" onCancel={(e) => { e.preventDefault(); onClose() }}>
      <h2 id="dialog-title">{title}</h2>
      {children}
    </dialog>
  )
}

interface PagerProps {
  total: number
  page: number
  page_size: number
  onPage: (page: number) => void
}

export function Pager({ total, page, page_size, onPage }: PagerProps) {
  if (total <= page_size) return null
  const first = (page - 1) * page_size + 1
  return (
    <nav className="pager" aria-label="Pages">
      <span>{first} to {Math.min(total, page * page_size)} of {total}</span>
      <button className="quiet" disabled={page === 1} onClick={() => onPage(page - 1)}>Previous</button>
      <button className="quiet" disabled={page * page_size >= total} onClick={() => onPage(page + 1)}>Next</button>
    </nav>
  )
}

/** Waits until typing pauses, so the server is not asked on every key press. */
export function useDelayed(value: string, delay = 250): string {
  const [delayed, setDelayed] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDelayed(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return delayed
}
