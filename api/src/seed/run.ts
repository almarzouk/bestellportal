import { pool } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from './demo-accounts.js';
import { seed, truncateAll } from './seed.js';

async function main() {
  await runMigrations();
  await truncateAll();
  const { internalPassword } = await seed();
  console.log('\nDemo-Konten (schreibgeschützt), Passwort: ' + DEMO_PASSWORD);
  for (const a of DEMO_ACCOUNTS) console.log('  ' + a.role.padEnd(16) + a.email);
  if (!process.env.SEED_STAFF_PASSWORD) {
    console.log(
      '\nInterne Konten (admin@, innendienst@, aussendienst@nordgross.example, einkauf@seeblick-hotel.example …)',
    );
    console.log(
      'Einmal-Passwort dieses Laufs: ' +
        internalPassword +
        '  (SEED_STAFF_PASSWORD setzen, um es festzulegen)',
    );
  }
}

main()
  .then(() => pool.end())
  .catch(async (err) => {
    console.error(err);
    await pool.end();
    process.exit(1);
  });
