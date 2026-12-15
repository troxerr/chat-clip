import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it } from 'vitest'
import App from '../App'
import { useClipStore } from '../store/useClipStore'

beforeEach(() => useClipStore.setState({ refreshData: async () => {}, browse: { ids: [], search: '' } }))

describe('clip browsing', () => {
  it('steps through the order last shown on /clips and links back with its filters', async () => {
    render(<MemoryRouter initialEntries={['/clips?sort=views']}><App /></MemoryRouter>)
    const { ids, search } = useClipStore.getState().browse
    expect(ids.length).toBeGreaterThan(2)
    expect(search).toBe('sort=views')
    const links = screen.getAllByRole('link').filter((a) => a.getAttribute('href')?.startsWith(`/clips/${ids[0]}`))
    await userEvent.click(links[0])
    const pager = await screen.findByRole('navigation', { name: 'Browse highlights' })
    expect(within(pager).queryByRole('link', { name: /Previous/ })).toBeNull()
    expect(within(pager).getByRole('link', { name: /Next/ })).toHaveAttribute('href', `/clips/${ids[1]}`)
    expect(screen.getByRole('link', { name: '← All highlights' })).toHaveAttribute('href', '/clips?sort=views')
    await userEvent.click(within(pager).getByRole('link', { name: /Next/ }))
    expect(await screen.findByRole('link', { name: /Previous/ })).toHaveAttribute('href', `/clips/${ids[0]}`)
  })

  it('toggles the mobile filters sheet and counts hidden filters', async () => {
    render(<MemoryRouter initialEntries={['/clips?min=70']}><App /></MemoryRouter>)
    const toggle = screen.getByRole('button', { name: 'Filters (1)' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(toggle)
    expect(screen.getByRole('button', { name: 'Hide filters' })).toHaveAttribute('aria-expanded', 'true')
    expect(document.getElementById('clip-filters')).toHaveClass('open')
  })
})
