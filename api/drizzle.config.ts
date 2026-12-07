import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema/index.ts',
  out: './drizzle',
  dbCredentials: {
    url:
      process.env.DATABASE_URL ??
      'postgres://bestellportal:bestellportal-local@127.0.0.1:54310/bestellportal',
  },
  strict: true,
  casing: 'snake_case',
});
