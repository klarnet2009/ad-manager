'use client';

import { useCallback, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';

export const MIN_ZOOM = 0.3;
export const MAX_ZOOM = 1.5;
/** A chart that opens smaller than this could not be read. */
const MIN_AT_START = 0.9;
const STEP = 0.1;

const clamp = (zoom: number) => Math.round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom)) * 100) / 100;

/** Zooming and moving the chart. Put `scroller` on the element that scrolls and `content` on what is zoomed in it. */
export function useChartView() {
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  /** The zoom that was asked for last. The page may still show the one before. */
  const latest = useRef(zoom);
  const zoomNow = () => Number(content.current?.style.zoom) || 1;
  /** The place in the chart that stays under this point of the window. */
  const hold = useRef<{ x: number; y: number; atX: number; atY: number } | null>(null);

  const zoomTo = useCallback((next: number, at?: { x: number; y: number }) => {
    const box = scroller.current;
    if (!box) return;
    const to = clamp(next);
    const x = at?.x ?? box.clientWidth / 2;
    const y = at?.y ?? box.clientHeight / 2;
    hold.current = { x, y, atX: (box.scrollLeft + x) / zoomNow(), atY: (box.scrollTop + y) / zoomNow() };
    latest.current = to;
    setZoom(to);
  }, []);

  useLayoutEffect(() => {
    const box = scroller.current;
    if (!box || !hold.current) return;
    box.scrollLeft = hold.current.atX * zoom - hold.current.x;
    box.scrollTop = hold.current.atY * zoom - hold.current.y;
    hold.current = null;
  }, [zoom]);

  const fitTo = useCallback((min: number, onlyWidth: boolean) => {
    const box = scroller.current;
    // The chart itself: what holds it is never narrower than the window.
    const size = content.current?.firstElementChild?.getBoundingClientRect();
    if (!box || !size?.width) return;
    const now = zoomNow();
    const width = size.width / now;
    const height = size.height / now;
    const to = clamp(Math.max(min, Math.min(1, box.clientWidth / width, onlyWidth ? 1 : box.clientHeight / height)));
    // The top of the first line comes into the middle.
    const first = content.current!.querySelector('[data-person]')?.getBoundingClientRect();
    const middle = first ? (first.left + first.width / 2 - size.left) / now : width / 2;
    latest.current = to;
    hold.current = { x: box.clientWidth / 2, y: 0, atX: middle, atY: 0 };
    setZoom(to);
    // Without a new zoom the effect does not run.
    box.scrollLeft = middle * to - box.clientWidth / 2;
    box.scrollTop = 0;
  }, []);
  const fit = useCallback(() => fitTo(MIN_ZOOM, false), [fitTo]);
  /** When the chart appears, before it is painted. Gives the way to undo it, for an effect. */
  const attach = useCallback(() => {
    fitTo(MIN_AT_START, true);
    const box = scroller.current;
    // Ctrl and the wheel, or two fingers on a touchpad, zoom the chart and not the page.
    const onWheel = (e: WheelEvent) => {
      if (!box || (!e.ctrlKey && !e.metaKey)) return;
      e.preventDefault();
      const { left, top } = box.getBoundingClientRect();
      zoomTo(latest.current * Math.exp(-Math.max(-50, Math.min(50, e.deltaY)) / 200), { x: e.clientX - left, y: e.clientY - top });
    };
    box?.addEventListener('wheel', onWheel, { passive: false });
    return () => box?.removeEventListener('wheel', onWheel);
  }, [fitTo, zoomTo]);

  // The mouse takes hold of the empty canvas. A finger scrolls by itself.
  const grab = useRef<{ x: number; y: number } | null>(null);
  const canvas = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      const box = e.currentTarget;
      if (e.pointerType !== 'mouse' || e.button !== 0 || (e.target as Element).closest('[data-person], button')) return;
      // The scrollbars are part of the element too.
      const { left, top } = box.getBoundingClientRect();
      if (e.clientX - left > box.clientWidth || e.clientY - top > box.clientHeight) return;
      grab.current = { x: e.clientX + box.scrollLeft, y: e.clientY + box.scrollTop };
      box.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (!grab.current) return;
      e.currentTarget.scrollLeft = grab.current.x - e.clientX;
      e.currentTarget.scrollTop = grab.current.y - e.clientY;
    },
    onPointerUp: () => {
      grab.current = null;
    },
    onPointerCancel: () => {
      grab.current = null;
    },
  };

  return {
    scroller,
    content,
    zoom,
    zoomIn: () => zoomTo(latest.current + STEP),
    zoomOut: () => zoomTo(latest.current - STEP),
    fit,
    attach,
    canvas,
  };
}

export type ChartView = ReturnType<typeof useChartView>;
