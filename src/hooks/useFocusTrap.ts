'use client';

import { useEffect, useRef, useCallback } from 'react';

/**
 * Hook to trap focus within a container element
 * Useful for modals, dialogs, and other overlay components
 */
export function useFocusTrap(isActive: boolean = true) {
    const containerRef = useRef<HTMLElement>(null);
    const previouslyFocusedElement = useRef<HTMLElement | null>(null);

    const getFocusableElements = useCallback((): HTMLElement[] => {
        const container = containerRef.current;
        if (!container) return [];

        const selector = [
            'button:not([disabled])',
            'a[href]',
            'input:not([disabled])',
            'select:not([disabled])',
            'textarea:not([disabled])',
            '[tabindex]:not([tabindex="-1"])',
            '[contenteditable]',
        ].join(', ');

        return Array.from(container.querySelectorAll(selector));
    }, []);

    const trapFocus = useCallback((e: KeyboardEvent) => {
        if (e.key !== 'Tab') return;

        const focusableElements = getFocusableElements();
        if (focusableElements.length === 0) return;

        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];

        if (e.shiftKey) {
            // Shift + Tab
            if (document.activeElement === firstElement) {
                e.preventDefault();
                lastElement.focus();
            }
        } else {
            // Tab
            if (document.activeElement === lastElement) {
                e.preventDefault();
                firstElement.focus();
            }
        }
    }, [getFocusableElements]);

    useEffect(() => {
        if (!isActive) return;

        // Store the previously focused element
        previouslyFocusedElement.current = document.activeElement as HTMLElement;

        // Focus the first focusable element after a short delay
        const timeoutId = setTimeout(() => {
            const focusableElements = getFocusableElements();
            if (focusableElements.length > 0) {
                focusableElements[0].focus();
            }
        }, 0);

        // Add event listener for Tab key
        document.addEventListener('keydown', trapFocus);

        return () => {
            clearTimeout(timeoutId);
            document.removeEventListener('keydown', trapFocus);
            // Restore focus to the previously focused element
            previouslyFocusedElement.current?.focus();
        };
    }, [isActive, trapFocus, getFocusableElements]);

    return containerRef;
}

export default useFocusTrap;
