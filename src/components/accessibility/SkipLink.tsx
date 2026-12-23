import type { ReactNode } from 'react';

interface SkipLinkProps {
  /**
   * The target element id to skip to
   * @default 'main-content'
   */
  href?: string;
  /**
   * The text content of the skip link
   * @default 'Skip to main content'
   */
  children?: ReactNode;
}

/**
 * SkipLink component for keyboard navigation accessibility
 * 
 * Allows keyboard users to skip repetitive navigation and jump
 * directly to the main content. Hidden by default, visible on focus.
 * 
 * @example
 * <SkipLink />
 * <nav>...</nav>
 * <main id="main-content">...</main>
 */
export function SkipLink({ 
  href = '#main-content',
  children = 'Skip to main content'
}: SkipLinkProps) {
  return (
    <a
      href={href}
      className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 
                 focus:z-[var(--z-skip-link)] 
                 focus:px-4 focus:py-2 
                 focus:bg-[var(--color-primary-600)] focus:text-white 
                 focus:rounded-lg focus:font-medium
                 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[var(--color-primary-600)]"
    >
      {children}
    </a>
  );
}

/**
 * Multiple skip links for complex page structures
 */
interface SkipLinksProps {
  links: Array<{
    href: string;
    label: string;
  }>;
}

export function SkipLinks({ links }: SkipLinksProps) {
  return (
    <nav aria-label="Skip links" className="sr-only focus-within:not-sr-only focus-within:absolute focus-within:top-0 focus-within:left-0 focus-within:right-0 focus-within:z-[var(--z-skip-link)] focus-within:bg-[var(--color-bg-primary)] focus-within:shadow-lg">
      <ul className="flex gap-4 p-4">
        {links.map((link) => (
          <li key={link.href}>
            <a
              href={link.href}
              className="px-4 py-2 bg-[var(--color-primary-600)] text-white rounded-lg font-medium hover:bg-[var(--color-primary-700)] focus:outline-none focus:ring-2 focus:ring-offset-2"
            >
              {link.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
