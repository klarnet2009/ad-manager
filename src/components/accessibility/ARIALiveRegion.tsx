'use client';

import { useEffect, useState } from 'react';

interface ARIALiveRegionProps {
  /**
   * The message to announce to screen readers
   */
  message: string;
  /**
   * Politeness level for the announcement
   * - polite: announces when user is idle (default)
   * - assertive: announces immediately, interrupting current speech
   */
  assertive?: boolean;
  /**
   * Whether to clear the message after announcing
   */
  clearAfter?: number;
}

/**
 * ARIA Live Region component for screen reader announcements
 * Use this to announce important changes like:
 * - Form validation errors
 * - Success/error messages
 * - Loading states
 * - Search results count
 */
export function ARIALiveRegion({ 
  message, 
  assertive = false,
  clearAfter 
}: ARIALiveRegionProps) {
  return (
    <TimedAnnouncement
      key={`${message}-${clearAfter ?? 'persistent'}`}
      message={message}
      assertive={assertive}
      clearAfter={clearAfter}
    />
  );
}

function TimedAnnouncement({
  message,
  assertive,
  clearAfter,
}: ARIALiveRegionProps) {
  const [cleared, setCleared] = useState(false);

  useEffect(() => {
    if (clearAfter && message) {
      const timer = setTimeout(() => {
        setCleared(true);
      }, clearAfter);
      return () => clearTimeout(timer);
    }
  }, [message, clearAfter]);

  return (
    <div
      role="status"
      aria-live={assertive ? 'assertive' : 'polite'}
      aria-atomic="true"
      className="sr-only"
    >
      {cleared ? '' : message}
    </div>
  );
}

/**
 * Global ARIA Live Regions for application-wide announcements
 * Place this near the root of your app
 */
export function GlobalARIALiveRegions() {
  return (
    <>
      {/* For non-urgent announcements */}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
        id="aria-live-polite"
      />
      {/* For urgent announcements */}
      <div
        role="alert"
        aria-live="assertive"
        aria-atomic="true"
        className="sr-only"
        id="aria-live-assertive"
      />
    </>
  );
}

/**
 * Hook to announce messages to screen readers
 */
export function useAnnouncer() {
  const announce = (message: string, assertive: boolean = false) => {
    const liveRegionId = assertive ? 'aria-live-assertive' : 'aria-live-polite';
    const liveRegion = document.getElementById(liveRegionId);
    if (liveRegion) {
      liveRegion.textContent = message;
      // Clear after announcement
      setTimeout(() => {
        liveRegion.textContent = '';
      }, 1000);
    }
  };

  return { announce };
}
