import categoryImageManifest from '../../public/news-images/ai/manifest.json'
import type { NewsArticle, NewsImage, NewsVideo, RawAiNewsImage, RawFetchedNews, RawGeneratedNewsImage, RawSeedNews, RawSourceNewsVideo, RawUserNewsImage } from '../types'

// The manifest belongs to the seven actual checked-in category images.
// Do not name an imagined library directory: API and image fallbacks must work offline.
const editorialImageLibrary: Record<string, Array<{ file: string; alt: string }>> = Object.fromEntries(
  categoryImageManifest.assets.map(asset => [asset.category, [{ file: asset.file, alt: asset.alt }]]),
)
editorialImageLibrary.Djur = editorialImageLibrary.Natur

interface RawImageFields {
  id?: string
  title: string
  source_fingerprint?: string
  ai_image?: RawAiNewsImage
  generated_image?: RawGeneratedNewsImage
  source_image_verified?: boolean
  source_image_url?: string
  source_image_alt?: string
  source_image_credit?: string
  source_image_rights_url?: string
  user_image?: RawUserNewsImage
}

function safeHttpsUrl(value = ''): string {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password ? parsed.href : ''
  } catch { return '' }
}

function resolveSourceVideo(video?: RawSourceNewsVideo): NewsVideo | undefined {
  if (!video || !['youtube', 'dailymotion'].includes(video.provider)) return undefined
  const embedUrl = safeHttpsUrl(video.embed_url)
  const sourceUrl = safeHttpsUrl(video.source_url)
  try {
    const embed = new URL(embedUrl)
    const source = new URL(sourceUrl)
    const validYouTube = video.provider === 'youtube'
      && /^[A-Za-z0-9_-]{11}$/.test(video.video_id)
      && embed.hostname === 'www.youtube-nocookie.com'
      && embed.pathname === `/embed/${video.video_id}`
      && ['youtube.com', 'www.youtube.com', 'youtu.be'].includes(source.hostname)
    const validDailymotion = video.provider === 'dailymotion'
      && /^x[a-z0-9]+$/.test(video.video_id)
      && embed.hostname === 'geo.dailymotion.com'
      && embed.pathname === '/player.html'
      && embed.searchParams.get('video') === video.video_id
      && source.hostname === 'www.dailymotion.com'
    if (!validYouTube && !validDailymotion) return undefined
  } catch { return undefined }
  return {
    provider: video.provider,
    videoId: video.video_id,
    embedUrl,
    sourceUrl,
    title: video.title?.trim() || 'Video från källan',
  }
}

export function getAiCategoryImage(category: string, seed = ''): NewsImage {
  const choices = editorialImageLibrary[category] || editorialImageLibrary.Framsteg
  const hash = Array.from(seed).reduce((value, character) => ((value * 31) + character.charCodeAt(0)) >>> 0, 0)
  const fallback = choices[hash % choices.length]
  return {
    kind: 'ai',
    aiOrigin: 'category',
    url: `/news-images/ai/${fallback.file}`,
    alt: fallback.alt,
    caption: 'AI-illustration – redaktionellt motiv, inte en dokumentation av händelsen.',
    width: 1280,
    height: 853,
  }
}

function resolveSourceImage(item: RawImageFields): NewsImage | undefined {
  const sourceUrl = safeHttpsUrl(item.source_image_url)
  const rightsUrl = safeHttpsUrl(item.source_image_rights_url)
  const credit = item.source_image_credit?.trim() || ''
  if (item.source_image_verified === true && sourceUrl && rightsUrl && credit) {
    return {
      kind: 'source',
      url: sourceUrl,
      alt: item.source_image_alt?.trim() || `Källbild till ${item.title}`,
      caption: `Källbild · ${credit}`,
      credit,
      rightsUrl,
      width: 1280,
      height: 853,
    }
  }
  return undefined
}

