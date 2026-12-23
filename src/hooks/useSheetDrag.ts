'use client';

import { useRef, type PointerEvent } from 'react';

/** A finger that leaves the glass carries the sheet on for about this long. */
const MOMENTUM_MS = 180;
const CLOSE_AT = 0.4;

/**
 * Pulls a sheet down by its handle. The sheet follows the finger, resists when
 * pushed up, and closes when its speed would carry it past two fifths of its
 * height; otherwise it goes back. `onDismiss` returns false to refuse: then it goes
 * back too. Otherwise it must close the dialog, now or in a moment.
 * Put `sheet` on the panel and spread `handle` on its header.
 */
export function useSheetDrag<Sheet extends HTMLElement>(onDismiss: () => boolean | void) {
  const sheet = useRef<Sheet>(null);
  const drag = useRef<{ id: number; from: number; at: [time: number, y: number][] } | null>(null);

  const release = (e: PointerEvent, cancelled: boolean) => {
    const { current } = drag;
    const element = sheet.current;
    if (!current || !element || current.id !== e.pointerId) return;
    drag.current = null;
    const recent = current.at.filter(([time]) => e.timeStamp - time < 100);
    const [time, y] = recent[0] ?? [e.timeStamp, e.clientY];
    const speed = (e.clientY - y) / Math.max(1, e.timeStamp - time);
    const landing = e.clientY - current.from + speed * MOMENTUM_MS;
    element.style.transition = '';
    const isDismissed = !cancelled && landing > element.offsetHeight * CLOSE_AT && onDismiss() !== false;
    const letGo = () => {
      element.style.translate = '';
    };
    // Closing may take a moment. The sheet waits where the finger left it and goes on from there.
    if (isDismissed) element.addEventListener('close', letGo, { once: true });
    else letGo();
  };

  const handle = {
    onPointerDown: (e: PointerEvent) => {
      if (drag.current || e.button !== 0 || (e.target as Element).closest('button, a, input')) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { id: e.pointerId, from: e.clientY, at: [[e.timeStamp, e.clientY]] };
    },
    onPointerMove: (e: PointerEvent) => {
      const { current } = drag;
      if (!current || !sheet.current || current.id !== e.pointerId) return;
      const distance = e.clientY - current.from;
      current.at.push([e.timeStamp, e.clientY]);
      sheet.current.style.transition = 'none';
      sheet.current.style.translate = `0 ${distance > 0 ? distance : -Math.sqrt(-distance)}px`;
    },
    onPointerUp: (e: PointerEvent) => release(e, false),
    onPointerCancel: (e: PointerEvent) => release(e, true),
  };
  return { sheet, handle };
}
