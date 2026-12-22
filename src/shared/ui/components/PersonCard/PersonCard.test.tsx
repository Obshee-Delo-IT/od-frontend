import { Theme } from '@radix-ui/themes';
import { render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { PersonCard } from './PersonCard';

vi.mock('next/image', () => ({
  default: (props: Record<string, unknown>) => {
    const { src, alt, fill: _fill, sizes: _sizes, ...rest } = props;
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src as string} alt={alt as string} {...rest} />;
  },
}));

const renderInTheme = (ui: React.ReactElement) => render(<Theme accentColor="red">{ui}</Theme>);

const CONTACTS = [
  { kind: 'phone' as const, href: 'tel:+79048180869', label: '+7(904)818-08-69' },
  { kind: 'telegram' as const, href: 'https://t.me/paramon1302', label: '@paramon1302' },
  { kind: 'vk' as const, href: 'https://vk.com/id39335667', label: 'https://vk.com/id39335667' },
];

describe('<PersonCard />', () => {
  it('renders the name, the subtitle and one link per contact, hrefs as given', () => {
    renderInTheme(
      <PersonCard name="Андрей Алексеевич Рязанов" subtitle="Координатор по городу Магнитогорску" contacts={CONTACTS} />
    );

    expect(screen.getByText('Андрей Алексеевич Рязанов')).toBeInTheDocument();
    expect(screen.getByText('Координатор по городу Магнитогорску')).toBeInTheDocument();
    expect(screen.getAllByRole('link')).toHaveLength(3);
    expect(screen.getByRole('link', { name: '@paramon1302' })).toHaveAttribute('href', 'https://t.me/paramon1302');
    expect(screen.getByRole('link', { name: '+7(904)818-08-69' })).toHaveAttribute('href', 'tel:+79048180869');
  });

  it('draws no photo when the record has none — the `handbooks` banner variant', () => {
    renderInTheme(<PersonCard name="Х" contacts={CONTACTS} />);

    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('draws the photo when the record has one — the `team-1` variant', () => {
    renderInTheme(<PersonCard name="Х" photo={{ src: 'https://cdn.test/p.jpg', alt: 'Х' }} />);

    expect(screen.getByRole('img', { name: 'Х' })).toHaveAttribute('src', 'https://cdn.test/p.jpg');
  });

  it('links the name to the profile page when given an href', () => {
    renderInTheme(<PersonCard name="Х" href="/profile/x/" contacts={CONTACTS} />);

    // Slashless: `next/link` normalises it here, `trailingSlash: true` restores it in the app.
    expect(screen.getByRole('link', { name: 'Х' })).toHaveAttribute('href', '/profile/x');
    expect(screen.getAllByRole('link')).toHaveLength(4);
  });

  it('survives a record with nothing but a name', () => {
    renderInTheme(<PersonCard name="Х" />);

    expect(screen.getByText('Х')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });
});

describe('<PersonCard /> e-mail rows', () => {
  const contacts = [{ kind: 'email' as const, href: 'mailto:p@example.org', label: 'p@example.org' }];

  it('serves no whole address in the server HTML', () => {
    expect(renderToString(<PersonCard name="Имя" contacts={contacts} />)).not.toContain('p@example.org');
  });

  it('shows the mailto link in the browser', () => {
    renderInTheme(<PersonCard name="Имя" contacts={contacts} />);

    expect(screen.getByRole('link', { name: 'p@example.org' })).toHaveAttribute('href', 'mailto:p@example.org');
  });
});