function resolveAiImage(item: RawImageFields): NewsImage | undefined {
  const image = item.ai_image
  const id = item.id || ''
  const fingerprint = item.source_fingerprint || ''
  if (!image || !/^[a-f0-9]{20}$/.test(id) || !/^[a-f0-9]{20}$/.test(fingerprint)) return undefined
  const expectedUrl = `/news-images/ai/articles/${id}-${fingerprint}-v1.webp`
  const validGeneratedAt = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/.test(image.generated_at)
  const approvedGenerators = new Set([
    'gpt-image-2:editorial-concept-v1',
    'cf-leonardo-phoenix:cf-editorial-collage-v1',
    'comfyui-juggernaut-xl:comfy-paper-collage-v3',
    'comfyui-z-image-turbo:z-image-paper-collage-v2',
  ])
  if (image.url !== expectedUrl
      || image.source_fingerprint !== fingerprint
      || !approvedGenerators.has(`${image.model}:${image.prompt_version}`)
      || image.width !== 1280
      || image.height !== 848
      || !/^[a-f0-9]{64}$/.test(image.sha256)
      || !image.alt?.trim()
      || !validGeneratedAt
      || Number.isNaN(Date.parse(image.generated_at))) return undefined
  return {
    kind: 'ai',
    aiOrigin: 'generated',
    url: image.url,
    alt: image.alt.trim(),
    caption: 'Unik AI-illustration – redaktionellt motiv, inte en dokumentation av händelsen.',
    width: image.width,
    height: image.height,
  }
}

function resolveGeneratedImage(item: RawImageFields): NewsImage | undefined {
  const image = item.generated_image
  const id = item.id || ''
  const fingerprint = item.source_fingerprint || ''
  if (!image || !/^[a-f0-9]{20}$/.test(id) || !/^[a-f0-9]{20}$/.test(fingerprint)) return undefined
  const expectedUrl = `/news-images/generated/${id}-${fingerprint.slice(0, 8)}-v1.svg`
  if (image.url !== expectedUrl
      || image.source_fingerprint !== fingerprint
      || image.style_version !== 'glimt-abstract-v1'
      || image.width !== 1280
      || image.height !== 848
      || !/^[a-f0-9]{64}$/.test(image.sha256)
      || !image.alt?.trim()) return undefined
  return {
    kind: 'generated',
    url: image.url,
    alt: image.alt.trim(),
    caption: 'Automatiskt skapad redaktionell illustration.',
    width: image.width,
    height: image.height,
  }
}

function resolveUserImage(item: RawImageFields): NewsImage | undefined {
  const user = item.user_image
  if (!user || !user.url || !user.user_image_id) return undefined
  const alt = user.alt?.trim() || 'Bild från Ljusglimts bildbank'
  return {
    kind: 'user',
    url: user.url,
    alt,
    caption: 'Bild från Ljusglimts bildbank.',
    width: user.width || 1280,
    height: user.height || 848,
  }
}

function resolveNewsImages(item: RawImageFields, category: string): Pick<NewsArticle, 'image' | 'fallbackImage'> {
  const categoryImage = getAiCategoryImage(category, item.id || item.title)
  const aiImage = resolveAiImage(item)
  const sourceImage = resolveSourceImage(item)
  const userImage = resolveUserImage(item)
  const generatedImage = resolveGeneratedImage(item)
  if (sourceImage) return { image: sourceImage, fallbackImage: aiImage || userImage || generatedImage || categoryImage }
  if (aiImage) return { image: aiImage, fallbackImage: userImage || generatedImage || categoryImage }
  if (userImage) return { image: userImage, fallbackImage: generatedImage || categoryImage }
  if (generatedImage) return { image: generatedImage, fallbackImage: categoryImage }
  return { image: categoryImage }
}

export function resolveNewsImage(item: RawImageFields, category: string): NewsImage {
  return resolveNewsImages(item, category).image
}

const categoryWords: Record<string, string[]> = {
  Djur: ['animal', 'bird', 'cat', 'dog', 'kitten', 'leopard', 'otter', 'pangolin', 'pet', 'puppy', 'turtle', 'wildlife'],
  Hälsa: ['health', 'medical', 'vaccine', 'malaria', 'care', 'brain', 'stroke', 'hospital', 'dementia'],
  Miljö: ['climate', 'energy', 'solar', 'carbon', 'air', 'water', 'plastic', 'environment'],
  Natur: ['nature', 'wildlife', 'forest', 'ocean', 'bird', 'species', 'restoration', 'biodiversity'],
  Vetenskap: ['science', 'research', 'nasa', 'space', 'study', 'technology', 'data'],
  Kultur: ['culture', 'music', 'dance', 'art', 'book', 'creative', 'heritage'],
  Människor: ['community', 'people', 'youth', 'school', 'refugee', 'social', 'local', 'together'],
}

export function inferCategory(item: RawFetchedNews): string {
  const text = `${item.title} ${item.source} ${(item.positive_signals ?? []).join(' ')}`.toLocaleLowerCase('en')
  let best = 'Framsteg'
  let bestScore = 0
  for (const [category, words] of Object.entries(categoryWords)) {
    const score = words.reduce((sum, word) => {
      const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')
      return sum + (new RegExp(`\\b${escaped}\\b`, 'i').test(text) ? 1 : 0)
    }, 0)
    if (score > bestScore) {
      best = category
      bestScore = score
    }
  }
  return best
}

