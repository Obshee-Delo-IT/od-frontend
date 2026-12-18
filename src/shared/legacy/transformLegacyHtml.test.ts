import { describe, expect, it } from 'vitest';
import { attributeEquals, findAttribute, findElementSpans, findTags, maskInertRegions } from './html';
import { transformLegacyHtml } from './transformLegacyHtml';

const LEGACY = 'https://obshee-delo.ru';
const SITE = 'https://od.example';

/**
 * The smallest page in the legacy theme's shape: the three chrome elements
 * around `#middle`, a theme style, the Metrica counter, a canonical and an
 * `og:url`. Three real captured pages stood here until 2026-12-18; the check
 * against real markup is now `pnpm legacy:sweep`, over the whole frozen copy.
 */
const PAGE = [
  '<html><head><title>Команда организации &#8212; Общее дело</title>',
  `<link rel="canonical" href="${LEGACY}/team/"><meta property="og:url" content="${LEGACY}/team/">`,
  '<style>p{margin:0}</style></head><body>',
  '<header id="header">chrome</header><section id="middle"><p>content</p></section>',
  '<section id="bottom">chrome</section><footer id="footer">chrome</footer>',
  '<script src="https://mc.yandex.ru/metrika/tag.js"></script><script>ym(1, "init", {});</script>',
  '</body></html>',
].join('');

const run = () => transformLegacyHtml(PAGE, { origin: LEGACY, path: '/team/', siteOrigin: SITE });

const scriptSources = (html: string): Set<string> => {
  const mask = maskInertRegions(html);
  const sources = new Set<string>();
  for (const span of findElementSpans(mask, 'script')) {
    const src = findAttribute(span.openTag, 'src');
    if (src?.value) {
      sources.add(src.value);
    }
  }
  return sources;
};

const anchorHrefs = (html: string): string[] => {
  const mask = maskInertRegions(html);
  return findTags(mask, 'a')
    .concat(findTags(mask, 'area'))
    .map((tag) => findAttribute(tag.text, 'href'))
    .filter((href): href is NonNullable<typeof href> => Boolean(href) && href!.valueStart >= 0)
    .map((href) => href.value);
};

/** The base element the browser will resolve every relative reference against. */
const baseHref = (html: string): string | null => {
  const tag = findTags(maskInertRegions(html), 'base')[0];
  return tag ? (findAttribute(tag.text, 'href')?.value ?? null) : null;
};

describe('transformLegacyHtml — chrome removal (LCP-005)', () => {
  it('leaves an unbalanced chrome element in place rather than truncating', () => {
    const source = '<html><body><header id="header"><div>chrome<section id="middle">content</section></body></html>';
    const { html, unbalanced } = transformLegacyHtml(source, { origin: LEGACY, path: '/x/', siteOrigin: SITE });

    expect(unbalanced).toEqual(['header#header']);
    expect(html).toContain('chrome');
    expect(html).toContain('content');
  });

  it('is silent when a chrome element is simply absent', () => {
    const source = '<html><head></head><body><section id="middle">only content</section></body></html>';
    const { html, unbalanced, boundaryMiss } = transformLegacyHtml(source, {
      origin: LEGACY,
      path: '/x/',
      siteOrigin: SITE,
    });

    expect(unbalanced).toEqual([]);
    expect(boundaryMiss).toBe(false);
    expect(html).toContain('only content');
  });

  it('reports a boundary miss but still renders when there is no content section', () => {
    const source = '<html><body><footer id="footer">chrome</footer><div>real content</div></body></html>';
    const { html, boundaryMiss } = transformLegacyHtml(source, { origin: LEGACY, path: '/x/', siteOrigin: SITE });

    expect(boundaryMiss).toBe(true);
    expect(html).toContain('real content');
    expect(html).not.toContain('chrome');
  });

  it('keeps the document rather than emptying the body when it is nothing but chrome', () => {
    const source = '<html><body><footer id="footer">everything</footer></body></html>';
    const { html } = transformLegacyHtml(source, { origin: LEGACY, path: '/x/', siteOrigin: SITE });

    expect(html).toContain('everything');
  });

  it('is not fooled by tag-like text inside a script, a style or a comment', () => {
    const source = [
      '<html><body>',
      '<footer id="footer">',
      '<script>var msg = "</footer>";</script>',
      '<style>#middle > div { color: red }</style>',
      '<!-- <section id="middle"> -->',
      '</footer>',
      '<section id="middle">survivor</section>',
      '</body></html>',
    ].join('');

    const { html } = transformLegacyHtml(source, { origin: LEGACY, path: '/x/', siteOrigin: SITE });

    expect(html).toContain('survivor');
    expect(html).not.toContain('var msg');
    expect(html).not.toContain('color: red');
  });
});

