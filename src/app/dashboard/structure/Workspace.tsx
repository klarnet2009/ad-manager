'use client';

import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

const WIDTH_KEY = 'ad-manager-ou-tree-width';
const DEFAULT = 320;
const MIN = 220;
const MAX = 560;
const STEP = 16;

const clamp = (width: number) => Math.min(MAX, Math.max(MIN, Math.round(width)));

/**
 * The tree beside the open OU. Each side scrolls on its own, and the edge
 * between them can be dragged. A phone has no room for a tree: there the page
 * offers the OU picker instead.
 */
export default function Workspace({ tree, children }: { tree: ReactNode; children: ReactNode }) {
  const [width, setWidth] = useState(DEFAULT);
  const drag = useRef<{ x: number; width: number } | null>(null);

  useLayoutEffect(() => {
    try {
      const saved = Number(localStorage.getItem(WIDTH_KEY));
      if (saved) setWidth(clamp(saved));
    } catch {
      // Without storage the tree has its normal width.
    }
  }, []);

  const save = (next: number) => {
    setWidth(next);
    try {
      localStorage.setItem(WIDTH_KEY, String(next));
    } catch {
      // It lasts until the page is left.
    }
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, width: e.currentTarget.previousElementSibling!.getBoundingClientRect().width };
  };
  const onPointerMove = (e: PointerEvent) => {
    if (drag.current) setWidth(clamp(drag.current.width + e.clientX - drag.current.x));
  };
  const onPointerUp = () => {
    if (drag.current) save(width);
    drag.current = null;
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const next = { ArrowLeft: width - STEP, ArrowRight: width + STEP, Home: MIN, End: MAX }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    save(clamp(next));
  };

  return (
    <div
      style={{ '--tree-width': `${width}px` } as CSSProperties}
      className="-mx-[var(--page-x)] mt-3 border-t border-[var(--color-border-primary)] print:block md:grid md:min-h-0 md:flex-1 md:grid-cols-[min(var(--tree-width),45%)_1px_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)]"
    >
      <div className="flex min-h-0 flex-col max-md:hidden print:hidden">{tree}</div>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Width of the tree"
        aria-valuenow={width}
        aria-valuemin={MIN}
        aria-valuemax={MAX}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={() => save(DEFAULT)}
        onKeyDown={onKeyDown}
        // One pixel to see, eleven to take hold of.
        className="group relative z-20 cursor-col-resize touch-none bg-[var(--color-border-primary)] outline-none after:absolute after:inset-y-0 after:-inset-x-[5px] max-md:hidden print:hidden"
      >
        <span className="pointer-events-none absolute inset-y-0 -inset-x-px opacity-0 transition-opacity duration-[var(--duration-fast)] group-hover:bg-[var(--color-press)] group-hover:opacity-100 group-focus-visible:bg-[var(--color-accent)] group-focus-visible:opacity-100 group-active:bg-[var(--color-accent)] group-active:opacity-100" />
      </div>
      <div className="min-w-0 px-[var(--page-x)] md:min-h-0 md:overflow-y-auto">{children}</div>
    </div>
  );
}
