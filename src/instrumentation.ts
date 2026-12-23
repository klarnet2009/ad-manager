// Next.js calls this once per server process at startup.
// https://nextjs.org/docs/app/building-your-application/optimizing/instrumentation
//
// All Node-only work lives in ./lib/runtime/node-runtime and is reached via a
// dynamic import gated on the runtime check. Keeping `process.on` / SQLite /
// LDAP out of this file's static scope is what stops Next from bundling those
// Node built-ins into the Edge instrumentation chunk (and the build warning
// that came with it).
//
export async function register() {
  // Keep the conditional in this positive form. Next evaluates it separately
  // for each instrumentation runtime and excludes the native SQLite/LDAP
  // dependency graph from the Edge bundle.
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { registerNodeRuntime } = await import('./lib/runtime/node-runtime');
    await registerNodeRuntime();
  }
}
