import { describe, it, expect } from 'vitest';
import { parseErrorResponse } from '@/lib/utils/csrf-client';

describe('parseErrorResponse', () => {
  it('should parse valid JSON error correctly when "error" is provided', async () => {
    const res = new Response(JSON.stringify({ error: 'This is a custom error message' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
    const message = await parseErrorResponse(res, 'Default message');
    expect(message).toBe('This is a custom error message');
  });

  it('should parse valid JSON error correctly when "message" is provided', async () => {
    const res = new Response(JSON.stringify({ message: 'User not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
    const message = await parseErrorResponse(res, 'Default message');
    expect(message).toBe('User not found');
  });

  it('should parse valid JSON error correctly when "msg" is provided', async () => {
    const res = new Response(JSON.stringify({ msg: 'Database connection failed' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
    const message = await parseErrorResponse(res, 'Default message');
    expect(message).toBe('Database connection failed');
  });

  it('should identify Gateway Timeout status 504 and return a readable timeout error message', async () => {
    const res = new Response('', {
      status: 504,
    });
    const message = await parseErrorResponse(res, 'Default message');
    expect(message).toContain('Gateway Timeout');
    expect(message).toContain('upstream server');
  });

  it('should identify Gateway Timeout in text/HTML body and return a readable timeout error message', async () => {
    const htmlBody = '<html><body><h1>504 Gateway Time-out</h1>The server timed out.</body></html>';
    const res = new Response(htmlBody, {
      status: 200,
    });
    const message = await parseErrorResponse(res, 'Default message');
    expect(message).toContain('Gateway Timeout');
    expect(message).toContain('upstream server');
  });

  it('should identify Bad Gateway status 502 and return a readable bad gateway error message', async () => {
    const res = new Response('', {
      status: 502,
    });
    const message = await parseErrorResponse(res, 'Default message');
    expect(message).toContain('Bad Gateway');
    expect(message).toContain('upstream server');
  });

  it('should identify Bad Gateway in text/HTML body and return a readable bad gateway error message', async () => {
    const htmlBody = '<html><body><h1>502 Bad Gateway</h1></body></html>';
    const res = new Response(htmlBody, {
      status: 500,
    });
    const message = await parseErrorResponse(res, 'Default message');
    expect(message).toContain('Bad Gateway');
    expect(message).toContain('upstream server');
  });

  it('should return short plain text error directly if it is not HTML', async () => {
    const res = new Response('Short plain text error message', {
      status: 400,
    });
    const message = await parseErrorResponse(res, 'Default message');
    expect(message).toBe('Short plain text error message');
  });

  it('should return default message if response body is HTML/long and status is not 502/504', async () => {
    const longHtml = '<html>' + 'a'.repeat(250) + '</html>';
    const res = new Response(longHtml, {
      status: 500,
    });
    const message = await parseErrorResponse(res, 'Something went wrong');
    expect(message).toBe('Something went wrong');
  });

  it('should fall back to default message or generic status message if parsing fails entirely', async () => {
    const res = {
      text: () => Promise.reject(new Error('Read error')),
      status: 400,
    } as unknown as Response;
    const message = await parseErrorResponse(res, 'Fallback default message');
    expect(message).toBe('Fallback default message');
  });
});
