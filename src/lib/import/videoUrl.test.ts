import { describe, it, expect } from 'vitest'
import { classifyUrl } from './videoUrl'

describe('classifyUrl', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://youtube.com/watch?v=dQw4w9WgXcQ&t=42s', 'dQw4w9WgXcQ'],
    ['https://youtu.be/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://youtu.be/dQw4w9WgXcQ?si=abc', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/shorts/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://m.youtube.com/watch?v=dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
  ])('reads a youtube id out of %s', (url, id) => {
    expect(classifyUrl(url)).toEqual({ kind: 'video', platform: 'youtube', id })
  })

  it.each([
    ['https://www.instagram.com/p/CxYzAbCdEfG/', 'CxYzAbCdEfG'],
    ['https://www.instagram.com/reel/CxYzAbCdEfG/', 'CxYzAbCdEfG'],
    ['https://instagram.com/reels/CxYzAbCdEfG', 'CxYzAbCdEfG'],
    ['https://www.instagram.com/tv/CxYzAbCdEfG/', 'CxYzAbCdEfG'],
  ])('reads an instagram id out of %s', (url, id) => {
    expect(classifyUrl(url)).toEqual({ kind: 'video', platform: 'instagram', id })
  })

  it.each([
    ['https://www.tiktok.com/@chef/video/7212345678901234567', '7212345678901234567'],
    ['https://tiktok.com/@chef.name/video/7212345678901234567?is_copy_url=1', '7212345678901234567'],
  ])('reads a tiktok id out of %s', (url, id) => {
    expect(classifyUrl(url)).toEqual({ kind: 'video', platform: 'tiktok', id })
  })

  // Every share link TikTok's own sheet hands out. None of these carries a
  // video id, and all of them resolve to one -- so the opaque token stands in.
  it.each([
    ['https://vm.tiktok.com/ZMabcdef/', 'ZMabcdef'],
    ['https://vt.tiktok.com/ZSabcdef/', 'ZSabcdef'],
    // The "Copy link" form on the mobile app, on the main host.
    ['https://www.tiktok.com/t/ZTU32NUxB/', 'ZTU32NUxB'],
    ['https://tiktok.com/t/ZTU32NUxB', 'ZTU32NUxB'],
  ])('treats the tiktok short link %s as a video', (url, id) => {
    expect(classifyUrl(url)).toEqual({ kind: 'video', platform: 'tiktok', id })
  })

  it.each([
    ['https://www.facebook.com/reel/1121302300758246', '1121302300758246'],
    ['https://m.facebook.com/reel/1121302300758246/?s=yWDuG2', '1121302300758246'],
    ['https://www.facebook.com/watch/?v=1121302300758246', '1121302300758246'],
    ['https://www.facebook.com/chef/videos/1121302300758246/', '1121302300758246'],
    ['https://www.facebook.com/chef/videos/corn-bowls/1121302300758246/', '1121302300758246'],
    ['https://www.facebook.com/share/r/1AbCdEfGhI/', '1AbCdEfGhI'],
    ['https://www.facebook.com/share/v/1AbCdEfGhI/', '1AbCdEfGhI'],
    ['https://fb.watch/aBcDeFgHiJ/', 'aBcDeFgHiJ'],
  ])('reads a facebook id out of %s', (url, id) => {
    expect(classifyUrl(url)).toEqual({ kind: 'video', platform: 'facebook', id })
  })

  // The article path is the default, so a misclassification here would break
  // importing from ordinary recipe sites -- the feature that already works.
  it.each([
    'https://www.seriouseats.com/perfect-pan-pizza',
    'https://cooking.nytimes.com/recipes/1234-carbonara',
    // A recipe site that merely mentions video in its path.
    'https://example.com/video-recipes/lasagna',
    // YouTube, but not a video: a channel page carries no recipe.
    'https://www.youtube.com/@somechannel',
    // Instagram, but a profile rather than a post.
    'https://www.instagram.com/somechef/',
    'https://www.facebook.com/somechef',
    'https://www.facebook.com/somechef/posts/123',
  ])('treats %s as an article', (url) => {
    expect(classifyUrl(url)).toEqual({ kind: 'article' })
  })

  it('treats a malformed url as an article so the existing path reports it', () => {
    expect(classifyUrl('not a url')).toEqual({ kind: 'article' })
  })

  it('ignores case in the host', () => {
    expect(classifyUrl('https://WWW.YouTube.com/watch?v=dQw4w9WgXcQ')).toEqual({
      kind: 'video',
      platform: 'youtube',
      id: 'dQw4w9WgXcQ',
    })
  })

  it('does not match a lookalike host', () => {
    expect(classifyUrl('https://notyoutube.com/watch?v=dQw4w9WgXcQ')).toEqual({
      kind: 'article',
    })
    expect(classifyUrl('https://youtube.com.evil.test/watch?v=abc')).toEqual({
      kind: 'article',
    })
  })
})
