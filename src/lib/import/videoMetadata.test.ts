import { describe, it, expect, vi } from 'vitest'
import { fetchVideoMetadata as fetchMetadata, type VideoMetadataDeps } from './videoMetadata'
import type { VideoPlatform } from './videoUrl'

/** Without yt-dlp, unless a test supplies what it said. */
const fetchVideoMetadata = (url: string, platform: VideoPlatform, deps: VideoMetadataDeps) =>
  fetchMetadata(url, platform, { readPost: async () => null, ...deps })

function page(description: string, title = 'A video'): string {
  return `<!doctype html><html><head>
    <meta property="og:title" content="${title}">
    <meta property="og:description" content="${description}">
  </head><body></body></html>`
}

describe('fetchVideoMetadata', () => {
  it('prefers the oEmbed title and pairs it with the page description', async () => {
    const fetchText = vi.fn(async (url: string) =>
      url.includes('oembed')
        ? JSON.stringify({ title: 'Cacio e Pepe', author_name: 'Nonna' })
        : page('500g spaghetti, 100g pecorino, black pepper.'),
    )

    const meta = await fetchVideoMetadata(
      'https://www.youtube.com/watch?v=abc',
      'youtube',
      { fetchText },
    )

    expect(meta).toEqual({
      title: 'Cacio e Pepe',
      author: 'Nonna',
      caption: '500g spaghetti, 100g pecorino, black pepper.',
    })
  })

  it('falls back to the OpenGraph title when oEmbed fails', async () => {
    const fetchText = vi.fn(async (url: string) => {
      if (url.includes('oembed')) throw new Error('HTTP 401')
      return page('A caption', 'OG Title')
    })

    const meta = await fetchVideoMetadata('https://www.tiktok.com/@a/video/1', 'tiktok', {
      fetchText,
    })

    expect(meta.title).toBe('OG Title')
    expect(meta.caption).toBe('A caption')
  })

  // A metadata failure must never be fatal: the ladder's whole design is that
  // it escalates to the video when the caption comes up short or missing.
  it('returns an empty caption rather than throwing when everything fails', async () => {
    const fetchText = vi.fn(async () => {
      throw new Error('network down')
    })

    const meta = await fetchVideoMetadata('https://www.instagram.com/reel/x/', 'instagram', {
      fetchText,
    })

    expect(meta).toEqual({ title: null, author: null, caption: '' })
  })

  it('reads an oEmbed caption when the platform puts the text there', async () => {
    const fetchText = vi.fn(async (url: string) =>
      url.includes('oembed')
        ? JSON.stringify({ title: 'Carbonara #pasta', author_name: 'chef' })
        : page(''),
    )

    const meta = await fetchVideoMetadata('https://www.instagram.com/reel/x/', 'instagram', {
      fetchText,
    })

    // Instagram's oEmbed title IS the caption, so it must not be dropped just
    // because the page carried no description.
    expect(meta.caption).toBe('Carbonara #pasta')
  })

  it('decodes html entities in a description', async () => {
    const fetchText = vi.fn(async (url: string) =>
      url.includes('oembed') ? '{}' : page('Salt &amp; pepper &quot;to taste&quot;'),
    )

    const meta = await fetchVideoMetadata('https://youtu.be/abc', 'youtube', { fetchText })

    expect(meta.caption).toBe('Salt & pepper "to taste"')
  })

  it('ignores an oEmbed body that is not json', async () => {
    const fetchText = vi.fn(async (url: string) =>
      url.includes('oembed') ? '<html>rate limited</html>' : page('the caption'),
    )

    const meta = await fetchVideoMetadata('https://youtu.be/abc', 'youtube', { fetchText })

    expect(meta.caption).toBe('the caption')
  })

  const FULL = 'Creamy pasta. Ingredients:\n- 2 cups cream\n- 1 lb "good" pasta. ' + 'Stir it. '.repeat(40)

  // YouTube cuts its description tag short, which used to lose the recipe.
  it('takes the whole caption from yt-dlp over a cut-short tag', async () => {
    const meta = await fetchVideoMetadata('https://youtu.be/abc', 'youtube', {
      fetchText: async (url) => (url.includes('oembed') ? '{}' : page('Creamy pasta. Ingre...')),
      readPost: async () => ({ title: 'Pasta', author: 'Cook', caption: FULL }),
    })
    expect(meta).toEqual({ title: 'Pasta', author: 'Cook', caption: FULL })
  })

  it('reads the whole caption out of the page when yt-dlp cannot', async () => {
    const meta = await fetchVideoMetadata('https://youtu.be/abc', 'youtube', {
      fetchText: async (url) =>
        url.includes('oembed')
          ? '{}'
          : `${page('Creamy pasta. Ingre...')}<script>var x = {"shortDescription":${JSON.stringify(FULL)},"a":1}</script>`,
    })
    expect(meta.caption).toBe(FULL.trim())
  })

  it('unwraps the caption Instagram puts in quotes', async () => {
    const meta = await fetchVideoMetadata('https://www.instagram.com/reel/x/', 'instagram', {
      fetchText: async (url) =>
        url.includes('oembed') ? '{}' : page('12 likes, 3 comments - cook on May 1, 2026: &quot;2 eggs, 1 cup flour&quot;. '),
    })
    expect(meta.caption).toBe('2 eggs, 1 cup flour')
  })

  it('does not take YouTube’s own blurb for a caption', async () => {
    const meta = await fetchVideoMetadata('https://youtu.be/gone', 'youtube', {
      fetchText: async (url) =>
        url.includes('oembed') ? 'Not Found' : page('Enjoy the videos and music you love, upload original content.'),
    })
    expect(meta.caption).toBe('')
  })

  it('titles a Facebook reel by its caption, not its view count', async () => {
    const fetchText = vi.fn(async () => page('Corn bowls Serves...', '2M views · 74K reactions | Corn bowls'))
    const meta = await fetchVideoMetadata('https://www.facebook.com/reel/1', 'facebook', {
      fetchText,
      readPost: async () => ({ title: '2M views', author: 'Noa', caption: 'Corn bowls\nServes 4\n2 cups corn' }),
    })
    expect(meta).toEqual({ title: 'Corn bowls', author: 'Noa', caption: 'Corn bowls\nServes 4\n2 cups corn' })
    // It has no open oEmbed endpoint, so only the page is asked for.
    expect(fetchText).toHaveBeenCalledOnce()
  })
})
