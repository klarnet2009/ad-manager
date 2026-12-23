'use client';

import { Component, ReactNode, ErrorInfo } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import Button from './Button';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode;
  onError?: (error: Error, errorInfo: ErrorInfo) => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo);
    this.props.onError?.(error, errorInfo);
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <div
          className="flex flex-col items-center justify-center p-8 rounded-lg border border-[var(--color-badge-error-border)] bg-[var(--color-tint-error-bg)]"
          role="alert"
          aria-live="assertive"
        >
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-tint-error-bg)] mb-4">
            <AlertTriangle className="h-6 w-6 text-[var(--color-tint-error-text)]" />
          </div>
          <h2 className="text-lg font-semibold text-[var(--color-text-primary)] mb-2">
            Unable to display this section
          </h2>
          <p className="text-sm text-[var(--color-text-secondary)] mb-4 text-center max-w-md">
            An unexpected error occurred. Try again or return to the dashboard.
          </p>
          <Button onClick={this.handleReset} variant="outline" size="sm">
            <RefreshCw className="h-4 w-4 me-2" />
            Try again
          </Button>
        </div>
      );
    }

    return this.props.children;
  }
}

export interface ErrorBoundaryFallbackProps {
  title?: string;
  message?: string;
  onRetry?: () => void;
  isRetrying?: boolean;
}

export function ErrorBoundaryFallback({
  title = 'Unable to load this content',
  message = 'An error occurred while loading data. Please try again.',
  onRetry,
  isRetrying = false,
}: ErrorBoundaryFallbackProps) {
  return (
    <div
      className="flex flex-col items-center justify-center p-8 rounded-lg border border-[var(--color-border-primary)] bg-[var(--color-bg-primary)]"
      role="alert"
      aria-live="polite"
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-tint-error-bg)] mb-4">
        <AlertTriangle className="h-6 w-6 text-[var(--color-tint-error-text)]" />
      </div>
      <h3 className="text-lg font-semibold text-[var(--color-text-primary)] mb-2">{title}</h3>
      <p className="text-sm text-[var(--color-text-secondary)] mb-4 text-center max-w-md">{message}</p>
      {onRetry && (
        <Button onClick={onRetry} variant="outline" size="sm" isLoading={isRetrying}>
          <RefreshCw className="h-4 w-4 me-2" />
          {isRetrying ? 'Retrying...' : 'Retry'}
        </Button>
      )}
    </div>
  );
}

