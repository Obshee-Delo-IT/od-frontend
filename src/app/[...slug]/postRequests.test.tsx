import { describe, expect, it, vi } from 'vitest';
import { FilmPage } from '@/modules/Video/FilmPage';

/**
 * How many WordPress requests one uncached `/<id>/` render costs.
 *
 * The WP host is shared hosting over its CPU limit, where a request costs about
 * 0.1 s of CPU however small it is, so the count is the number that matters
 * (`fetchPost`). It was four for a news post and two for a film; it is one for
 * the post itself either way, plus whatever the page lists beside it.
 *
 * Counted as **distinct URLs**. In production `cache()` and Next's fetch
 * memoisation collapse repeated calls to one URL within a render into one
 * request; under Vitest `cache()` is a pass-through, so the same URL is called
 * once per reader and only the distinct ones mean anything.
 */

const wpFetch = vi.fn<(path: string, init?: unknown) => Promise<Response>>();
const clientGet = vi.fn<(path: string, init?: unknown) => Promise<unknown>>();

vi.mock('@/shared/api/httpClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/api/httpClient')>()),
  wpFetch: (path: string, init?: unknown) => wpFetch(path, init),
  client: { GET: (path: string, init?: unknown) => clientGet(path, init) },
}));
vi.mock('@/shared/api/mediaUrl', () => ({
  resolveMediaUrl: async (url: string | null | undefined) => url ?? null,
}));
// A catalogue-wide lookup, shared by every film render through the data cache.
vi.mock('@/shared/api/termIds', () => ({ allFilmCategoryIds: async () => [581] }));

const { default: Page, generateMetadata } = await import('./page');

const lead = { source_url: 'https://wp.test/lead.jpg', media_details: { width: 1200, height: 630 } };
const news = {
  id: 95001,
  status: 'publish',
  format: 'standard',
  title: { rendered: 'Новость' },
  content: { rendered: '<p>Текст новости</p>' },
  excerpt: { rendered: '' },
  date: '2026-12-01T10:00:00',
  date_gmt: '2026-12-01T07:00:00',
  categories: [47, 100],
  featured_media: 5,
  _embedded: { 'wp:featuredmedia': [lead] },
};
const film = { ...news, id: 95002, format: 'video', categories: [581], acf: { kinescope_id: 'abc123' } };

wpFetch.mockImplementation(async (path) => {
  const post = [news, film].find(({ id }) => path.startsWith(`/wp/v2/posts/${id}?`));
  // Anything else is a listing — the related films — and an empty one will do.
  return new Response(JSON.stringify(post ?? []), { status: 200, headers: { 'Content-Type': 'application/json' } });
});
// The typed client answers the same posts, so a page that goes back to it gets
// as far as the count rather than crashing first.
clientGet.mockImplementation(async (_path, init) => {
  const id = Number((init as { params?: { path?: { id?: string } } } | undefined)?.params?.path?.id);
  return { data: [news, film].find((post) => post.id === id) ?? [] };
});

/** Metadata, the catch-all's dispatch and the page body it dispatches to, as Next runs them for one request. */
const renderPost = async (id: number) => {
  const params = { params: Promise.resolve({ slug: [String(id)] }) };
  wpFetch.mockClear();
  clientGet.mockClear();

  const metadata = await generateMetadata(params);
  const element = await Page(params);
  await (element.type as (props: unknown) => Promise<unknown>)(element.props);

  const urls = new Set([
    ...wpFetch.mock.calls.map(([path]) => path),
    ...clientGet.mock.calls.map(([path, init]) => `${path} ${JSON.stringify(init)}`),
  ]);
  return { metadata, element, urls: [...urls] };
};

describe('one uncached post render', () => {
  it('asks WordPress once for a news post', async () => {
    const { metadata, urls } = await renderPost(news.id);

    // The probe, the post and its attachment used to be three of these. The
    // similar-news list is the fourth and is `SimilarNews`'s own request.
    expect(urls).toEqual([`/wp/v2/posts/${news.id}?_embed=wp:featuredmedia`]);
    // The attachment request is gone, not its data: the card still states the pixels.
    expect(metadata.openGraph?.images).toEqual([{ url: lead.source_url, width: 1200, height: 630 }]);
  });

  it('asks WordPress once for a film, beside the related-films list', async () => {
    const { element, urls } = await renderPost(film.id);

    expect(element.type).toBe(FilmPage);
    expect(urls.filter((url) => url.includes(`/${film.id}`))).toEqual([
      `/wp/v2/posts/${film.id}?_embed=wp:featuredmedia`,
    ]);
    expect(urls).toHaveLength(2);
  });
});
