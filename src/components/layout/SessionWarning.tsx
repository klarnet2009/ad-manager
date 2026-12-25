'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Modal } from '../ui';
import { csrfFetch } from '@/lib/utils/csrf-client';
import { clearSessionCache, fetchSession } from '@/lib/hooks/use-session';
import { useSignOut } from './AccountMenu';
import { mayGoToSignIn } from './leave';

const WARN_BEFORE_MS = 120_000;
/** Between two questions to a server that did not answer, or whose clock is behind this one. */
const ASK_AGAIN_MS = 5_000;
/** All tabs of the browser share one session. The one that extends it tells the others the new end. */
const CHANNEL = 'ad-manager-session';
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** Sign-in, and then back to the open object. `ended` lets the page say why the person is there. */
export const loginAddress = () => `/login?ended=1&redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`;

/**
 * Warns two minutes before the session ends. The window cannot be waved away by
 * a click beside it, because nothing can be saved after the end: Escape means
 * "Stay signed in". At the maximum session length the end does not move; then
 * the countdown stays in the corner until it is over.
 */
export default function SessionWarning({ expiresAt: sessionExpiresAt }: { expiresAt: number | null }) {
  const router = useRouter();
  const signOut = useSignOut();
  const [extendedTo, setExtendedTo] = useState<number | null>(null);
  const expiresAt = Math.max(sessionExpiresAt ?? 0, extendedTo ?? 0) || null;
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [isFinal, setIsFinal] = useState(false);
  const [isExtending, setIsExtending] = useState(false);
  const extending = useRef(false);
  const [error, setError] = useState<string | null>(null);

  const leave = useCallback(() => {
    if (!mayGoToSignIn()) return;
    clearSessionCache();
    router.push(loginAddress());
  }, [router]);

  const moveEnd = useCallback((until: number) => {
    setExtendedTo(until);
    const isClose = until - Date.now() <= WARN_BEFORE_MS;
    setIsFinal(isClose);
    if (!isClose) setSecondsLeft(null);
  }, []);

  useEffect(() => {
    const channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = ({ data }: MessageEvent<unknown>) => typeof data === 'number' && moveEnd(data);
    return () => channel.close();
  }, [moveEnd]);

  useEffect(() => {
    if (!expiresAt) return;
    let isOver = false;
    let askAt = 0;
    const stop = () => {
      isOver = true;
      clearInterval(interval);
    };
    // Another tab may have extended the session, so only the server knows whether it has ended.
    const ask = async () => {
      askAt = Date.now() + ASK_AGAIN_MS;
      const session = await fetchSession().catch(() => null);
      if (isOver || !session) return;
      if (!session.user) {
        stop();
        leave();
      } else if (session.expiresAt && session.expiresAt > Date.now()) {
        moveEnd(session.expiresAt);
      }
    };
    const interval = setInterval(() => {
      const left = expiresAt - Date.now();
      setSecondsLeft(left <= WARN_BEFORE_MS ? Math.max(0, Math.floor(left / 1000)) : null);
      if (left <= 0 && Date.now() >= askAt) void ask();
    }, 1000);
    return stop;
  }, [expiresAt, leave, moveEnd]);

  const stay = async () => {
    if (extending.current) return;
    extending.current = true;
    setIsExtending(true);
    setError(null);
    try {
      const res = await csrfFetch('/api/auth/session', { method: 'POST' });
      if (res.ok) {
        const until = new Date((await res.json()).expiresAt).getTime();
        clearSessionCache();
        moveEnd(until);
        const others = new BroadcastChannel(CHANNEL);
        others.postMessage(until);
        others.close();
      } else if (res.status === 401) {
        leave();
      } else {
        // For example 503: the directory cannot be asked, but the session is still valid.
        setError('The session could not be extended. Try again.');
      }
    } catch {
      setError('The session could not be extended. Check your connection and try again.');
    } finally {
      extending.current = false;
      setIsExtending(false);
    }
  };

  const ending = secondsLeft !== null && secondsLeft > 0;
  return (
    <>
      <Modal
        isOpen={ending && !isFinal}
        onClose={stay}
        closeOnOverlayClick={false}
        showCloseButton={false}
        title="Session ends soon"
        size="sm"
        error={error}
        footer={
          <>
            <Button variant="outline" onClick={signOut}>Sign out</Button>
            <Button onClick={stay} isLoading={isExtending} data-autofocus>Stay signed in</Button>
          </>
        }
      >
        <p className="text-sm text-[var(--color-text-secondary)]">
          You will be signed out in{' '}
          <span className="font-medium tabular-nums text-[var(--color-text-primary)]">{clock(secondsLeft ?? 0)}</span>. Save
          your changes before that.
        </p>
      </Modal>
      {ending && isFinal && (
        <p
          role="timer"
          className="fixed bottom-4 left-1/2 z-[var(--z-toast)] -translate-x-1/2 rounded-full bg-[var(--color-bg-raised)] px-3 py-1.5 text-sm font-medium text-[var(--color-tint-warning-text)] shadow-[var(--shadow-menu)] max-md:bottom-20"
        >
          Signed out in <span className="tabular-nums">{clock(secondsLeft ?? 0)}</span>. Save your work.
        </p>
      )}
    </>
  );
}
