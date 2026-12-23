'use client';

import { useEffect, useState } from 'react';

/** After too many attempts the server names a time to wait. It counts down, and then the form works again. */
export function useLockout() {
  const [lock, setLock] = useState<{ until: number; message: string } | null>(null);
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (!lock) return;
    const timer = setInterval(() => {
      if (Date.now() >= lock.until) setLock(null);
      else setNow(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [lock]);

  const seconds = lock ? Math.max(0, Math.ceil((lock.until - now) / 1000)) : 0;
  return {
    lock,
    left: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`,
    start: (response: Response, message: string | undefined) => {
      const wait = Number.parseInt(response.headers.get('Retry-After') || '60', 10);
      const start = Date.now();
      setNow(start);
      // Only what happened: the time is counted down beside it.
      setLock({ until: start + wait * 1000, message: message?.match(/^[^.]+\./)?.[0] ?? 'Too many attempts.' });
    },
  };
}
