import { useCallback, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'

/**
 * Keeps list filters in the URL so they survive opening a record and going
 * back. Default values are left out of the URL; other parameters are kept.
 */
export function useFilterParams(defaults) {
  const [searchParams, setSearchParams] = useSearchParams()
  const filters = useMemo(() => Object.fromEntries(
    Object.entries(defaults).map(([name, fallback]) => [name, searchParams.get(name) ?? fallback]),
  ), [defaults, searchParams])

  const setFilter = useCallback((name, value) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current)
      if (value === defaults[name] || value === '') next.delete(name)
      else next.set(name, value)
      return next
    }, { replace: true })
  }, [defaults, setSearchParams])

  const clearFilters = useCallback(() => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current)
      Object.keys(defaults).forEach((name) => next.delete(name))
      return next
    }, { replace: true })
  }, [defaults, setSearchParams])

  return [filters, setFilter, clearFilters]
}
