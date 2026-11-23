import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  workers: 1, // um único navegador com a extensão, compartilhado entre os testes
  reporter: 'list',
});
