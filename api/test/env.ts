/** Feste Umgebung für alle Tests (überschreibt eine lokale .env) */
export const TEST_ENV = {
  NODE_ENV: 'test',
  DATABASE_URL:
    process.env.TEST_DATABASE_URL ??
    'postgres://bestellportal:bestellportal-local@127.0.0.1:54311/bestellportal_test',
  JWT_SECRET: 'test-secret-only-for-automated-tests-0123456789', // gitleaks:allow (nur Tests)
  APP_ORIGIN: 'http://localhost:3310',
  COOKIE_SECURE: 'false',
  REDIS_URL: '',
  DEMO_MODE: 'true',
  SEED_STAFF_PASSWORD: 'Test-Intern-Passwort-1', // gitleaks:allow (nur Tests)
  LOG_LEVEL: 'silent',
  ERP_MOCK_URL: 'http://127.0.0.1:1',
  ERP_WEBHOOK_SECRET: '',
  ERP_MOCK_API_KEY: '',
} as const;
