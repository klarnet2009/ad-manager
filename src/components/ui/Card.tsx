import { HTMLAttributes, forwardRef } from 'react';
import { twMerge } from 'tailwind-merge';

export type CardPadding = 'none' | 'sm' | 'md' | 'lg';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  /** `none` when the content brings its own rows. */
  padding?: CardPadding;
}

const PADDING: Record<CardPadding, string> = { none: '', sm: 'p-3', md: 'p-4', lg: 'p-6' };

/**
 * A group with an edge: a hairline, no shadow and no fill of its own. The page
 * already is a panel, so reach for space and a heading first, and never put a
 * card into a card. Tables lie on the page without one.
 */
const Card = forwardRef<HTMLDivElement, CardProps>(({ padding = 'md', className, ...props }, ref) => (
  <div
    ref={ref}
    className={twMerge('@container rounded-[var(--radius-xl)] bg-[var(--color-bg-primary)] shadow-[var(--shadow-ring)]', PADDING[padding], className)}
    {...props}
  />
));

Card.displayName = 'Card';

export default Card;

export function CardHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={twMerge('flex items-center justify-between gap-3 border-b border-[var(--color-border-primary)] px-4 py-3', className)}
      {...props}
    />
  );
}

export function CardBody({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={twMerge('p-4', className)} {...props} />;
}

export function CardFooter({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={twMerge('flex items-center justify-end gap-2 border-t border-[var(--color-border-primary)] px-4 py-3', className)}
      {...props}
    />
  );
}