export function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('sv')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 90)
}

export function normalizeFetched(item: RawFetchedNews): NewsArticle {
  const agentSummary = item.agent_summary?.trim() || ''
  const swedishTitle = item.display_title_sv?.trim() || ''
  const title = swedishTitle || item.title
  const excerpt = agentSummary || item.source_excerpt?.trim() || 'Kort källnotis utan sammanfattning.'
  const language = swedishTitle ? 'sv' : item.language || 'en'
  const category = item.category?.trim() || inferCategory(item)
  const sourceNames: Record<string, string> = {
    'NASA News Releases': 'NASA:s nyheter',
    'UN News': 'FN-nyheter',
  }
  const video = resolveSourceVideo(item.source_video)
  return {
    id: item.id,
    slug: `${slugify(item.title)}-${item.id.slice(0, 6)}`,
    title,
    excerpt,
    category,
    location: '',
    publishedAt: item.published_at || '',
    readTime: Math.max(1, Math.ceil(excerpt.split(/\s+/).length / 180)),
    featured: false,
    source: sourceNames[item.source] || item.source || 'Extern källa',
    url: item.url,
    origin: 'fetched',
    language,
    sourceLanguage: item.language || 'und',
    excerptLanguage: agentSummary ? 'sv' : language,
    hasAgentSummary: Boolean(agentSummary),
    score: item.positivity_score || 0,
    signals: item.positive_signals || [],
    publicEligible: typeof item.public_eligible === 'boolean' ? item.public_eligible : undefined,
    video: video ? { ...video, title } : undefined,
    ...resolveNewsImages({ ...item, title, source_image_alt: swedishTitle || item.source_image_alt }, category),
  }
}

export function normalizeSeed(item: RawSeedNews): NewsArticle {
  const category = item.category || 'Framsteg'
  return {
    id: item.id,
    slug: item.slug || slugify(item.title),
    title: item.title,
    excerpt: item.summary,
    category,
    location: item.location || 'Världen',
    publishedAt: item.publishedAt || '',
    readTime: item.readTimeMinutes || Math.max(1, Math.ceil(item.summary.split(/\s+/).length / 180)),
    featured: Boolean(item.featured),
    source: item.source.name,
    url: item.source.url,
    origin: 'demo',
    language: 'sv',
    sourceLanguage: 'und',
    excerptLanguage: 'sv',
    hasAgentSummary: false,
    score: 0,
    signals: [],
    ...resolveNewsImages(item, category),
  }
}

const sensitiveCandidate = /\b(?:abandon(?:ed|ment)?|abuse|anxiety|assault|backlash|blood|bloody|bomb|chronic loneliness|closing|conflict|criticiz(?:e|ed|es|ing)|crush(?:ed|ing)?|death|desperat(?:e|ely)|distress(?:ed|ing)?|earthquake|extinct(?:ion)?|extremism|fraud|gasp(?:ing)?|harass(?:ment|ed|ing)?|harrowing|hooks? in|injur(?:ed|y|ies)|killed|loathe|locked away|lost (?:a |both |back )?legs?|mange|mangled|missing flipper|murder|onlyfans|revok(?:e|ed|es|ing)|scared|shooting|shocked|sick|stranded|strangl(?:e|ed|es|ing)|stroke|stuck in|terror|terrified|threaten(?:ed|ing)?|traffick(?:ing|ed)?|trap(?:ped)?|traumatized|treatment center|unable to move|violence|war|bomb|död(?:a|ade)?|jordbävning|krig|mord|skjutning|terror|övergrepp)\b/i
const feedNoise = /\b(?:appeared first on|share the stories)\b/i
const positiveCandidate = /\b(?:achiev(?:e|ed|ement)|adopt(?:ed|ion)?|adorable|award(?:ed|s)?|best friend|birth|breakthrough|celebrat(?:e|ed|es|ing|ion)|conservation(?:ist|ists)?|cuddl(?:e|ed|es|ing|y)|discov(?:er|ered|ery)|free(?:d|ing)?|friend(?:s|ship)?|help(?:s|ed|ing)?|hope(?:ful)?|improv(?:e|ed|ement)|innovation|kitten(?:s)?|lov(?:e|ed|es|ing)|milestone|play(?:s|ed|ing|ful)?|priceless|protect(?:s|ed|ing|ion)?|pupp(?:y|ies)|recover(?:ed|y)|rescu(?:e|ed|es|ing)|restor(?:e|ed|es|ing|ation)|save(?:d|s|ing)?|second chance|smooth(?:er|est)|solv(?:e|ed|es|ing)|spoil(?:s|ed|ing)?|success(?:ful)?|surpris(?:e|ed|es|ing)|together|treat(?:s|ed|ing)?|volunteer(?:s|ed|ing)?|win(?:s|ning)?|bevara|elev(?:er)?|firar|framsteg|förbättr(?:a|ar|ad|ats)|förebygg(?:a|er|ande)|glädje|hjälp(?:a|er|te)|hopp|innovation|lägre risk|lösning(?:ar)?|lovande|ny metod|ny teknik|rekord|räddad|samarbete|skydda|stärk(?:a|er|t)|upptäckt|utbildning)\b/i

