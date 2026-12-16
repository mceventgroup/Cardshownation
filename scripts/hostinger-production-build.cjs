const { spawnSync } = require('node:child_process');

// Run only when explicitly selected as the Hostinger production build command.
// Never use the staging, rehearsal, source, or fixture database for production migrations.
let database;
try {
  database = new URL(process.env.DATABASE_URL || '');
} catch {
  console.error('A valid production MariaDB connection is required.');
  process.exit(1);
}
if (
  process.env.CSN_DATA_MODE !== 'database' ||
  process.env.CSN_STAGING === '1' ||
  database.protocol !== 'mysql:' ||
  !['localhost', '127.0.0.1'].includes(database.hostname) ||
  !database.pathname.endsWith('_csn_production')
) {
  console.error('Refusing production migration: unexpected data mode or database target.');
  process.exit(1);
}
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
for (const args of [['run', 'db:deploy', '--workspace', '@csn/db'], ['run', 'build']]) {
  const result = spawnSync(npm, args, { stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
