import { render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { parsePost } from './parsePost';

const html =
  '<p>Пишите на <a href="mailto:admin@example.org">admin@example.org</a>.</p>' +
  '<p><b>Почта:</b><br>web@example.org</p>' +
  '<p><a href="mailto:odit@example.org?subject=Hi">написать</a></p>';

describe('protectEmail via parsePost', () => {
  it('serves no whole address in the server HTML', () => {
    const out = renderToString(<>{parsePost(html, { liftHeader: false }).body}</>);

    expect(out).not.toMatch(/[\w.-]+@example\.org/);
    expect(out).toContain('admin (at) example.org');
    expect(out).toContain('написать');
  });

  it('assembles the links in the browser', () => {
    render(<>{parsePost(html, { liftHeader: false }).body}</>);

    expect(screen.getByRole('link', { name: 'admin@example.org' })).toHaveAttribute('href', 'mailto:admin@example.org');
    expect(screen.getByRole('link', { name: 'web@example.org' })).toHaveAttribute('href', 'mailto:web@example.org');
    expect(screen.getByRole('link', { name: 'написать' })).toHaveAttribute(
      'href',
      'mailto:odit@example.org?subject=Hi'
    );
  });

  it('never nests a link inside another link', () => {
    render(<>{parsePost('<p><a href="/x/">x@example.org</a></p>', { liftHeader: false }).body}</>);

    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('link')).toHaveTextContent('x@example.org');
  });
});
