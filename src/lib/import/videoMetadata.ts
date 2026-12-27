import * as cheerio from 'cheerio'
import { guardedFetch } from './fetchGuard'
import { readPostText, type PostText } from './videoDownload'
import type { VideoPlatform } from './videoUrl'

export interface VideoMetadata {
  title: string | null
  caption: string
  author: string | null
}

export interface VideoMetadataDeps {
  fetchText?: (url: string) => Promise<string>
  readPost?: (url: string) => Promise<PostText | null>
}

/**
 * The public oEmbed endpoints. None needs a key, and they return the
 * caption or title without an authenticated session.
 */
function oembedUrl(url: string, platform: VideoPlatform): string | null {
  const target = encodeURIComponent(url)
  switch (platform) {
    case 'youtube':
      return `https://www.youtube.com/oembed?format=json&url=${target}`
    case 'instagram':
      return `https://www.instagram.com/api/v1/oembed/?url=${target}`
    case 'tiktok':
      return `https://www.tiktok.com/oembed?url=${target}`
    // Facebook's needs an access token.
    case 'facebook':
      return null
  }
}

async function defaultFetchText(url: string): Promise<string> {
  const response = await guardedFetch(url, {
    accept: 'application/json,text/html;q=0.9',
  })
  return response.text()
}

/** Pulls the OpenGraph title and description out of a watch/post page. */
function readOpenGraph(html: string): { title: string | null; description: string } {
  const $ = cheerio.load(html)
  const pick = (property: string) =>
    $(`meta[property="${property}"]`).attr('content') ??
    $(`meta[name="${property}"]`).attr('content') ??
    null
  return {
    title: pick('og:title'),
    description: pick('og:description') ?? pick('description') ?? '',
  }
}

/** What YouTube's page describes itself as when the video is missing or private. */
const YOUTUBE_STOCK_TEXT = /^Enjoy the videos and music you love/

/**
 * The caption in the data a page carries for its own scripts. YouTube cuts its
 * description tag at about 160 characters and TikTok's leaves the caption out,
 * so the tag alone loses a recipe that was posted in full.
 */
function readEmbeddedCaption(html: string, platform: VideoPlatform): string {
  const key = { youtube: 'shortDescription', tiktok: 'desc', instagram: null, facebook: null }[platform]
  if (key === null) return ''
  const found = new RegExp(`"${key}":("(?:[^"\\\\]|\\\\.)*")`).exec(html)
  if (!found) return ''
  try {
    return (JSON.parse(found[1]) as string).trim()
  } catch {
    return ''
  }
}

/** Instagram wraps the caption: `12 likes, 3 comments - cook on May 1, 2026: "…"`. */
function unwrapInstagram(description: string): string {
  const found = /^[^"“]{0,200}:\s*["“]([\s\S]*)["”]\.?\s*$/.exec(description)
  return found && /likes?|comments?/i.test(description.slice(0, 200)) ? found[1].trim() : description
}

/**
 * Gathers whatever text a platform publishes alongside a video.
 *
 * Several sources, because none is reliable alone: yt-dlp reads the caption in
 * full but can be refused or missing, the page may carry it whole or cut short,
 * and oEmbed gives a clean title and author. The longest caption wins, since the
 * ways these go wrong all lose text. On Instagram and TikTok the oEmbed title IS
 * the caption, so it stands in when nothing else has one.
 *
 * Never throws. Every failure here is ordinary -- a rate limit, a login wall,
 * a changed endpoint -- and the ladder above responds by escalating to the
 * video itself rather than by reporting an error.
 */
export async function fetchVideoMetadata(
  url: string,
  platform: VideoPlatform,
  deps: VideoMetadataDeps = {},
): Promise<VideoMetadata> {
  const fetchText = deps.fetchText ?? defaultFetchText
  const readPost = deps.readPost ?? readPostText

  const oembedAt = oembedUrl(url, platform)
  const [oembed, pageHtml, post] = await Promise.all([
    oembedAt === null ? null : fetchText(oembedAt).catch(() => null),
    fetchText(url).catch(() => null),
    readPost(url).catch(() => null),
  ])

  let oembedTitle: string | null = null
  let author: string | null = null
  if (oembed !== null) {
    try {
      const body = JSON.parse(oembed)
      oembedTitle = typeof body.title === 'string' ? body.title : null
      author = typeof body.author_name === 'string' ? body.author_name : null
    } catch {
      // A non-JSON body means the endpoint refused us. The page may still work.
    }
  }

  const og = pageHtml === null ? { title: null, description: '' } : readOpenGraph(pageHtml)
  const described =
    platform === 'instagram' ? unwrapInstagram(og.description.trim()) : og.description.trim()

  const longest = [
    post?.caption ?? '',
    pageHtml === null ? '' : readEmbeddedCaption(pageHtml, platform),
    described,
  ]
    .filter((text) => !YOUTUBE_STOCK_TEXT.test(text))
    .reduce((best, text) => (text.length > best.length ? text : best), '')

  return {
    title:
      platform === 'facebook' && longest !== ''
        ? // Its own title opens with "2M views · 74K reactions".
          longest.split('\n')[0]
        : (oembedTitle ?? post?.title ?? og.title),
    caption: longest || (oembedTitle ?? '').trim(),
    author: author ?? post?.author ?? null,
  }
}
