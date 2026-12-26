import { cache } from 'react';
import { cachedFetchPost } from './fetchPost';
import { mapVideoSummary, type VideoSummary } from './fetchVideoList';

interface VideoDetail extends VideoSummary {
  /** Rendered post body — the «О фильме» description (Gutenberg HTML). */
  contentHtml: string;
}

/**
 * Single film for the player page (canonical URL `/<id>`, see A8). Returns
 * `null` for a missing or unpublished post, or one that isn't `format=video`
 * (plain news ids don't get a film page), so the route can `notFound()`.
 *
 * Mapped from the catch-all's own post fetch rather than a request of its own:
 * that one already carries the featured image the mapper reads, and it throws
 * on an outage, where a second request answering `null` here would have stored
 * a 404 over a good page.
 */
export const fetchVideo = async (id: string): Promise<VideoDetail | null> => {
  const post = await cachedFetchPost(id);
  if (!post || post.format !== 'video') {
    return null;
  }

  const summary = await mapVideoSummary(post);
  return { ...summary, contentHtml: post.content?.rendered ?? '' };
};

/** Per-render dedup (page + generateMetadata), same pattern as cachedFetchPost. */
export const cachedFetchVideo = cache(fetchVideo);