export function isSuitableForPublicFeed(article: NewsArticle): boolean {
  if (article.origin === 'demo') return true
  if (article.language !== 'sv' || article.excerptLanguage !== 'sv') return false
  if (typeof article.publicEligible === 'boolean') return article.publicEligible
  return !article.title.trim().endsWith('?')
    && !sensitiveCandidate.test(`${article.title} ${article.excerpt}`)
    && !feedNoise.test(article.excerpt)
    && positiveCandidate.test(`${article.title} ${article.excerpt}`)
}

export interface NewsCollection {
  articles: NewsArticle[]
  fetchedCount: number
  demoCount: number
  sourceCount: number
  latestFetchedAt: string
  fetchedAvailable: boolean
  seedAvailable: boolean
  warning: string
}

const DAILY_HERO_FRESH_DAYS = 7
const DAILY_HERO_CANDIDATE_LIMIT = 3

function stockholmDateParts(date: Date): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Stockholm',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const value = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value)
  return { year: value('year'), month: value('month'), day: value('day') }
}

/** Pick one recent Swedish source story per Stockholm calendar day. */
export function selectDailyHero(articles: NewsArticle[], now = new Date()): NewsArticle | undefined {
  const fallback = articles.find((article) => article.origin === 'demo' && article.featured)
    || articles.find((article) => article.origin === 'demo')
  if (Number.isNaN(now.valueOf())) return fallback

  const { year, month, day } = stockholmDateParts(now)
  const stockholmDay = Date.UTC(year, month - 1, day)
  const oldestFresh = stockholmDay - DAILY_HERO_FRESH_DAYS * 86_400_000
  const eligible = articles
    .filter((article) => article.origin === 'fetched'
      && article.language === 'sv'
      && article.excerptLanguage === 'sv'
      && Number.isFinite(Date.parse(article.publishedAt))
      && Date.parse(article.publishedAt) < stockholmDay + 86_400_000)
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))

  const fresh = eligible.filter((article) => Date.parse(article.publishedAt) >= oldestFresh)
  const candidates = (fresh.length > 0 ? fresh : eligible).slice(0, DAILY_HERO_CANDIDATE_LIMIT)
  if (candidates.length === 0) return fallback

  const swedishCandidates = candidates.filter((article) => article.sourceLanguage.toLocaleLowerCase().startsWith('sv'))
  const dailyPool = swedishCandidates.length > 0 ? swedishCandidates : candidates
  const dayNumber = Math.floor(stockholmDay / 86_400_000)
  return dailyPool[dayNumber % dailyPool.length]
}

export function selectFetchedHighlights(articles: NewsArticle[], heroId?: string): NewsArticle[] {
  return articles
    .filter((article) => article.origin === 'fetched'
      && article.category !== 'Djur'
      && article.id !== heroId
      && article.sourceLanguage.toLocaleLowerCase().startsWith('sv'))
    .slice(0, 6)
}

export function selectAnimalShowcase(articles: NewsArticle[], now = new Date()) {
  const cutoff = now.getTime() - 14 * 86_400_000
  const eligible = articles.filter(article => article.origin === 'fetched' && article.category === 'Djur'
    && Number.isFinite(Date.parse(article.publishedAt)) && Date.parse(article.publishedAt) <= now.getTime())
  eligible.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
  const recent = eligible.filter(article => Date.parse(article.publishedAt) >= cutoff)
  return recent.length
    ? { stories: recent.slice(0, 4), archived: false }
    : { stories: eligible.slice(0, 4), archived: true }
}

