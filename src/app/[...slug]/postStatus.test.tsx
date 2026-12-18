import { describe, expect, it, vi } from 'vitest';
import { NewsArticle } from '@/modules/News/NewsArticle';
import { FilmPage } from '@/modules/Video/FilmPage';

/**
 * The catch-all's numeric branch only serves published posts.
 *
 * Every WP request is signed with an application password, so WordPress answers
 * as that account. Its *single-item* post route takes no `status` argument —
 * unlike the collection route, which defaults to `publish` — so
 * `check_read_permission()` falls through to `current_user_can('read_post')`
 * and, for an account that may read them, returns drafts, pending, private and
 * future-dated posts in full. Without the guard in `resolvePostKind`, `/<id>/`
 * would publish anything an editor had not.
 *
 * Each test uses a **distinct id**: `resolvePostKind` runs through React's
 * `cache()`, which memoises per call site, so a reused id would serve one test
 * the previous one's answer.
 */

const wpFetch = vi.fn<(path: string, init?: unknown) => Promise<Response>>();

vi.mock('@/shared/api/httpClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/api/httpClient')>()),
  wpFetch: (path: string, init?: unknown) => wpFetch(path, init),
}));

vi.mock('@/shared/api/fetchNews', () => ({ cachedFetchNews: vi.fn().mockResolvedValue(null) }));
vi.mock('@/shared/api/fetchWpPage', () => ({
  cachedFetchWpPage: vi.fn().mockResolvedValue(null),
  fetchWpPage: vi.fn().mockResolvedValue(null),
}));
vi.mock('@/shared/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/api')>()),
  cachedFetchVideo: vi.fn().mockResolvedValue(null),
}));

class NotFound extends Error {}

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new NotFound('NEXT_NOT_FOUND');
  },
}));

const { default: Page, generateMetadata } = await import('./page');

const render = (id: string) => Page({ params: Promise.resolve({ slug: [id] }) });
const metadata = (id: string) => generateMetadata({ params: Promise.resolve({ slug: [id] }) });

/** What `?_fields=id,format,status` comes back with. */
const post = (id: number, status: string, format = 'standard') =>
  new Response(JSON.stringify({ id, format, status }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

describe('the numeric branch declines unpublished posts', () => {
  it.each(['draft', 'pending', 'private', 'future', 'trash'])('404s on a %s post', async (status) => {
    const id = `9000${status.length}${status.charCodeAt(0)}`;
    wpFetch.mockResolvedValue(post(Number(id), status));

    await expect(render(id)).rejects.toBeInstanceOf(NotFound);
  });

  it('asks WordPress for the status in the first place', async () => {
    wpFetch.mockClear().mockResolvedValue(post(91001, 'draft'));

    await expect(render('91001')).rejects.toBeInstanceOf(NotFound);
    expect(wpFetch).toHaveBeenCalledWith(expect.stringContaining('_fields=id,format,status'), expect.anything());
  });

  it('gives an unpublished post no metadata either, so nothing leaks through <title>', async () => {
    wpFetch.mockResolvedValue(post(91002, 'draft'));

    await expect(metadata('91002')).resolves.toEqual({});
  });
});

/**
 * A `notFound()` is cached for the route's `revalidate` window and replaces a
 * good page on revalidation; a thrown error is not stored at all. So only a
 * definite answer may 404 — an outage has to throw.
 */
describe('the numeric branch 404s only on a definite answer', () => {
  const status = (code: number) =>
    new Response('{}', { status: code, headers: { 'Content-Type': 'application/json' } });

  it.each([404, 403])('404s when WordPress answers %i', async (code) => {
    const id = `9200${code}`;
    wpFetch.mockResolvedValue(status(code));

    await expect(render(id)).rejects.toBeInstanceOf(NotFound);
  });

  it.each([500, 502, 503, 429, 401])('throws, rather than 404ing, on a %i', async (code) => {
    const id = `9300${code}`;
    wpFetch.mockResolvedValue(status(code));

    await expect(render(id)).rejects.not.toBeInstanceOf(NotFound);
    await expect(metadata(id)).rejects.not.toBeInstanceOf(NotFound);
  });

  it('throws when WordPress is unreachable', async () => {
    wpFetch.mockRejectedValue(new TypeError('fetch failed'));

    await expect(render('94001')).rejects.toBeInstanceOf(TypeError);
  });
});

describe('the numeric branch still serves published posts', () => {
  it('renders an article', async () => {
    wpFetch.mockResolvedValue(post(91003, 'publish'));

    const element = await render('91003');

    expect(element.type).toBe(NewsArticle);
  });

  it('renders a film', async () => {
    wpFetch.mockResolvedValue(post(91004, 'publish', 'video'));

    const element = await render('91004');

    expect(element.type).toBe(FilmPage);
  });
});
