'use client';

import { useEffect, useCallback } from 'react';

/**
 * Hook to handle Escape key press
 * Useful for closing modals, dropdowns, and other overlay components
 */
export function useEscapeKey(onEscape: () => void, isActive: boolean = true) {
    const handleEscape = useCallback((e: KeyboardEvent) => {
        if (e.key === 'Escape') {
            e.preventDefault();
            onEscape();
        }
    }, [onEscape]);

    useEffect(() => {
        if (!isActive) return;

        document.addEventListener('keydown', handleEscape);
        return () => document.removeEventListener('keydown', handleEscape);
    }, [isActive, handleEscape]);
}

export default useEscapeKey;
