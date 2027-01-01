import { config } from 'dotenv';
import type { Config } from 'drizzle-kit';

// As the web app reads them.
config({ path: ['.env.local', '.env'], quiet: true });

export default {
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    url: process.env.DATABASE_URL ?? '',
  },
} satisfies Config;
