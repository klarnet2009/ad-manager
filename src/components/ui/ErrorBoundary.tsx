'use client';

import { Component, ReactNode, ErrorInfo } from 'react';
import { ErrorState } from './EmptyState';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode;
  onError?: (error: Error, errorInfo: ErrorInfo) => void;
}

/** Keeps a crash inside one section, so the rest of the page goes on working. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo);
    this.props.onError?.(error, errorInfo);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      this.props.fallback ?? (
        <ErrorState
          title="This section could not be shown"
          message="An unexpected error occurred. If it happens again, reload the page."
          onRetry={() => this.setState({ hasError: false })}
        />
      )
    );
  }
}
