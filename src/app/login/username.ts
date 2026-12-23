/**
 * People type DOMAIN\name and name@domain by habit, and the server knows only the
 * name. Saying so here saves an attempt: a few failed ones block the sign-in.
 */
export function usernameProblem(typed: string): string | undefined {
  const [, name] = /^[^\\]*\\(.*)$/.exec(typed.trim()) ?? /^([^@]*)@/.exec(typed.trim()) ?? [];
  if (name === undefined) return undefined;
  return name ? `Without the domain: ${name}` : 'Enter the username without the domain';
}
