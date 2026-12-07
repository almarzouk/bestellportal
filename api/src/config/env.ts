import 'dotenv/config';
import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0', ''])
  .optional()
  .transform((v) => v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(4310),
  DATABASE_URL: z.string().url(),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET muss mindestens 32 Zeichen lang sein'),
  APP_ORIGIN: z.string().url().default('http://localhost:3310'),
  COOKIE_SECURE: bool,
  REDIS_URL: z.string().optional().default(''),
  DEMO_MODE: bool,
  SEED_STAFF_PASSWORD: z.string().min(12).optional(),
  ERP_MOCK_URL: z.string().url().default('http://127.0.0.1:4311'),
  ERP_MOCK_PORT: z.coerce.number().int().default(4311),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Ungültige Umgebungsvariablen:', z.flattenError(parsed.error).fieldErrors);
  process.exit(1);
}
if (parsed.data.NODE_ENV === 'production') {
  const problems = [
    /change-me|^</.test(parsed.data.JWT_SECRET) && 'JWT_SECRET ist noch der Beispielwert.',
    !parsed.data.COOKIE_SECURE && 'COOKIE_SECURE muss in Produktion true sein.',
    /change-me|^</.test(parsed.data.SEED_STAFF_PASSWORD ?? '') &&
      'SEED_STAFF_PASSWORD ist noch der Beispielwert.',
    !parsed.data.APP_ORIGIN.startsWith('https://') && 'APP_ORIGIN muss in Produktion mit https:// beginnen.',
  ].filter(Boolean);
  if (problems.length) {
    console.error('Unsichere Produktionskonfiguration:', problems.join(' '));
    process.exit(1);
  }
}

export const env = parsed.data;
export type Env = typeof env;
