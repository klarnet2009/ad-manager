/**
 * Redact sensitive values (emails, DNs) from log output.
 *
 * The part before the @ is limited to 64 characters, the longest a mail address
 * may have. Without a limit the search time grows with the square of the input.
 */
export function redact(value: unknown): string {
  const s = value instanceof Error ? value.message : String(value);
  return s.replace(/[\w.+-]{1,64}@[\w.-]+/g, '[email]').replace(/CN=[^,]+/gi, 'CN=[redacted]');
}
