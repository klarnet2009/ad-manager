'use client';

import { useState, useEffect, useCallback } from 'react';

/**
 * Hook to detect if focus is visible (keyboard navigation)
 * vs hidden (mouse click)
 * This helps style focus rings appropriately
 */
export function useFocusVisible() {
    const [isFocusVisible, setIsFocusVisible] = useState(false);

    const onFocus = useCallback(() => setIsFocusVisible(true), []);
    const onBlur = useCallback(() => setIsFocusVisible(false), []);
    const onMouseDown = useCallback(() => setIsFocusVisible(false), []);
    const onPointerDown = useCallback(() => setIsFocusVisible(false), []);

    useEffect(() => {
        // Add global listeners to detect keyboard vs mouse navigation
        const handleKeyDown = () => setIsFocusVisible(true);
        const handleMouseDown = () => setIsFocusVisible(false);

        document.addEventListener('keydown', handleKeyDown, true);
        document.addEventListener('mousedown', handleMouseDown, true);

        return () => {
            document.removeEventListener('keydown', handleKeyDown, true);
            document.removeEventListener('mousedown', handleMouseDown, true);
        };
    }, []);

    return {
        isFocusVisible,
        focusProps: {
            onFocus,
            onBlur,
            onMouseDown,
            onPointerDown,
        },
    };
}

export default useFocusVisible;
