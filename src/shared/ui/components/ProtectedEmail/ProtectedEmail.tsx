'use client';

import { ReactNode, useSyncExternalStore } from 'react';

const noSubscribe = () => () => {};

interface ProtectedEmailProps {
  user: string;
  domain: string;
  /** `?subject=…` and the like, kept from the original `mailto:`. */
  query?: string;
  /** The link text when it is not the address itself. */
  children?: ReactNode;
  /** `false` inside another link: the address is shown, never wrapped in a second `<a>`. */
  link?: boolean;
}

/**
 * An e-mail address that never appears whole in the HTML or the RSC payload.
 *
 * Address harvesters read the served markup and match `user@domain`. Here the
 * server renders `user (at) domain` and the props travel as two separate
 * strings, so neither the HTML nor the flight data holds the pattern; the real
 * address and its `mailto:` are assembled in the browser after hydration.
 * HTML entities would not do: `html-react-parser` decodes them and React writes
 * the plain address back out. A crawler that runs JavaScript still gets it —
 * this stops the cheap bulk scrapers, which is most of the spam.
 */
export const ProtectedEmail = ({ user, domain, query = '', children, link = true }: ProtectedEmailProps) => {
  // `false` on the server and during hydration, `true` after — so the first
  // client render matches the HTML and the address appears only then.
  const hydrated = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false
  );
  const address = hydrated ? `${user}@${domain}` : null;

  const label = children ?? address ?? `${user} (at) ${domain}`;

  if (!address || !link) {
    return <span>{label}</span>;
  }

  return <a href={`mailto:${address}${query}`}>{label}</a>;
};
