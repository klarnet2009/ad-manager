import { configure } from '@testing-library/react';
import path from 'node:path';
import { tmpdir } from 'node:os';

// Mock environment variables
process.env.NEXTAUTH_SECRET = 'test-secret';
process.env.CSRF_SECRET = 'test-csrf-secret';
process.env.DATA_DIR = path.join(tmpdir(), 'ad-manager-vitest', String(process.pid));
process.env.LDAP_BASE_DN = 'DC=example,DC=com';
process.env.LDAP_SEARCH_BASE = 'DC=example,DC=com';
process.env.LDAP_USERS_BASE = 'DC=example,DC=com';
process.env.LDAP_GROUPS_BASE = 'DC=example,DC=com';

// Testing Library's async helpers (`waitFor`, `findBy*`) default to a 1s
// timeout, which vitest's `testTimeout` does NOT govern — they are separate
// budgets. With many test files running in parallel, a heavy page component's
// state update and re-render can exceed that second on a contended machine.
// Raising the async budget avoids those load-dependent flakes; the real
// per-test ceiling stays `testTimeout`.
configure({ asyncUtilTimeout: 5000 });
