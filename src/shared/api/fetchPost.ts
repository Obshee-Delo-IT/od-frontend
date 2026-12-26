import { cache } from 'react';
import { components } from '@/types/generated/wp-json-openapi';
import { postTag, WP_TAGS, wpCache } from './cacheTags';
import { wpFetch } from './httpClient';
import { resolveMediaUrl } from './mediaUrl';
import type { RawVideoPost } from './fetchVideoList';

/**
 * A post as the detail page receives it: the REST object, the film page's ACF
 * fields when it is a film, and the featured image embedded.
 */
export type WpPost = components['schemas']['post'] & Pick<RawVideoPost, 'acf' | '_embedded'>;

/** A post's lead image: a URL that answers 200, and its pixels when WP knows them. */
export interface FeaturedImage {
  url: string;
  width?: number;
  height?: number;
}

/**
 * The one WordPress request behind a post detail page `/<id>/`, news or film
 * alike. `generateMetadata`, the catch-all's dispatch, `NewsArticle` and
 * `fetchVideo` all read this response, so it is also the one place the guards
 * below can live.
 *
 * **Why one.** The WP host is shared hosting over its CPU limit, and there a
 * request costs about 0.1 s of CPU however small it is — WordPress bootstrap is
 * the bill, and even a `?_fields=id,format,status` probe averaged 0.11 s
 * (od-wp access log, 2026-12-24). A news render used to cost four requests —
 * that probe, the post, its `/wp/v2/media/<id>` and the similar-news list — and
 * a film two. The probe is this response's `format` and `status`; the media
 * request is `_embed=wp:featuredmedia`, which WP resolves inside the same PHP
 * request. A list rather than `_embed=1`: the film mapper reads the featured
 * media and nothing else, and `author` and `wp:term` are internal dispatches
 * the host would pay for anyway.
 *
 * A raw `wpFetch` (not the openapi client) because the client's middleware
 * throws on a non-2xx — here a 404 is an expected answer — and `_embed` is not
 * in the generated schema.
 *
 * **`status` is not decoration.** `httpClient` signs every request with an
 * application password, so WordPress answers as that account; the *single-item*
 * post route registers no `status` argument (only the collection route does,
 * defaulting to `publish`), so `check_read_permission()` falls through to
 * `current_user_can('read_post')` and, for an account that may read them, hands
 * back drafts, pending, private and future-dated posts in full. Without the
 * guard below any such post would render publicly at its bare `/<id>/`, and
 * `revalidate = 3600` would then cache it.
 *
 * **Only a definite answer is `null`.** `notFound()` is a render like any other
 * under ISR: Next stores the 404 for the full `revalidate` window, and a
 * background revalidation that hits it *replaces* a good cached page. A thrown
 * error is never stored — the visitor gets an uncached 500, a revalidation keeps
 * serving the previous page and retries (`server/response-cache/index.js`,
 * `retainPreviousCacheEntry`). So 404 (no such post) and 403 (exists, not
 * readable) mean «not found»; everything else — a 5xx, a 429, a WAF page
 * (`wpFetch` turns it into a 502), a 401 from a broken application password —
 * throws, and a network failure already does.
 *
 * **Tagged `wp:films` whatever the post turns out to be**, because the tags are
 * fixed before the response says which it is. That costs news nothing:
 * `wp:posts`, which it carries anyway, is purged by every post save, while
 * `wp:films` is only ever purged by hand. Leaving the tag off instead would
 * have a by-hand films purge re-render a film page from a stale data-cache copy
 * of its post — the hole page bodies had until 2026-10-05.
 */
const fetchPost = async (id: string): Promise<WpPost | null> => {
  if (!/^\d+$/.test(id)) {
    return null;
  }
  const res = await wpFetch(
    `/wp/v2/posts/${id}?_embed=wp:featuredmedia`,
    wpCache([WP_TAGS.posts, WP_TAGS.films, postTag(id)])
  );
  if (res.status === 404 || res.status === 403) {
    return null;
  }
  if (!res.ok) {
    throw new Error(`[fetchPost] WordPress answered ${res.status} ${res.statusText} for post ${id}`);
  }
  const post = (await res.json()) as WpPost | null;
  return post?.id && post.status === 'publish' ? post : null;
};

/**
 * Keyed by the id **string** — `cache()` memoises on argument identity, which a
 * string has and a fresh `params` array does not — so the page and
 * `generateMetadata` share one request per render.
 */
export const cachedFetchPost = cache(fetchPost);

/**
 * The editor-chosen lead image, out of the post's own `_embed`.
 *
 * A missing attachment is an ordinary answer, not an error: WordPress keeps
 * `featured_media` pointing at an id whose file has been deleted, embeds an
 * error object with no `source_url` in its place, and the caller has a
 * fallback. The CDN copy is the origin copy, not a derivative (the bucket
 * transforms nothing), and `source_url` is always the full-size or `-scaled`
 * original — so these pixels describe the URL being advertised, whichever host
 * serves it.
 */
export const featuredImage = async (post: WpPost | null): Promise<FeaturedImage | null> => {
  const media = post?._embedded?.['wp:featuredmedia']?.[0];
  const url = await resolveMediaUrl(media?.source_url);
  return url ? { url, width: media?.media_details?.width, height: media?.media_details?.height } : null;
};
