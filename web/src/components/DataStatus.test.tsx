import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { StaleDataWarning } from './DataStatus'
import { useClipStore } from '../store/useClipStore'

const HOUR = 60 * 60 * 1000

describe('StaleDataWarning', () => {
  beforeEach(() => useClipStore.setState({ generatedAt: null }))

  it('hides the warning when the timestamp is missing or fresh', () => {
    const missing = render(<StaleDataWarning />)
    expect(screen.queryByText(/clip data is stale/i)).not.toBeInTheDocument()
    missing.unmount()

    useClipStore.setState({ generatedAt: new Date(Date.now() - 5 * 60_000).toISOString() })
    const fresh = render(<StaleDataWarning />)
    expect(screen.queryByText(/clip data is stale/i)).not.toBeInTheDocument()
    fresh.unmount()

    useClipStore.setState({ generatedAt: new Date(Date.now() - 2 * HOUR).toISOString() })
    render(<StaleDataWarning />)
    expect(screen.queryByText(/clip data is stale/i)).not.toBeInTheDocument()
  })

  it('says clip data is stale when generatedAt is older than 2 hours', () => {
    useClipStore.setState({ generatedAt: new Date(Date.now() - 2 * HOUR - 1_000).toISOString() })
    render(<StaleDataWarning />)
    expect(screen.getByRole('status')).toHaveTextContent(/clip data is stale/i)
  })
})
