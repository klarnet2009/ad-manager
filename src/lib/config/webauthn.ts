// src/lib/config/webauthn.ts
export const rpName = 'AD Manager';

// Comma-separated allowlist of hosts that may be trusted via x-forwarded-host.
// When empty/unset in development, any forwarded host is accepted.
// In production an empty list means "trust no forwarded host" — prevents an
// RP-ID confusion attack against deployments that forgot to configure it.
function allowedHosts(): string[] {
  return (process.env.ALLOWED_HOSTS ?? '')
    .split(',')
    .map((s) => hostnameFromHost(s.trim()))
    .filter(Boolean);
}

function hostnameFromHost(host: string): string {
  if (!host) return '';
  try {
    return new URL(`http://${host}`).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function configuredUrl(): URL | null {
  try {
    const url = new URL(process.env.NEXTAUTH_URL ?? '');
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

function isForwardedHostAllowed(host: string): boolean {
  // In production an empty allowlist refuses every forwarded host, so operators
  // must list the hosts their reverse proxy may send. Otherwise an injected
  // header could set the RP-ID and bind credentials to another domain.
  const allowed = allowedHosts();
  if (allowed.length === 0) return process.env.NODE_ENV !== 'production';
  return allowed.includes(hostnameFromHost(host));
}

// Check if hostname is an IP address or localhost (not valid for WebAuthn in production)
function isInvalidForWebAuthn(hostname: string): boolean {
  const ipPattern = /^(\d{1,3}\.){3}\d{1,3}$/;
  const ipv6Pattern = /^([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}$/;
  return ipPattern.test(hostname) || ipv6Pattern.test(hostname) || hostname === '0.0.0.0' || hostname === 'localhost';
}

type RequestLike = { headers: { get(name: string): string | null } };

// Use the request URL hostname as RP ID - handle proxied requests
export const getRpId = (request: RequestLike, requestUrl: string): string => {
  // If request object is available, check forwarded headers first
  const forwarded = request.headers.get('x-forwarded-host');
  if (forwarded) {
    const hostname = hostnameFromHost(forwarded.split(',')[0].trim());
    if (hostname && isForwardedHostAllowed(hostname) && !isInvalidForWebAuthn(hostname)) {
      return hostname;
    }
  }

  // Behind a reverse proxy request.url may contain the internal container
  // hostname. NEXTAUTH_URL is operator-controlled and is therefore the safe
  // canonical fallback when forwarded headers are absent or not trusted.
  const configured = configuredUrl();
  if (configured && !isInvalidForWebAuthn(configured.hostname)) {
    return configured.hostname;
  }

  try {
    const url = new URL(requestUrl);
    return url.hostname;
  } catch {
    const fallback = process.env.NEXTAUTH_URL || 'localhost';
    try {
      return new URL(fallback).hostname;
    } catch {
      return fallback.replace(/^https?:\/\//, '').split(':')[0];
    }
  }
};

// Use the request URL origin for origin validation - handle proxied requests
export const getExpectedOrigin = (request: RequestLike, requestUrl: string): string => {
  // Check forwarded headers first (for proxied HTTPS)
  const forwardedProto = request.headers.get('x-forwarded-proto');
  const forwardedHost = request.headers.get('x-forwarded-host');

  if (forwardedProto && forwardedHost) {
    const protocol = forwardedProto.split(',')[0].trim().toLowerCase();
    const host = forwardedHost.split(',')[0].trim();
    if ((protocol === 'http' || protocol === 'https') && host && isForwardedHostAllowed(host)) {
      try {
        return new URL(`${protocol}://${host}`).origin;
      } catch {
        // Fall through to the configured canonical URL.
      }
    }
  }

  const configured = configuredUrl();
  if (configured) return configured.origin;

  try {
    const url = new URL(requestUrl);
    return `${url.protocol}//${url.host}`;
  } catch {
    const fallback = process.env.NEXTAUTH_URL || 'http://localhost:3000';
    return fallback.endsWith('/') ? fallback.slice(0, -1) : fallback;
  }
};
