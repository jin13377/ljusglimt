import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { normalizeFetched, normalizeSeed, type NewsCollection } from '../lib/news'
import { useNews } from '../lib/useNews'
import { HomePage } from './HomePage'

vi.mock('../lib/useNews', () => ({ useNews: vi.fn() }))
vi.mock('../contexts/SavedContext', () => ({
  useSaved: () => ({ isSaved: () => false, toggle: vi.fn() }),
}))

const animal = (title: string, date: string) => normalizeFetched({
  id: title, title, source: 'Djurkälla', url: 'https://example.com/animals',
  category: 'Djur', language: 'sv', published_at: date,
})

function renderNews(generatedAt: string, stories: ReturnType<typeof animal>[] = []) {
  const data: NewsCollection = {
    articles: [...stories, normalizeSeed({
      id: 'archive-story', title: 'Ett källbelagt framsteg', summary: 'Ett verifierat exempel.', source: { name: 'Källa', url: 'https://example.com' },
    })],
    fetchedCount: 0, demoCount: 1, sourceCount: 0,
    latestFetchedAt: generatedAt, fetchedAvailable: true, seedAvailable: true, warning: '',
  }
  vi.mocked(useNews).mockReturnValue({ data, loading: false, error: '', refresh: vi.fn() })
  return renderToStaticMarkup(<MemoryRouter><HomePage /></MemoryRouter>)
}

afterEach(() => vi.useRealTimers())

describe('Ljusglimt startsida', () => {
  it('keeps archive stories readable and signals an older snapshot', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-06T04:30:00Z'))
    const markup = renderNews('2026-12-05T04:30:00Z')
    expect(markup).toContain('Nyhetsflödet har inte uppdaterats på minst 18 timmar')
    expect(markup).toContain('Ett källbelagt framsteg')
    expect(markup).toContain('Öppna källsidan')
    expect(markup).toContain('senaste flödesuppdatering, svensk tid')
  })

  it('shows no stale warning on a recent snapshot', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-06T04:30:00Z'))
    expect(renderNews('2026-12-06T03:30:00Z')).not.toContain('på minst 18 timmar')
  })

  it('does not describe an invalid or future timestamp as the last successful update', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-06T04:30:00Z'))
    expect(renderNews('2026-12-06T07:30:00Z')).toContain('Tidpunkt saknas')
  })

  it('shows the freshest animal without a source photo instead of filling with old or future stories', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-06T04:30:00Z'))
    const markup = renderNews('2026-12-06T03:30:00Z', [
      animal('Gamla djurkompisen', '2026-07-01T09:00:00Z'),
      animal('Ny djurkompis', '2026-12-04T09:00:00Z'),
      animal('Framtida djurkompisen', '2026-12-08T09:00:00Z'),
    ])
    const section = markup.split('id="djur"')[1].split('</section>')[0]
    expect(section).toContain('Ny djurkompis')
    expect(section).not.toContain('Gamla djurkompisen')
    expect(section).not.toContain('Framtida djurkompisen')
  })

  it('labels old animal stories as archive if nothing recent is available', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-06T04:30:00Z'))
    const markup = renderNews('2026-12-06T03:30:00Z', [animal('Gammal favorit', '2026-07-01T09:00:00Z')])
    expect(markup).toContain('Djurfavoriter ur arkivet')
    expect(markup).toContain('Gammal favorit')
  })
})
