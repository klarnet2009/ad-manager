'use client';

import { useEffect } from 'react';

/**
 * Two facts that CSS cannot know, for every menu, dialog and tooltip at once:
 *
 * - `<html data-input="key|pointer">` says how the last action was made.
 *   globals.css opens and closes surfaces without motion after a key.
 * - `transform-origin` of an anchored popover points at its trigger, also when
 *   the browser flipped the panel to another side.
 */
export function SurfaceEffects() {
  useEffect(() => {
    const root = document.documentElement;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Shift' && e.key !== 'Control' && e.key !== 'Alt' && e.key !== 'Meta') root.dataset.input = 'key';
    };
    const onPointer = () => {
      root.dataset.input = 'pointer';
    };
    const onToggle = (e: Event) => {
      const panel = e.target;
      if (!(panel instanceof HTMLElement) || !panel.classList.contains('anchored-popover')) return;
      if ((e as ToggleEvent).newState !== 'open') return;
      // The account menu has two triggers, one of them hidden.
      const trigger = [...document.querySelectorAll(`[popovertarget="${CSS.escape(panel.id)}"]`)].find((el) => el.checkVisibility());
      if (!trigger) return;
      const from = trigger.getBoundingClientRect();
      const box = panel.getBoundingClientRect();
      const y = box.top + box.height / 2 < from.top + from.height / 2 ? 'bottom' : 'top';
      const x = box.left + box.width / 2 < from.left + from.width / 2 ? 'right' : 'left';
      panel.style.transformOrigin = `${y} ${x}`;
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onPointer, true);
    // `toggle` does not bubble, but it can be captured.
    document.addEventListener('toggle', onToggle, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onPointer, true);
      document.removeEventListener('toggle', onToggle, true);
    };
  }, []);
  return null;
}
