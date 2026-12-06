import { defineConfig } from '@vscode/test-cli';

export default defineConfig({
  files: 'test/extension.test.js',
  // Keep the Extension Host test target reproducible and avoid resolving the
  // latest compatible release through the VS Code versions endpoint.
  version: '1.146.0',
  download: { timeout: 60_000 },
});
