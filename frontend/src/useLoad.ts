import { useCallback, useEffect, useState } from 'react'

/** Loads data when the key changes. Answers to earlier requests are ignored. */
export function useLoad<T>(load: () => Promise<T>, key: string) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let current = true
    load().then(
      (value) => { if (current) { setData(value); setError('') } },
      (e: Error) => { if (current) setError(e.message) },
    )
    return () => { current = false }
    // `key` stands for everything that `load` depends on.
  }, [key, version])

  return { data, error, reload: useCallback(() => setVersion((v) => v + 1), []) }
}
