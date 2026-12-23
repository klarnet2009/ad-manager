import { defineConfig, globalIgnores } from 'eslint/config';
import typescriptEslint from '@typescript-eslint/eslint-plugin';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';
import reactHooks from 'eslint-plugin-react-hooks';

const NO_RAW_API_FETCH_MESSAGE =
  "Use csrfFetch from '@/lib/utils/csrf-client' instead of raw fetch for /api/ — it transparently passes through GETs and adds CSRF for mutations.";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTypescript,
  {
    plugins: {
      '@typescript-eslint': typescriptEslint,
      'react-hooks': reactHooks,
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": "warn",
      "react-hooks/exhaustive-deps": "warn",
      // React Compiler advice about extra renders, not a correctness rule. Pages still load data in effects.
      "react-hooks/set-state-in-effect": "warn",
      "@typescript-eslint/no-empty-object-type": "off",
    },
  },
  {
    // Block direct `fetch('/api/...')` and template-literal
    // equivalents inside the app/components tree. csrfFetch is a safe drop-in:
    // it forwards GETs unchanged and attaches the CSRF header on mutations.
    // Note: esquery regex literals can't contain `/`, so the slash is encoded
    // as `/` to express the `/api/` prefix match.
    files: ["src/app/**/*.{ts,tsx}", "src/components/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "CallExpression[callee.name='fetch'] > Literal:first-child[value=/^\\u002fapi\\u002f/]",
          message: NO_RAW_API_FETCH_MESSAGE,
        },
        {
          selector:
            "CallExpression[callee.name='fetch'] > TemplateLiteral:first-child[quasis.0.value.cooked=/^\\u002fapi\\u002f/]",
          message: NO_RAW_API_FETCH_MESSAGE,
        },
      ],
    },
  },
  globalIgnores([
    'node_modules/**',
    '.agents/**',
    '.claude/**',
    '.claude-flow/**',
    '.codex/**',
    '.swarm/**',
    '.next/**',
    'out/**',
    'build/**',
    'cache/**',
    'graphify-out/**',
    '.cursor/**',
    'next-env.d.ts',
    '*.config.js',
  ]),
]);

export default eslintConfig;
