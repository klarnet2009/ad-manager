/**
 * Test Utilities
 */

export interface MockRequest {
  headers: Map<string, string>;
  cookies: {
    get: (name: string) => { value: string } | undefined;
  };
}

export function createMockRequest(options: {
  headers?: Record<string, string>;
  cookies?: Record<string, string>;
} = {}): MockRequest {
  const headers = new Map<string, string>();
  if (options.headers) {
    for (const [key, value] of Object.entries(options.headers)) {
      headers.set(key.toLowerCase(), value);
    }
  }

  return {
    headers,
    cookies: {
      get: (name: string) => {
        const value = options.cookies?.[name];
        return value ? { value } : undefined;
      },
    },
  };
}

export function createMockHeaders(headers: Record<string, string> = {}): Headers {
  const mockHeaders = new Headers();
  for (const [key, value] of Object.entries(headers)) {
    mockHeaders.set(key, value);
  }
  return mockHeaders;
}

export function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export function mockConsole() {
  const originalLog = console.log;
  const originalWarn = console.warn;
  const originalError = console.error;

  const logs: string[] = [];
  const warns: string[] = [];
  const errors: string[] = [];

  console.log = (...args: any[]) => {
    logs.push(args.join(' '));
  };
  console.warn = (...args: any[]) => {
    warns.push(args.join(' '));
  };
  console.error = (...args: any[]) => {
    errors.push(args.join(' '));
  };

  return {
    logs,
    warns,
    errors,
    restore: () => {
      console.log = originalLog;
      console.warn = originalWarn;
      console.error = originalError;
    },
  };
}

export function generateTestToken(payload: Record<string, any> = {}): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify({
    sub: 'testuser',
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 3600,
    ...payload,
  })).toString('base64url');
  const signature = 'test-signature';
  return `${header}.${body}.${signature}`;
}