export function selectWorldHighlights(articles: NewsArticle[], heroId?: string): NewsArticle[] {
  return articles
    .filter((article) => article.origin === 'fetched'
      && article.category !== 'Djur'
      && article.id !== heroId
      && !article.sourceLanguage.toLocaleLowerCase().startsWith('sv'))
    .slice(0, 3)
}

async function fetchJson<T>(path: string, options?: RequestInit): Promise<T | null> {
  try {
    const timeout = AbortSignal.timeout(10000)
    const signal = options?.signal ? AbortSignal.any([options.signal, timeout]) : timeout
    const response = await fetch(`${import.meta.env.BASE_URL}${path.replace(/^\//, '')}`, {...options, signal})
    if (!response.ok) return null
    return (await response.json()) as T
  } catch {
    return null
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function parseFetchedPayload(value: unknown): { articles: NewsArticle[]; generatedAt: string } | null {
  const payload = asRecord(value)
  if (!payload || !Array.isArray(payload.items)) return null
  try {
    const articles = payload.items.map((item: unknown) => {
      const row = asRecord(item)
      if (!row || typeof row.id !== 'string' || typeof row.title !== 'string'
        || typeof row.url !== 'string' || typeof row.source !== 'string') throw new Error('Invalid source item')
      return normalizeFetched(row as unknown as RawFetchedNews)
    }).filter(isSuitableForPublicFeed)
    const generatedAt = payload.generated_at
    return { articles, generatedAt: typeof generatedAt === 'string' && Number.isFinite(Date.parse(generatedAt)) ? generatedAt : '' }
  } catch {
    return null
  }
}

function parseSeedPayload(value: unknown): NewsArticle[] | null {
  const payload = asRecord(value)
  if (!payload || !Array.isArray(payload.articles)) return null
  try {
    return payload.articles.map((item: unknown) => {
      const row = asRecord(item)
      const source = asRecord(row?.source)
      if (!row || typeof row.id !== 'string' || typeof row.title !== 'string'
        || typeof row.summary !== 'string' || !source || typeof source.name !== 'string'
        || typeof source.url !== 'string') throw new Error('Invalid archive article')
      return normalizeSeed(row as unknown as RawSeedNews)
    })
  } catch {
    return null
  }
}

export type FeedFreshness = 'fresh' | 'stale' | 'unknown'

const FEED_STALE_AFTER_MS = 18 * 60 * 60 * 1000

export function getFeedFreshness(generatedAt: string, now = new Date()): FeedFreshness {
  const age = now.getTime() - Date.parse(generatedAt)
  // Clock skew should not turn a future timestamp into a claim of freshness.
  if (!Number.isFinite(age) || age < 0) return 'unknown'
  return age >= FEED_STALE_AFTER_MS ? 'stale' : 'fresh'
}

export async function fetchNews(): Promise<NewsCollection> {
  const [api, seed] = await Promise.all([
    fetchJson<unknown>('/api/news', { credentials: 'same-origin' }),
    fetchJson<unknown>('/data/seed-news.json'),
  ])
  const fetchedData = parseFetchedPayload(api) || parseFetchedPayload(await fetchJson<unknown>('/data/news.json'))
  const seedData = parseSeedPayload(seed)
  if (!fetchedData && !seedData) throw new Error('Nyhetsflödet kunde inte laddas.')
  const fetched = fetchedData?.articles ?? []
  const demo = seedData ?? []
  const articles = [...demo, ...fetched].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
  return {
    articles,
    fetchedCount: fetched.length,
    demoCount: demo.length,
    sourceCount: new Set(fetched.map((item) => item.source)).size,
    latestFetchedAt: fetchedData?.generatedAt || '',
    fetchedAvailable: Boolean(fetchedData),
    seedAvailable: Boolean(seedData),
    warning: !fetchedData
      ? 'Det automatiska flödet kunde inte hämtas. De svenska källsammanfattningarna visas fortfarande.'
      : !seedData
        ? 'Källsammanfattningarna kunde inte hämtas. De aktuella källnotiserna visas fortfarande.'
        : '',
  }
}

export const formatDate = (value: string, withTime = false, timeZone?: string) => {
  const date = new Date(value)
  if (Number.isNaN(date.valueOf())) return 'Datum saknas'
  return new Intl.DateTimeFormat('sv-SE', withTime
    ? { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone }
    : { day: 'numeric', month: 'long', year: 'numeric', timeZone }).format(date)
}

export const excerpt = (value: string, length = 190) => value.length > length ? `${value.slice(0, length).trim()}…` : value
