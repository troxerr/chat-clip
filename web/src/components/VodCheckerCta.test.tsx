import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import VodCheckerCta from './VodCheckerCta'
import { vodCheckerHref } from '../lib/vodChecker'
import * as analytics from '../monetization/analytics'

afterEach(() => vi.restoreAllMocks())

describe('VodCheckerCta', () => {
  it('links to the VOD checker with campaign tags and tracks the click', async () => {
    const track = vi.spyOn(analytics, 'track').mockImplementation(() => {})
    render(<VodCheckerCta placement="home" heading="H" body="B" />)
    const link = screen.getByRole('link', { name: 'Scan a VOD free' })
    expect(link).toHaveAttribute('href', vodCheckerHref('home'))
    expect(link.getAttribute('href')).toBe('/vod-checker/?utm_source=webapp&utm_medium=cta&utm_campaign=home')
    await userEvent.click(link)
    expect(track).toHaveBeenCalledWith('app_vodchecker_click', { placement: 'home' })
  })
})
