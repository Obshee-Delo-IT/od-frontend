import { afterEach, describe, expect, it, vi } from 'vitest';

/* `cache()` is a pass-through outside a server render, so each call here is a
   real request — which is what these tests count. */

const wpFetch = vi.fn();

vi.mock('./httpClient', () => ({
  wpFetch: (...args: unknown[]) => wpFetch(...args),
  wpBaseUrl: 'https://wp.test',
}));

vi.mock('./mediaUrl', () => ({
  resolveMediaUrl: vi.fn(async (url: string | null | undefined) => url ?? null),
}));

import { cachedFetchPost, featuredImage, type WpPost } from './fetchPost';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

afterEach(() => {
  wpFetch.mockReset();
});

describe('cachedFetchPost', () => {
  it('asks for the post and its featured image in one request, tagged for both kinds of purge', async () => {
    wpFetch.mockResolvedValue(json({ id: 7, status: 'publish', format: 'standard' }));

    await expect(cachedFetchPost('7')).resolves.toMatchObject({ id: 7 });
    expect(wpFetch).toHaveBeenCalledTimes(1);
    expect(wpFetch.mock.calls[0][0]).toBe('/wp/v2/posts/7?_embed=wp:featuredmedia');
    // `wp:films` on a news post too: the tags are fixed before the response
    // says which kind it is, and a by-hand films purge must reach a film page.
    expect(wpFetch.mock.calls[0][1].next.tags).toEqual(['wp', 'wp:posts', 'wp:films', 'wp:post:7']);
  });

  it.each(['draft', 'pending', 'private', 'future'])('answers null for a %s post', async (status) => {
    wpFetch.mockResolvedValue(json({ id: 7, status, format: 'standard' }));

    await expect(cachedFetchPost('7')).resolves.toBe(null);
  });

  it.each([404, 403])('answers null on a %i', async (code) => {
    wpFetch.mockResolvedValue(json({}, code));

    await expect(cachedFetchPost('7')).resolves.toBe(null);
  });

  it.each([500, 502, 429, 401])('throws on a %i, so ISR never stores a 404 for an outage', async (code) => {
    wpFetch.mockResolvedValue(json({}, code));

    await expect(cachedFetchPost('7')).rejects.toThrow(String(code));
  });

  it('rejects a non-numeric id without asking WordPress', async () => {
    await expect(cachedFetchPost('../users')).resolves.toBe(null);
    expect(wpFetch).not.toHaveBeenCalled();
  });
});

describe('featuredImage', () => {
  const withMedia = (media: unknown) => ({ id: 7, _embedded: { 'wp:featuredmedia': [media] } }) as WpPost;

  it('reads the embedded attachment, pixels included', async () => {
    await expect(
      featuredImage(withMedia({ source_url: 'https://wp.test/a.jpg', media_details: { width: 1280, height: 621 } }))
    ).resolves.toEqual({ url: 'https://wp.test/a.jpg', width: 1280, height: 621 });
  });

  it('is null for a post without one', async () => {
    await expect(featuredImage({ id: 7 } as WpPost)).resolves.toBe(null);
    await expect(featuredImage(null)).resolves.toBe(null);
  });

  it('is null when the attachment is gone and WordPress embedded an error in its place', async () => {
    await expect(featuredImage(withMedia({ code: 'rest_post_invalid_id', data: { status: 404 } }))).resolves.toBe(null);
  });
});