describe('transformLegacyHtml — element-level strips (LCP-007)', () => {
  it('removes the counter, canonical and og:url', () => {
    const { html } = run();

    expect(html).not.toMatch(/mc\.yandex\.ru/i);
    expect(html).not.toMatch(/\bym\(/);
    expect(findTags(maskInertRegions(html), 'link').some((t) => attributeEquals(t.text, 'rel', 'canonical'))).toBe(
      false
    );
    expect(findTags(maskInertRegions(html), 'meta').some((t) => attributeEquals(t.text, 'property', 'og:url'))).toBe(
      false
    );
  });

  /**
   * The prototype's greedy `<script>…mc.yandex.ru…</script>` span started at the
   * document's *first* script and swallowed 11 of `/team/`'s 52. Every strip is
   * per element for exactly this reason.
   */
  it('removes only the matching script, not the span from the first one', () => {
    const source = [
      '<html><body>',
      '<script src="/a.js"></script>',
      '<script src="/b.js"></script>',
      '<script>ym(123, "init", {});</script>',
      '<script src="/c.js"></script>',
      '</body></html>',
    ].join('');

    const { html } = transformLegacyHtml(source, { origin: LEGACY, path: '/x/', siteOrigin: SITE });

    expect(scriptSources(html)).toEqual(new Set(['/a.js', '/b.js', '/c.js']));
  });

  it('keeps a script that merely looks like the counter', () => {
    const source = '<html><body><script>var n = everym(1); displaym(2);</script></body></html>';
    const { html } = transformLegacyHtml(source, { origin: LEGACY, path: '/x/', siteOrigin: SITE });

    expect(html).toContain('everym(1)');
  });

  it('removes a meta refresh, whatever the quoting', () => {
    const source = `<html><head><meta http-equiv='refresh' content="0;url=https://elsewhere.example/"></head><body>x</body></html>`;
    const { html } = transformLegacyHtml(source, { origin: LEGACY, path: '/x/', siteOrigin: SITE });

    expect(html).not.toMatch(/http-equiv/i);
  });

  it('removes an unquoted and a space-padded form action', () => {
    const source = `<html><body><form action = 'https://obshee-delo.ru' role=search></form><form action=/go/></form></body></html>`;
    const { html } = transformLegacyHtml(source, { origin: LEGACY, path: '/x/', siteOrigin: SITE });

    expect(findTags(maskInertRegions(html), 'form').filter((f) => findAttribute(f.text, 'action'))).toEqual([]);
    expect(html).toContain('role=search');
  });

  it('leaves a document with nothing to strip alone', () => {
    const source = '<html><head></head><body><p>plain</p></body></html>';
    const { html } = transformLegacyHtml(source, { origin: LEGACY, path: '/x/', siteOrigin: SITE });

    expect(html).toContain('<p>plain</p>');
  });
});

describe('transformLegacyHtml — base element (LCP-006)', () => {
  it('injects exactly one base, with no target', () => {
    const { html } = run();
    const bases = findTags(maskInertRegions(html), 'base');

    expect(bases).toHaveLength(1);
    expect(findAttribute(bases[0].text, 'target')).toBeNull();
    expect(baseHref(html)).toBe(`${LEGACY}/team/`);
  });

  it('replaces an upstream base rather than adding a second', () => {
    const source = '<html><head><base href="https://elsewhere.example/" target="_top"></head><body>x</body></html>';
    const { html } = transformLegacyHtml(source, { origin: LEGACY, path: '/x/', siteOrigin: SITE });

    expect(findTags(maskInertRegions(html), 'base')).toHaveLength(1);
    expect(baseHref(html)).toBe(`${LEGACY}/x/`);
    expect(html).not.toContain('_top');
  });

  it('is a fixed point', () => {
    const once = run().html;
    const twice = transformLegacyHtml(once, { origin: LEGACY, path: '/team/', siteOrigin: SITE }).html;

    expect(twice).toBe(once);
  });
});

describe('transformLegacyHtml — navigation rewriting (LCP-011)', () => {
  it('rewrites every shape a page link can be written in', () => {
    const source = [
      '<html><body>',
      '<a href="/contacts/">rooted</a>',
      '<a href="https://obshee-delo.ru/contacts/">absolute</a>',
      '<a href="../about/">relative</a>',
      '<a href="?tab=1">query only</a>',
      '<a href="">empty</a>',
      '</body></html>',
    ].join('');

    const { html } = transformLegacyHtml(source, { origin: LEGACY, path: '/materials/plakati/', siteOrigin: SITE });

    expect(anchorHrefs(html)).toEqual([
      `${SITE}/contacts/`,
      `${SITE}/contacts/`,
      `${SITE}/materials/about/`,
      `${SITE}/materials/plakati/?tab=1`,
      `${SITE}/materials/plakati/`,
    ]);
  });

  it('leaves fragment-only links alone and normalises same-page fragments', () => {
    const source = [
      '<html><body>',
      '<a href="#comments">fragment</a>',
      '<a href="#">bare</a>',
      '<a href="/team/#section">same page, rooted</a>',
      '<a href="https://obshee-delo.ru/team/#section">same page, absolute</a>',
      '<a href="/other/#section">another page</a>',
      '</body></html>',
    ].join('');

    const { html } = transformLegacyHtml(source, { origin: LEGACY, path: '/team/', siteOrigin: SITE });

    expect(anchorHrefs(html)).toEqual(['#comments', '#', '#section', '#section', `${SITE}/other/#section`]);
  });

  it('leaves non-navigational schemes and third parties alone', () => {
    const source = [
      '<html><body>',
      '<a href="mailto:info@example.org">mail</a>',
      '<a href="tel:+7495">phone</a>',
      '<a href="javascript:void(0)">js</a>',
      '<a href="https://vk.com/obshedelo">vk</a>',
      '<a href="//i.ytimg.com/x.jpg">protocol relative</a>',
      '</body></html>',
    ].join('');

    const { html } = transformLegacyHtml(source, { origin: LEGACY, path: '/team/', siteOrigin: SITE });

    expect(anchorHrefs(html)).toEqual([
      'mailto:info@example.org',
      'tel:+7495',
      'javascript:void(0)',
      'https://vk.com/obshedelo',
      '//i.ytimg.com/x.jpg',
    ]);
  });

  /**
   * A global `href=` rule also matches `<link rel="stylesheet" href="/css/x.css">`
   * and would send it to our origin, where it 404s and the page loses its
   * styling — the exact failure the base element exists to prevent.
   */
  it('rewrites anchors only, never another element carrying an href', () => {
    const source = [
      '<html><head>',
      '<link rel="stylesheet" href="/css/custom.css">',
      '<link rel="icon" href="/favicon.ico">',
      '</head><body>',
      '<a data-href="/decoy/" href="/real/">link</a>',
      '</body></html>',
    ].join('');

    const { html } = transformLegacyHtml(source, { origin: LEGACY, path: '/team/', siteOrigin: SITE });

    expect(html).toContain('<link rel="stylesheet" href="/css/custom.css">');
    expect(html).toContain('<link rel="icon" href="/favicon.ico">');
    expect(html).toContain(`data-href="/decoy/" href="${SITE}/real/"`);
  });

  it('recognises single-quoted, unquoted and space-padded hrefs', () => {
    const source = [
      '<html><body>',
      `<a href='/single/'>a</a>`,
      '<a href=/unquoted/>b</a>',
      '<a href = "/padded/">c</a>',
      '</body></html>',
    ].join('');

    const { html } = transformLegacyHtml(source, { origin: LEGACY, path: '/team/', siteOrigin: SITE });

    expect(anchorHrefs(html)).toEqual([`${SITE}/single/`, `${SITE}/unquoted/`, `${SITE}/padded/`]);
  });

  it('round-trips an encoded query without doubling its entities', () => {
    const source = '<html><body><a href="/search/?a=1&amp;b=2">q</a></body></html>';
    const { html } = transformLegacyHtml(source, { origin: LEGACY, path: '/team/', siteOrigin: SITE });

    expect(html).toContain(`href="${SITE}/search/?a=1&amp;b=2"`);
    expect(anchorHrefs(html)).toEqual([`${SITE}/search/?a=1&b=2`]);
  });
});

describe('transformLegacyHtml — injected runtime (LCP-008)', () => {
  it('appends exactly one runtime script', () => {
    const { html } = run();
    expect(html.match(/data-od-legacy-runtime/g)).toHaveLength(1);
    expect(html.lastIndexOf('data-od-legacy-runtime')).toBeLessThan(html.lastIndexOf('</body>'));
  });

  it('carries no static overflow rule — suppression is the script\u2019s job', () => {
    const { html } = run();
    expect(html).not.toMatch(/overflow-y:\s*hidden\s*!important/i);
  });

  it('emits a parseable script', () => {
    const { html } = run();
    const span = findElementSpans(maskInertRegions(html), 'script')
      .filter((candidate) => candidate.openTag.includes('data-od-legacy-runtime'))
      .at(0);

    expect(span).toBeDefined();
    const source = html.slice(span!.openTagEnd, span!.closeTagStart);
    expect(() => new Function(source)).not.toThrow();
    expect(source).toContain('od:legacy-height');
    expect(source).toContain('https://od.example');
  });
});

describe('transformLegacyHtml — injected stylesheet', () => {
  const styleSource = (html: string): string => {
    const span = findElementSpans(maskInertRegions(html), 'style')
      .filter((candidate) => candidate.openTag.includes('data-od-legacy-style'))
      .at(0);
    expect(span).toBeDefined();
    return html.slice(span!.openTagEnd, span!.closeTagStart);
  };

  it('appends exactly one stylesheet, last in the document', () => {
    const { html } = run();
    expect(html.match(/data-od-legacy-style/g)).toHaveLength(1);
    expect(html.lastIndexOf('data-od-legacy-style')).toBeLessThan(html.lastIndexOf('</body>'));
    // Every one of the theme's own inline styles is upstream of it, which is
    // what lets an unprefixed rule win without fighting specificity.
    const ours = html.indexOf('data-od-legacy-style');
    expect(findElementSpans(maskInertRegions(html), 'style').filter((span) => span.start > ours)).toHaveLength(0);
  });

  /** The header is gone, so its 130px of clearance is a strip of nothing. */
  it('zeroes the padding that cleared the removed header', () => {
    expect(styleSource(run().html)).toContain('#middle{padding-top:0!important}');
  });

  /**
   * Only the row, and only when it holds the form: the heading sits in the
   * row's other half, and hiding the form alone would strand «Хотите быть в
   * курсе…» above an empty column.
   */
  it('hides the newsletter row, heading included', () => {
    expect(styleSource(run().html)).toContain('.cmsms_row:has(.shortcode_wysija){display:none!important}');
  });

  /**
   * Ours is the only cookie notice on the page. Unconditional, so any page
   * proves it.
   */
  it('hides the legacy cookie bar', () => {
    expect(styleSource(run().html)).toContain('#clearfy-cookie{display:none!important}');
  });

  it('is added once, not once per pass', () => {
    const once = run().html;
    const twice = transformLegacyHtml(once, { origin: LEGACY, path: '/team/', siteOrigin: SITE }).html;
    expect(twice.match(/data-od-legacy-style/g)).toHaveLength(1);
  });
});

describe('transformLegacyHtml — metadata (LPF-004)', () => {
  it('reads the title and decodes its entities', () => {
    expect(run().title).toBe('Команда организации — Общее дело');
  });

  it('reports no description for a page that has none', () => {
    expect(run().description).toBeNull();
  });

  it('reads a description whichever order its attributes are in', () => {
    const ordered = '<html><head><meta name="description" content="Первый"></head><body>x</body></html>';
    const reversed = '<html><head><meta content="Второй &amp; третий" name="description"></head><body>x</body></html>';
    const options = { origin: LEGACY, path: '/x/', siteOrigin: SITE };

    expect(transformLegacyHtml(ordered, options).description).toBe('Первый');
    expect(transformLegacyHtml(reversed, options).description).toBe('Второй & третий');
  });

  it('treats a blank title or description as absent', () => {
    const source = '<html><head><title>   </title><meta name="description" content=""></head><body>x</body></html>';
    const { title, description } = transformLegacyHtml(source, { origin: LEGACY, path: '/x/', siteOrigin: SITE });

    expect(title).toBeNull();
    expect(description).toBeNull();
  });
});

/**
 * Findings from the GATE 2 refuter. Each of these was a real leak: a link the
 * transform left addressing the legacy origin, or a form that could still reach
 * it.
 */
describe('transformLegacyHtml — GATE 2 refuter findings', () => {
  /**
   * `findAttribute` hands back the **decoded** value, so a single-quoted
   * `href='…/te&#39;st/'` carries a real apostrophe by the time it is rewritten
   * — and `encodeAttributeValue` escaped only `& < > "`. Spliced back between
   * its own single quotes the value closed the attribute early: a browser read
   * `href='…/te'` followed by a bogus `st/'` attribute, which is
   * attribute injection driven by an author-controlled legacy path (SEC-07).
   */
  it('cannot break out of a single-quoted attribute', () => {
    const source = `<html><body><a href='${LEGACY}/te&#39;st/'>quoted</a></body></html>`;

    const { html } = transformLegacyHtml(source, { origin: LEGACY, path: '/team/', siteOrigin: SITE });

    // The whole tag, exactly: one attribute, its quotes intact.
    expect(findTags(maskInertRegions(html), 'a')[0].text).toBe(`<a href='${SITE}/te&#39;st/'>`);
  });

  it('rewrites a hard-coded http:// link to its own site', () => {
    const source = [
      '<html><body>',
      '<a id="a" href="http://obshee-delo.ru/about/">insecure absolute</a>',
      '<a id="b" href="https://obshee-delo.ru/about/">secure absolute</a>',
      '</body></html>',
    ].join('');

    const { html } = transformLegacyHtml(source, { origin: LEGACY, path: '/team/', siteOrigin: SITE });

    // Both must land on the new site. Comparing origins rather than hosts left
    // the first one alone, and the runtime then opened it in a new tab — on the
    // legacy origin, which is precisely what LCP-011 forbids.
    expect(anchorHrefs(html)).toEqual([`${SITE}/about/`, `${SITE}/about/`]);
  });

  /**
   * The refuter argued for treating any dotted last segment as an asset. It
   * measured false — across 40 legacy pages all 132 dotted links are already
   * under `/wp-content/` — and the rule's real effect was on `wp-login.php`,
   * which is an endpoint, not a file. A visitor sent to the old site's login
   * form is worse off than one who gets our 404, so a dotted path outside the
   * WordPress directories is treated as a page.
   */
  it('treats a dotted path outside the WordPress directories as a page', () => {
    const source = [
      '<html><body>',
      '<a href="/wp-content/uploads/poster.jpg">a real download</a>',
      '<a href="/wp-login.php">an endpoint</a>',
      '</body></html>',
    ].join('');

    const { html } = transformLegacyHtml(source, { origin: LEGACY, path: '/team/', siteOrigin: SITE });

    expect(anchorHrefs(html)).toEqual(['/wp-content/uploads/poster.jpg', `${SITE}/wp-login.php`]);
  });

  it('strips formaction from a submit control, not just action from the form', () => {
    const source = [
      '<html><body>',
      `<form action="${LEGACY}/">`,
      '<button type="submit" formaction="https://obshee-delo.ru/search/">go</button>',
      '<input type="submit" formaction="/other/">',
      '</form></body></html>',
    ].join('');

    const { html } = transformLegacyHtml(source, { origin: LEGACY, path: '/team/', siteOrigin: SITE });

    expect(html).not.toMatch(/formaction/i);
    expect(findTags(maskInertRegions(html), 'form').filter((f) => findAttribute(f.text, 'action'))).toEqual([]);
  });

  it('keeps a body-less fragment that is nothing but chrome', () => {
    const source = '<header id="header">the only content there is</header>';

    const { html } = transformLegacyHtml(source, { origin: LEGACY, path: '/x/', siteOrigin: SITE });

    expect(html).toContain('the only content there is');
  });

  it('still empties nothing when a body-less fragment has real content', () => {
    const source = '<header id="header">chrome</header><p>real</p>';

    const { html } = transformLegacyHtml(source, { origin: LEGACY, path: '/x/', siteOrigin: SITE });

    expect(html).toContain('real');
    expect(html).not.toContain('chrome');
  });
});
