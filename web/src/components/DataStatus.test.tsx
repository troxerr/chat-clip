import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StaleDataWarning } from './DataStatus'
import { useClipStore } from '../store/useClipStore'

const HOUR = 60 * 60 * 1000
const NOW = Date.parse('2026-12-04T12:00:00.000Z')

describe('StaleDataWarning', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    useClipStore.setState({ generatedAt: null })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('hides the warning when the timestamp is missing or fresh', () => {
    const missing = render(<StaleDataWarning />)
    expect(screen.queryByText(/clip data is stale/i)).not.toBeInTheDocument()
    missing.unmount()

    useClipStore.setState({ generatedAt: new Date(NOW - 5 * 60_000).toISOString() })
    const fresh = render(<StaleDataWarning />)
    expect(screen.queryByText(/clip data is stale/i)).not.toBeInTheDocument()
    fresh.unmount()

    // Exactly 2 hours is not older than 2 hours. A wall clock would drift past this boundary.
    useClipStore.setState({ generatedAt: new Date(NOW - 2 * HOUR).toISOString() })
    render(<StaleDataWarning />)
    expect(screen.queryByText(/clip data is stale/i)).not.toBeInTheDocument()
  })

  it('says clip data is stale when generatedAt is older than 2 hours', () => {
    useClipStore.setState({ generatedAt: new Date(NOW - 2 * HOUR - 1_000).toISOString() })
    render(<StaleDataWarning />)
    expect(screen.getByRole('status')).toHaveTextContent(/clip data is stale/i)
  })
})
