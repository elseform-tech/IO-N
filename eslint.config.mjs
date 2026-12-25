// Mistakes, not taste. How long and how involved the code may be is in scripts/health.mjs.
const node = ['process', 'Buffer', 'console', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'URL', 'URLSearchParams', 'fetch', 'AbortSignal', 'Response', 'Headers', 'performance'];
const browser = ['window', 'document', 'navigator', 'location', 'localStorage', 'crypto', 'matchMedia', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'addEventListener', 'removeEventListener', 'innerWidth', 'innerHeight', 'devicePixelRatio', 'Image', 'Event', 'PointerEvent', 'KeyboardEvent', 'MutationObserver', 'ResizeObserver', 'HTMLElement', 'Path2D', 'DOMPoint'];
const known = (...lists) => Object.fromEntries(['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'URL', 'console', ...lists.flat()].map((n) => [n, 'readonly']));
const rules = {
  'no-undef': 'error', 'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }], 'prefer-const': ['error', { destructuring: 'all' }], 'no-var': 'error',
  eqeqeq: ['error', 'always', { null: 'ignore' }], 'no-dupe-keys': 'error', 'no-dupe-args': 'error', 'no-dupe-else-if': 'error', 'no-duplicate-case': 'error', 'no-fallthrough': 'error', 'no-const-assign': 'error',
  'no-unreachable': 'error', 'no-unsafe-finally': 'error', 'no-unsafe-negation': 'error', 'no-self-assign': 'error', 'no-self-compare': 'error', 'valid-typeof': 'error', 'use-isnan': 'error',
  'no-async-promise-executor': 'error', 'no-loss-of-precision': 'error', 'no-sparse-arrays': 'error', 'no-eval': 'error', 'no-implied-eval': 'error', 'no-new-func': 'error', 'no-import-assign': 'error', 'no-redeclare': 'error',
};

export default [
  { ignores: ['node_modules/', 'release/', 'dist/', 'coverage/', 'reports/', '.cache/', '.remember/', '.stryker-tmp/'] },
  { files: ['src/main/**/*.js'], languageOptions: { sourceType: 'commonjs', globals: known(node, ['__dirname']) }, rules },
  { files: ['src/agent/**/*.mjs', 'scripts/**/*.mjs', '*.mjs'], languageOptions: { globals: known(node) }, rules },
  { files: ['src/ui/**/*.mjs'], languageOptions: { globals: known(browser) }, rules },
  { files: ['site/**/*.mjs'], languageOptions: { globals: known(browser, ['IntersectionObserver', 'getSelection', 'scrollY']) }, rules },
  { files: ['test/**/*.mjs'], languageOptions: { globals: known(node, browser, ['globalThis']) }, rules }, // window tests run some of their code in the page
];
