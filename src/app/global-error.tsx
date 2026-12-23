'use client';
import { useEffect } from 'react';

const TEXT = 'light-dark(#18181b, #f4f4f5)';

/**
 * It replaces the root layout, so neither the stylesheet nor the tokens are
 * there: EntryFrame and the values of tokens.css are repeated as literals. `light-dark()` needs
 * only a `color-scheme` on the same page.
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error('[GlobalError]', error); }, [error]);
  return (
    <html lang="en" style={{ colorScheme: 'light dark' }}>
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          boxSizing: 'border-box',
          padding: 'clamp(24px, 18vh, 288px) 16px 48px',
          background: 'light-dark(#f4f4f5, #0b0b0d)',
          color: TEXT,
          font: '13px/20px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif',
        }}
      >
        <title>AD Manager could not be displayed</title>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, marginBottom: 28, fontSize: 20, lineHeight: '28px', fontWeight: 600, letterSpacing: '-0.02em' }}>
          <span aria-hidden="true" style={{ display: 'flex', width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12, background: '#4f46e5' }}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
            </svg>
          </span>
          AD Manager
        </div>
        <main
          role="alert"
          style={{
            boxSizing: 'border-box',
            maxWidth: 400,
            margin: '0 auto',
            padding: 28,
            borderRadius: 12,
            background: 'light-dark(#ffffff, #141417)',
            boxShadow: '0 0 0 1px light-dark(rgb(24 24 27 / 0.08), rgb(255 255 255 / 0.08))',
          }}
        >
          <h1 style={{ margin: 0, fontSize: 20, lineHeight: '28px', fontWeight: 600, letterSpacing: '-0.02em' }}>AD Manager could not be displayed</h1>
          <p style={{ margin: '6px 0 20px', color: 'light-dark(#52525b, #a9a9b4)' }}>
            An unexpected error stopped the page. Load it again. If that does not help, look at the server log.
          </p>
          <button
            type="button"
            onClick={() => reset()}
            style={{
              height: 32,
              padding: '0 12px',
              border: 0,
              borderRadius: 8,
              background: TEXT,
              color: 'light-dark(#ffffff, #18181b)',
              font: 'inherit',
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            Try again
          </button>
          {error?.digest && (
            <p style={{ margin: '24px 0 0', fontSize: 12, color: 'light-dark(#6b6b76, #8b8b97)' }}>
              Error ID <code>{error.digest}</code>
            </p>
          )}
        </main>
      </body>
    </html>
  );
}
