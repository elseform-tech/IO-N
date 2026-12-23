// Breaks the code on purpose, one small thing at a time, and sees whether a test notices. Only where a mistake that
// nobody notices would lose work or let an app do what it may not. Slow, so it runs at night: npm run test:mutation
export default {
  mutate: ['src/ui/layout.mjs', 'src/main/net.js', 'src/main/files.js', 'src/main/keys.js', 'src/main/apps.js'],
  testRunner: 'tap',
  tap: { testFiles: ['test/{layout,net,files,apps,places,invariants}.test.mjs'], nodeArgs: ['--test-reporter=tap', '-r', '{{hookFile}}', '{{testFile}}'] },
  coverageAnalysis: 'perTest',
  ignorePatterns: ['release', 'dist', 'coverage', 'reports', '.cache', '.remember', 'docs'],
  reporters: ['clear-text', 'html', 'json'],
  clearTextReporter: { logTests: false, reportTests: false },
  thresholds: { high: 80, low: 70, break: 65 }, // 69 when this began; raise it as the tests improve
  tempDirName: '.stryker-tmp',
};
