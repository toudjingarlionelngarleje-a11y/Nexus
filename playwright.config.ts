import { defineConfig, devices } from '@playwright/test';
const previewUrl = process.env.PLAYWRIGHT_BASE_URL;
const baseURL = previewUrl ?? 'http://127.0.0.1:3100';
const production = process.env.PLAYWRIGHT_PRODUCTION === '1';
export default defineConfig({
  testDir: './tests/e2e',
  timeout: 35_000,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  workers: 1,
  use: { ...devices['Desktop Chrome'], baseURL, trace: 'retain-on-failure' },
  webServer: previewUrl
    ? undefined
    : {
        command: `node node_modules/next/dist/bin/next ${production ? 'start' : 'dev'} --hostname 127.0.0.1 --port 3100`,
        url: baseURL,
        timeout: 60_000,
        env: {
          SUPABASE_URL: '',
          SUPABASE_PUBLISHABLE_KEY: '',
          SUPABASE_SECRET_KEY: '',
          OPENAI_API_KEY: '',
          VENDIAI_SITE_URL: '',
          NEXT_TELEMETRY_DISABLED: '1',
        },
      },
});
