/**
 * Sentry Configuration
 * Error tracking and monitoring configuration
 * 
 * To enable Sentry:
 * 1. Install: npm install @sentry/nextjs
 * 2. Create Sentry project at https://sentry.io
 * 3. Add SENTRY_DSN to environment variables
 * 4. Set enabled: true in the config below
 */

import { AppMetadata } from './app.config';

export interface SentryConfig {
  enabled: boolean;
  dsn?: string;
  environment?: string;
  release?: string;
  sampleRate?: number;
  tracesSampleRate?: number;
  enableAutoSessionTracking?: boolean;
}

export const sentryConfig: SentryConfig = {
  enabled: false,
  dsn: process.env.SENTRY_DSN,
  environment: process.env.NODE_ENV || 'development',
  release: process.env.VERSION || AppMetadata.version,
  sampleRate: 1.0,
  tracesSampleRate: 0.1,
  enableAutoSessionTracking: true,
};

export function getSentryConfig(): SentryConfig {
  return sentryConfig;
}

export function isSentryEnabled(): boolean {
  return sentryConfig.enabled && !!sentryConfig.dsn;
}
