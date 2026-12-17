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

  it('reveals the grid a page at a time and keeps the count', async () => {
    const [first] = useClipStore.getState().clips
    const clips = Array.from({ length: 30 }, (_, i) => ({ ...first, id: `c${i}`, title: `Clip ${i}` }))
    useClipStore.setState({ clips, page: { search: '', count: 0 } })
    const view = () => render(<MemoryRouter initialEntries={['/clips']}><App /></MemoryRouter>)
    const { unmount, container } = view()
    const cards = (root: HTMLElement) => root.querySelectorAll('.clip-discovery a.card').length
    expect(cards(container)).toBe(24)
    expect(useClipStore.getState().browse.ids).toHaveLength(30)
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(cards(container)).toBe(30)
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull()
    unmount()
    expect(cards(view().container)).toBe(30)
  })
})
