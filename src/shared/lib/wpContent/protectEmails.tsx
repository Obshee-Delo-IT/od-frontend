import { DOMNode, Element, Text, domToReact } from 'html-react-parser';
import { Fragment, ReactElement } from 'react';
import { ProtectedEmail } from '@/shared/ui/components/ProtectedEmail';

const EMAIL = /([A-Za-z0-9._%+-]+)@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})/g;
const MAILTO = /^mailto:([A-Za-z0-9._%+-]+)@([A-Za-z0-9.-]+\.[A-Za-z]{2,})(\?.*)?$/i;

const insideLink = (node: DOMNode): boolean => {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent instanceof Element && parent.name === 'a') {
      return true;
    }
  }
  return false;
};

/** True when the anchor's only text is its own address — then the address is the label. */
const labelIsAddress = (node: Element, address: string): boolean =>
  node.children.every((child) => child instanceof Text) &&
  node.children
    .map((child) => (child as Text).data)
    .join('')
    .trim()
    .toLowerCase() === address.toLowerCase();

/**
 * A `replace` step for `html-react-parser`: swaps every `mailto:` link and every
 * address written as plain text for {@link ProtectedEmail}, so no WordPress body
 * serves an address a harvester can read. Returns `undefined` for anything else.
 */
export const protectEmail = (domNode: DOMNode): ReactElement | undefined => {
  if (domNode instanceof Element && domNode.name === 'a') {
    const match = MAILTO.exec(domNode.attribs.href ?? '');
    if (!match) {
      return undefined;
    }
    const [, user, domain, query] = match;
    const label = labelIsAddress(domNode, `${user}@${domain}`)
      ? undefined
      : domToReact(domNode.children as DOMNode[], { replace: protectEmail });
    return (
      <ProtectedEmail user={user} domain={domain} query={query}>
        {label}
      </ProtectedEmail>
    );
  }

  const matches = domNode instanceof Text ? [...domNode.data.matchAll(EMAIL)] : [];
  if (!(domNode instanceof Text) || matches.length === 0) {
    return undefined;
  }

  const link = !insideLink(domNode);
  const parts: ReactElement[] = [];
  let last = 0;
  for (const match of matches) {
    const at = match.index ?? 0;
    parts.push(<Fragment key={parts.length}>{domNode.data.slice(last, at)}</Fragment>);
    parts.push(<ProtectedEmail key={parts.length} user={match[1]} domain={match[2]} link={link} />);
    last = at + match[0].length;
  }
  parts.push(<Fragment key={parts.length}>{domNode.data.slice(last)}</Fragment>);
  return <>{parts}</>;
};
