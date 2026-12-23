'use client';
import { useEffect } from 'react';

/**
 * global-error replaces the root layout, so globals.css and the token layer are
 * not guaranteed to be present — colours have to be inline literals. They still
 * owe both appearances: `light-dark()` is a plain CSS function and needs no
 * stylesheet, only a `color-scheme` declared on the same element.
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error('[GlobalError]', error); }, [error]);
  return (
    <html lang="en">
      <body
        style={{
          colorScheme: 'light dark',
          fontFamily: 'system-ui, sans-serif',
          background: 'light-dark(#ffffff, #0b0f17)',
          color: 'light-dark(#131a24, #f8fafc)',
          minHeight: '100vh',
          margin: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
        }}
      >
        <div style={{ maxWidth: '32rem', textAlign: 'center' }}>
          <h1 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: '0.5rem' }}>Application error</h1>
          <p style={{ opacity: 0.8, marginBottom: '1.5rem' }}>The application failed to render. Reload the page.</p>
          <button
            onClick={() => reset()}
            style={{
              padding: '0.5rem 1rem',
              borderRadius: '0.375rem',
              // Brand indigo (--color-primary-600 / -500).
              // White label measures 6.29:1 / 4.47:1.
              background: 'light-dark(#4f46e5, #6366f1)',
              color: '#ffffff',
              border: 0,
              cursor: 'pointer',
            }}
          >
            Reload
          </button>
          {error?.digest && <p style={{ marginTop: '1rem', fontSize: '0.75rem', opacity: 0.5 }}>Error ID: {error.digest}</p>}
        </div>
      </body>
    </html>
  );
}
